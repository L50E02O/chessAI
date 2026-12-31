pub mod ai;
pub mod chess;
pub mod config;
pub mod cv;
pub mod routes;

use std::sync::{Arc, RwLock};
use std::time::Duration;

use axum::extract::DefaultBodyLimit;
use axum::http::{header, HeaderValue, Method};
use axum::routing::{get, post};
use axum::Router;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tower_http::trace::TraceLayer;

use crate::chess::stockfish::StockfishManager;
use crate::config::AppConfig;
use crate::cv::detector::BoardDetector;
use crate::routes::chess::GameContext;

#[derive(Clone)]
pub struct AppState {
    pub config: AppConfig,
    pub stockfish: Arc<StockfishManager>,
    pub detector: Arc<BoardDetector>,
    pub http_client: reqwest::Client,
    pub context: Arc<RwLock<GameContext>>,
}

impl AppState {
    pub fn from_config(config: AppConfig) -> Self {
        let stockfish = Arc::new(StockfishManager::new(&config));
        let detector = Arc::new(BoardDetector::new(&config.pieces_dir));
        let http_client = reqwest::Client::builder()
            .timeout(Duration::from_secs(60))
            .build()
            .expect("Failed to initialize reqwest HTTP client");

        Self {
            config,
            stockfish,
            detector,
            http_client,
            context: Arc::new(RwLock::new(GameContext::default())),
        }
    }
}

pub fn build_router(state: AppState) -> Router {
    let allowed_origins: Vec<HeaderValue> = state
        .config
        .allowed_origins
        .iter()
        .filter_map(|origin| HeaderValue::from_str(origin).ok())
        .collect();

    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::list(allowed_origins))
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([
            header::CONTENT_TYPE,
            header::AUTHORIZATION,
            header::ACCEPT,
        ]);

    let max_body = state.config.max_upload_size.saturating_add(64 * 1024);

    Router::new()
        .route("/health", get(routes::chess::health))
        .route("/api/engine", get(routes::chess::engine_info))
        .route("/api/validate_fen", post(routes::chess::validate_fen))
        .route("/api/best_move", post(routes::chess::best_move))
        .route("/api/stop", post(routes::chess::stop_engine))
        .route("/api/detect", post(routes::chess::detect))
        .route("/api/detect_and_move", post(routes::chess::detect_and_move))
        .route("/api/context", get(routes::chess::get_context))
        .route("/api/clear_context", post(routes::chess::clear_context))
        .route("/api/ai/models", post(routes::ai::list_models))
        .route("/api/ai/chat/stream", post(routes::ai::chat_stream))
        .layer(DefaultBodyLimit::max(max_body))
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
