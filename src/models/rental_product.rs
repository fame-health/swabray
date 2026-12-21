use laravel::db;
use laravel::model::{BelongsTo, model};

use serde::Serialize;

use super::{RentalBranch, RentalCategory};

#[model]
pub struct RentalProduct {
    pub id: u64,
    pub slug: String,
    pub branch_id: u64,
    pub vendor_id: Option<u64>,
    pub category_id: u64,
    pub name: String,
    pub description: String,
    pub location: String,
    pub unit: String,
    pub price: i64,
    pub stock: i32,
    #[default]
    pub maintenance: bool,
    #[default]
    pub active: bool,
    pub image_key: Option<String>,
    #[belongs_to]
    pub branch: BelongsTo<RentalBranch>,
    #[belongs_to]
    pub category: BelongsTo<RentalCategory>,
}

impl RentalProduct {
    pub fn period_millis(&self) -> i64 {
        if self.unit == "jam" { 3_600_000 } else { 86_400_000 }
    }
}

#[derive(db::FromRow, Serialize)]
pub struct InventoryRow {
    id: u64,
    slug: String,
    name: String,
    description: String,
    pub branch_id: u64,
    branch: String,
    vendor: Option<String>,
    category: String,
    city: String,
    location: String,
    unit: String,
    price: i64,
    stock: i32,
    active: bool,
    maintenance: bool,
    image_key: Option<String>,
    rating: Option<String>,
    available_units: i64,
    rented_units: i64,
}

impl RentalProduct {
    pub async fn inventory(at: Option<i64>, include_inactive: bool) -> laravel::Result<Vec<InventoryRow>> {
        let now = laravel::now().timestamp().as_millisecond();
        let start = at.unwrap_or(now);
        let dated = at.is_some();
        db::query!(
            "
            SELECT p.id, p.slug, p.name, p.description, p.branch_id, b.name AS branch,
                   c.name AS category, b.city, p.location, p.unit,
                   CASE WHEN {dated} THEN rental_rate(p.id,{start}) ELSE p.price END AS price, p.stock,v.name AS vendor,
                   p.active, p.maintenance, p.image_key, ratings.rating,
                   CASE WHEN NOT p.active OR p.maintenance THEN 0::bigint
                        ELSE greatest(p.stock - rental_reserved_peak(
                            p.id, {start},
                            {start} + CASE WHEN NOT {dated} THEN 1::bigint
                                           WHEN p.unit = 'jam' THEN 3600000::bigint
                                           ELSE 86400000::bigint END,
                            {now}
                        ), 0) END AS available_units,
                   (SELECT coalesce(sum(line.quantity), 0)
                    FROM rental_bookings rb JOIN rental_lines line ON line.booking_id=rb.id
                    WHERE line.product_id = p.id AND rb.status IN ('checked_in', 'in_use')
                          AND rb.starts_at <= {start} AND rb.ends_at > {start}) AS rented_units
            FROM rental_products p
            JOIN rental_branches b ON b.id = p.branch_id
            JOIN rental_categories c ON c.id = p.category_id
            LEFT JOIN rental_vendors v ON v.user_id=p.vendor_id
            LEFT JOIN (
                SELECT rb.product_id, round(avg(review.rating), 1)::text AS rating
                FROM rental_reviews review JOIN rental_bookings rb ON rb.id = review.booking_id
                GROUP BY rb.product_id
            ) ratings ON ratings.product_id = p.id
            WHERE {include_inactive} OR p.active
            ORDER BY p.id
            "
        )
        .select_as::<InventoryRow>()
        .await
    }
}
