mod handle_inertia_requests;

use laravel::http::{Next, middleware};
use laravel::prelude::*;

pub use handle_inertia_requests::HandleInertiaRequests;

#[middleware]
pub async fn relative_dashboard_redirects(request: Request, next: Next) -> Response {
    let response = next.run(request).await;
    if !response.status().is_redirection() {
        return response;
    }

    // Keep the browser's HTTPS origin when the proxy forwards requests over HTTP...
    if let Some(location) = response.headers().get("location").and_then(|value| value.to_str().ok())
        && let Some(path) = location.strip_prefix(&laravel::url::to("/"))
        && matches!(path.split(['?', '#']).next(), Some("/login" | "/dashboard" | "/rental"))
    {
        let path = path.to_owned();
        return response.with_header("location", path);
    }
    response
}
