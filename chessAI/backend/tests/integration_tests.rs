use std::path::PathBuf;

use axum::body::Body;
use axum::http::{header, Method, Request, StatusCode};
use http_body_util::BodyExt;
use serde::Deserialize;
use serde_json::{json, Value};
use shakmaty::uci::UciMove;
use shakmaty::{Color, Position};
use tower::ServiceExt;

use chessai_backend::ai::providers::{
    build_chat_url, build_coach_system_prompt, build_models_url, is_chat_model,
    parse_anthropic_sse_line, parse_gemini_sse_line, parse_models_response,
    parse_ollama_ndjson_line, parse_openai_sse_line, resolve_base_url, sanitize_error,
    validate_base_url, ChatMessage, ChatStreamRequest, ProviderKind, StockfishContext,
};
use chessai_backend::chess::fen_sanitizer::{parse_and_sanitize, sanitize_fen};
use chessai_backend::chess::stockfish::{format_score_text, normalize_score_to_white, Score};
use chessai_backend::config::AppConfig;
use chessai_backend::{build_router, AppState};

#[derive(Debug, Deserialize)]
struct GoldenDataset {
    positions: Vec<GoldenPosition>,
}

#[derive(Debug, Deserialize)]
struct GoldenPosition {
    id: String,
    fen: String,
    valid: bool,
    expected_turn: Option<String>,
    expected_castling: Option<String>,
    expected_en_passant: Option<String>,
    expected_legal_moves_count: Option<usize>,
    expected_in_check: Option<bool>,
    expected_status: Option<String>,
    expected_is_draw: Option<bool>,
    expected_draw_reason: Option<String>,
    expected_legal_uci_includes: Option<Vec<String>>,
    expected_sanitized_fen: Option<String>,
    expected_warnings_min: Option<usize>,
    expected_error_code: Option<String>,
    expected_best_uci: Option<String>,
    expected_best_san: Option<String>,
    expected_mate_sign: Option<i32>,
}

fn load_golden_dataset() -> GoldenDataset {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let path = manifest_dir.join("../../tests/fixtures/golden_positions.json");
    let raw = std::fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("Failed to read golden dataset at {}: {e}", path.display()));
    serde_json::from_str(&raw).expect("Failed to parse golden_positions.json")
}

