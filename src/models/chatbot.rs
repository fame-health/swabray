use laravel::{db, prelude::*};
use serde::Serialize;
use serde_json::Value;

#[derive(db::FromRow, Serialize)]
pub struct Settings {
    pub enabled: bool,
    pub name: String,
    pub avatar: String,
    pub greeting: String,
    pub instructions: String,
    pub whatsapp: Option<String>,
    pub telegram: bool,
    pub daily_limit: i32,
    pub retention_days: i32,
}

impl Settings {
    pub async fn current() -> laravel::Result<Self> {
        db::query!("SELECT * FROM chatbot_settings WHERE id=1")
            .select_one_as()
            .await?
            .or_abort(500)
    }
}

#[derive(db::FromRow, Serialize)]
pub struct Turn {
    pub question: String,
    pub answer: String,
    pub asked_ms: i64,
    pub answered_ms: i64,
    #[db(json)]
    pub cards: Value,
    pub link: Option<String>,
    pub reason: Option<String>,
    #[serde(skip)]
    pub private: bool,
}

impl Turn {
    pub async fn save(&self, id: i64, lease: i64) -> laravel::Result<bool> {
        let cards = self.cards.to_string();
        let handoff = self.reason.is_some();
        db::transaction(async |_| {
            let pending = db::query!(
                "SELECT follow_up FROM chat_conversations WHERE id={id} AND busy_until={lease} FOR UPDATE"
            ).scalar::<bool>().await?.or_abort(409)?;
            db::query!(
                "INSERT INTO chat_messages(conversation_id,question,answer,asked_ms,answered_ms,cards,link,reason,private)
                 VALUES({id},{self.question},{self.answer},{self.asked_ms},{self.answered_ms},
                   {cards}::text::jsonb,{self.link},{self.reason},{self.private})"
            ).insert().await?;
            db::query!(
                "UPDATE chat_conversations SET updated_ms={self.answered_ms},busy_until=0,
                 follow_up=follow_up OR {handoff} WHERE id={id}"
            ).update().await?;
            Ok(handoff && !pending)
        }).await
    }

    pub async fn recent(id: i64, limit: i64) -> laravel::Result<Vec<Self>> {
        let mut messages =
            db::query!("SELECT * FROM chat_messages WHERE conversation_id={id} ORDER BY id DESC LIMIT {limit}")
                .select_as::<Self>()
                .await?;
        messages.reverse();
        Ok(messages)
    }
}

pub fn now_ms() -> i64 {
    laravel::now().timestamp().as_millisecond()
}

pub async fn reserve_turn(limit: i32) -> laravel::Result<bool> {
    if limit == 0 {
        return Ok(false);
    }
    let day = laravel::now().in_tz("Asia/Jakarta")?.date();
    Ok(db::query!(
        "INSERT INTO chat_usage(day,turns) VALUES({day},1)
        ON CONFLICT(day) DO UPDATE SET turns=chat_usage.turns+1 WHERE chat_usage.turns<{limit}
        RETURNING turns"
    )
    .scalar::<i32>()
    .await?
    .is_some())
}

pub async fn usage(input: i64, output: i64, embedding: i64) -> laravel::Result<()> {
    let day = laravel::now().in_tz("Asia/Jakarta")?.date();
    db::query!(
        "INSERT INTO chat_usage(day,input_tokens,output_tokens,embedding_tokens)
        VALUES({day},{input},{output},{embedding}) ON CONFLICT(day) DO UPDATE SET
        input_tokens=chat_usage.input_tokens+EXCLUDED.input_tokens,
        output_tokens=chat_usage.output_tokens+EXCLUDED.output_tokens,
        embedding_tokens=chat_usage.embedding_tokens+EXCLUDED.embedding_tokens"
    )
    .insert()
    .await?;
    Ok(())
}
