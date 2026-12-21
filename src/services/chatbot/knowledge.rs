use laravel::{cache, db, http::client, prelude::*};
use serde::Deserialize;
use serde_json::json;

use crate::models::chatbot::usage;

#[derive(Deserialize)]
struct Embeddings {
    data: Vec<Vector>,
    usage: Tokens,
}

#[derive(Deserialize)]
struct Vector {
    index: usize,
    embedding: Vec<f32>,
}

#[derive(Deserialize)]
struct Tokens {
    total_tokens: i64,
}

pub async fn embed(key: &str, input: &[String]) -> laravel::Result<Vec<String>> {
    let response = client::post("https://api.openai.com/v1/embeddings")
        .token(key)
        .timeout(10.seconds())
        .json(json!({
            "input":input,"model":"text-embedding-3-small","dimensions":512,"encoding_format":"float"
        }))
        .ensure_successful()
        .await?;
    let mut result: Embeddings = response.json()?;
    usage(0, 0, result.usage.total_tokens).await?;
    result.data.sort_by_key(|v| v.index);
    if result.data.len() != input.len()
        || result
            .data
            .iter()
            .enumerate()
            .any(|(i, v)| v.index != i || v.embedding.len() != 512)
    {
        return Err(laravel::abort(502));
    }
    Ok(result
        .data
        .into_iter()
        .map(|v| json!(v.embedding).to_string())
        .collect())
}

#[derive(db::FromRow)]
struct Faq {
    id: i64,
    revision: i32,
}

pub async fn exact(question: &str) -> laravel::Result<Option<String>> {
    let Some(faq) = db::query!(
        "SELECT id,revision FROM chat_knowledge
        WHERE published AND kind='faq' AND lower(title)=lower({question}) ORDER BY id DESC LIMIT 1"
    )
    .select_one_as::<Faq>()
    .await?
    else {
        return Ok(None);
    };
    cache::remember(
        &format!("chat-faq:{}:{}", faq.id, faq.revision),
        10.minutes(),
        async || {
            db::query!("SELECT body FROM chat_knowledge WHERE id={faq.id} AND revision={faq.revision} AND published")
                .scalar::<String>()
                .await
        },
    )
    .await
}

pub async fn retrieve(key: Option<&str>, question: &str) -> laravel::Result<Vec<String>> {
    if let Some(key) = key
        && db::query!("SELECT EXISTS (SELECT 1 FROM chat_knowledge WHERE published AND state='ready')")
            .scalar::<bool>()
            .await?
            == Some(true)
        && let Ok(mut vectors) = embed(key, &[question.to_owned()]).await
        && let Some(vector) = vectors.pop()
    {
        let hits = semantic(&vector).await?;
        if !hits.is_empty() {
            return Ok(hits);
        }
    }
    let terms = question
        .split(|ch: char| !ch.is_alphanumeric())
        .map(str::to_lowercase)
        .filter(|term| {
            term.len() > 2
                && !matches!(
                    term.as_str(),
                    "saya"
                        | "ada"
                        | "apa"
                        | "itu"
                        | "ini"
                        | "yang"
                        | "bagaimana"
                        | "berapa"
                        | "bisa"
                        | "dan"
                        | "untuk"
                        | "kapan"
                        | "dari"
                )
        })
        .rev()
        .take(20)
        .collect::<Vec<_>>()
        .join(" OR ");
    if terms.is_empty() {
        return Ok(Vec::new());
    }
    db::query!(
        "WITH query AS (SELECT websearch_to_tsquery('simple',{terms}) AS terms)
        SELECT c.content FROM chat_chunks c JOIN chat_knowledge k ON k.id=c.source_id AND k.revision=c.revision
        CROSS JOIN query WHERE k.published AND k.state IN ('ready','local')
        AND to_tsvector('simple',c.content) @@ query.terms
        ORDER BY ts_rank(to_tsvector('simple',c.content),query.terms) DESC,c.source_id,c.position LIMIT 4"
    )
    .select_as::<String>()
    .await
}

async fn semantic(vector: &str) -> laravel::Result<Vec<String>> {
    // OpenAI vectors are normalized. A dot product avoids requiring a Postgres extension.
    db::query!(
        "WITH query AS (SELECT ARRAY(SELECT jsonb_array_elements_text({vector}::text::jsonb)::real) AS v)
        SELECT c.content FROM chat_chunks c JOIN chat_knowledge k ON k.id=c.source_id AND k.revision=c.revision
        CROSS JOIN query CROSS JOIN LATERAL (
            SELECT sum(a*b) AS score FROM unnest(c.embedding,query.v) AS pair(a,b)
        ) similarity
        WHERE k.published AND k.state='ready' AND score>=0.32
        ORDER BY score DESC, c.source_id,c.position LIMIT 4"
    )
    .select_as::<String>()
    .await
}
