use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(tx, "
        CREATE TABLE chatbot_settings (
            id integer PRIMARY KEY CHECK (id = 1),
            enabled boolean NOT NULL DEFAULT true,
            name text NOT NULL DEFAULT 'Asisten SewaBray',
            avatar text NOT NULL DEFAULT 'logo',
            greeting text NOT NULL DEFAULT 'Halo! Mau sewa apa hari ini? Saya bisa bantu cek harga, jadwal, dan booking kamu.',
            instructions text NOT NULL DEFAULT 'Sapa pelanggan dengan ramah dan gunakan bahasa Indonesia sehari-hari.',
            whatsapp text, telegram boolean NOT NULL DEFAULT false,
            daily_limit integer NOT NULL DEFAULT 100,
            retention_days integer NOT NULL DEFAULT 30
        );
        INSERT INTO chatbot_settings (id) VALUES (1);
        CREATE TABLE chat_conversations (
            id bigserial PRIMARY KEY, owner_key text NOT NULL, started_ms bigint NOT NULL,
            updated_ms bigint NOT NULL, archived boolean NOT NULL DEFAULT false,
            follow_up boolean NOT NULL DEFAULT false, busy_until bigint NOT NULL DEFAULT 0
        );
        CREATE UNIQUE INDEX chat_current ON chat_conversations(owner_key) WHERE NOT archived;
        CREATE INDEX chat_recent ON chat_conversations(updated_ms DESC, id DESC);
        CREATE INDEX chat_started ON chat_conversations(started_ms);
        CREATE TABLE chat_messages (
            id bigserial PRIMARY KEY, conversation_id bigint NOT NULL REFERENCES chat_conversations ON DELETE CASCADE,
            question text NOT NULL, answer text NOT NULL, asked_ms bigint NOT NULL, answered_ms bigint NOT NULL,
            cards jsonb NOT NULL, link text, reason text, private boolean NOT NULL DEFAULT false
        );
        CREATE INDEX chat_turns ON chat_messages(conversation_id,id DESC);
        CREATE INDEX chat_failures ON chat_messages(id DESC) WHERE reason IS NOT NULL;
        CREATE TABLE chat_usage (
            day date PRIMARY KEY, turns integer NOT NULL DEFAULT 0, input_tokens bigint NOT NULL DEFAULT 0,
            output_tokens bigint NOT NULL DEFAULT 0, embedding_tokens bigint NOT NULL DEFAULT 0
        );
        CREATE TABLE chat_knowledge (
            id bigserial PRIMARY KEY, kind text NOT NULL CHECK(kind IN ('faq','note','pdf','docx','txt')),
            title text NOT NULL, body text NOT NULL, upload bytea,
            published boolean NOT NULL DEFAULT false, revision integer NOT NULL DEFAULT 1,
            state text NOT NULL DEFAULT 'pending', retry_ms bigint NOT NULL DEFAULT 0
        );
        CREATE TABLE chat_chunks (
            source_id bigint NOT NULL REFERENCES chat_knowledge ON DELETE CASCADE,
            revision integer NOT NULL, position integer NOT NULL, content text NOT NULL,
            embedding real[] NOT NULL, PRIMARY KEY(source_id,revision,position)
        );
    ").unprepared().await?;
    Ok(())
}
