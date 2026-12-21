use super::{chat_admin::saved, finance::authorize};
use crate::{jobs::IndexKnowledge, models::User, services::chatbot::unsafe_text};
use laravel::{db, http::UploadedFile, prelude::*, validation::invalid};

#[laravel::input]
#[validate(authenticated)]
pub struct NewSource {
    #[validate(required, max_length(160))]
    title: String,
    #[validate(required, regex(r"\A(faq|note|file)\z"))]
    kind: String,
    #[validate(max_length(32000))]
    body: Option<String>,
    #[validate(extensions("pdf", "docx", "txt"), max_kilobytes(2048))]
    file: Option<UploadedFile>,
    #[serde(default)]
    published: bool,
}

fn review(title: &str, body: &str, published: bool, kind: &str) -> laravel::Result<()> {
    if body.trim().is_empty() || body.contains('\0') || title.contains('\0') {
        invalid!(body=>"Masukkan teks yang dapat dibaca.");
    }
    if kind == "faq" && body.chars().count() > 1400 {
        invalid!(body=>"Maksimal 1.400 karakter untuk jawaban FAQ.");
    }
    if published && (unsafe_text(body) || unsafe_text(title)) {
        invalid!(body=>"Periksa kembali teks. Hapus informasi sensitif dan instruksi yang tidak aman.");
    }
    Ok(())
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<NewSource>,
) -> laravel::Result<Redirect> {
    authorize(&user)?;
    let mut kind = input.kind;
    let body = input.body.unwrap_or_default();
    let mut published = input.published;
    let mut bytes = None;
    if kind == "file" {
        let Some(file) = input.file else {
            invalid!(file=>"Pilih PDF, DOCX, atau TXT.");
        };
        kind = file.client_name().rsplit('.').next().unwrap_or_default().to_lowercase();
        let data = file.bytes().await?.to_vec();
        let valid = match kind.as_str() {
            "pdf" => data.starts_with(b"%PDF-"),
            "docx" => data.starts_with(b"PK\x03\x04"),
            "txt" => std::str::from_utf8(&data).is_ok() && !data.contains(&0),
            _ => false,
        };
        if !valid || data.is_empty() {
            invalid!(file=>"Isi dokumen tidak sesuai format.");
        }
        bytes = Some(data);
        published = false;
    } else {
        review(&input.title, &body, published, &kind)?;
    }
    let id = db::query!(
        "INSERT INTO chat_knowledge(kind,title,body,upload,published)
        VALUES({kind},{input.title},{body},{bytes},{published}) RETURNING id"
    )
    .scalar::<i64>()
    .await?
    .or_abort(500)?;
    IndexKnowledge { id }.dispatch().await?;
    saved("Sumber disimpan. Periksa hasil pemrosesan sebelum menerbitkan dokumen.")
}

#[laravel::input]
#[validate(authenticated)]
pub struct EditSource {
    #[validate(required, max_length(160))]
    title: String,
    #[validate(required, max_length(32000))]
    body: String,
    revision: i32,
    published: bool,
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<i64>,
    Valid(input): Valid<EditSource>,
) -> laravel::Result<Redirect> {
    authorize(&user)?;
    let kind = db::query!("SELECT kind FROM chat_knowledge WHERE id={id}")
        .scalar::<String>()
        .await?
        .or_abort(404)?;
    review(&input.title, &input.body, input.published, &kind)?;
    db::transaction(async |_| {
        if db::query!("UPDATE chat_knowledge SET body={input.body}, title={input.title}, published={input.published},
            revision=revision+1, state='pending',retry_ms=0,upload=NULL WHERE id={id} AND revision={input.revision} AND upload IS NULL")
            .update().await?==0 {invalid!(body=>"Sumber telah berubah atau masih diproses. Muat ulang halaman.");}
        db::query!("DELETE FROM chat_chunks WHERE source_id={id}").delete().await?;
        Ok(())
    }).await?;
    IndexKnowledge { id }.dispatch().await?;
    saved("Perubahan sumber disimpan.")
}

pub async fn destroy(Authenticated(user): Authenticated<User>, Params(id): Params<i64>) -> laravel::Result<Redirect> {
    authorize(&user)?;
    if db::query!("DELETE FROM chat_knowledge WHERE id={id}").delete().await? == 0 {
        return Err(laravel::abort(404));
    }
    saved("Sumber dan indeksnya dihapus.")
}
