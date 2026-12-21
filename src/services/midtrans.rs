use std::fmt::Write;

use laravel::http::client;
use laravel::time::{Timestamp, ToSpan};
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha512};
use subtle::ConstantTimeEq;

use crate::models::RentalQrisOrder;

pub(crate) const SANDBOX: &str = "https://api.sandbox.midtrans.com";

#[derive(Debug)]
pub(crate) enum GatewayError {
    Unauthorized,
    Rejected,
    Unavailable,
}

#[derive(Deserialize)]
pub(crate) struct Transaction {
    pub status_code: String,
    #[serde(default)]
    pub order_id: String,
    #[serde(default)]
    pub transaction_id: String,
    #[serde(default)]
    pub transaction_status: String,
    #[serde(default)]
    pub payment_type: String,
    #[serde(default)]
    pub gross_amount: String,
    pub currency: Option<String>,
    pub fraud_status: Option<String>,
    pub settlement_time: Option<String>,
    #[serde(default)]
    actions: Vec<Action>,
}

#[derive(Deserialize)]
struct Action {
    name: String,
    url: String,
}

impl Transaction {
    pub(crate) fn rupiah(&self) -> Option<i64> {
        let (whole, fraction) = self.gross_amount.split_once('.').unwrap_or((&self.gross_amount, "0"));
        let idr = self.currency.as_deref().is_none_or(|currency| currency == "IDR");
        if !idr || fraction.is_empty() || !fraction.bytes().all(|digit| digit == b'0') {
            return None;
        }
        whole.parse().ok()
    }

    pub(crate) fn qr_url(&self) -> Option<String> {
        self.actions
            .iter()
            .find_map(|action| {
                let path = action.url.strip_prefix(SANDBOX)?;
                let token = path
                    .strip_prefix("/v2/qris/")
                    .or_else(|| path.strip_prefix("/v4/qris/"))?
                    .strip_suffix("/qr-code")?;
                (matches!(action.name.as_str(), "generate-qr-code" | "generate-qr-code-v2")
                    && !token.is_empty()
                    && token.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-'))
                .then(|| action.url.clone())
            })
            .or_else(|| {
                let id = laravel::str::Uuid::parse_str(&self.transaction_id).ok()?;
                Some(format!("{SANDBOX}/v2/qris/{id}/qr-code"))
            })
    }

    pub(crate) fn paid_at(&self) -> Option<i64> {
        let time = self.settlement_time.as_deref()?;
        format!("{}+07:00", time.replace(' ', "T"))
            .parse::<Timestamp>()
            .ok()
            .map(|time| time.as_millisecond())
    }
}

pub(crate) async fn charge(key: &str, order: &RentalQrisOrder) -> Result<Transaction, GatewayError> {
    let order_time = Timestamp::from_millisecond(order.created_at_ms)
        .and_then(|time| time.in_tz("Asia/Jakarta"))
        .map_err(|_| GatewayError::Rejected)?;
    let response = client::post(format!("{SANDBOX}/v2/charge"))
        .basic_auth(key, "")
        .accept_json()
        .timeout(10.seconds())
        .json(json!({
            "payment_type": "qris",
            "transaction_details": { "order_id": order.order_id, "gross_amount": order.amount },
            "qris": { "acquirer": "gopay" },
            "custom_expiry": {
                "order_time": order_time.strftime("%Y-%m-%d %H:%M:%S %z").to_string(),
                "expiry_duration": (order.expires_at - order.created_at_ms) / 1_000,
                "unit": "second"
            },
        }))
        .await
        .map_err(|_| GatewayError::Unavailable)?;
    let remote = parse(&response)?;
    match remote.status_code.as_str() {
        "200" | "201" => Ok(remote),
        "406" => status(key, &order.order_id).await?.ok_or(GatewayError::Unavailable),
        _ => Err(GatewayError::Rejected),
    }
}

pub(crate) async fn status(key: &str, order_id: &str) -> Result<Option<Transaction>, GatewayError> {
    let response = client::get(format!("{SANDBOX}/v2/{order_id}/status"))
        .basic_auth(key, "")
        .accept_json()
        .timeout(10.seconds())
        .await
        .map_err(|_| GatewayError::Unavailable)?;
    if response.status() == 404 {
        return Ok(None);
    }
    let remote = parse(&response)?;
    match remote.status_code.as_str() {
        "404" => Ok(None),
        _ if !remote.transaction_status.is_empty() => Ok(Some(remote)),
        _ => Err(GatewayError::Unavailable),
    }
}

fn parse(response: &client::Response) -> Result<Transaction, GatewayError> {
    if response.status() == 401 || response.status() == 403 {
        return Err(GatewayError::Unauthorized);
    }
    let remote: Transaction = response.json().map_err(|_| GatewayError::Unavailable)?;
    if matches!(remote.status_code.as_str(), "401" | "403") {
        return Err(GatewayError::Unauthorized);
    }
    Ok(remote)
}

pub(crate) fn signed(secret: &str, order_id: &str, status_code: &str, amount: &str, signature: &str) -> bool {
    let mut digest = Sha512::new();
    for value in [order_id, status_code, amount, secret] {
        digest.update(value.as_bytes());
    }
    let mut expected = String::with_capacity(128);
    for byte in digest.finalize() {
        let _ = write!(expected, "{byte:02x}");
    }
    bool::from(expected.as_bytes().ct_eq(signature.as_bytes()))
}
