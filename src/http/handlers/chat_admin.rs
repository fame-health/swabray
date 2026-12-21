use super::finance::authorize;
use crate::config::services::Chatbot;
use crate::models::{
    User,
    chatbot::{Settings, now_ms},
};
use laravel::inertia::{self, Page, props};
use laravel::{db, prelude::*};
use serde::Serialize;
use serde_json::json;

#[laravel::query]
pub struct Filters {
    pub conversation: Option<i64>,
    pub source: Option<i64>,
    pub page: Option<i32>,
    pub filter: Option<String>,
    pub sources: Option<i32>,
    pub before: Option<i64>,
}

#[derive(db::FromRow, Serialize)]
struct Stats {
    daily: i64,
    monthly: i64,
    pending: i64,
    turns: i32,
    input: i64,
    output: i64,
    embedding: i64,
}

#[derive(db::FromRow, Serialize)]
struct Conversation {
    id: i64,
    updated_ms: i64,
    follow_up: bool,
    question: String,
    reason: Option<String>,
}

#[derive(db::FromRow, Serialize)]
struct Entry {
    id: i64,
    title: String,
    kind: String,
    published: bool,
    state: String,
}

pub async fn index(Authenticated(user): Authenticated<User>, Query(filters): Query<Filters>) -> laravel::Result<Page> {
    authorize(&user)?;
    let day = super::finance::today()?;
    let now = now_ms();
    let midnight = now - (now + 25_200_000).rem_euclid(86_400_000);
    let month = midnight - (i64::from(day.day()) - 1) * 86_400_000;
    let stats = db::query!(
        "SELECT (SELECT count(*) FROM chat_conversations WHERE started_ms>={midnight}) AS daily,
        (SELECT count(*) FROM chat_conversations WHERE started_ms>={month}) AS monthly,
        (SELECT count(*) FROM chat_conversations WHERE follow_up) AS pending,
        coalesce(max(turns) FILTER(WHERE day={day}),0) AS turns,
        coalesce(sum(input_tokens),0)::bigint AS input, coalesce(sum(output_tokens),0)::bigint AS output,
        coalesce(sum(embedding_tokens),0)::bigint AS embedding FROM chat_usage
        WHERE day>=date_trunc('month',{day}::date)::date AND day<={day}"
    )
    .select_one_as::<Stats>()
    .await?
    .or_abort(500)?;
    let config = laravel::config();
    let ai = config.section::<Chatbot>();
    let cost = ai.estimated_cost(stats.input, stats.output, stats.embedding);
    let provider = ai.chat();
    let page = filters.page.unwrap_or(1).clamp(1, 100000);
    let offset = (page - 1) * 20;
    let pending = filters.filter.as_deref() == Some("pending");
    let failed = filters.filter.as_deref() == Some("failed");
    let conversations = db::query!(
        "SELECT c.id,c.updated_ms,c.follow_up,m.question,m.reason FROM chat_conversations c
        JOIN LATERAL (SELECT question,reason FROM chat_messages WHERE conversation_id=c.id
            AND (NOT {failed} OR reason NOT IN ('Permintaan admin','Keluhan'))
            ORDER BY id DESC LIMIT 1) m ON true WHERE (NOT {pending} OR c.follow_up)
        ORDER BY c.updated_ms DESC,c.id DESC LIMIT 21 OFFSET {offset}"
    )
    .select_as::<Conversation>()
    .await?;
    let selected = filters.conversation;
    let before = filters.before.unwrap_or(i64::MAX);
    let history = db::query!(
        "SELECT * FROM chat_messages WHERE conversation_id={selected} AND id<{before} ORDER BY id DESC LIMIT 51"
    )
    .select_as::<AdminMessage>()
    .await?;
    let sources = filters.sources.unwrap_or(1).clamp(1, 100000);
    let skip = (sources - 1) * 20;
    let entries =
        db::query!("SELECT id,title,kind,published,state FROM chat_knowledge ORDER BY id DESC LIMIT 21 OFFSET {skip}")
            .select_as::<Entry>()
            .await?;
    let source = filters.source;
    let edit = db::query!("SELECT id,title,kind,published,state,body,revision FROM chat_knowledge WHERE id={source}")
        .select_one_as::<Editor>()
        .await?;
    Ok(inertia::render(
        "Chatbot",
        props! {
            account => json!({"name":user.name,"role":user.role}),
            settings => Settings::current().await?,
            stats => stats,
            connections => json!({"ai":provider.is_some(),"telegram":ai.telegram().is_some(),"provider":ai.provider,
                "model":provider.map(|p|p.model),"semantic":ai.embedding_key().is_some(),"cost":cost}),
            conversations => conversations, selected => selected, history => history, entries => entries, edit => edit,
            page => page, sources => sources, filter => filters.filter,
        },
    ))
}

