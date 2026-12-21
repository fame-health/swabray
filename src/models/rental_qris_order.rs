use laravel::model::model;

#[model]
pub struct RentalQrisOrder {
    pub id: u64,
    pub booking_id: u64,
    pub order_id: String,
    pub transaction_id: Option<String>,
    pub amount: i64,
    #[default]
    pub status: String,
    pub qr_url: Option<String>,
    pub created_at_ms: i64,
    pub expires_at: i64,
    pub settled_at: Option<i64>,
    pub review_reason: Option<String>,
}

impl RentalQrisOrder {
    pub async fn blocks_other_payment(booking_id: u64) -> laravel::Result<bool> {
        Self::query()
            .filter(Self::booking_id.eq(booking_id))
            .first()
            .await
            .map(|order| order.is_some_and(|order| !matches!(order.status.as_str(), "expired" | "failed")))
    }
}
