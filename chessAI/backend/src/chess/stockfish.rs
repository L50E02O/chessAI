use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use shakmaty::san::SanPlus;
use shakmaty::uci::UciMove;
use shakmaty::{Chess, Color, Position};
use thiserror::Error;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::Mutex;
use tokio::time::timeout;
use tracing::{debug, warn};

use crate::chess::fen_sanitizer::{parse_and_sanitize, SanitizeResult};
use crate::config::{AppConfig, MAX_DEPTH, MIN_DEPTH};

#[derive(Debug, Error)]
pub enum StockfishError {
    #[error("Stockfish binary not found")]
    NotFound,
    #[error("Invalid FEN: {}", .0.error.as_deref().unwrap_or("unknown"))]
    InvalidFen(Box<SanitizeResult>),
    #[error("Stockfish timed out after {0}s")]
    Timeout(u64),
    #[error("Stockfish process error: {0}")]
    Process(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Score {
    pub cp: Option<i32>,
    pub mate: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnalysisLine {
    pub multipv: usize,
    pub uci: String,
    pub san: String,
    pub score: Score,
    pub score_text: String,
    pub pv: Vec<String>,
    pub pv_uci: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnalysisResult {
    pub fen: String,
    pub uci: Option<String>,
    pub san: Option<String>,
    pub score: Score,
    pub score_text: String,
    pub pv: Vec<String>,
    pub evaluation_text: String,
    pub turn: String,
    pub depth: u8,
    pub source: String,
    pub status: String,
    pub fen_warnings: Vec<String>,
    pub lines: Vec<AnalysisLine>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EngineInfo {
    pub name: String,
    pub path: String,
    pub default_depth: u8,
    pub available: bool,
}

struct UciProcess {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    engine_name: String,
}

impl UciProcess {
    fn is_alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    async fn send_line(&mut self, line: &str) -> Result<(), StockfishError> {
        self.stdin
            .write_all(format!("{line}\n").as_bytes())
            .await
            .map_err(|e| StockfishError::Process(format!("stdin write failed: {e}")))?;
        self.stdin
            .flush()
            .await
            .map_err(|e| StockfishError::Process(format!("stdin flush failed: {e}")))?;
        Ok(())
    }

    async fn read_line(&mut self) -> Result<String, StockfishError> {
        let mut buf = String::new();
        let n = self
            .stdout
            .read_line(&mut buf)
            .await
            .map_err(|e| StockfishError::Process(format!("stdout read failed: {e}")))?;
        if n == 0 {
            return Err(StockfishError::Process(
                "Stockfish process terminated unexpectedly (EOF)".to_string(),
            ));
        }
        Ok(buf.trim_end_matches(&['\r', '\n'][..]).to_string())
    }
}

pub struct StockfishManager {
    binary_path: Option<PathBuf>,
    default_depth: u8,
    timeout_secs: u64,
    process: Mutex<Option<UciProcess>>,
}

impl StockfishManager {
    pub fn new(config: &AppConfig) -> Self {
        let binary_path = discover_stockfish(config.stockfish_path.as_deref());
        debug!(?binary_path, "Initialized StockfishManager");
        Self {
            binary_path,
            default_depth: config.stockfish_depth.clamp(MIN_DEPTH, MAX_DEPTH),
            timeout_secs: config.stockfish_timeout_secs,
            process: Mutex::new(None),
        }
    }

    pub fn with_path(path: Option<PathBuf>, default_depth: u8, timeout_secs: u64) -> Self {
        Self {
            binary_path: path,
            default_depth: default_depth.clamp(MIN_DEPTH, MAX_DEPTH),
            timeout_secs,
            process: Mutex::new(None),
        }
    }

    pub fn binary_path(&self) -> Option<&Path> {
        self.binary_path.as_deref()
    }

    /// Best-effort stop for any active or idle Stockfish UCI process.
    /// Never blocks if the mutex is busy, and cleans up dead child handles.
    pub async fn stop(&self) -> bool {
        if let Ok(mut guard) = self.process.try_lock() {
            if let Some(proc) = guard.as_mut() {
                if proc.is_alive() {
                    let _ = proc.send_line("stop").await;
                } else {
                    *guard = None;
                }
            }
        }
        true
    }

    async fn spawn_process(&self) -> Result<UciProcess, StockfishError> {
        let path = self.binary_path.as_ref().ok_or(StockfishError::NotFound)?;
        let mut cmd = Command::new(path);
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true);

        let mut child = cmd
            .spawn()
            .map_err(|e| StockfishError::Process(format!("Failed to spawn Stockfish: {e}")))?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| StockfishError::Process("Failed to capture stdin".to_string()))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| StockfishError::Process("Failed to capture stdout".to_string()))?;

        let mut proc = UciProcess {
            child,
            stdin,
            stdout: BufReader::new(stdout),
            engine_name: "Stockfish".to_string(),
        };

        let init_fut = async {
            proc.send_line("uci").await?;
            loop {
                let line = proc.read_line().await?;
                if let Some(name) = line.strip_prefix("id name ") {
                    let trimmed = name.trim();
                    if !trimmed.is_empty() {
                        proc.engine_name = trimmed.to_string();
                    }
                } else if line == "uciok" {
                    break;
                }
            }
            proc.send_line("isready").await?;
            loop {
                let line = proc.read_line().await?;
                if line == "readyok" {
                    break;
                }
            }
            Ok::<(), StockfishError>(())
        };

        timeout(Duration::from_secs(self.timeout_secs), init_fut)
            .await
            .map_err(|_| StockfishError::Timeout(self.timeout_secs))??;

        Ok(proc)
    }

    async fn ensure_process<'a>(
        &self,
        guard: &'a mut Option<UciProcess>,
    ) -> Result<&'a mut UciProcess, StockfishError> {
        let needs_spawn = match guard.as_mut() {
            Some(proc) => !proc.is_alive(),
            None => true,
        };
        if needs_spawn {
            if guard.is_some() {
                warn!("Stockfish child exited; restarting persistent UCI process");
            }
            *guard = Some(self.spawn_process().await?);
        }
        Ok(guard.as_mut().expect("process just spawned"))
    }

