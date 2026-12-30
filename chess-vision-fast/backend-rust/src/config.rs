use std::env;
use std::path::PathBuf;

pub const MIN_DEPTH: u8 = 1;
pub const MAX_DEPTH: u8 = 24;
pub const DEFAULT_DEPTH: u8 = 15;
pub const DEFAULT_TIMEOUT_SECS: u64 = 20;
pub const DEFAULT_MAX_UPLOAD_SIZE: usize = 5 * 1024 * 1024;
pub const DEFAULT_PORT: u16 = 8000;
pub const DEFAULT_ALLOWED_ORIGINS: &str = "http://localhost:5173,http://127.0.0.1:5173";
pub const DEFAULT_PIECES_DIR: &str = "../backend/app/assets/pieces";
pub const DEFAULT_CONFIDENCE_THRESHOLD: f32 = 0.35;

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub stockfish_path: Option<String>,
    pub stockfish_depth: u8,
    pub stockfish_timeout_secs: u64,
    pub allowed_origins: Vec<String>,
    pub max_upload_size: usize,
    pub port: u16,
    pub pieces_dir: PathBuf,
    pub detection_confidence_threshold: f32,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            stockfish_path: None,
            stockfish_depth: DEFAULT_DEPTH,
            stockfish_timeout_secs: DEFAULT_TIMEOUT_SECS,
            allowed_origins: parse_origins(DEFAULT_ALLOWED_ORIGINS),
            max_upload_size: DEFAULT_MAX_UPLOAD_SIZE,
            port: DEFAULT_PORT,
            pieces_dir: PathBuf::from(DEFAULT_PIECES_DIR),
            detection_confidence_threshold: DEFAULT_CONFIDENCE_THRESHOLD,
        }
    }
}

impl AppConfig {
    pub fn from_env() -> Self {
        let stockfish_path = env::var("STOCKFISH_PATH")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty());

        let stockfish_depth = env::var("STOCKFISH_DEPTH")
            .ok()
            .and_then(|v| v.trim().parse::<u8>().ok())
            .unwrap_or(DEFAULT_DEPTH)
            .clamp(MIN_DEPTH, MAX_DEPTH);

        let stockfish_timeout_secs = env::var("STOCKFISH_TIMEOUT_SECS")
            .ok()
            .and_then(|v| v.trim().parse::<u64>().ok())
            .filter(|&v| v > 0)
            .unwrap_or(DEFAULT_TIMEOUT_SECS);

        let allowed_origins = env::var("ALLOWED_ORIGINS")
            .ok()
            .map(|v| parse_origins(&v))
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| parse_origins(DEFAULT_ALLOWED_ORIGINS));

        let max_upload_size = env::var("MAX_UPLOAD_SIZE")
            .ok()
            .and_then(|v| v.trim().parse::<usize>().ok())
            .filter(|&v| v > 0)
            .unwrap_or(DEFAULT_MAX_UPLOAD_SIZE);

        let port = env::var("PORT")
            .ok()
            .and_then(|v| v.trim().parse::<u16>().ok())
            .unwrap_or(DEFAULT_PORT);

        let pieces_dir = env::var("PIECES_DIR")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(DEFAULT_PIECES_DIR));

        let detection_confidence_threshold = env::var("DETECTION_CONFIDENCE_THRESHOLD")
            .ok()
            .and_then(|v| v.trim().parse::<f32>().ok())
            .filter(|v| v.is_finite() && *v >= 0.0 && *v <= 1.0)
            .unwrap_or(DEFAULT_CONFIDENCE_THRESHOLD);

        Self {
            stockfish_path,
            stockfish_depth,
            stockfish_timeout_secs,
            allowed_origins,
            max_upload_size,
            port,
            pieces_dir,
            detection_confidence_threshold,
        }
    }
}

fn parse_origins(raw: &str) -> Vec<String> {
    raw.split(',')
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| !s.is_empty() && s != "*")
        .collect()
}
