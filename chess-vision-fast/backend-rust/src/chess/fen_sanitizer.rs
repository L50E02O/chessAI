use serde::{Deserialize, Serialize};
use shakmaty::fen::Fen;
use shakmaty::{CastlingMode, Chess, EnPassantMode, Position, PositionErrorKinds};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SanitizeResult {
    pub ok: bool,
    pub fen: Option<String>,
    pub warnings: Vec<String>,
    pub error_code: Option<String>,
    pub error: Option<String>,
    pub status: Option<String>,
}

impl SanitizeResult {
    fn err(code: &str, msg: impl Into<String>) -> Self {
        Self {
            ok: false,
            fen: None,
            warnings: Vec::new(),
            error_code: Some(code.to_string()),
            error: Some(msg.into()),
            status: None,
        }
    }
}

/// Sanitize and strictly validate a FEN string using `shakmaty`.
///
/// - Pads incomplete FENs (1..=5 fields) with default fields (`w - - 0 1`) and records a warning.
/// - Attempts to repair pawns on the backrank if a piece deficit exists; rejects if unrecoverable.
/// - Prunes impossible castling rights (when king or corresponding rook is missing) with a warning.
/// - Never mutates valid castling or en passant fields.
/// - Rejects `OPPOSITE_CHECK`, `MISSING_KING`, `TOO_MANY_KINGS`, invalid en passant, and garbage FENs.
pub fn sanitize_fen(raw_fen: &str) -> SanitizeResult {
    match parse_and_sanitize(raw_fen) {
        Ok((_, res)) => res,
        Err(res) => res,
    }
}

/// Sanitize and validate a FEN, returning both the parsed `Chess` position and the `SanitizeResult`.
pub fn parse_and_sanitize(raw_fen: &str) -> Result<(Chess, SanitizeResult), SanitizeResult> {
    let trimmed = raw_fen.trim();
    if trimmed.is_empty() {
        return Err(SanitizeResult::err("INVALID_FEN", "FEN string is empty"));
    }

    let raw_parts: Vec<&str> = trimmed.split_whitespace().collect();
    if raw_parts.is_empty() || raw_parts.len() > 6 {
        return Err(SanitizeResult::err(
            "INVALID_FEN",
            format!("Expected 1 to 6 FEN fields, found {}", raw_parts.len()),
        ));
    }

    let mut warnings: Vec<String> = Vec::new();
    let defaults = ["", "w", "-", "-", "0", "1"];
    let mut parts: Vec<String> = raw_parts.iter().map(|s| (*s).to_string()).collect();

    if parts.len() < 6 {
        let missing = 6 - parts.len();
        for default_val in defaults.iter().skip(parts.len()) {
            parts.push((*default_val).to_string());
        }
        warnings.push(format!(
            "Incomplete FEN: padded {missing} missing field(s) with defaults (w - - 0 1)"
        ));
    }

    // Parse board into 8x8 grid (row 0 = rank 8, row 7 = rank 1)
    let mut grid = parse_board_grid(&parts[0])?;

    // Check king counts before anything else
    let mut white_kings = 0usize;
    let mut black_kings = 0usize;
    for row in &grid {
        for cell in row {
            match cell {
                Some('K') => white_kings += 1,
                Some('k') => black_kings += 1,
                _ => {}
            }
        }
    }

    if white_kings == 0 || black_kings == 0 {
        return Err(SanitizeResult::err(
            "MISSING_KING",
            "Position must contain both a White king and a Black king",
        ));
    }
    if white_kings > 1 || black_kings > 1 {
        return Err(SanitizeResult::err(
            "TOO_MANY_KINGS",
            "Position cannot contain more than one king of the same color",
        ));
    }

    // Repair pawns on backrank if deficit exists
    repair_backrank_pawns(&mut grid, &mut warnings)?;

    // Validate turn field
    if parts[1] != "w" && parts[1] != "b" {
        return Err(SanitizeResult::err(
            "INVALID_FEN",
            format!("Invalid active color '{}': expected 'w' or 'b'", parts[1]),
        ));
    }

    // Validate & prune impossible castling rights
    parts[2] = prune_castling(&grid, &parts[2], &mut warnings)?;

    // Validate halfmove & fullmove clocks
    if parts[4].parse::<u32>().is_err() {
        return Err(SanitizeResult::err(
            "INVALID_FEN",
            format!("Invalid halfmove clock '{}'", parts[4]),
        ));
    }
    match parts[5].parse::<u32>() {
        Ok(n) if n >= 1 => {}
        _ => {
            return Err(SanitizeResult::err(
                "INVALID_FEN",
                format!("Invalid fullmove number '{}'", parts[5]),
            ));
        }
    }

    let board_str = grid_to_fen_board(&grid);
    let assembled = format!(
        "{} {} {} {} {} {}",
        board_str, parts[1], parts[2], parts[3], parts[4], parts[5]
    );

    let parsed_fen: Fen = assembled.parse().map_err(|e| {
        SanitizeResult::err("INVALID_FEN", format!("Failed to parse FEN syntax: {e}"))
    })?;

    let pos: Chess = parsed_fen
        .into_position(CastlingMode::Standard)
        .map_err(|err| {
            let kinds = err.kinds();
            if kinds.contains(PositionErrorKinds::OPPOSITE_CHECK) {
                SanitizeResult::err(
                    "OPPOSITE_CHECK",
                    "Illegal position: opponent king is already in check",
                )
            } else if kinds.contains(PositionErrorKinds::MISSING_KING) {
                SanitizeResult::err("MISSING_KING", "Position is missing a king")
            } else if kinds.contains(PositionErrorKinds::TOO_MANY_KINGS) {
                SanitizeResult::err("TOO_MANY_KINGS", "Position has too many kings")
            } else {
                SanitizeResult::err("INVALID_FEN", format!("Illegal chess position: {err}"))
            }
        })?;

    let status = if pos.is_checkmate() {
        "checkmate"
    } else if pos.is_stalemate() {
        "stalemate"
    } else {
        "ongoing"
    };

    // Re-serialize cleanly using shakmaty while preserving legal en passant squares
    let canonical_fen = Fen::from_position(pos.clone(), EnPassantMode::Legal).to_string();

    let result = SanitizeResult {
        ok: true,
        fen: Some(canonical_fen),
        warnings,
        error_code: None,
        error: None,
        status: Some(status.to_string()),
    };

    Ok((pos, result))
}

