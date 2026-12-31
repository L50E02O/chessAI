use axum::body::Body;
use axum::extract::State;
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::json;

use crate::ai::providers::{
    list_models as provider_list_models, stream_chat as provider_stream_chat, AiError,
    ChatStreamRequest, ModelsRequest,
};
use crate::AppState;

pub async fn list_models(
    State(state): State<AppState>,
    Json(req): Json<ModelsRequest>,
) -> Response {
    match provider_list_models(&state.http_client, &req).await {
        Ok(resp) => (StatusCode::OK, Json(resp)).into_response(),
        Err(err) => ai_error_response(err),
    }
}

pub async fn chat_stream(
    State(state): State<AppState>,
    Json(req): Json<ChatStreamRequest>,
) -> Response {
    match provider_stream_chat(&state.http_client, &req).await {
        Ok(stream) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "text/event-stream; charset=utf-8")
            .header(header::CACHE_CONTROL, "no-cache")
            .header("x-accel-buffering", "no")
            .body(Body::from_stream(stream))
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response()),
        Err(err) => ai_error_response(err),
    }
}

fn ai_error_response(err: AiError) -> Response {
    match err {
        AiError::Validation(msg) => (
            StatusCode::BAD_REQUEST,
            Json(json!({
                "error_code": "INVALID_REQUEST",
                "error": msg
            })),
        )
            .into_response(),
        AiError::Upstream { status, message } => {
            let http_status = StatusCode::from_u16(status).unwrap_or(StatusCode::BAD_GATEWAY);
            (
                http_status,
                Json(json!({
                    "error": message,
                    "error_code": "UPSTREAM_ERROR",
                    "status": status
                })),
            )
                .into_response()
        }
        AiError::Network(msg) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({
                "error_code": "NETWORK_ERROR",
                "error": msg
            })),
        )
            .into_response(),
    }
}