#[test]
fn golden_positions_fen_invariants() {
    let dataset = load_golden_dataset();
    assert!(
        dataset.positions.len() >= 21,
        "Expected at least 21 golden positions, found {}",
        dataset.positions.len()
    );

    for pos_case in &dataset.positions {
        let res = sanitize_fen(&pos_case.fen);
        assert_eq!(
            res.ok, pos_case.valid,
            "Position '{}' validity mismatch: got {:?}",
            pos_case.id, res
        );

        if !pos_case.valid {
            if let Some(expected_code) = &pos_case.expected_error_code {
                assert_eq!(
                    res.error_code.as_deref(),
                    Some(expected_code.as_str()),
                    "Position '{}' error_code mismatch",
                    pos_case.id
                );
            }
            continue;
        }

        if let Some(expected_fen) = &pos_case.expected_sanitized_fen {
            assert_eq!(
                res.fen.as_deref(),
                Some(expected_fen.as_str()),
                "Position '{}' sanitized FEN mismatch",
                pos_case.id
            );
        }

        if let Some(min_w) = pos_case.expected_warnings_min {
            assert!(
                res.warnings.len() >= min_w,
                "Position '{}' expected >= {} warnings, got {:?}",
                pos_case.id,
                min_w,
                res.warnings
            );
        }

        if let Some(expected_status) = &pos_case.expected_status {
            assert_eq!(
                res.status.as_deref(),
                Some(expected_status.as_str()),
                "Position '{}' status mismatch",
                pos_case.id
            );
        }

        let (chess_pos, _) = parse_and_sanitize(&pos_case.fen).unwrap_or_else(|e| {
            panic!(
                "Position '{}' failed parse_and_sanitize: {:?}",
                pos_case.id, e
            )
        });
        let final_fen = res.fen.as_deref().unwrap();
        let fields: Vec<&str> = final_fen.split_whitespace().collect();
        assert_eq!(
            fields.len(),
            6,
            "Position '{}' must have 6 FEN fields",
            pos_case.id
        );

        if let Some(turn) = &pos_case.expected_turn {
            let actual_turn = if chess_pos.turn() == Color::White {
                "w"
            } else {
                "b"
            };
            assert_eq!(
                actual_turn, turn,
                "Position '{}' turn mismatch",
                pos_case.id
            );
        }

        if let Some(castling) = &pos_case.expected_castling {
            assert_eq!(
                fields[2], castling,
                "Position '{}' castling rights mutated! got '{}'",
                pos_case.id, fields[2]
            );
        }

        if let Some(ep) = &pos_case.expected_en_passant {
            assert_eq!(
                fields[3], ep,
                "Position '{}' en passant square mutated! got '{}'",
                pos_case.id, fields[3]
            );
        }

        if let Some(count) = pos_case.expected_legal_moves_count {
            assert_eq!(
                chess_pos.legal_moves().len(),
                count,
                "Position '{}' legal moves count mismatch",
                pos_case.id
            );
        }

        if let Some(in_check) = pos_case.expected_in_check {
            assert_eq!(
                chess_pos.is_check(),
                in_check,
                "Position '{}' is_check mismatch",
                pos_case.id
            );
        }

        if let Some(expected_status) = &pos_case.expected_status {
            match expected_status.as_str() {
                "checkmate" => assert!(
                    chess_pos.is_checkmate(),
                    "Position '{}' expected shakmaty is_checkmate() == true",
                    pos_case.id
                ),
                "stalemate" => assert!(
                    chess_pos.is_stalemate(),
                    "Position '{}' expected shakmaty is_stalemate() == true",
                    pos_case.id
                ),
                _ => {
                    assert!(
                        !chess_pos.is_checkmate() && !chess_pos.is_stalemate(),
                        "Position '{}' expected ongoing (neither checkmate nor stalemate)",
                        pos_case.id
                    );
                }
            }
        }

        if let Some(expected_draw_reason) = &pos_case.expected_draw_reason {
            match expected_draw_reason.as_str() {
                "insufficient_material" => assert!(
                    chess_pos.is_insufficient_material(),
                    "Position '{}' expected shakmaty is_insufficient_material() == true",
                    pos_case.id
                ),
                "stalemate" => assert!(
                    chess_pos.is_stalemate(),
                    "Position '{}' expected shakmaty is_stalemate() == true",
                    pos_case.id
                ),
                "fifty_move_rule" => assert!(
                    chess_pos.halfmoves() >= 100,
                    "Position '{}' expected halfmoves >= 100, got {}",
                    pos_case.id,
                    chess_pos.halfmoves()
                ),
                other => panic!(
                    "Unhandled expected_draw_reason '{}' for position '{}'",
                    other, pos_case.id
                ),
            }
        }

        if let Some(expected_is_draw) = pos_case.expected_is_draw {
            let actual_is_draw = chess_pos.is_stalemate()
                || chess_pos.is_insufficient_material()
                || chess_pos.halfmoves() >= 100;
            assert_eq!(
                actual_is_draw, expected_is_draw,
                "Position '{}' expected_is_draw mismatch (stalemate={}, insufficient={}, halfmoves={})",
                pos_case.id,
                chess_pos.is_stalemate(),
                chess_pos.is_insufficient_material(),
                chess_pos.halfmoves()
            );
        }

        if let Some(expected_ucis) = &pos_case.expected_legal_uci_includes {
            let legal_ucis: Vec<String> = chess_pos
                .legal_moves()
                .iter()
                .map(|m| UciMove::from_standard(m).to_string())
                .collect();
            for expected_uci in expected_ucis {
                assert!(
                    legal_ucis.contains(expected_uci),
                    "Position '{}' missing expected legal move '{}' in {:?}",
                    pos_case.id,
                    expected_uci,
                    legal_ucis
                );
            }
        }
    }
}

