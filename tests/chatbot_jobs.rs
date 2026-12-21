use app::jobs::{IndexKnowledge, NotifyAdmin};
use laravel::{db, http::client, testing::prelude::*};
use pdf_writer::{Content, Finish, Name, Pdf, Rect, Ref, Str};
use std::io::{Cursor, Write};

fn pdf() -> Vec<u8> {
    let mut pdf = Pdf::new();
    let (catalog, pages, page, contents, font) = (Ref::new(1), Ref::new(2), Ref::new(3), Ref::new(4), Ref::new(5));
    pdf.catalog(catalog).pages(pages);
    pdf.pages(pages).kids([page]).count(1);
    let mut writer = pdf.page(page);
    writer
        .parent(pages)
        .media_box(Rect::new(0.0, 0.0, 400.0, 400.0))
        .contents(contents);
    writer.resources().fonts().pair(Name(b"F1"), font);
    writer.finish();
    pdf.type1_font(font)
        .base_font(Name(b"Helvetica"))
        .encoding_predefined(Name(b"WinAnsiEncoding"));
    let mut text = Content::new();
    text.begin_text()
        .set_font(Name(b"F1"), 14.0)
        .next_line(30.0, 300.0)
        .show(Str(b"Panduan sewa"))
        .end_text();
    pdf.stream(contents, &text.finish());
    pdf.finish()
}

fn docx() -> Vec<u8> {
    let mut archive = zip::ZipWriter::new(Cursor::new(Vec::new()));
    archive
        .start_file("word/document.xml", zip::write::SimpleFileOptions::default())
        .unwrap();
    archive.write_all(b"<w:document xmlns:w='http://schemas.openxmlformats.org/wordprocessingml/2006/main'><w:body><w:p><w:r><w:t>Panduan sewa &amp; harga</w:t></w:r></w:p></w:body></w:document>").unwrap();
    archive.finish().unwrap().into_inner()
}

fn configured() -> Application {
    app::testing::configure()
        .with_env("OPENAI_API_KEY", "test-only")
        .with_env("CHAT_TELEGRAM_BOT_TOKEN", "test-only")
        .with_env("CHAT_TELEGRAM_CHAT_ID", "999")
        .create()
}

#[laravel::test(app=configured)]
async fn uploaded_files_are_private_until_reviewed(app: Application) -> laravel::Result<()> {
    let http = client::fake();
    for (kind, bytes, expected) in [
        ("pdf", pdf(), "Panduan sewa"),
        ("docx", docx(), "Panduan sewa & harga"),
        ("txt", b"Panduan sewa".to_vec(), "Panduan sewa"),
    ] {
        let id = db::query!(
            "INSERT INTO chat_knowledge(kind,title,body,upload) VALUES({kind},'Panduan','',{bytes}) RETURNING id"
        )
        .scalar::<i64>()
        .await?
        .unwrap();
        app.job(IndexKnowledge { id }).await.assert_succeeded();
        app.assert_database_has(
            "chat_knowledge",
            json!({"id":id,"state":"draft","body":expected,"published":false,"upload":null}),
        )
        .await;
    }
    app.assert_database_count("chat_chunks", 0).await;
    http.assert_sent_count(0);
    Ok(())
}

#[laravel::test(app=configured)]
async fn handoff_contains_no_customer_text_and_can_be_resolved(app: Application) -> laravel::Result<()> {
    use app::models::User;
    use laravel::model::update;
    let http = client::fake().with("api.telegram.org/*", json!({"ok":true}));
    let customer = User::factory().create().await?;
    let mut admin = User::factory().create().await?;
    update!(admin { role: "admin" }).await?;
    db::query!("UPDATE chatbot_settings SET telegram=true").update().await?;
    app.post("/chat")
        .acting_as(&customer)
        .json(json!({"message":"Saya komplain tentang pengiriman kamera"}))
        .await
        .assert_ok()
        .assert_see("Keluhan");
    http.assert_sent(|req| {
        req.data()["text"]
            .as_str()
            .is_some_and(|s| s.contains("Keluhan") && !s.contains("kamera") && !s.contains(&customer.name))
    });
    let id = db::query!("SELECT id FROM chat_conversations WHERE follow_up")
        .scalar::<i64>()
        .await?
        .unwrap();
    let url = format!("/admin/chatbot/conversations/{id}");
    app.patch(&url).acting_as(&customer).await.assert_forbidden();
    app.delete(&url).acting_as(&customer).await.assert_forbidden();
    app.patch(&url).acting_as(&admin).await.assert_redirect();
    app.job(NotifyAdmin { conversation: id }).await.assert_succeeded();
    http.assert_sent_count(1);
    app.delete(&url).acting_as(&admin).await.assert_redirect();
    app.assert_database_count("chat_messages", 0).await;
    Ok(())
}
