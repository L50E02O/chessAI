use std::pin::Pin;

use futures_util::{Stream, StreamExt};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use thiserror::Error;

pub const DEFAULT_OPENAI_URL: &str = "https://api.openai.com/v1";
pub const DEFAULT_GROQ_URL: &str = "https://api.groq.com/openai/v1";
pub const DEFAULT_OPENROUTER_URL: &str = "https://openrouter.ai/api/v1";
pub const DEFAULT_OLLAMA_URL: &str = "http://localhost:11434";
pub const DEFAULT_ANTHROPIC_URL: &str = "https://api.anthropic.com/v1";
pub const DEFAULT_GEMINI_URL: &str = "https://generativelanguage.googleapis.com/v1beta";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProviderKind {
    Openai,
    OpenaiCompatible,
    Groq,
    Openrouter,
    Ollama,
    Anthropic,
    Gemini,
}

impl ProviderKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Openai => "openai",
            Self::OpenaiCompatible => "openai_compatible",
            Self::Groq => "groq",
            Self::Openrouter => "openrouter",
            Self::Ollama => "ollama",
            Self::Anthropic => "anthropic",
            Self::Gemini => "gemini",
        }
    }

    pub fn requires_api_key(&self) -> bool {
        !matches!(self, Self::Ollama | Self::OpenaiCompatible)
    }

    pub fn default_base_url(&self) -> Option<&'static str> {
        match self {
            Self::Openai => Some(DEFAULT_OPENAI_URL),
            Self::OpenaiCompatible => None,
            Self::Groq => Some(DEFAULT_GROQ_URL),
            Self::Openrouter => Some(DEFAULT_OPENROUTER_URL),
            Self::Ollama => Some(DEFAULT_OLLAMA_URL),
            Self::Anthropic => Some(DEFAULT_ANTHROPIC_URL),
            Self::Gemini => Some(DEFAULT_GEMINI_URL),
        }
    }
}

#[derive(Debug, Error)]
pub enum AiError {
    #[error("Invalid request: {0}")]
    Validation(String),
    #[error("Upstream provider error ({status}): {message}")]
    Upstream { status: u16, message: String },
    #[error("Network error: {0}")]
    Network(String),
}