    pub async fn engine_info(&self) -> Result<EngineInfo, StockfishError> {
        let path_str = self
            .binary_path
            .as_ref()
            .ok_or(StockfishError::NotFound)?
            .to_string_lossy()
            .to_string();

        let mut guard = self.process.lock().await;
        let proc = self.ensure_process(&mut guard).await?;
        Ok(EngineInfo {
            name: proc.engine_name.clone(),
            path: path_str,
            default_depth: self.default_depth,
            available: true,
        })
    }

    pub async fn analyze_position(
        &self,
        fen: &str,
        turn_override: Option<&str>,
        depth: Option<u8>,
    ) -> Result<AnalysisResult, StockfishError> {
        // 1. Strictly sanitize/validate FEN first (never mutates castling/EP of valid FEN)
        let (mut pos, mut sanitized) =
            parse_and_sanitize(fen).map_err(StockfishError::InvalidFen)?;
        let mut effective_fen = sanitized.fen.clone().unwrap_or_default();

        // 2. Apply explicit turn override if requested and different
        if let Some(t) = turn_override.map(str::trim).filter(|s| !s.is_empty()) {
            let normalized = match t.to_ascii_lowercase().as_str() {
                "w" | "white" => Some("w"),
                "b" | "black" => Some("b"),
                _ => None,
            };
            if let Some(target_turn) = normalized {
                let current_turn = if pos.turn() == Color::White { "w" } else { "b" };
                if target_turn != current_turn {
                    let mut parts: Vec<String> = effective_fen
                        .split_whitespace()
                        .map(ToString::to_string)
                        .collect();
                    if parts.len() == 6 {
                        parts[1] = target_turn.to_string();
                        parts[3] = "-".to_string(); // EP square invalid when turn flips
                        let overridden = parts.join(" ");
                        let (new_pos, new_san) =
                            parse_and_sanitize(&overridden).map_err(StockfishError::InvalidFen)?;
                        pos = new_pos;
                        effective_fen = new_san.fen.clone().unwrap_or(overridden);
                        sanitized.warnings.extend(new_san.warnings);
                        sanitized.status = new_san.status;
                    }
                }
            }
        }

        let turn_str = if pos.turn() == Color::White { "w" } else { "b" }.to_string();
        let effective_depth = depth
            .unwrap_or(self.default_depth)
            .clamp(MIN_DEPTH, MAX_DEPTH);

        // 3. Handle terminal positions gracefully without crashing Stockfish
        if pos.is_checkmate() {
            let (mate_sign, winner) = match pos.turn() {
                Color::White => (-1, "Black"),
                Color::Black => (1, "White"),
            };
            return Ok(AnalysisResult {
                fen: effective_fen,
                uci: None,
                san: None,
                score: Score {
                    cp: None,
                    mate: Some(0),
                },
                score_text: if mate_sign > 0 { "M0" } else { "-M0" }.to_string(),
                pv: Vec::new(),
                evaluation_text: format!("Checkmate — {winner} wins"),
                turn: turn_str,
                depth: 0,
                source: "stockfish".to_string(),
                status: "checkmate".to_string(),
                fen_warnings: sanitized.warnings,
                lines: Vec::new(),
            });
        }

        if pos.is_stalemate() || pos.legal_moves().is_empty() {
            return Ok(AnalysisResult {
                fen: effective_fen,
                uci: None,
                san: None,
                score: Score {
                    cp: Some(0),
                    mate: None,
                },
                score_text: "+0.00".to_string(),
                pv: Vec::new(),
                evaluation_text: "Stalemate (Draw)".to_string(),
                turn: turn_str,
                depth: 0,
                source: "stockfish".to_string(),
                status: "stalemate".to_string(),
                fen_warnings: sanitized.warnings,
                lines: Vec::new(),
            });
        }

        // 4. Query persistent Stockfish UCI process under mutex + timeout
        let mut guard = self.process.lock().await;
        let run_result = self
            .run_uci_search(&mut guard, &effective_fen, &pos, effective_depth)
            .await;

        let (raw_lines, bestmove_uci) = match run_result {
            Ok(res) => res,
            Err(StockfishError::Process(msg)) => {
                // Process may have died mid-command; drop handle and retry once
                warn!(error = %msg, "Stockfish process failed; retrying once with fresh process");
                *guard = None;
                self.run_uci_search(&mut guard, &effective_fen, &pos, effective_depth)
                    .await?
            }
            Err(e) => return Err(e),
        };

        // 5. Convert MultiPV lines to SAN and normalize scores to White's perspective
        let is_black_turn = pos.turn() == Color::Black;
        let mut lines: Vec<AnalysisLine> = Vec::new();

        for (mpv_idx, raw) in raw_lines {
            let (cp, mate) = normalize_score_to_white(raw.cp, raw.mate, is_black_turn);
            let score = Score { cp, mate };
            let score_text = format_score_text(&score);
            let pv_san = uci_pv_to_san(&pos, &raw.pv_uci);
            let first_uci = raw.pv_uci.first().cloned().unwrap_or_default();
            let first_san = pv_san.first().cloned().unwrap_or_else(|| first_uci.clone());
            lines.push(AnalysisLine {
                multipv: mpv_idx,
                uci: first_uci,
                san: first_san,
                score,
                score_text,
                pv: pv_san,
                pv_uci: raw.pv_uci,
            });
        }

        let (uci, san, score, score_text, pv) = if let Some(primary) = lines.first() {
            (
                Some(primary.uci.clone()),
                Some(primary.san.clone()),
                primary.score.clone(),
                primary.score_text.clone(),
                primary.pv.clone(),
            )
        } else if let Some(bm) = bestmove_uci {
            let bm_san = uci_pv_to_san(&pos, std::slice::from_ref(&bm))
                .into_iter()
                .next()
                .unwrap_or_else(|| bm.clone());
            let score = Score {
                cp: Some(0),
                mate: None,
            };
            (
                Some(bm),
                Some(bm_san.clone()),
                score,
                "+0.00".to_string(),
                vec![bm_san],
            )
        } else {
            (
                None,
                None,
                Score {
                    cp: None,
                    mate: None,
                },
                "+0.00".to_string(),
                Vec::new(),
            )
        };

        let evaluation_text = format_evaluation_text(&score, &score_text);

        Ok(AnalysisResult {
            fen: effective_fen,
            uci,
            san,
            score,
            score_text,
            pv,
            evaluation_text,
            turn: turn_str,
            depth: effective_depth,
            source: "stockfish".to_string(),
            status: sanitized.status.unwrap_or_else(|| "ongoing".to_string()),
            fen_warnings: sanitized.warnings,
            lines,
        })
    }

