use laravel::auth::Auth;
use laravel::http::Streamed;
use laravel::{cache, db, prelude::*};
use serde_json::json;
use sha2::{Digest, Sha256};

use crate::config::services::Chatbot;
use crate::jobs::NotifyAdmin;
use crate::models::{
    User,
    chatbot::{Settings, Turn, now_ms},
};
use crate::services::chatbot;

#[laravel::input]
#[validate(anyone)]
pub struct Message {
    #[validate(required, max_length(600))]
    message: String,
}

fn owner(session: &Session, user: Option<u64>) -> String {
    if let Some(id) = user {
        return format!("user-{id}");
    }
    session.get::<String>("chat_guest").unwrap_or_else(|| {
        let key = format!("guest-{}", laravel::str::uuid());
        session.put("chat_guest", &key);
        key
    })
}

#[laravel::query]
pub struct Display {
    compact: Option<bool>,
}

pub async fn show(auth: Auth<User>, session: Session, Query(display): Query<Display>) -> laravel::Result<Response> {
    let settings = Settings::current().await?;
    let data = if settings.enabled {
        let current = if display.compact.unwrap_or(false) {
            None
        } else {
            let key = owner(&session, auth.id().await?);
            db::query!("SELECT id FROM chat_conversations WHERE owner_key={key} AND NOT archived")
                .scalar::<i64>()
                .await?
        };
        let history = match current {
            Some(id) => Turn::recent(id, 50).await?,
            None => Vec::new(),
        };
        json!({"enabled":true,"name":settings.name,"avatar":settings.avatar,"greeting":settings.greeting,
            "whatsapp":settings.whatsapp,"history":history,"retention":settings.retention_days,
            "ai":laravel::config().section::<Chatbot>().chat().is_some() && settings.daily_limit>0})
    } else {
        json!({"enabled":false})
    };
    Ok(Json(data)
        .with_header("cache-control", "private, no-store")
        .into_response())
}

pub async fn destroy(auth: Auth<User>, session: Session) -> laravel::Result<Response> {
    let key = owner(&session, auth.id().await?);
    db::query!("UPDATE chat_conversations SET archived=true WHERE owner_key={key} AND NOT archived")
        .update()
        .await?;
    Ok(Json(json!({"reset":true})).into_response())
}

pub async fn store(auth: Auth<User>, session: Session, Valid(input): Valid<Message>) -> laravel::Result<Response> {
    let settings = Settings::current().await?;
    if !settings.enabled {
        return Err(laravel::abort(404));
    }
    let user = auth.id().await?;
    let key = owner(&session, user);
    let message = input.message.trim();
    if message.is_empty() || message.contains('\0') {
        return Err(laravel::abort(422));
    }
    let fingerprint = Sha256::digest(format!("{key}:{}", message.to_lowercase()));
    let digest = fingerprint.iter().map(|b| format!("{b:02x}")).collect::<String>();
    if !cache::add(&format!("chat:{digest}"), true, 4.seconds()).await? {
        return Err(laravel::abort(429));
    }
    let asked = now_ms();
    let lease = asked + 60_000;
    let id = db::query!(
        "INSERT INTO chat_conversations (owner_key, started_ms, updated_ms, busy_until)
        VALUES({key},{asked},{asked},{lease}) ON CONFLICT(owner_key) WHERE NOT archived
        DO UPDATE SET busy_until=EXCLUDED.busy_until WHERE chat_conversations.busy_until<={asked}
        RETURNING id"
    )
    .scalar::<i64>()
    .await?
    .or_abort(429)?;
    let question = message.to_owned();
    let stream = Streamed::channel(async move |sender| {
        let turn = match chatbot::answer(&settings, user, id, &question, asked, &sender).await {
            Ok(turn) => turn,
            Err(_) => {
                tracing::warn!("Chatbot gagal memproses pertanyaan");
                chatbot::unavailable(&question, asked)
            }
        };
        let handoff = turn.save(id, lease).await?;
        if handoff && settings.telegram && (NotifyAdmin { conversation: id }).dispatch().await.is_err() {
            tracing::warn!("Notifikasi chatbot gagal masuk antrean");
        }
        sender.send(format!("{}\n", json!({"turn":turn}))).await?;
        Ok(())
    })
    .content_type("application/x-ndjson");
    Ok(stream
        .with_header("cache-control", "private, no-store")
        .with_header("x-accel-buffering", "no")
        .into_response())
}