#[derive(Debug, Clone, Deserialize)]
pub struct ModelsRequest {
    pub provider: ProviderKind,
    #[serde(default)]
    pub api_key: Option<String>,
    #[serde(default)]
    pub base_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ModelInfo {
    pub id: String,
    pub name: String,
    pub provider: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelsResponse {
    pub models: Vec<ModelInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct StockfishContext {
    #[serde(default)]
    pub fen: Option<String>,
    #[serde(default)]
    pub depth: Option<u8>,
    #[serde(default)]
    pub best_move: Option<String>,
    #[serde(default)]
    pub best_move_uci: Option<String>,
    #[serde(default)]
    pub san: Option<String>,
    #[serde(default)]
    pub uci: Option<String>,
    #[serde(default)]
    pub score: Option<Value>,
    #[serde(default)]
    pub score_text: Option<String>,
    #[serde(default)]
    pub evaluation_text: Option<String>,
    #[serde(default)]
    pub pv: Option<Vec<String>>,
    #[serde(default)]
    pub lines: Option<Vec<Value>>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ChatStreamRequest {
    pub provider: ProviderKind,
    #[serde(default)]
    pub api_key: Option<String>,
    #[serde(default)]
    pub base_url: Option<String>,
    pub model: String,
    pub messages: Vec<ChatMessage>,
    #[serde(default)]
    pub temperature: Option<f32>,
    #[serde(default)]
    pub max_tokens: Option<u32>,
    #[serde(default)]
    pub fen: Option<String>,
    #[serde(default)]
    pub mode: Option<String>,
    #[serde(default)]
    pub stockfish_context: Option<StockfishContext>,
    #[serde(default)]
    pub language: Option<String>,
    #[serde(default)]
    pub recent_moves: Option<Vec<String>>,
    #[serde(default)]
    pub game_status: Option<String>,
}

/// Validate that a base URL uses strictly `http://` or `https://` and has a non-empty host.
pub fn validate_base_url(raw: &str) -> Result<String, AiError> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err(AiError::Validation("base_url must not be empty".to_string()));
    }
    let rest = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
        .ok_or_else(|| {
            AiError::Validation("base_url must start with http:// or https://".to_string())
        })?;
    if rest.is_empty()
        || rest.starts_with('/')
        || rest.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err(AiError::Validation(
            "base_url contains an invalid host or whitespace".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

/// Resolve and validate the base URL for a given provider.
pub fn resolve_base_url(
    provider: ProviderKind,
    custom_base_url: Option<&str>,
) -> Result<String, AiError> {
    let candidate = custom_base_url
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| provider.default_base_url())
        .ok_or_else(|| {
            AiError::Validation(format!(
                "base_url is required for provider '{}'",
                provider.as_str()
            ))
        })?;
    validate_base_url(candidate)
}

/// Build the models listing endpoint URL for a provider.
pub fn build_models_url(
    provider: ProviderKind,
    base_url: &str,
    api_key: Option<&str>,
) -> String {
    let base = base_url.trim_end_matches('/');
    match provider {
        ProviderKind::Openai
        | ProviderKind::OpenaiCompatible
        | ProviderKind::Groq
        | ProviderKind::Openrouter
        | ProviderKind::Anthropic => format!("{base}/models"),
        ProviderKind::Ollama => format!("{base}/api/tags"),
        ProviderKind::Gemini => match api_key.filter(|k| !k.is_empty()) {
            Some(key) => format!("{base}/models?key={key}"),
            None => format!("{base}/models"),
        },
    }
}

/// Build the streaming chat endpoint URL for a provider.
pub fn build_chat_url(
    provider: ProviderKind,
    base_url: &str,
    model: &str,
    api_key: Option<&str>,
) -> String {
    let base = base_url.trim_end_matches('/');
    match provider {
        ProviderKind::Openai
        | ProviderKind::OpenaiCompatible
        | ProviderKind::Groq
        | ProviderKind::Openrouter => format!("{base}/chat/completions"),
        ProviderKind::Ollama => format!("{base}/api/chat"),
        ProviderKind::Anthropic => format!("{base}/messages"),
        ProviderKind::Gemini => {
            let model_clean = model.strip_prefix("models/").unwrap_or(model);
            match api_key.filter(|k| !k.is_empty()) {
                Some(key) => {
                    format!("{base}/models/{model_clean}:streamGenerateContent?alt=sse&key={key}")
                }
                None => format!("{base}/models/{model_clean}:streamGenerateContent?alt=sse"),
            }
        }
    }
}

/// Filter out non-chat models (embeddings, whisper, tts, dall-e, moderation, guard, tool-calling-only, etc.).
pub fn is_chat_model(model_id: &str) -> bool {
    let lower = model_id.to_ascii_lowercase();
    const EXCLUDED: [&str; 15] = [
        "embed",
        "whisper",
        "tts",
        "dall-e",
        "moderation",
        "guard",
        "transcribe",
        "imagen",
        "veo",
        "aqa",
        "realtime",
        "audio",
        "toolcall",
        "tool-call",
        "tool_call",
    ];
    !EXCLUDED.iter().any(|kw| lower.contains(kw))
}

/// Build a strict, concise chess coach system prompt with language & mode isolation.
///
/// - In `hybrid` mode, includes Stockfish evaluation, best move, and PV if provided.
/// - In `ai` mode (or any non-hybrid mode), NEVER includes Stockfish data even if passed.
/// - Honors `language` (`"es"` -> Spanish, `"en"` / default -> English).
pub fn build_coach_system_prompt(req: &ChatStreamRequest) -> String {
    let is_spanish = req
        .language
        .as_deref()
        .map(|l| l.trim().to_ascii_lowercase().starts_with("es"))
        .unwrap_or(false);

    let is_hybrid = req
        .mode
        .as_deref()
        .map(|m| m.trim().eq_ignore_ascii_case("hybrid"))
        .unwrap_or(false);

    let mut sections: Vec<String> = Vec::new();

    if is_spanish {
        sections.push(
            "You are ChessAI, a concise, practical chess coach. Respond strictly in Spanish (Español)."
                .to_string(),
        );
    } else {
        sections.push(
            "You are ChessAI, a concise, practical chess coach. Respond strictly in English."
                .to_string(),
        );
    }

    sections.push(
        "Core coaching rules:\n\
         - Always analyze the current board position provided in the FEN below; never ask what position the user is referring to.\n\
         - Keep answers concise: maximum 3-5 short bullet points (~80-120 words total) unless the user explicitly asks for deep or detailed analysis.\n\
         - Focus on concrete plans, tactical threats, piece activity, and 1-2 real legal candidate moves grounded in the exact FEN.\n\
         - Only suggest legal moves for the side to move; never invent pieces or illegal moves.\n\
         - For simple greetings (e.g., \"hi\", \"hello\", \"hola\"), reply in a single short sentence inviting a question about the current board position."
            .to_string(),
    );

    // Position context
    let mut ctx_lines: Vec<String> = Vec::new();
    if let Some(fen) = req.fen.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        ctx_lines.push(format!("Current FEN: {fen}"));
        if let Some(turn_token) = fen.split_whitespace().nth(1) {
            let side = match turn_token {
                "w" => "White",
                "b" => "Black",
                _ => turn_token,
            };
            ctx_lines.push(format!("Side to move: {side}"));
        }
    }
    if let Some(status) = req
        .game_status
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        ctx_lines.push(format!("Game status: {status}"));
    }
    if let Some(moves) = req.recent_moves.as_ref().filter(|m| !m.is_empty()) {
        let start = moves.len().saturating_sub(10);
        ctx_lines.push(format!("Recent moves: {}", moves[start..].join(" ")));
    }

    if !ctx_lines.is_empty() {
        sections.push(format!("Position context:\n{}", ctx_lines.join("\n")));
    }

    // Mode isolation: only include Stockfish data in hybrid mode
    if is_hybrid {
        if let Some(sf) = &req.stockfish_context {
            let mut sf_lines: Vec<String> = Vec::new();

            if let Some(eval_text) = sf
                .evaluation_text
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                sf_lines.push(format!("Evaluation: {eval_text}"));
            } else if let Some(score_text) = sf
                .score_text
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                sf_lines.push(format!("Evaluation: {score_text}"));
            }

            let best = sf
                .best_move
                .as_deref()
                .or(sf.san.as_deref())
                .or(sf.best_move_uci.as_deref())
                .or(sf.uci.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty());
            if let Some(bm) = best {
                sf_lines.push(format!("Best move: {bm}"));
            }

            if let Some(depth) = sf.depth {
                sf_lines.push(format!("Depth: {depth}"));
            }

            // Collect PV from top-level `pv` or first entry in `lines`
            let pv_moves: Vec<String> = if let Some(pv) = sf.pv.as_ref().filter(|v| !v.is_empty()) {
                pv.iter().take(8).cloned().collect()
            } else if let Some(lines) = sf.lines.as_ref() {
                lines
                    .first()
                    .and_then(|line| line.get("pv"))
                    .and_then(Value::as_array)
                    .map(|arr| {
                        arr.iter()
                            .filter_map(Value::as_str)
                            .take(8)
                            .map(ToString::to_string)
                            .collect()
                    })
                    .unwrap_or_default()
            } else {
                Vec::new()
            };

            if !pv_moves.is_empty() {
                sf_lines.push(format!("Principal variation (PV): {}", pv_moves.join(" ")));
            }

            if !sf_lines.is_empty() {
                sections.push(format!(
                    "Hybrid Mode — Stockfish Engine Analysis (ground your candidate moves and explanation in this line):\n{}",
                    sf_lines.join("\n")
                ));
            }
        }
    } else {
        sections.push(
            "Mode: Pure AI Coach (no engine evaluation provided). Analyze the position independently from the FEN."
                .to_string(),
        );
    }