    async fn run_uci_search(
        &self,
        guard: &mut Option<UciProcess>,
        fen: &str,
        pos: &Chess,
        depth: u8,
    ) -> Result<(BTreeMap<usize, RawPvLine>, Option<String>), StockfishError> {
        let proc = self.ensure_process(guard).await?;
        let legal_count = pos.legal_moves().len();
        let multipv = legal_count.clamp(1, 3);

        let search_fut = async {
            proc.send_line(&format!("setoption name MultiPV value {multipv}"))
                .await?;
            proc.send_line("isready").await?;
            loop {
                let line = proc.read_line().await?;
                if line == "readyok" {
                    break;
                }
            }
            proc.send_line(&format!("position fen {fen}")).await?;
            proc.send_line(&format!("go depth {depth}")).await?;

            let mut lines_by_mpv: BTreeMap<usize, RawPvLine> = BTreeMap::new();
            let mut bestmove_uci: Option<String> = None;

            loop {
                let line = proc.read_line().await?;
                if line.starts_with("info ") {
                    if let Some((mpv, parsed)) = parse_uci_info_line(&line) {
                        lines_by_mpv.insert(mpv, parsed);
                    }
                } else if let Some(rest) = line.strip_prefix("bestmove ") {
                    let token = rest.split_whitespace().next().unwrap_or("");
                    if !token.is_empty() && token != "(none)" {
                        bestmove_uci = Some(token.to_string());
                    }
                    break;
                }
            }

            Ok::<_, StockfishError>((lines_by_mpv, bestmove_uci))
        };

        timeout(Duration::from_secs(self.timeout_secs), search_fut)
            .await
            .map_err(|_| StockfishError::Timeout(self.timeout_secs))?
    }
}