#[test]
fn fen_sanitizer_prunes_impossible_castling_and_repairs_backrank_pawn() {
    // Missing h1 rook -> K must be pruned while Qkq remain
    let res = sanitize_fen("r3k2r/8/8/8/8/8/8/R3K3 w KQkq - 0 1");
    assert!(res.ok);
    assert_eq!(
        res.fen.as_deref(),
        Some("r3k2r/8/8/8/8/8/8/R3K3 w Qkq - 0 1")
    );
    assert!(!res.warnings.is_empty());

    // White pawn on rank 8 with deficit (black king not on rank 8) -> repaired to Q with warning
    let repaired = sanitize_fen("4P3/6k1/8/8/8/8/8/4K3 w - - 0 1");
    assert!(
        repaired.ok,
        "Expected repairable backrank pawn: {:?}",
        repaired
    );
    assert!(repaired.fen.unwrap().starts_with("4Q3/"));
    assert!(!repaired.warnings.is_empty());
}

#[test]
fn ai_providers_urls_filters_parsers_and_redaction() {
    // Base URL validation
    assert!(validate_base_url("https://api.openai.com/v1/").is_ok());
    assert!(validate_base_url("http://localhost:11434").is_ok());
    assert!(validate_base_url("ftp://example.com").is_err());
    assert!(validate_base_url("file:///etc/passwd").is_err());
    assert!(validate_base_url("javascript:alert(1)").is_err());
    assert!(validate_base_url("https://bad host/v1").is_err());

    // All 7 providers URL resolution & builders
    assert_eq!(
        build_models_url(
            ProviderKind::Openai,
            &resolve_base_url(ProviderKind::Openai, None).unwrap(),
            Some("sk-test")
        ),
        "https://api.openai.com/v1/models"
    );
    assert_eq!(
        build_chat_url(
            ProviderKind::OpenaiCompatible,
            &resolve_base_url(
                ProviderKind::OpenaiCompatible,
                Some("http://localhost:8080/v1")
            )
            .unwrap(),
            "local-model",
            None
        ),
        "http://localhost:8080/v1/chat/completions"
    );
    assert!(resolve_base_url(ProviderKind::OpenaiCompatible, None).is_err());
    assert_eq!(
        build_models_url(
            ProviderKind::Groq,
            &resolve_base_url(ProviderKind::Groq, None).unwrap(),
            Some("gsk_test")
        ),
        "https://api.groq.com/openai/v1/models"
    );
    assert_eq!(
        build_chat_url(
            ProviderKind::Openrouter,
            &resolve_base_url(ProviderKind::Openrouter, None).unwrap(),
            "openai/gpt-4o",
            Some("sk-or-test")
        ),
        "https://openrouter.ai/api/v1/chat/completions"
    );
    assert_eq!(
        build_models_url(
            ProviderKind::Ollama,
            &resolve_base_url(ProviderKind::Ollama, None).unwrap(),
            None
        ),
        "http://localhost:11434/api/tags"
    );
    assert_eq!(
        build_chat_url(
            ProviderKind::Ollama,
            &resolve_base_url(ProviderKind::Ollama, None).unwrap(),
            "llama3.2",
            None
        ),
        "http://localhost:11434/api/chat"
    );
    assert_eq!(
        build_chat_url(
            ProviderKind::Anthropic,
            &resolve_base_url(ProviderKind::Anthropic, None).unwrap(),
            "claude-3-7-sonnet-20250219",
            Some("sk-ant-test")
        ),
        "https://api.anthropic.com/v1/messages"
    );
    assert_eq!(
        build_chat_url(
            ProviderKind::Gemini,
            &resolve_base_url(ProviderKind::Gemini, None).unwrap(),
            "gemini-2.5-flash",
            Some("AIzaTestKey")
        ),
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse&key=AIzaTestKey"
    );

    // Model filtering
    assert!(is_chat_model("gpt-4o"));
    assert!(is_chat_model("claude-3-7-sonnet-20250219"));
    assert!(is_chat_model("gemini-2.5-flash"));
    assert!(is_chat_model("llama-3.3-70b-versatile"));
    assert!(is_chat_model("meta-llama/llama-3.3-70b-instruct:free"));
    assert!(!is_chat_model("text-embedding-3-large"));
    assert!(!is_chat_model("whisper-1"));
    assert!(!is_chat_model("tts-1-hd"));
    assert!(!is_chat_model("dall-e-3"));
    assert!(!is_chat_model("omni-moderation-latest"));
    assert!(!is_chat_model("llama-guard-3-8b"));
    assert!(!is_chat_model("scaledown/toolcall:free"));
    assert!(!is_chat_model("vendor/my-tool-call-model"));

    let parsed_openai = parse_models_response(
        ProviderKind::Openai,
        &json!({
            "data": [
                { "id": "gpt-4o" },
                { "id": "text-embedding-3-small" },
                { "id": "whisper-1" },
                { "id": "scaledown/toolcall:free" },
                { "id": "vendor/my-tool-call-model" }
            ]
        }),
    );
    assert_eq!(parsed_openai.len(), 1);
    assert_eq!(parsed_openai[0].id, "gpt-4o");

    // SSE & NDJSON chunk parsers
    assert_eq!(
        parse_openai_sse_line(r#"data: {"choices":[{"delta":{"content":"Nf3"}}]}"#).as_deref(),
        Some("Nf3")
    );
    assert_eq!(parse_openai_sse_line("data: [DONE]"), None);
    assert_eq!(
        parse_anthropic_sse_line(
            r#"data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"e4 is strong"}}"#
        )
        .as_deref(),
        Some("e4 is strong")
    );
    assert_eq!(
        parse_gemini_sse_line(
            r#"data: {"candidates":[{"content":{"parts":[{"text":"Control the center"}]}}]}"#
        )
        .as_deref(),
        Some("Control the center")
    );
    assert_eq!(
        parse_ollama_ndjson_line(r#"{"message":{"role":"assistant","content":"Castling soon"}}"#)
            .as_deref(),
        Some("Castling soon")
    );

    // Secret redaction
    let leaky = "Auth failed for sk-1234567890abcdef and gsk_secret999 and AIzaSyDummyKey123 and sk-ant-api03-xyz and my_custom_secret";
    let clean = sanitize_error(leaky, Some("my_custom_secret"));
    assert!(!clean.contains("sk-1234567890abcdef"));
    assert!(!clean.contains("gsk_secret999"));
    assert!(!clean.contains("AIzaSyDummyKey123"));
    assert!(!clean.contains("sk-ant-api03-xyz"));
    assert!(!clean.contains("my_custom_secret"));
    assert!(clean.contains("[REDACTED]"));
}

#[test]
fn score_normalization_and_formatting() {
    // Black to move with +150 cp means Black is ahead -> White perspective is -150 cp (-1.50)
    let (cp, mate) = normalize_score_to_white(Some(150), None, true);
    assert_eq!(cp, Some(-150));
    assert_eq!(mate, None);
    assert_eq!(format_score_text(&Score { cp, mate }), "-1.50");

    // Black to move with mate in 1 -> White perspective is -M1
    let (cp2, mate2) = normalize_score_to_white(None, Some(1), true);
    assert_eq!(cp2, None);
    assert_eq!(mate2, Some(-1));
    assert_eq!(
        format_score_text(&Score {
            cp: cp2,
            mate: mate2
        }),
        "-M1"
    );

    // White to move with mate in 1 -> M1
    assert_eq!(
        format_score_text(&Score {
            cp: None,
            mate: Some(1)
        }),
        "M1"
    );
}

async fn read_json(resp: axum::response::Response) -> Value {
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    serde_json::from_slice(&bytes).expect("Response body should be valid JSON")
}

#[tokio::test]
async fn router_health_validate_best_move_ai_and_cors() {
    let state = AppState::from_config(AppConfig::default());
    let app = build_router(state);

    // 1. GET /health
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/health")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body = read_json(resp).await;
    assert_eq!(body["status"], "ok");
    assert_eq!(body["service"], "ChessAI");
    assert_eq!(body["backend"], "rust");

    // 2. POST /api/validate_fen (valid)
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/validate_fen")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    json!({ "fen": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" })
                        .to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body = read_json(resp).await;
    assert_eq!(body["valid"], true);
    assert_eq!(body["status"], "ongoing");

    // 3. POST /api/validate_fen (illegal opposite check -> 422)
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/validate_fen")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    json!({ "fen": "4k3/4Q3/8/8/8/8/8/4K3 w - - 0 1" }).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let body = read_json(resp).await;
    assert_eq!(body["valid"], false);
    assert_eq!(body["error_code"], "OPPOSITE_CHECK");

    // 4. POST /api/best_move (illegal FEN -> HTTP 422)
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/best_move")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    json!({ "fen": "8/8/8/8/8/8/8/4K3 w - - 0 1" }).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let body = read_json(resp).await;
    assert_eq!(body["error_code"], "MISSING_KING");

    // 5. POST /api/best_move (stalemate -> HTTP 200 graceful draw without crashing Stockfish)
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/best_move")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    json!({ "fen": "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1" }).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body = read_json(resp).await;
    assert_eq!(body["status"], "stalemate");
    assert!(body["uci"].is_null());

    // 6. POST /api/ai/models validation (missing api_key for openai -> 400)
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/ai/models")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(json!({ "provider": "openai" }).to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);

    // 7. POST /api/ai/models validation (invalid base_url scheme -> 400)
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/ai/models")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    json!({ "provider": "ollama", "base_url": "ftp://evil.local" }).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);

    // 8. CORS: allowed origin is reflected, disallowed origin is NOT allowed
    let resp_ok = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::OPTIONS)
                .uri("/health")
                .header(header::ORIGIN, "http://localhost:5173")
                .header(header::ACCESS_CONTROL_REQUEST_METHOD, "GET")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(
        resp_ok
            .headers()
            .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
            .and_then(|v| v.to_str().ok()),
        Some("http://localhost:5173")
    );

    let resp_bad = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::OPTIONS)
                .uri("/health")
                .header(header::ORIGIN, "https://evil.example.com")
                .header(header::ACCESS_CONTROL_REQUEST_METHOD, "GET")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert!(
        resp_bad
            .headers()
            .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
            .is_none(),
        "Disallowed origin must not receive Access-Control-Allow-Origin"
    );
    // 9. POST /api/stop returns 200 OK with {"stopped": true}
    let resp_stop = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/stop")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp_stop.status(), StatusCode::OK);
    let stop_body = read_json(resp_stop).await;
    assert_eq!(stop_body["stopped"], true);
}