    sections.join("\n\n")
}

fn clean_upstream_error(body_text: &str, api_key: Option<&str>) -> String {
    let extracted = serde_json::from_str::<Value>(body_text)
        .ok()
        .and_then(|v| {
            v.get("error")
                .and_then(|e| {
                    e.get("message")
                        .and_then(Value::as_str)
                        .or_else(|| e.as_str())
                })
                .or_else(|| v.get("message").and_then(Value::as_str))
                .map(ToString::to_string)
        })
        .unwrap_or_else(|| body_text.trim().to_string());

    let fallback = if extracted.is_empty() {
        "Upstream provider returned an error".to_string()
    } else {
        extracted
    };
    sanitize_error(&fallback, api_key)
}

/// Redact any API keys from error messages before returning or logging them.
pub fn sanitize_error(msg: &str, api_key: Option<&str>) -> String {
    let mut sanitized = msg.to_string();

    if let Some(key) = api_key.map(str::trim).filter(|k| k.len() >= 4) {
        sanitized = sanitized.replace(key, "[REDACTED]");
    }

    const PREFIXES: [&str; 6] = ["sk-ant-", "sk-or-", "sk-proj-", "sk-", "gsk_", "AIza"];
    for prefix in PREFIXES {
        while let Some(start) = sanitized.find(prefix) {
            let rest = &sanitized[start..];
            let end_offset = rest
                .find(|c: char| {
                    c.is_whitespace()
                        || matches!(
                            c,
                            '"' | '\'' | ',' | '}' | ']' | ')' | '&' | ';' | '<' | '>'
                        )
                })
                .unwrap_or(rest.len());
            sanitized.replace_range(start..start + end_offset, "[REDACTED]");
        }
    }

    sanitized
}

