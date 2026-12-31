use axum::extract::{Multipart, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::chess::fen_sanitizer::sanitize_fen;
use crate::chess::stockfish::StockfishError;
use crate::cv::detector::{draw_move_overlay, DetectorError};
use crate::AppState;

#[derive(Debug, Deserialize)]
pub struct ValidateFenRequest {
    pub fen: String,
}

#[derive(Debug, Deserialize)]
pub struct BestMoveRequest {
    pub fen: String,
    #[serde(default)]
    pub turn: Option<String>,
    #[serde(default)]
    pub depth: Option<u8>,
}

#[derive(Debug, Deserialize)]
pub struct DetectQuery {
    #[serde(default)]
    pub orientation: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct DetectAndMoveQuery {
    #[serde(default)]
    pub orientation: Option<String>,
    #[serde(default)]
    pub turn: Option<String>,
    #[serde(default)]
    pub depth: Option<u8>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct GameContext {
    pub moves: Vec<String>,
    pub last_fen: Option<String>,
}

pub async fn health() -> impl IntoResponse {
    Json(json!({
        "status": "ok",
        "service": "ChessAI",
        "backend": "rust"
    }))
}

pub async fn engine_info(State(state): State<AppState>) -> Response {
    match state.stockfish.engine_info().await {
        Ok(info) => (StatusCode::OK, Json(info)).into_response(),
        Err(StockfishError::NotFound) => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({
                "available": false,
                "error_code": "ENGINE_UNAVAILABLE",
                "error": "Stockfish binary not found. Set STOCKFISH_PATH or install stockfish."
            })),
        )
            .into_response(),
        Err(e) => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({
                "available": false,
                "error_code": "ENGINE_ERROR",
                "error": e.to_string()
            })),
        )
            .into_response(),
    }
}

pub async fn validate_fen(Json(payload): Json<ValidateFenRequest>) -> Response {
    let res = sanitize_fen(&payload.fen);
    if res.ok {
        (
            StatusCode::OK,
            Json(json!({
                "valid": true,
                "fen": res.fen,
                "warnings": res.warnings,
                "status": res.status
            })),
        )
            .into_response()
    } else {
        (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({
                "valid": false,
                "error_code": res.error_code.unwrap_or_else(|| "INVALID_FEN".to_string()),
                "error": res.error.unwrap_or_else(|| "Invalid chess position".to_string())
            })),
        )
            .into_response()
    }
}

pub async fn best_move(
    State(state): State<AppState>,
    Json(payload): Json<BestMoveRequest>,
) -> Response {
    match state
        .stockfish
        .analyze_position(&payload.fen, payload.turn.as_deref(), payload.depth)
        .await
    {
        Ok(result) => {
            // Update last_fen cleanly without polluting played moves with engine recommendations
            if let Ok(mut ctx) = state.context.write() {
                ctx.last_fen = Some(result.fen.clone());
            }
            (StatusCode::OK, Json(result)).into_response()
        }
        Err(StockfishError::InvalidFen(san)) => (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({
                "valid": false,
                "error_code": san.error_code.unwrap_or_else(|| "INVALID_FEN".to_string()),
                "error": san.error.unwrap_or_else(|| "Invalid chess position".to_string())
            })),
        )
            .into_response(),
        Err(StockfishError::NotFound) => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({
                "error_code": "ENGINE_UNAVAILABLE",
                "error": "Stockfish binary not found"
            })),
        )
            .into_response(),
        Err(StockfishError::Timeout(secs)) => (
            StatusCode::GATEWAY_TIMEOUT,
            Json(json!({
                "error_code": "ENGINE_TIMEOUT",
                "error": format!("Stockfish analysis timed out after {secs}s")
            })),
        )
            .into_response(),
        Err(StockfishError::Process(msg)) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({
                "error_code": "ENGINE_ERROR",
                "error": msg
            })),
        )
            .into_response(),
    }
}

