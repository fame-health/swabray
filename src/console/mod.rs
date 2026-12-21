mod inspire;

use laravel::schedule::{self, Schedule};

#[schedule::tasks]
fn schedule(schedule: &mut Schedule) {
    schedule.command("inspire").hourly();
    schedule
        .call(crate::jobs::maintain_chat)
        .name("chat-maintenance")
        .every_five_minutes()
        .without_overlapping();
    schedule
        .call(crate::services::reminders::send)
        .name("rental-reminders")
        .every_minute()
        .without_overlapping();
}

mod rental_roles;