/// Query the upstream provider's models endpoint and return filtered chat models.
pub async fn list_models(
    client: &Client,
    req: &ModelsRequest,
) -> Result<ModelsResponse, AiError> {
    let api_key = req
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    if req.provider.requires_api_key() && api_key.is_none() {
        return Err(AiError::Validation(format!(
            "api_key is required for provider '{}'",
            req.provider.as_str()
        )));
    }

    let base_url = resolve_base_url(req.provider, req.base_url.as_deref())?;
    let url = build_models_url(req.provider, &base_url, api_key);

    let mut builder = client.get(&url);
    match req.provider {
        ProviderKind::Openai
        | ProviderKind::OpenaiCompatible
        | ProviderKind::Groq
        | ProviderKind::Openrouter => {
            if let Some(key) = api_key {
                builder = builder.bearer_auth(key);
            }
        }
        ProviderKind::Anthropic => {
            if let Some(key) = api_key {
                builder = builder
                    .header("x-api-key", key)
                    .header("anthropic-version", "2023-06-01");
            }
        }
        ProviderKind::Ollama | ProviderKind::Gemini => {}
    }

    let resp = builder
        .send()
        .await
        .map_err(|e| AiError::Network(sanitize_error(&e.to_string(), api_key)))?;

    let status = resp.status();
    let body_text = resp
        .text()
        .await
        .map_err(|e| AiError::Network(sanitize_error(&e.to_string(), api_key)))?;

    if !status.is_success() {
        return Err(AiError::Upstream {
            status: status.as_u16(),
            message: clean_upstream_error(&body_text, api_key),
        });
    }

    let json_val: Value = serde_json::from_str(&body_text).map_err(|e| AiError::Upstream {
        status: status.as_u16(),
        message: format!("Invalid JSON from provider: {e}"),
    })?;

    let models = parse_models_response(req.provider, &json_val);
    Ok(ModelsResponse { models })
}

