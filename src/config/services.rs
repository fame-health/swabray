use laravel::config::Section;

#[derive(Clone, Section)]
pub struct Chatbot {
    #[env("AI_PROVIDER", default = "openai")]
    pub provider: String,
    #[env("AI_EMBEDDING_PROVIDER", default = "auto")]
    embedding_provider: String,
    #[env("OPENAI_API_KEY")]
    openai_key: Option<String>,
    #[env("OPENAI_CHAT_MODEL", default = "gpt-4.1-mini")]
    openai_model: String,
    #[env("ANTHROPIC_API_KEY")]
    anthropic_key: Option<String>,
    #[env("ANTHROPIC_CHAT_MODEL", default = "claude-haiku-5-5")]
    anthropic_model: String,
    #[env("GEMINI_API_KEY")]
    gemini_key: Option<String>,
    #[env("GEMINI_CHAT_MODEL", default = "gemini-helium")]
    gemini_model: String,
    #[env("GROQ_API_KEY")]
    groq_key: Option<String>,
    #[env("GROQ_CHAT_MODEL", default = "openai/gpt-oss-20b")]
    groq_model: String,
    #[env("DEEPSEEK_API_KEY")]
    deepseek_key: Option<String>,
    #[env("DEEPSEEK_CHAT_MODEL", default = "deepseek-flash")]
    deepseek_model: String,
    #[env("MISTRAL_API_KEY")]
    mistral_key: Option<String>,
    #[env("MISTRAL_CHAT_MODEL", default = "mistral-small-latest")]
    mistral_model: String,
    #[env("OPENROUTER_API_KEY")]
    openrouter_key: Option<String>,
    #[env("OPENROUTER_CHAT_MODEL")]
    openrouter_model: Option<String>,
    #[env("OLLAMA_CHAT_MODEL", default = "qwen3")]
    ollama_model: String,
    #[env("AI_BASE_URL")]
    custom_url: Option<String>,
    #[env("AI_API_KEY")]
    custom_key: Option<String>,
    #[env("AI_CHAT_MODEL")]
    custom_model: Option<String>,
    #[env("CHAT_INPUT_CENTS_PER_MILLION")]
    input_price: Option<i64>,
    #[env("CHAT_OUTPUT_CENTS_PER_MILLION")]
    output_price: Option<i64>,
    #[env("CHAT_EMBEDDING_CENTS_PER_MILLION", default = 2)]
    pub embedding_price: i64,
    #[env("CHAT_TELEGRAM_BOT_TOKEN")]
    pub telegram_token: Option<String>,
    #[env("CHAT_TELEGRAM_CHAT_ID")]
    pub telegram_chat: Option<String>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Api {
    OpenAi,
    Anthropic,
    Gemini,
    DeepSeek,
    Ollama,
    Compatible,
}

pub struct Provider<'a> {
    pub api: Api,
    pub url: String,
    pub model: &'a str,
    pub key: Option<&'a str>,
}

impl Chatbot {
    pub fn chat(&self) -> Option<Provider<'_>> {
        let (api, base, model, key) = match self.provider.trim().to_ascii_lowercase().as_str() {
            "openai" => (
                Api::OpenAi,
                "https://api.openai.com/v1",
                self.openai_model.as_str(),
                self.openai_key.as_deref(),
            ),
            "claude" | "anthropic" => (
                Api::Anthropic,
                "https://api.anthropic.com/v1",
                self.anthropic_model.as_str(),
                self.anthropic_key.as_deref(),
            ),
            "gemini" | "google" => (
                Api::Gemini,
                "https://generativelanguage.googleapis.com/v1beta/openai",
                self.gemini_model.as_str(),
                self.gemini_key.as_deref(),
            ),
            "deepseek" => (
                Api::DeepSeek,
                "https://api.deepseek.com",
                self.deepseek_model.as_str(),
                self.deepseek_key.as_deref(),
            ),
            "groq" => (
                Api::Compatible,
                "https://api.groq.com/openai/v1",
                self.groq_model.as_str(),
                self.groq_key.as_deref(),
            ),
            "mistral" => (
                Api::Compatible,
                "https://api.mistral.ai/v1",
                self.mistral_model.as_str(),
                self.mistral_key.as_deref(),
            ),
            "openrouter" => (
                Api::Compatible,
                "https://openrouter.ai/api/v1",
                self.openrouter_model.as_deref()?,
                self.openrouter_key.as_deref(),
            ),
            "ollama" => (
                Api::Ollama,
                "http://127.0.0.1:11434/v1",
                self.ollama_model.as_str(),
                None,
            ),
            "compatible" => {
                let base = self.custom_url.as_deref()?.trim().trim_end_matches('/');
                static HTTPS: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
                    regex::Regex::new(r"\Ahttps://[a-zA-Z0-9.-]+(?::\d{1,5})?(?:/[a-zA-Z0-9._~-]+)*\z").unwrap()
                });
                if !HTTPS.is_match(base) {
                    return None;
                }
                (
                    Api::Compatible,
                    base,
                    self.custom_model.as_deref()?,
                    self.custom_key.as_deref(),
                )
            }
            _ => return None,
        };
        let model = model.trim();
        let key = key.map(str::trim).filter(|value| !value.is_empty());
        if model.is_empty() || (api != Api::Ollama && key.is_none()) {
            return None;
        }
        let endpoint = if api == Api::Anthropic {
            "messages"
        } else {
            "chat/completions"
        };
        Some(Provider {
            api,
            url: format!("{base}/{endpoint}"),
            model,
            key,
        })
    }

    pub fn embedding_key(&self) -> Option<&str> {
        match self.embedding_provider.trim().to_ascii_lowercase().as_str() {
            "openai" => (),
            "auto" if self.provider.trim().eq_ignore_ascii_case("openai") => (),
            _ => return None,
        }
        self.openai_key.as_deref().map(str::trim).filter(|key| !key.is_empty())
    }

    pub fn estimated_cost(&self, input: i64, output: i64, embedding: i64) -> Option<i64> {
        let default_model = self.provider.trim().eq_ignore_ascii_case("openai") && self.openai_model == "gpt-4.1-mini";
        let rate_in = self.input_price.or(default_model.then_some(40))?;
        let rate_out = self.output_price.or(default_model.then_some(160))?;
        input
            .checked_mul(rate_in)?
            .checked_add(output.checked_mul(rate_out)?)?
            .checked_add(embedding.checked_mul(self.embedding_price)?)
    }

    pub fn telegram(&self) -> Option<(&str, &str)> {
        Some((
            self.telegram_token.as_deref().filter(|s| !s.is_empty())?,
            self.telegram_chat.as_deref().filter(|s| !s.is_empty())?,
        ))
    }
}

#[derive(Debug, Clone, Section)]
pub struct Sentry {
    #[env("SENTRY_DSN")]
    pub dsn: Option<String>,
}

#[derive(Clone, Section)]
pub struct Midtrans {
    #[env("MIDTRANS_SERVER_KEY")]
    pub server_key: Option<String>,
    #[env("MIDTRANS_SIGNATURE_SECRET_KEY")]
    pub signature_secret_key: Option<String>,
}

#[derive(Clone, Section)]
pub struct WhatsApp {
    #[env("WHATSAPP_WEBHOOK_URL")]
    pub url: Option<String>,
    #[env("WHATSAPP_WEBHOOK_TOKEN")]
    pub token: Option<String>,
}

impl Midtrans {
    pub fn sandbox_key(&self) -> Option<&str> {
        self.server_key
            .as_deref()
            .map(str::trim)
            .filter(|key| key.starts_with("SB-Mid-server-"))
    }
}
