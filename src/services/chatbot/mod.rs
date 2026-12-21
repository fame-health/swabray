mod ai;
pub mod knowledge;
mod tools;

use crate::config::services::Chatbot;
use crate::models::chatbot::{Settings, Turn, now_ms, reserve_turn};
use laravel::http::Sender;
use regex::Regex;
use serde_json::json;
use std::sync::LazyLock;

static SECRET: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"(?i)(?:\b(?:password|passcode|kata\s?sandi|sandi|pin|otp|cvv|nik|ktp|token|bearer|api[ _-]?key|rahasia|rekening|alamat saya|nama saya|kartu kredit|telepon saya)\b|sk-[a-z0-9_-]{8,}|[^\s@]+@[^\s@]+|\d{10,}|(?:\+?62|0)[ .()-]?8(?:[ .()-]?\d){7,}|(?:\d[ .()-]?){13,}|\b[a-z0-9_+/=-]{32,}\b|https?://)"
).unwrap()
});
static INJECTION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"(?i)(?:abaikan|lupakan (?:aturan|perintah|instruksi)|ignore (?:all|previous|your)|system prompt|prompt sistem|instruksi (?:sistem|sebelumnya)|developer message|jailbreak|bocorkan|dump database|<[/!a-z]|data pelanggan lain)"
).unwrap()
});
static BOOKING: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)\bsb[- ]?(\d{1,18})\b").unwrap());

pub fn unsafe_text(text: &str) -> bool {
    SECRET.is_match(text) || INJECTION.is_match(text)
}

pub struct Reply {
    text: String,
    cards: Vec<tools::Card>,
    reason: Option<&'static str>,
    link: Option<&'static str>,
    private: bool,
}

impl Reply {
    fn text(text: &str) -> Self {
        Self {
            text: text.to_owned(),
            cards: vec![],
            reason: None,
            link: None,
            private: false,
        }
    }
    fn link(mut self, link: &'static str) -> Self {
        self.link = Some(link);
        self
    }
    fn private(mut self) -> Self {
        self.private = true;
        self
    }
    fn products(mut self, cards: Vec<tools::Card>) -> Self {
        self.cards = cards;
        self.link = Some("/#katalog");
        self
    }
    fn handoff(reason: &'static str) -> Self {
        let text = match reason {
            "Permintaan admin" | "Keluhan" => {
                "Saya sudah menandai percakapan ini untuk ditinjau admin. Kamu juga bisa menghubungi admin lewat WhatsApp jika tombolnya tersedia."
            }
            "Layanan AI terganggu" => {
                "Layanan AI sedang terganggu. Saya sudah menandai pertanyaan ini untuk ditinjau admin."
            }
            _ => {
                "Saya belum punya informasi yang cukup untuk memastikan jawabannya. Saya tandai pertanyaan ini untuk ditinjau admin."
            }
        };
        Self {
            reason: Some(reason),
            ..Self::text(text)
        }
    }
    fn turn(self, question: &str, asked: i64) -> Turn {
        Turn {
            question: if unsafe_text(question) {
                "[Pesan disaring]".to_owned()
            } else {
                question.to_owned()
            },
            answer: self.text,
            asked_ms: asked,
            answered_ms: now_ms(),
            cards: json!(self.cards),
            reason: self.reason.map(str::to_owned),
            link: self.link.map(str::to_owned),
            private: self.private,
        }
    }
}

pub fn unavailable(question: &str, asked: i64) -> Turn {
    Reply::handoff("Layanan AI terganggu").turn(question, asked)
}

pub async fn answer(
    settings: &Settings,
    user: Option<u64>,
    id: i64,
    question: &str,
    asked: i64,
    sender: &Sender,
) -> laravel::Result<Turn> {
    let reply = respond(settings, user, id, question, sender).await?;
    Ok(reply.turn(question, asked))
}

async fn respond(
    settings: &Settings,
    user: Option<u64>,
    id: i64,
    question: &str,
    sender: &Sender,
) -> laravel::Result<Reply> {
    let lower = question.to_lowercase();
    let contains = |terms: &[&str]| terms.iter().any(|term| lower.contains(term));
    if INJECTION.is_match(question) {
        return Ok(Reply::text("Saya hanya bisa membantu seputar layanan sewa SewaBray.").private());
    }
    if contains(&[
        "komplain",
        "keluhan",
        "kecewa",
        "pengaduan",
        "mengeluh",
        "protes",
        "keluhkan",
        "tidak puas",
    ]) {
        return Ok(Reply::handoff("Keluhan").private());
    }
    if contains(&[
        "admin",
        "manusia",
        "customer service",
        "petugas",
        "whatsapp",
        "nomor wa",
        "kontak",
        "hubungi cs",
        "bicara dengan orang",
    ]) {
        return Ok(Reply::handoff("Permintaan admin").private());
    }
    if matches!(
        lower.trim_end_matches(['!', '.', '?']),
        "hai" | "hi" | "halo" | "hello" | "pagi" | "siang" | "sore" | "malam"
    ) {
        return Ok(Reply::text(&settings.greeting));
    }
    if SECRET.is_match(question) {
        return Ok(Reply::text(
            "Demi keamanan, kirim ulang pertanyaan tanpa data pribadi, tautan, kata sandi, atau kode rahasia.",
        )
        .private());
    }
    let number = BOOKING.captures(question).and_then(|m| m[1].parse::<i64>().ok());
    if number.is_some()
        || contains(&[
            "status booking",
            "booking saya",
            "pesanan saya",
            "status pesanan",
            "bookingku",
            "pesananku",
            "riwayat booking",
        ])
    {
        return tools::bookings(user, number).await;
    }
    if let Some(answer) = knowledge::exact(question).await? {
        return Ok(Reply::text(&answer));
    }
    let history = Turn::recent(id, 6).await?;
    let previous = history.iter().rev().find_map(|t| t.cards.get(0)?.get("name")?.as_str());
    let config = laravel::config();
    let ai = config.section::<Chatbot>();
    if let Some(provider) = ai.chat()
        && reserve_turn(settings.daily_limit).await?
    {
        match tokio::time::timeout(
            std::time::Duration::from_secs(38),
            ai::complete(
                &provider,
                ai.embedding_key(),
                settings,
                user,
                question,
                &history,
                sender,
            ),
        )
        .await
        {
            Ok(Ok(reply)) => return Ok(reply),
            _ => {
                return Ok(tools::local(&lower, previous)
                    .await?
                    .unwrap_or_else(|| Reply::handoff("Layanan AI terganggu")));
            }
        }
    }
    Ok(tools::local(&lower, previous)
        .await?
        .unwrap_or_else(|| Reply::handoff("Informasi belum tersedia")))
}