pub fn parse_models_response(provider: ProviderKind, val: &Value) -> Vec<ModelInfo> {
    let provider_str = provider.as_str().to_string();
    let mut out = Vec::new();

    match provider {
        ProviderKind::Ollama => {
            if let Some(arr) = val.get("models").and_then(Value::as_array) {
                for item in arr {
                    if let Some(id) = item
                        .get("name")
                        .or_else(|| item.get("model"))
                        .and_then(Value::as_str)
                    {
                        if is_chat_model(id) {
                            out.push(ModelInfo {
                                id: id.to_string(),
                                name: id.to_string(),
                                provider: provider_str.clone(),
                            });
                        }
                    }
                }
            }
        }
        ProviderKind::Gemini => {
            if let Some(arr) = val.get("models").and_then(Value::as_array) {
                for item in arr {
                    let supports_gen = item
                        .get("supportedGenerationMethods")
                        .and_then(Value::as_array)
                        .map(|m| m.iter().any(|v| v.as_str() == Some("generateContent")))
                        .unwrap_or(true);
                    if !supports_gen {
                        continue;
                    }
                    if let Some(raw_name) = item.get("name").and_then(Value::as_str) {
                        let id = raw_name.strip_prefix("models/").unwrap_or(raw_name);
                        if is_chat_model(id) {
                            let display = item
                                .get("displayName")
                                .and_then(Value::as_str)
                                .unwrap_or(id);
                            out.push(ModelInfo {
                                id: id.to_string(),
                                name: display.to_string(),
                                provider: provider_str.clone(),
                            });
                        }
                    }
                }
            }
        }
        ProviderKind::Openai
        | ProviderKind::OpenaiCompatible
        | ProviderKind::Groq
        | ProviderKind::Openrouter
        | ProviderKind::Anthropic => {
            if let Some(arr) = val.get("data").and_then(Value::as_array) {
                for item in arr {
                    if let Some(id) = item.get("id").and_then(Value::as_str) {
                        if is_chat_model(id) {
                            let display = item
                                .get("display_name")
                                .or_else(|| item.get("name"))
                                .and_then(Value::as_str)
                                .unwrap_or(id);
                            out.push(ModelInfo {
                                id: id.to_string(),
                                name: display.to_string(),
                                provider: provider_str.clone(),
                            });
                        }
                    }
                }
            }
        }
    }

    out
}

pub type SseStream = Pin<Box<dyn Stream<Item = Result<String, std::io::Error>> + Send>>;