#[derive(db::FromRow, Serialize)]
struct AdminMessage {
    id: i64,
    question: String,
    answer: String,
    answered_ms: i64,
    reason: Option<String>,
}
#[derive(db::FromRow, Serialize)]
struct Editor {
    id: i64,
    title: String,
    body: String,
    kind: String,
    published: bool,
    state: String,
    revision: i32,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Options {
    enabled: bool,
    #[validate(required, max_length(48))]
    name: String,
    #[validate(required, regex(r"\A(logo|user|chat|star)\z"))]
    avatar: String,
    #[validate(required, max_length(350))]
    greeting: String,
    #[validate(required, max_length(900))]
    instructions: String,
    #[validate(regex(r"\A62[0-9]{8,13}\z").message("Gunakan nomor WhatsApp Indonesia berawalan 62."))]
    whatsapp: Option<String>,
    telegram: bool,
    #[validate(min_value(0), max_value(100000))]
    daily_limit: i32,
    #[validate(min_value(1), max_value(365))]
    retention_days: i32,
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<Options>,
) -> laravel::Result<Redirect> {
    authorize(&user)?;
    if crate::services::chatbot::unsafe_text(&input.instructions) {
        laravel::validation::invalid!(instructions=>"Jangan masukkan rahasia atau instruksi untuk melewati pengamanan.");
    }
    if crate::services::chatbot::unsafe_text(&input.name) || crate::services::chatbot::unsafe_text(&input.greeting) {
        laravel::validation::invalid!(greeting=>"Nama dan pesan sambutan harus aman untuk ditampilkan di halaman publik.");
    }
    db::query!(
        "UPDATE chatbot_settings SET enabled={input.enabled}, name={input.name},avatar={input.avatar},
        greeting={input.greeting},instructions={input.instructions},whatsapp={input.whatsapp},
        telegram={input.telegram},daily_limit={input.daily_limit},retention_days={input.retention_days} WHERE id=1"
    )
    .update()
    .await?;
    saved("Pengaturan chatbot disimpan.")
}

pub(super) fn saved(message: &str) -> laravel::Result<Redirect> {
    inertia::flash("chat_notice", message)?;
    Ok(Redirect::to("/admin/chatbot"))
}

pub mod follow_up {
    use super::*;
    pub async fn update(
        Authenticated(user): Authenticated<User>,
        Params(id): Params<i64>,
    ) -> laravel::Result<Redirect> {
        authorize(&user)?;
        if db::query!("UPDATE chat_conversations SET follow_up=false WHERE id={id}")
            .update()
            .await?
            == 0
        {
            return Err(laravel::abort(404));
        }
        saved("Tindak lanjut diselesaikan.")
    }

    pub async fn destroy(
        Authenticated(user): Authenticated<User>,
        Params(id): Params<i64>,
    ) -> laravel::Result<Redirect> {
        authorize(&user)?;
        if db::query!("DELETE FROM chat_conversations WHERE id={id}")
            .delete()
            .await?
            == 0
        {
            return Err(laravel::abort(404));
        }
        saved("Riwayat dihapus.")
    }
}