async fn extract_image_bytes(
    mut multipart: Multipart,
    max_size: usize,
) -> Result<Vec<u8>, (StatusCode, Json<serde_json::Value>)> {
    while let Some(field) = multipart.next_field().await.map_err(|e| {
        (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": format!("Invalid multipart upload: {e}") })),
        )
    })? {
        if field.name() == Some("file") || field.file_name().is_some() {
            let bytes = field.bytes().await.map_err(|e| {
                (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "error": format!("Failed to read uploaded file: {e}") })),
                )
            })?;
            if bytes.len() > max_size {
                return Err((
                    StatusCode::PAYLOAD_TOO_LARGE,
                    Json(json!({ "error": "Uploaded file exceeds maximum allowed size" })),
                ));
            }
            if bytes.is_empty() {
                return Err((
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "error": "Uploaded file is empty" })),
                ));
            }
            return Ok(bytes.to_vec());
        }
    }

    Err((
        StatusCode::BAD_REQUEST,
        Json(json!({ "error": "Missing 'file' field in multipart upload" })),
    ))
}

pub async fn detect(
    State(state): State<AppState>,
    Query(query): Query<DetectQuery>,
    multipart: Multipart,
) -> Response {
    let bytes = match extract_image_bytes(multipart, state.config.max_upload_size).await {
        Ok(b) => b,
        Err((status, body)) => return (status, body).into_response(),
    };

    let detector = state.detector.clone();
    let orientation = query.orientation.clone();
    let detect_res =
        tokio::task::spawn_blocking(move || detector.detect_bytes(&bytes, orientation.as_deref()))
            .await;

    let output = match detect_res {
        Ok(Ok(out)) => out,
        Ok(Err(DetectorError::ImageDecode(msg))) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": format!("Could not decode image: {msg}") })),
            )
                .into_response();
        }
        Ok(Err(DetectorError::MissingTemplates(msg))) => {
            return (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(json!({ "error": format!("Piece templates unavailable: {msg}") })),
            )
                .into_response();
        }
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": format!("Detection worker failed: {e}") })),
            )
                .into_response();
        }
    };

    if output.confidence < state.config.detection_confidence_threshold {
        return (
            StatusCode::OK,
            Json(json!({
                "fen": "",
                "board_image_base64": output.board_image_base64,
                "squares": [],
                "confidence": output.confidence,
                "orientation": output.orientation,
                "fen_warnings": [],
                "error": format!(
                    "Low detection confidence ({:.2}); could not reliably detect the board.",
                    output.confidence
                )
            })),
        )
            .into_response();
    }

    let sanitized = sanitize_fen(&output.fen);
    if !sanitized.ok {
        return (
            StatusCode::OK,
            Json(json!({
                "fen": "",
                "board_image_base64": output.board_image_base64,
                "squares": output.squares,
                "confidence": output.confidence,
                "orientation": output.orientation,
                "fen_warnings": [],
                "error": sanitized.error.unwrap_or_else(|| "Detected board is not a valid chess position".to_string())
            })),
        )
            .into_response();
    }

    (
        StatusCode::OK,
        Json(json!({
            "fen": sanitized.fen.unwrap_or_default(),
            "board_image_base64": output.board_image_base64,
            "squares": output.squares,
            "confidence": output.confidence,
            "orientation": output.orientation,
            "fen_warnings": sanitized.warnings,
            "error": output.error
        })),
    )
        .into_response()
}

