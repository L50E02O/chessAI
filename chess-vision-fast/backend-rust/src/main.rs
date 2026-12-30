use std::net::SocketAddr;

use tracing::{info, Level};

use chessai_backend::config::AppConfig;
use chessai_backend::{build_router, AppState};

#[tokio::main]
async fn main() {
    let _ = dotenvy::dotenv();

    let max_level = match std::env::var("RUST_LOG")
        .unwrap_or_default()
        .to_ascii_lowercase()
        .as_str()
    {
        s if s.contains("trace") => Level::TRACE,
        s if s.contains("debug") => Level::DEBUG,
        s if s.contains("warn") => Level::WARN,
        s if s.contains("error") => Level::ERROR,
        _ => Level::INFO,
    };

    tracing_subscriber::fmt().with_max_level(max_level).init();

    let config = AppConfig::from_env();
    let addr = SocketAddr::from(([0, 0, 0, 0], config.port));
    let state = AppState::from_config(config);
    let app = build_router(state);

    info!(%addr, "Starting ChessAI pure-Rust backend");

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Failed to bind TCP listener");

    axum::serve(listener, app)
        .await
        .expect("Server exited with error");
}
