use crate::config::services::Chatbot;
use crate::models::chatbot::{Settings, now_ms};
use crate::services::chatbot::{knowledge, unsafe_text};
use laravel::{
    db,
    http::client,
    prelude::*,
    queue::{Queueable, job},
};
use serde_json::json;
use std::io::{Cursor, Read};

#[derive(Queueable)]
pub struct IndexKnowledge {
    pub id: i64,
}

#[derive(db::FromRow)]
struct Source {
    revision: i32,
    title: String,
    body: String,
    kind: String,
    upload: Option<Vec<u8>>,
    published: bool,
}

#[job]
impl IndexKnowledge {
    pub async fn handle(self) -> laravel::Result<()> {
        let id = self.id;
        let now = now_ms();
        let lease = now + 300_000;
        let Some(source) = db::query!(
            "UPDATE chat_knowledge SET state='processing',retry_ms={lease}
            WHERE id={id} AND state IN ('pending','processing','waiting','local') AND retry_ms<={now} RETURNING *"
        )
        .select_one_as::<Source>()
        .await?
        else {
            return Ok(());
        };
        let rev = source.revision;
        if let Some(bytes) = source.upload {
            let extracted = tokio::task::spawn_blocking(move || extract(&source.kind, bytes))
                .await
                .ok()
                .flatten();
            let state = if extracted.is_some() { "draft" } else { "invalid" };
            let body = extracted.unwrap_or_default();
            db::query!(
                "UPDATE chat_knowledge SET state={state},body={body},upload=NULL
                WHERE id={id} AND revision={rev}"
            )
            .update()
            .await?;
            return Ok(());
        }
        let config = laravel::config();
        let key = config.section::<Chatbot>().embedding_key();
        let state = if !source.published {
            "draft"
        } else if unsafe_text(&source.title) || unsafe_text(&source.body) {
            "invalid"
        } else {
            match index(id, &source, key).await {
                Ok(()) => return Ok(()),
                Err(_) => "failed",
            }
        };
        db::query!("UPDATE chat_knowledge SET state={state} WHERE id={id} AND revision={rev}")
            .update()
            .await?;
        Ok(())
    }
}

fn extract(kind: &str, bytes: Vec<u8>) -> Option<String> {
    let text = match kind {
        "txt" => String::from_utf8(bytes).ok()?,
        "pdf" if bytes.starts_with(b"%PDF-") => pdf_extract::extract_text_from_mem(&bytes).ok()?,
        "docx" => docx(bytes)?,
        _ => return None,
    };
    let text = text.trim();
    (!text.is_empty() && !text.contains('\0') && text.chars().count() <= 32_000).then(|| text.to_owned())
}

fn docx(bytes: Vec<u8>) -> Option<String> {
    use quick_xml::{Reader, events::Event};
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).ok()?;
    let file = archive.by_name("word/document.xml").ok()?;
    if file.size() > 4_000_000 {
        return None;
    }
    let mut xml = String::new();
    file.take(4_000_001).read_to_string(&mut xml).ok()?;
    if xml.len() > 4_000_000 {
        return None;
    }
    let mut reader = Reader::from_str(&xml);
    let mut output = String::new();
    let mut in_text = false;
    loop {
        match reader.read_event().ok()? {
            Event::Start(tag) if tag.local_name().as_ref() == b"t" => in_text = true,
            Event::End(tag) => {
                in_text = false;
                if tag.local_name().as_ref() == b"p" {
                    output.push('\n');
                }
            }
            Event::Text(t) if in_text => output.push_str(&t.decode().ok()?),
            Event::GeneralRef(r) if in_text => {
                let entity = format!("&{};", r.decode().ok()?);
                output.push_str(&quick_xml::escape::unescape(&entity).ok()?);
            }
            Event::DocType(_) => return None,
            Event::Eof => break,
            _ => (),
        }
    }
    Some(output)
}

async fn index(id: i64, source: &Source, key: Option<&str>) -> laravel::Result<()> {
    let rev = source.revision;
    let chars = source.body.chars().collect::<Vec<_>>();
    let mut chunks = Vec::new();
    for offset in (0..chars.len()).step_by(800) {
        let end = (offset + 900).min(chars.len());
        chunks.push(format!(
            "{}\n{}",
            source.title,
            chars[offset..end].iter().collect::<String>()
        ));
        if end == chars.len() {
            break;
        }
    }
    let (state, vectors) = match key {
        Some(key) => ("ready", knowledge::embed(key, &chunks).await?),
        None => ("local", vec![String::from("[]"); chunks.len()]),
    };
    db::transaction(async |_| {
        if db::query!("UPDATE chat_knowledge SET state={state} WHERE id={id} AND revision={rev} AND published")
            .update()
            .await?
            == 0
        {
            return Ok(());
        }
        db::query!("DELETE FROM chat_chunks WHERE source_id={id}")
            .delete()
            .await?;
        for (n, (text, vector)) in chunks.iter().zip(vectors.iter()).enumerate() {
            let pos = n as i32;
            db::query!(
                "INSERT INTO chat_chunks VALUES ({id},{rev},{pos},{text},
                ARRAY(SELECT jsonb_array_elements_text({vector}::text::jsonb)::real))"
            )
            .insert()
            .await?;
        }
        Ok(())
    })
    .await
}

#[derive(Queueable)]
pub struct NotifyAdmin {
    pub conversation: i64,
}

#[job(tries = 3)]
impl NotifyAdmin {
    pub async fn handle(self) -> laravel::Result<()> {
        let config = laravel::config();
        let Some((token, chat_id)) = config.section::<Chatbot>().telegram() else {
            return Ok(());
        };
        if !Settings::current().await?.telegram {
            return Ok(());
        }
        let id = self.conversation;
        let Some(summary) = db::query!(
            "SELECT concat('SewaBray #',c.id,' · ',count(*),' pertanyaan. ',
            (array_agg(m.reason ORDER BY m.id DESC) FILTER (WHERE reason IS NOT NULL))[1],
            '. Buka AI Chatbot di dashboard untuk menindaklanjuti.')
            FROM chat_conversations c JOIN chat_messages m ON m.conversation_id=c.id
            WHERE c.id={id} AND c.follow_up GROUP BY c.id"
        )
        .scalar::<String>()
        .await?
        else {
            return Ok(());
        };
        let result = client::post(format!("https://api.telegram.org/bot{token}/sendMessage"))
            .timeout(6.seconds())
            .json(json!({"chat_id":chat_id,"text":summary}))
            .await;
        if !result.is_ok_and(|response| response.status().is_success()) {
            return Err(laravel::abort(502));
        }
        Ok(())
    }
}

pub async fn maintain_chat() -> laravel::Result<()> {
    let now = now_ms();
    let cutoff = now - i64::from(Settings::current().await?.retention_days) * 86_400_000;
    db::query!("DELETE FROM chat_conversations WHERE updated_ms<{cutoff} AND busy_until<={now}")
        .delete()
        .await?;
    let configured = laravel::config().section::<Chatbot>().embedding_key().is_some();
    let pending = db::query!(
        "SELECT id FROM chat_knowledge WHERE retry_ms<={now}
        AND (state IN ('pending','processing','waiting') OR ({configured} AND state='local')) ORDER BY id LIMIT 20"
    )
    .select_as::<i64>()
    .await?;
    for id in pending {
        IndexKnowledge { id }.dispatch().await?;
    }
    Ok(())
}