pub async fn detect_and_move(
    State(state): State<AppState>,
    Query(query): Query<DetectAndMoveQuery>,
    multipart: Multipart,
) -> Response {
    let bytes = match extract_image_bytes(multipart, state.config.max_upload_size).await {
        Ok(b) => b,
        Err((status, body)) => return (status, body).into_response(),
    };

    let detector = state.detector.clone();
    let orientation = query.orientation.clone();
    let detect_res =
        tokio::task::spawn_blocking(move || detector.detect_bytes(&bytes, orientation.as_deref()))
            .await;

    let output = match detect_res {
        Ok(Ok(out)) => out,
        Ok(Err(DetectorError::ImageDecode(msg))) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": format!("Could not decode image: {msg}") })),
            )
                .into_response();
        }
        Ok(Err(DetectorError::MissingTemplates(msg))) => {
            return (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(json!({ "error": format!("Piece templates unavailable: {msg}") })),
            )
                .into_response();
        }
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": format!("Detection worker failed: {e}") })),
            )
                .into_response();
        }
    };

    if output.confidence < state.config.detection_confidence_threshold {
        return (
            StatusCode::OK,
            Json(json!({
                "fen": "",
                "best_move": null,
                "uci": null,
                "san": null,
                "score": { "cp": null, "mate": null },
                "pv": [],
                "evaluation_text": null,
                "overlay_image_base64": output.board_image_base64,
                "squares": output.squares,
                "confidence": output.confidence,
                "orientation": output.orientation,
                "fen_warnings": [],
                "lines": [],
                "error": format!(
                    "Low detection confidence ({:.2}); could not reliably detect the board.",
                    output.confidence
                )
            })),
        )
            .into_response();
    }

    let sanitized = sanitize_fen(&output.fen);
    if !sanitized.ok {
        return (
            StatusCode::OK,
            Json(json!({
                "fen": "",
                "best_move": null,
                "uci": null,
                "san": null,
                "score": { "cp": null, "mate": null },
                "pv": [],
                "evaluation_text": null,
                "overlay_image_base64": output.board_image_base64,
                "squares": output.squares,
                "confidence": output.confidence,
                "orientation": output.orientation,
                "fen_warnings": [],
                "lines": [],
                "error": sanitized.error.unwrap_or_else(|| "Detected board is not a valid chess position".to_string())
            })),
        )
            .into_response();
    }

    let fen = sanitized.fen.unwrap_or_default();
    match state
        .stockfish
        .analyze_position(&fen, query.turn.as_deref(), query.depth)
        .await
    {
        Ok(analysis) => {
            let (overlay_b64, overlay_coords) = draw_move_overlay(
                &output.board_image,
                analysis.uci.as_deref(),
                &output.orientation,
            );

            if let Ok(mut ctx) = state.context.write() {
                ctx.last_fen = Some(analysis.fen.clone());
            }

            (
                StatusCode::OK,
                Json(json!({
                    "fen": analysis.fen,
                    "best_move": analysis.uci,
                    "uci": analysis.uci,
                    "san": analysis.san,
                    "score": analysis.score,
                    "score_text": analysis.score_text,
                    "pv": analysis.pv,
                    "evaluation_text": analysis.evaluation_text,
                    "overlay_image_base64": overlay_b64,
                    "overlay_coords": overlay_coords,
                    "squares": output.squares,
                    "confidence": output.confidence,
                    "orientation": output.orientation,
                    "source": "stockfish",
                    "fen_warnings": analysis.fen_warnings,
                    "lines": analysis.lines,
                    "status": analysis.status
                })),
            )
                .into_response()
        }
        Err(StockfishError::NotFound) => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({
                "error_code": "ENGINE_UNAVAILABLE",
                "error": "Stockfish binary not found"
            })),
        )
            .into_response(),
        Err(e) => (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({
                "fen": fen,
                "error": e.to_string()
            })),
        )
            .into_response(),
    }
}

pub async fn get_context(State(state): State<AppState>) -> impl IntoResponse {
    let ctx = state.context.read().map(|g| g.clone()).unwrap_or_default();
    Json(json!({
        "moves": ctx.moves,
        "last_fen": ctx.last_fen,
        "move_count": ctx.moves.len()
    }))
}

pub async fn clear_context(State(state): State<AppState>) -> impl IntoResponse {
    if let Ok(mut ctx) = state.context.write() {
        ctx.moves.clear();
        ctx.last_fen = None;
    }
    Json(json!({
        "status": "success",
        "message": "Game context cleared"
    }))
}

pub async fn stop_engine(State(state): State<AppState>) -> impl IntoResponse {
    state.stockfish.stop().await;
    (StatusCode::OK, Json(json!({ "stopped": true })))
}
