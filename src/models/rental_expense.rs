use laravel::model::model;
use laravel::time::{Timestamp, civil::Date};

#[model]
pub struct RentalExpense {
    pub id: u64,
    pub request_id: String,
    pub branch_id: Option<u64>,
    pub recorded_by: u64,
    pub spent_on: Date,
    pub category: String,
    pub description: String,
    pub amount: i64,
    pub created_at: Timestamp,
    pub voided_at: Option<Timestamp>,
    pub voided_by: Option<u64>,
    pub void_reason: Option<String>,
}
