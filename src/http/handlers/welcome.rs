use laravel::auth::Auth;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::time::{Timestamp, civil::Date};

use crate::config::services::Midtrans;
use crate::models::{BookingSettings, RentalBranch, RentalProduct, User};

#[laravel::query]
pub struct CatalogQuery {
    date: Option<String>,
    #[validate(max_length(40))]
    product: Option<String>,
}

pub async fn show(auth: Auth<User>, Query(input): Query<CatalogQuery>) -> laravel::Result<Page> {
    let account = auth.user().await?;
    let date = input.date.as_deref().and_then(|value| value.parse::<Date>().ok());
    let start = date
        .and_then(|date| format!("{date}T09:00:00+07:00").parse::<Timestamp>().ok())
        .map(|start| start.as_millisecond());
    let inventory = RentalProduct::inventory(start, false).await?;
    let branches = RentalBranch::query().order_by(RentalBranch::name.asc()).get().await?;
    let availability_date = date.map(|date| date.to_string());
    Ok(inertia::render(
        "Welcome",
        props! {
            account => account.as_ref().map(|user| &user.name),
            accountRole => account.as_ref().map(|user| &user.role),
            inventory => inventory,
            branches => branches,
            availabilityDate => availability_date,
            initialProduct => input.product,
            qrisEnabled => laravel::config().section::<Midtrans>().sandbox_key().is_some(),
            bookingSettings => BookingSettings::current().await?,
        },
    ))
}

pub(super) fn catalog_redirect(date: Option<&str>) -> Redirect {
    match date.and_then(|value| value.parse::<Date>().ok()) {
        Some(date) => Redirect::to(format!("/?date={date}")),
        None => Redirect::to("/"),
    }
}