fn parse_board_grid(board_str: &str) -> Result<[[Option<char>; 8]; 8], SanitizeResult> {
    let ranks: Vec<&str> = board_str.split('/').collect();
    if ranks.len() != 8 {
        return Err(SanitizeResult::err(
            "INVALID_FEN",
            format!("Expected 8 ranks in board placement, found {}", ranks.len()),
        ));
    }

    let mut grid = [[None; 8]; 8];
    for (r, rank) in ranks.iter().enumerate() {
        let mut c = 0usize;
        for ch in rank.chars() {
            if let Some(digit) = ch.to_digit(10) {
                if !(1..=8).contains(&digit) {
                    return Err(SanitizeResult::err(
                        "INVALID_FEN",
                        format!("Invalid digit '{ch}' in rank {}", 8 - r),
                    ));
                }
                c += digit as usize;
                if c > 8 {
                    return Err(SanitizeResult::err(
                        "INVALID_FEN",
                        format!("Rank {} exceeds 8 files", 8 - r),
                    ));
                }
            } else if matches!(
                ch,
                'P' | 'N' | 'B' | 'R' | 'Q' | 'K' | 'p' | 'n' | 'b' | 'r' | 'q' | 'k'
            ) {
                if c >= 8 {
                    return Err(SanitizeResult::err(
                        "INVALID_FEN",
                        format!("Rank {} exceeds 8 files", 8 - r),
                    ));
                }
                grid[r][c] = Some(ch);
                c += 1;
            } else {
                return Err(SanitizeResult::err(
                    "INVALID_FEN",
                    format!("Invalid piece character '{ch}' in board placement"),
                ));
            }
        }
        if c != 8 {
            return Err(SanitizeResult::err(
                "INVALID_FEN",
                format!("Rank {} has {c} files instead of 8", 8 - r),
            ));
        }
    }

    Ok(grid)
}