/// Stream chat completions from any of the 7 providers, normalized to SSE:
/// `data: {"delta":"..."}\n\n` followed by `data: [DONE]\n\n`.
pub async fn stream_chat(
    client: &Client,
    req: &ChatStreamRequest,
) -> Result<SseStream, AiError> {
    if req.model.trim().is_empty() {
        return Err(AiError::Validation("model must not be empty".to_string()));
    }
    if req.messages.is_empty() {
        return Err(AiError::Validation(
            "messages must not be empty".to_string(),
        ));
    }

    let api_key = req
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    if req.provider.requires_api_key() && api_key.is_none() {
        return Err(AiError::Validation(format!(
            "api_key is required for provider '{}'",
            req.provider.as_str()
        )));
    }

    let base_url = resolve_base_url(req.provider, req.base_url.as_deref())?;
    let url = build_chat_url(req.provider, &base_url, &req.model, api_key);
    let payload = build_chat_payload(req);

    let mut builder = client.post(&url).json(&payload);
    match req.provider {
        ProviderKind::Openai
        | ProviderKind::OpenaiCompatible
        | ProviderKind::Groq
        | ProviderKind::Openrouter => {
            if let Some(key) = api_key {
                builder = builder.bearer_auth(key);
            }
        }
        ProviderKind::Anthropic => {
            if let Some(key) = api_key {
                builder = builder
                    .header("x-api-key", key)
                    .header("anthropic-version", "2023-06-01");
            }
        }
        ProviderKind::Ollama | ProviderKind::Gemini => {}
    }

    let resp = builder
        .send()
        .await
        .map_err(|e| AiError::Network(sanitize_error(&e.to_string(), api_key)))?;

    let status = resp.status();
    if !status.is_success() {
        let body_text = resp
            .text()
            .await
            .unwrap_or_else(|e| format!("Failed reading error body: {e}"));
        return Err(AiError::Upstream {
            status: status.as_u16(),
            message: clean_upstream_error(&body_text, api_key),
        });
    }

    let provider = req.provider;
    let owned_key = api_key.map(ToString::to_string);
    let byte_stream = resp.bytes_stream();

    let stream = futures_util::stream::unfold(
        (byte_stream, String::new(), false, provider, owned_key),
        |(mut byte_stream, mut buffer, done, provider, owned_key)| async move {
            if done {
                return None;
            }
            loop {
                if let Some(nl_idx) = buffer.find('\n') {
                    let line = buffer[..nl_idx].trim_end_matches('\r').to_string();
                    buffer.drain(..=nl_idx);

                    if let Some(delta) = parse_stream_line(provider, &line) {
                        let event = format_sse_delta(&delta);
                        return Some((
                            Ok(event),
                            (byte_stream, buffer, false, provider, owned_key),
                        ));
                    }
                    continue;
                }

                match byte_stream.next().await {
                    Some(Ok(chunk)) => {
                        buffer.push_str(&String::from_utf8_lossy(&chunk));
                    }
                    Some(Err(e)) => {
                        let safe_err = sanitize_error(&e.to_string(), owned_key.as_deref());
                        let err_event = format!(
                            "data: {}\n\ndata: [DONE]\n\n",
                            json!({ "error": safe_err })
                        );
                        return Some((
                            Ok(err_event),
                            (byte_stream, buffer, true, provider, owned_key),
                        ));
                    }
                    None => {
                        // Process any trailing buffered line before emitting [DONE]
                        let tail = buffer.trim().to_string();
                        buffer.clear();
                        if !tail.is_empty() {
                            if let Some(delta) = parse_stream_line(provider, &tail) {
                                let event = format!("{}data: [DONE]\n\n", format_sse_delta(&delta));
                                return Some((
                                    Ok(event),
                                    (byte_stream, buffer, true, provider, owned_key),
                                ));
                            }
                        }
                        return Some((
                            Ok("data: [DONE]\n\n".to_string()),
                            (byte_stream, buffer, true, provider, owned_key),
                        ));
                    }
                }
            }
        },
    );

    Ok(Box::pin(stream))
}

fn build_chat_payload(req: &ChatStreamRequest) -> Value {
    let coach_prompt = build_coach_system_prompt(req);
    let mut effective_messages = Vec::with_capacity(req.messages.len() + 1);
    effective_messages.push(ChatMessage {
        role: "system".to_string(),
        content: coach_prompt,
    });
    for m in &req.messages {
        effective_messages.push(m.clone());
    }

    match req.provider {
        ProviderKind::Openai
        | ProviderKind::OpenaiCompatible
        | ProviderKind::Groq
        | ProviderKind::Openrouter => {
            let mut obj = json!({
                "model": req.model,
                "messages": effective_messages,
                "stream": true,
            });
            if let Some(t) = req.temperature {
                obj["temperature"] = json!(t);
            }
            if let Some(max) = req.max_tokens {
                obj["max_tokens"] = json!(max);
            }
            obj
        }
        ProviderKind::Ollama => {
            let mut obj = json!({
                "model": req.model,
                "messages": effective_messages,
                "stream": true,
            });
            if let Some(t) = req.temperature {
                obj["options"] = json!({ "temperature": t });
            }
            obj
        }
        ProviderKind::Anthropic => {
            let mut system_parts = Vec::new();
            let mut msgs = Vec::new();
            for m in &effective_messages {
                if m.role == "system" {
                    system_parts.push(m.content.as_str());
                } else {
                    let role = if m.role == "assistant" {
                        "assistant"
                    } else {
                        "user"
                    };
                    msgs.push(json!({ "role": role, "content": m.content }));
                }
            }
            let mut obj = json!({
                "model": req.model,
                "max_tokens": req.max_tokens.unwrap_or(1024),
                "messages": msgs,
                "stream": true,
            });
            if !system_parts.is_empty() {
                obj["system"] = json!(system_parts.join("\n\n"));
            }
            if let Some(t) = req.temperature {
                obj["temperature"] = json!(t);
            }
            obj
        }
        ProviderKind::Gemini => {
            let mut system_parts = Vec::new();
            let mut contents = Vec::new();
            for m in &effective_messages {
                if m.role == "system" {
                    system_parts.push(m.content.as_str());
                } else {
                    let role = if m.role == "assistant" {
                        "model"
                    } else {
                        "user"
                    };
                    contents.push(json!({
                        "role": role,
                        "parts": [{ "text": m.content }]
                    }));
                }
            }
            let mut obj = json!({ "contents": contents });
            if !system_parts.is_empty() {
                obj["systemInstruction"] = json!({
                    "parts": [{ "text": system_parts.join("\n\n") }]
                });
            }
            if req.temperature.is_some() || req.max_tokens.is_some() {
                let mut gen_cfg = serde_json::Map::new();
                if let Some(t) = req.temperature {
                    gen_cfg.insert("temperature".to_string(), json!(t));
                }
                if let Some(max) = req.max_tokens {
                    gen_cfg.insert("maxOutputTokens".to_string(), json!(max));
                }
                obj["generationConfig"] = Value::Object(gen_cfg);
            }
            obj
        }
    }
}