#[test]
fn coach_system_prompt_mode_isolation_and_language() {
    let sf_ctx = StockfishContext {
        fen: Some("rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2".to_string()),
        depth: Some(15),
        best_move: Some("Nc6".to_string()),
        best_move_uci: Some("b8c6".to_string()),
        san: Some("Nc6".to_string()),
        uci: Some("b8c6".to_string()),
        score: Some(json!({ "cp": 25, "mate": null })),
        score_text: Some("+0.25".to_string()),
        evaluation_text: Some("Equal position (+0.25)".to_string()),
        pv: Some(vec!["Nc6".to_string(), "Bb5".to_string(), "a6".to_string()]),
        lines: None,
    };

    // 1. Hybrid mode in English: MUST include Stockfish evaluation, best move, PV, and English instruction
    let hybrid_en_req = ChatStreamRequest {
        provider: ProviderKind::Openai,
        api_key: Some("sk-test".to_string()),
        base_url: None,
        model: "gpt-4o".to_string(),
        messages: vec![ChatMessage {
            role: "user".to_string(),
            content: "What should Black play?".to_string(),
        }],
        temperature: Some(0.3),
        max_tokens: None,
        fen: Some("rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2".to_string()),
        mode: Some("hybrid".to_string()),
        stockfish_context: Some(sf_ctx.clone()),
        language: Some("en".to_string()),
        recent_moves: Some(vec!["e4".to_string(), "e5".to_string(), "Nf3".to_string()]),
        game_status: Some("ongoing".to_string()),
    };

    let hybrid_en = build_coach_system_prompt(&hybrid_en_req);
    assert!(hybrid_en.contains("Respond strictly in English."));
    assert!(hybrid_en.contains("rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2"));
    assert!(hybrid_en.contains("Equal position (+0.25)"));
    assert!(hybrid_en.contains("Best move: Nc6"));
    assert!(hybrid_en.contains("Nc6 Bb5 a6"));
    assert!(hybrid_en.contains("Recent moves: e4 e5 Nf3"));
    assert!(hybrid_en.contains("Game status: ongoing"));

    // 2. AI mode in Spanish (even when stockfish_context is passed!): MUST exclude Stockfish data and use Spanish
    let ai_es_req = ChatStreamRequest {
        mode: Some("ai".to_string()),
        language: Some("es".to_string()),
        ..hybrid_en_req
    };

    let ai_es = build_coach_system_prompt(&ai_es_req);
    assert!(ai_es.contains("Respond strictly in Spanish"));
    assert!(!ai_es.contains("Respond strictly in English"));
    assert!(!ai_es.contains("Equal position (+0.25)"));
    assert!(!ai_es.contains("Best move: Nc6"));
    assert!(!ai_es.contains("Nc6 Bb5 a6"));
    assert!(!ai_es.contains("Stockfish"));
    assert!(ai_es.contains("Pure AI Coach"));
}