fn grid_to_fen_board(grid: &[[Option<char>; 8]; 8]) -> String {
    let mut ranks = Vec::with_capacity(8);
    for row in grid {
        let mut rank_str = String::with_capacity(8);
        let mut empty = 0u8;
        for cell in row {
            match cell {
                Some(ch) => {
                    if empty > 0 {
                        rank_str.push(char::from(b'0' + empty));
                        empty = 0;
                    }
                    rank_str.push(*ch);
                }
                None => empty += 1,
            }
        }
        if empty > 0 {
            rank_str.push(char::from(b'0' + empty));
        }
        ranks.push(rank_str);
    }
    ranks.join("/")
}

fn repair_backrank_pawns(
    grid: &mut [[Option<char>; 8]; 8],
    warnings: &mut Vec<String>,
) -> Result<(), SanitizeResult> {
    let mut white_total = 0usize;
    let mut black_total = 0usize;
    let mut white_queens = 0usize;
    let mut black_queens = 0usize;

    for row in grid.iter() {
        for cell in row {
            if let Some(ch) = cell {
                if ch.is_ascii_uppercase() {
                    white_total += 1;
                    if *ch == 'Q' {
                        white_queens += 1;
                    }
                } else {
                    black_total += 1;
                    if *ch == 'q' {
                        black_queens += 1;
                    }
                }
            }
        }
    }

    for &r in &[0usize, 7usize] {
        for c in 0..8 {
            match grid[r][c] {
                Some('P') => {
                    // Attempt repair only if there is a piece deficit (< 16 white pieces)
                    if white_total <= 16 {
                        let replacement = if white_queens == 0 {
                            white_queens += 1;
                            'Q'
                        } else {
                            'N'
                        };
                        grid[r][c] = Some(replacement);
                        warnings.push(format!(
                            "Repaired illegal white pawn on backrank ({}{}) to '{}'",
                            char::from(b'a' + c as u8),
                            8 - r,
                            replacement
                        ));
                    } else {
                        return Err(SanitizeResult::err(
                            "INVALID_FEN",
                            "Unrecoverable white pawn on backrank",
                        ));
                    }
                }
                Some('p') => {
                    if black_total <= 16 {
                        let replacement = if black_queens == 0 {
                            black_queens += 1;
                            'q'
                        } else {
                            'n'
                        };
                        grid[r][c] = Some(replacement);
                        warnings.push(format!(
                            "Repaired illegal black pawn on backrank ({}{}) to '{}'",
                            char::from(b'a' + c as u8),
                            8 - r,
                            replacement
                        ));
                    } else {
                        return Err(SanitizeResult::err(
                            "INVALID_FEN",
                            "Unrecoverable black pawn on backrank",
                        ));
                    }
                }
                _ => {}
            }
        }
    }

    Ok(())
}

fn prune_castling(
    grid: &[[Option<char>; 8]; 8],
    castling: &str,
    warnings: &mut Vec<String>,
) -> Result<String, SanitizeResult> {
    if castling == "-" {
        return Ok("-".to_string());
    }

    let mut kept = String::new();
    let mut pruned = String::new();

    for ch in castling.chars() {
        let allowed = match ch {
            'K' => grid[7][4] == Some('K') && grid[7][7] == Some('R'),
            'Q' => grid[7][4] == Some('K') && grid[7][0] == Some('R'),
            'k' => grid[0][4] == Some('k') && grid[0][7] == Some('r'),
            'q' => grid[0][4] == Some('k') && grid[0][0] == Some('r'),
            _ => {
                return Err(SanitizeResult::err(
                    "INVALID_FEN",
                    format!("Invalid castling right character '{ch}'"),
                ));
            }
        };

        if allowed {
            if !kept.contains(ch) {
                kept.push(ch);
            }
        } else {
            pruned.push(ch);
        }
    }

    if !pruned.is_empty() {
        warnings.push(format!(
            "Pruned impossible castling right(s): {pruned}"
        ));
    }

    if kept.is_empty() {
        Ok("-".to_string())
    } else {
        Ok(kept)
    }
}
