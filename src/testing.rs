use laravel::Application;
use laravel::foundation::ApplicationBuilder;

/// Create a fresh application for tests, reading `.env.testing` or `.env` with the overrides below.
pub fn create() -> Application {
    configure().create()
}

pub fn configure() -> ApplicationBuilder {
    crate::configure()
        .for_testing(env!("CARGO_MANIFEST_DIR"))
        .with_envs([
            ("APP_ENV", "testing"),
            ("APP_DEBUG", "true"),
            ("BCRYPT_ROUNDS", "4"),
            ("BROADCAST_CONNECTION", "discard"),
            ("CACHE_STORE", "memory"),
            ("FEATURE_STORE", "memory"),
            ("INERTIA_SSR", "false"),
            ("MAIL_MAILER", "log"),
            ("OPENAI_API_KEY", ""),
            ("AI_PROVIDER", "openai"),
            ("AI_EMBEDDING_PROVIDER", "auto"),
            ("ANTHROPIC_API_KEY", ""),
            ("GEMINI_API_KEY", ""),
            ("GROQ_API_KEY", ""),
            ("DEEPSEEK_API_KEY", ""),
            ("MISTRAL_API_KEY", ""),
            ("OPENROUTER_API_KEY", ""),
            ("AI_API_KEY", ""),
            ("AI_BASE_URL", ""),
            ("AI_CHAT_MODEL", ""),
            ("CHAT_TELEGRAM_BOT_TOKEN", ""),
            ("CHAT_TELEGRAM_CHAT_ID", ""),
            ("MIDTRANS_SERVER_KEY", ""),
            ("MIDTRANS_SIGNATURE_SECRET_KEY", ""),
            ("WHATSAPP_WEBHOOK_URL", ""),
            ("WHATSAPP_WEBHOOK_TOKEN", ""),
            ("OTEL_SDK_DISABLED", "true"),
            ("QUEUE_CONNECTION", "sync"),
            ("SEARCH_ENGINE", "database"),
            ("SESSION_DRIVER", "memory"),
            ("SMS_SENDER", "log"),
            ("WORKFLOW_STORE", "memory"),
        ])
        .refresh_database()
}