#[derive(Debug, Clone)]
struct RawPvLine {
    cp: Option<i32>,
    mate: Option<i32>,
    pv_uci: Vec<String>,
}

fn parse_uci_info_line(line: &str) -> Option<(usize, RawPvLine)> {
    let tokens: Vec<&str> = line.split_whitespace().collect();
    let mut multipv: usize = 1;
    let mut cp: Option<i32> = None;
    let mut mate: Option<i32> = None;
    let mut pv_uci: Vec<String> = Vec::new();

    let mut i = 0;
    while i < tokens.len() {
        match tokens[i] {
            "multipv" if i + 1 < tokens.len() => {
                if let Ok(v) = tokens[i + 1].parse::<usize>() {
                    multipv = v;
                }
                i += 2;
            }
            "score" if i + 2 < tokens.len() => {
                match tokens[i + 1] {
                    "cp" => {
                        cp = tokens[i + 2].parse::<i32>().ok();
                        mate = None;
                    }
                    "mate" => {
                        mate = tokens[i + 2].parse::<i32>().ok();
                        cp = None;
                    }
                    _ => {}
                }
                i += 3;
            }
            "pv" => {
                pv_uci = tokens[i + 1..].iter().map(|s| (*s).to_string()).collect();
                break;
            }
            _ => i += 1,
        }
    }

    if pv_uci.is_empty() || (cp.is_none() && mate.is_none()) {
        return None;
    }

    Some((multipv, RawPvLine { cp, mate, pv_uci }))
}

pub fn normalize_score_to_white(
    cp: Option<i32>,
    mate: Option<i32>,
    is_black_turn: bool,
) -> (Option<i32>, Option<i32>) {
    if is_black_turn {
        (cp.map(|v| -v), mate.map(|m| -m))
    } else {
        (cp, mate)
    }
}

pub fn format_score_text(score: &Score) -> String {
    if let Some(m) = score.mate {
        if m >= 0 {
            format!("M{m}")
        } else {
            format!("-M{}", m.abs())
        }
    } else if let Some(cp) = score.cp {
        format!("{:+.2}", cp as f64 / 100.0)
    } else {
        "+0.00".to_string()
    }
}

pub fn format_evaluation_text(score: &Score, score_text: &str) -> String {
    if let Some(m) = score.mate {
        if m > 0 {
            format!("Mate in {m} for White")
        } else if m < 0 {
            format!("Mate in {} for Black", m.abs())
        } else {
            "Checkmate".to_string()
        }
    } else if let Some(cp) = score.cp {
        if cp.abs() < 30 {
            format!("Equal position ({score_text})")
        } else if cp > 0 {
            format!("White advantage ({score_text})")
        } else {
            format!("Black advantage ({score_text})")
        }
    } else {
        "Evaluation unavailable".to_string()
    }
}

pub fn uci_pv_to_san(pos: &Chess, pv_uci: &[String]) -> Vec<String> {
    let mut board = pos.clone();
    let mut out = Vec::with_capacity(pv_uci.len());
    for uci_str in pv_uci {
        let Ok(uci) = uci_str.parse::<UciMove>() else {
            break;
        };
        let Ok(mv) = uci.to_move(&board) else {
            break;
        };
        let san = SanPlus::from_move_and_play_unchecked(&mut board, &mv);
        out.push(san.to_string());
    }
    out
}

pub fn discover_stockfish(configured: Option<&str>) -> Option<PathBuf> {
    if let Some(raw) = configured {
        let p = PathBuf::from(raw);
        if p.is_file() {
            return Some(p);
        }
    }

    let relative_candidates = [
        "bin/stockfish.exe",
        "bin/stockfish",
        "chessAI/backend/bin/stockfish.exe",
        "chessAI/backend/bin/stockfish",
    ];
    for rel in relative_candidates {
        let p = PathBuf::from(rel);
        if p.is_file() {
            return Some(p);
        }
    }

    if let Ok(found) = which::which("stockfish") {
        return Some(found);
    }

    let common_paths = [
        "/usr/games/stockfish",
        "/usr/bin/stockfish",
        "/usr/local/bin/stockfish",
        "/opt/homebrew/bin/stockfish",
    ];
    for path in common_paths {
        let p = PathBuf::from(path);
        if p.is_file() {
            return Some(p);
        }
    }

    None
}