#[tokio::test]
async fn stockfish_golden_mate_in_one_when_binary_available() {
    let state = AppState::from_config(AppConfig::default());
    if state.stockfish.binary_path().is_none() {
        eprintln!("Skipping live Stockfish test: binary not found");
        return;
    }

    let info = state
        .stockfish
        .engine_info()
        .await
        .expect("engine_info should succeed when Stockfish is present");
    assert!(info.available);
    assert!(!info.name.is_empty());

    let dataset = load_golden_dataset();
    for pos in dataset
        .positions
        .iter()
        .filter(|p| p.expected_best_uci.is_some())
    {
        let analysis = state
            .stockfish
            .analyze_position(&pos.fen, None, Some(10))
            .await
            .unwrap_or_else(|e| panic!("Analysis failed for '{}': {e}", pos.id));

        assert_eq!(
            analysis.uci.as_deref(),
            pos.expected_best_uci.as_deref(),
            "Position '{}' best UCI mismatch",
            pos.id
        );
        assert_eq!(
            analysis.san.as_deref(),
            pos.expected_best_san.as_deref(),
            "Position '{}' best SAN mismatch",
            pos.id
        );
        if let Some(sign) = pos.expected_mate_sign {
            let mate = analysis
                .score
                .mate
                .unwrap_or_else(|| panic!("Position '{}' expected mate score", pos.id));
            assert_eq!(
                mate.signum(),
                sign,
                "Position '{}' mate sign mismatch: got {}",
                pos.id,
                mate
            );
        }
    }

    // Verify /api/context does NOT push recommended moves as played moves
    let app = build_router(state);
    let _ = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/best_move")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    json!({
                        "fen": "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1",
                        "depth": 8
                    })
                    .to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();

    let ctx_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/context")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let ctx = read_json(ctx_resp).await;
    assert_eq!(ctx["move_count"], 0);
    assert_eq!(ctx["moves"].as_array().unwrap().len(), 0);
}
