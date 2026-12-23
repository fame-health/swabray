use laravel::auth::{Authenticatable, RememberToken, policy};
use laravel::hash::PasswordHash;
use laravel::model::{Faker, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

#[model]
#[derive(Authenticatable)]
pub struct User {
    pub id: u64,
    pub name: String,
    pub email: String,
    #[default]
    pub role: String,
    pub staff_branch_id: Option<u64>,
    pub whatsapp: Option<String>,
    pub email_verified_at: Option<Timestamp>,
    #[serde(skip)]
    pub password: PasswordHash,
    #[serde(skip)]
    pub remember_token: Option<RememberToken>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

pub struct UserPolicy;

#[policy]
impl UserPolicy {
    pub fn create(actor: &User) -> bool {
        actor.manages_rentals()
    }
}

#[factory(User)]
pub struct UserFactory;

impl UserFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<User> {
        create!(User {
            name: fake.name(),
            email: fake.unique().email(),
            email_verified_at: laravel::now(),
            password: "password",
        })
    }

    pub fn unverified(self) -> Self {
        self.state(|user, _| user.email_verified_at(None::<Timestamp>))
    }
}

impl User {
    pub async fn check_branch(&self, product: u64) -> laravel::Result<()> {
        if let Some(branch) = self.staff_branch_id.filter(|_| self.role == "staff") {
            let matches = laravel::db::query!(
                "SELECT EXISTS(SELECT 1 FROM rental_products WHERE id={product} AND branch_id={branch})"
            )
            .scalar::<bool>()
            .await?;
            if matches != Some(true) {
                return Err(laravel::abort(404));
            }
        }
        Ok(())
    }

    pub fn manages_rentals(&self) -> bool {
        matches!(self.role.as_str(), "admin" | "super_admin")
    }

    pub fn handles_rentals(&self) -> bool {
        self.manages_rentals() || self.role == "staff"
    }
}
