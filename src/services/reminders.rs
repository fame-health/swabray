use crate::config::services::WhatsApp;
use laravel::db;
use laravel::http::client;
use laravel::time::ToSpan;

#[derive(db::FromRow)]
struct Message {
    key: String,
    phone: String,
    body: String,
}

pub async fn send() -> laravel::Result<()> {
    let now = laravel::now().timestamp().as_millisecond();
    db::query!("WITH ready AS (
        UPDATE rental_waitlist w SET notified_at={now} FROM rental_products p
        WHERE w.product_id=p.id AND w.notified_at IS NULL AND w.starts_at>{now}
            AND p.active AND NOT p.maintenance AND p.stock>=w.quantity+rental_reserved_peak(p.id,w.starts_at,w.ends_at,{now})
        RETURNING w.id,w.user_id,p.name,w.starts_at
    )
    INSERT INTO rental_notices(key,user_id,body,created_ms)
        SELECT 'wait-'||id||'-'||{now}::bigint::text,user_id,name||' tersedia untuk '||
            to_char(to_timestamp(starts_at/1000.0) AT TIME ZONE 'Asia/Jakarta','DD Mon HH24:MI')||' WIB. Silakan booking sebelum penuh.',{now}
        FROM ready ON CONFLICT DO NOTHING").insert().await?;
    db::query!("INSERT INTO rental_notices(key,user_id,body,created_ms)
        SELECT event||'-'||b.id||'-'||deadline,b.user_id,'SB-'||b.id||' · '||p.name||' · '||event||' '||
          to_char(to_timestamp(deadline/1000.0) AT TIME ZONE 'Asia/Jakarta','DD Mon HH24:MI')||' WIB.',{now}
        FROM rental_bookings b JOIN rental_products p ON p.id=b.product_id CROSS JOIN LATERAL (
            VALUES ('Batas pembayaran',b.payment_due_at,b.status='pending' AND b.payment_due_at<={now}::bigint+3600000),
                   ('Booking terkonfirmasi untuk',b.starts_at,b.status='confirmed'),
                   ('Jadwal pengambilan',b.starts_at,b.status='confirmed' AND b.starts_at<={now}::bigint+3600000),
                   ('Batas pengembalian',b.ends_at,b.status IN ('checked_in','in_use') AND b.ends_at<={now}::bigint+3600000)
        ) events(event,deadline,enabled)
        WHERE b.user_id IS NOT NULL AND enabled AND deadline>{now}
        ON CONFLICT DO NOTHING").insert().await?;
    let configuration = laravel::config();
    let config = configuration.section::<WhatsApp>();
    let (Some(url), Some(token)) = (
        config.url.as_deref().filter(|s| s.starts_with("https://")),
        config.token.as_deref().filter(|s| !s.is_empty()),
    ) else {
        return Ok(());
    };
    let messages = db::query!(
        "WITH batch AS (
        SELECT n.key,u.whatsapp AS phone FROM rental_notices n JOIN users u ON u.id=n.user_id
        WHERE n.sent_ms IS NULL AND n.retry_ms<={now} AND n.created_ms>{now}::bigint-900000
            AND n.attempts<4 AND u.whatsapp IS NOT NULL
        ORDER BY n.created_ms,n.key LIMIT 10 FOR UPDATE OF n SKIP LOCKED
    ) UPDATE rental_notices n SET retry_ms={now}::bigint+120000,attempts=n.attempts+1 FROM batch b
        WHERE n.key=b.key RETURNING n.key,b.phone,n.body"
    )
    .select_as::<Message>()
    .await?;
    for msg in messages {
        let response = client::post(url)
            .token(token)
            .header("idempotency-key", msg.key.as_str())
            .timeout(5.seconds())
            .json(serde_json::json!({"to":msg.phone,"message":msg.body,"id":msg.key}))
            .await;
        if response.is_ok_and(|r| r.status().is_success()) {
            db::query!("UPDATE rental_notices SET sent_ms={now} WHERE key={msg.key}")
                .update()
                .await?;
        }
    }
    Ok(())
}