pub fn format_sse_delta(delta: &str) -> String {
    format!("data: {}\n\n", json!({ "delta": delta }))
}

pub fn parse_stream_line(provider: ProviderKind, line: &str) -> Option<String> {
    match provider {
        ProviderKind::Openai
        | ProviderKind::OpenaiCompatible
        | ProviderKind::Groq
        | ProviderKind::Openrouter => parse_openai_sse_line(line),
        ProviderKind::Anthropic => parse_anthropic_sse_line(line),
        ProviderKind::Gemini => parse_gemini_sse_line(line),
        ProviderKind::Ollama => parse_ollama_ndjson_line(line),
    }
}

pub fn parse_openai_sse_line(line: &str) -> Option<String> {
    let payload = line.trim().strip_prefix("data:")?.trim();
    if payload.is_empty() || payload == "[DONE]" {
        return None;
    }
    let val: Value = serde_json::from_str(payload).ok()?;
    let text = val
        .get("choices")?
        .get(0)?
        .get("delta")?
        .get("content")?
        .as_str()?;
    if text.is_empty() {
        None
    } else {
        Some(text.to_string())
    }
}

pub fn parse_anthropic_sse_line(line: &str) -> Option<String> {
    let payload = line.trim().strip_prefix("data:")?.trim();
    if payload.is_empty() || payload == "[DONE]" {
        return None;
    }
    let val: Value = serde_json::from_str(payload).ok()?;
    if val.get("type")?.as_str()? != "content_block_delta" {
        return None;
    }
    let text = val.get("delta")?.get("text")?.as_str()?;
    if text.is_empty() {
        None
    } else {
        Some(text.to_string())
    }
}

pub fn parse_gemini_sse_line(line: &str) -> Option<String> {
    let payload = line.trim().strip_prefix("data:")?.trim();
    if payload.is_empty() || payload == "[DONE]" {
        return None;
    }
    let val: Value = serde_json::from_str(payload).ok()?;
    let parts = val
        .get("candidates")?
        .get(0)?
        .get("content")?
        .get("parts")?
        .as_array()?;
    let mut combined = String::new();
    for part in parts {
        if let Some(t) = part.get("text").and_then(Value::as_str) {
            combined.push_str(t);
        }
    }
    if combined.is_empty() {
        None
    } else {
        Some(combined)
    }
}

pub fn parse_ollama_ndjson_line(line: &str) -> Option<String> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return None;
    }
    let val: Value = serde_json::from_str(trimmed).ok()?;
    let text = val.get("message")?.get("content")?.as_str()?;
    if text.is_empty() {
        None
    } else {
        Some(text.to_string())
    }
}
