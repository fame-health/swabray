use app::models::{RentalBranch, User};
use laravel::model::update;
use laravel::testing::prelude::*;

#[laravel::test]
async fn only_managers_can_save_or_clear_a_google_maps_location(app: Application) {
    let customer = User::factory().create().await.unwrap();
    let mut admin = User::factory().create().await.unwrap();
    update!(admin { role: "admin" }).await.unwrap();
    let branch = RentalBranch::query()
        .filter(RentalBranch::name.eq("Cabang Bandung"))
        .first()
        .await
        .unwrap()
        .unwrap();

    let url = format!("/branches/{}/location", branch.id);
    let address = "Jalan Contoh No. 1";
    let link = "https://maps.app.goo.gl/ContohCabang";
    let location = json!({ "address": address, "maps_url": link });
    app.put(&url)
        .acting_as(&customer)
        .json(location.clone())
        .await
        .assert_forbidden();
    app.put(&url)
        .acting_as(&admin)
        .json(json!({ "address": address, "maps_url": "https://www.google.com.example.test/maps/place/cabang" }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["maps_url"]);
    app.put(&url)
        .acting_as(&admin)
        .json(location)
        .await
        .assert_redirect_to("/dashboard");

    let saved = RentalBranch::find(branch.id).await.unwrap().unwrap();
    assert_eq!(saved.address.as_deref(), Some(address));
    assert_eq!(saved.maps_url.as_deref(), Some(link));

    app.put(&url)
        .acting_as(&admin)
        .json(json!({ "address": null, "maps_url": null }))
        .await
        .assert_redirect_to("/dashboard");
    let cleared = RentalBranch::find(branch.id).await.unwrap().unwrap();
    assert!(cleared.address.is_none());
    assert!(cleared.maps_url.is_none());
}
