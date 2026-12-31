use std::io::Cursor;
use std::path::{Path, PathBuf};

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use image::imageops::FilterType;
use image::{DynamicImage, ImageFormat, Rgb, RgbImage, RgbaImage};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use tracing::warn;

const BOARD_SIZE: u32 = 480;
const CELL_SIZE: u32 = BOARD_SIZE / 8; // 60x60

const PIECE_SPECS: [(&str, char, bool); 12] = [
    ("wP.png", 'P', true),
    ("wN.png", 'N', true),
    ("wB.png", 'B', true),
    ("wR.png", 'R', true),
    ("wQ.png", 'Q', true),
    ("wK.png", 'K', true),
    ("bP.png", 'p', false),
    ("bN.png", 'n', false),
    ("bB.png", 'b', false),
    ("bR.png", 'r', false),
    ("bQ.png", 'q', false),
    ("bK.png", 'k', false),
];

#[derive(Debug, Error)]
pub enum DetectorError {
    #[error("Failed to decode image: {0}")]
    ImageDecode(String),
    #[error("Piece templates unavailable in '{0}'")]
    MissingTemplates(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SquareDetection {
    pub square: String,
    pub bbox: [u32; 4],
    pub piece: Option<String>,
    pub confidence: f32,
}

#[derive(Debug, Clone)]
pub struct DetectionOutput {
    pub fen: String,
    pub board_image: RgbImage,
    pub board_image_base64: String,
    pub squares: Vec<SquareDetection>,
    pub confidence: f32,
    pub orientation: String,
    pub error: Option<String>,
}

struct PieceTemplate {
    fen_char: char,
    is_white: bool,
    /// Grayscale intensities (0..255) on 60x60 grid
    luma: Vec<f32>,
    /// Alpha mask weights (0..1) on 60x60 grid
    mask: Vec<f32>,
    /// Mean intensity over masked pixels
    mean: f32,
    /// L2 norm of zero-mean masked template
    norm: f32,
}

pub struct BoardDetector {
    pieces_dir: PathBuf,
    templates: Vec<PieceTemplate>,
}

impl BoardDetector {
    pub fn new(pieces_dir: impl AsRef<Path>) -> Self {
        let dir = pieces_dir.as_ref().to_path_buf();
        let templates = load_templates(&dir);
        if templates.is_empty() {
            warn!(dir = %dir.display(), "No piece PNG templates found; CV detection will fail gracefully");
        }
        Self {
            pieces_dir: dir,
            templates,
        }
    }

    pub fn has_templates(&self) -> bool {
        self.templates.len() == 12
    }

    pub fn detect_bytes(
        &self,
        bytes: &[u8],
        orientation: Option<&str>,
    ) -> Result<DetectionOutput, DetectorError> {
        let dyn_img = image::load_from_memory(bytes)
            .map_err(|e| DetectorError::ImageDecode(e.to_string()))?;
        self.detect_image(&dyn_img, orientation)
    }

    pub fn detect_image(
        &self,
        img: &DynamicImage,
        orientation: Option<&str>,
    ) -> Result<DetectionOutput, DetectorError> {
        let board_rgb = extract_and_resize_board(img);
        let board_b64 = encode_rgb_png_base64(&board_rgb);

        if self.templates.is_empty() {
            return Err(DetectorError::MissingTemplates(
                self.pieces_dir.display().to_string(),
            ));
        }

        let (light_bg, dark_bg) = estimate_square_colors(&board_rgb);

        // Classify all 64 squares in image coordinates (r=0 top, c=0 left)
        let mut raw_grid: [[Option<(char, f32)>; 8]; 8] = [[None; 8]; 8];
        let mut total_conf = 0.0f32;
        let mut occupied_count = 0usize;

        for (r, row) in raw_grid.iter_mut().enumerate() {
            for (c, cell) in row.iter_mut().enumerate() {
                let is_light = (r + c) % 2 == 0;
                let bg = if is_light { light_bg } else { dark_bg };
                let (occupied, fg_ratio, fg_mean_luma) =
                    analyze_square_occupancy(&board_rgb, r, c, bg);

                if occupied {
                    if let Some((piece_ch, score)) =
                        self.classify_patch(&board_rgb, r, c, fg_mean_luma)
                    {
                        *cell = Some((piece_ch, score));
                        total_conf += score;
                        occupied_count += 1;
                    }
                } else {
                    // Confidence for empty square based on how clean it is
                    let empty_conf = (1.0 - fg_ratio * 2.0).clamp(0.5, 1.0);
                    total_conf += empty_conf;
                }
            }
        }

        let avg_confidence = if occupied_count == 0 {
            0.0
        } else {
            (total_conf / 64.0).clamp(0.0, 1.0)
        };

        // Determine orientation ("front" = w-bottom, "back" = w-top, "auto")
        let orient_req = orientation.unwrap_or("auto").trim().to_ascii_lowercase();
        let flip = match orient_req.as_str() {
            "back" | "w-top" | "black" => true,
            "front" | "w-bottom" | "white" => false,
            _ => should_flip_auto(&raw_grid),
        };
        let resolved_orientation = if flip { "w-top" } else { "w-bottom" }.to_string();

        // Map to standard chess board coordinates (row 0 = rank 8, col 0 = file a)
        let mut chess_grid: [[Option<char>; 8]; 8] = [[None; 8]; 8];
        let mut squares = Vec::with_capacity(64);

        for (r, row) in chess_grid.iter_mut().enumerate() {
            for (c, cell) in row.iter_mut().enumerate() {
                let (src_r, src_c) = if flip { (7 - r, 7 - c) } else { (r, c) };
                let piece_entry = raw_grid[src_r][src_c];
                *cell = piece_entry.map(|(ch, _)| ch);

                let file_ch = char::from(b'a' + c as u8);
                let rank_num = 8 - r;
                let x0 = (src_c as u32) * CELL_SIZE;
                let y0 = (src_r as u32) * CELL_SIZE;

                squares.push(SquareDetection {
                    square: format!("{file_ch}{rank_num}"),
                    bbox: [x0, y0, x0 + CELL_SIZE, y0 + CELL_SIZE],
                    piece: piece_entry.map(|(ch, _)| ch.to_string()),
                    confidence: piece_entry.map(|(_, sc)| sc).unwrap_or(1.0),
                });
            }
        }

        let fen = build_fen_from_grid(&chess_grid);

        Ok(DetectionOutput {
            fen,
            board_image: board_rgb,
            board_image_base64: board_b64,
            squares,
            confidence: avg_confidence,
            orientation: resolved_orientation,
            error: None,
        })
    }

    fn classify_patch(
        &self,
        board: &RgbImage,
        r: usize,
        c: usize,
        fg_mean_luma: f32,
    ) -> Option<(char, f32)> {
        let x0 = (c as u32) * CELL_SIZE;
        let y0 = (r as u32) * CELL_SIZE;
        let n = (CELL_SIZE * CELL_SIZE) as usize;

        let mut patch = vec![0.0f32; n];
        for dy in 0..CELL_SIZE {
            for dx in 0..CELL_SIZE {
                let px = board.get_pixel(x0 + dx, y0 + dy);
                let luma = 0.299 * px[0] as f32 + 0.587 * px[1] as f32 + 0.114 * px[2] as f32;
                patch[(dy * CELL_SIZE + dx) as usize] = luma;
            }
        }

        let mut best: Option<(char, f32)> = None;
        for tmpl in &self.templates {
            let mut sum_w = 0.0f32;
            let mut sum_p = 0.0f32;
            for i in 0..n {
                let w = tmpl.mask[i];
                if w > 0.1 {
                    sum_w += w;
                    sum_p += w * patch[i];
                }
            }
            if sum_w <= 1e-3 || tmpl.norm <= 1e-3 {
                continue;
            }
            let p_mean = sum_p / sum_w;

            let mut dot = 0.0f32;
            let mut p_norm_sq = 0.0f32;
            for i in 0..n {
                let w = tmpl.mask[i];
                if w > 0.1 {
                    let dp = (patch[i] - p_mean) * w;
                    let dt = (tmpl.luma[i] - tmpl.mean) * w;
                    dot += dp * dt;
                    p_norm_sq += dp * dp;
                }
            }

            let denom = p_norm_sq.sqrt() * tmpl.norm;
            if denom <= 1e-3 {
                continue;
            }
            let mut ncc = (dot / denom).clamp(-1.0, 1.0);

            // Light polarity tie-breaker: bright foreground favors white pieces, dark favors black
            let polarity_bonus = if (fg_mean_luma > 135.0 && tmpl.is_white)
                || (fg_mean_luma <= 135.0 && !tmpl.is_white)
            {
                0.08
            } else {
                -0.08
            };
            ncc = ((ncc + 1.0) * 0.5 + polarity_bonus).clamp(0.0, 1.0);

            if best.map(|(_, s)| ncc > s).unwrap_or(true) {
                best = Some((tmpl.fen_char, ncc));
            }
        }

        best
    }
}

fn load_templates(dir: &Path) -> Vec<PieceTemplate> {
    let mut out = Vec::with_capacity(12);
    for (filename, fen_char, is_white) in PIECE_SPECS {
        let path = dir.join(filename);
        let Ok(img) = image::open(&path) else {
            continue;
        };
        let rgba: RgbaImage = img
            .resize_exact(CELL_SIZE, CELL_SIZE, FilterType::Triangle)
            .to_rgba8();
        let n = (CELL_SIZE * CELL_SIZE) as usize;
        let mut luma = Vec::with_capacity(n);
        let mut mask = Vec::with_capacity(n);
        let mut sum_w = 0.0f32;
        let mut sum_l = 0.0f32;

        for px in rgba.pixels() {
            let l = 0.299 * px[0] as f32 + 0.587 * px[1] as f32 + 0.114 * px[2] as f32;
            let a = px[3] as f32 / 255.0;
            luma.push(l);
            mask.push(a);
            if a > 0.1 {
                sum_w += a;
                sum_l += a * l;
            }
        }

        let mean = if sum_w > 1e-3 { sum_l / sum_w } else { 0.0 };
        let mut norm_sq = 0.0f32;
        for i in 0..n {
            if mask[i] > 0.1 {
                let d = (luma[i] - mean) * mask[i];
                norm_sq += d * d;
            }
        }

        out.push(PieceTemplate {
            fen_char,
            is_white,
            luma,
            mask,
            mean,
            norm: norm_sq.sqrt(),
        });
    }
    out
}

fn extract_and_resize_board(img: &DynamicImage) -> RgbImage {
    let rgb = img.to_rgb8();
    let (w, h) = rgb.dimensions();
    let cropped = if w == h {
        rgb
    } else {
        let side = w.min(h);
        let x0 = (w - side) / 2;
        let y0 = (h - side) / 2;
        image::imageops::crop_imm(&rgb, x0, y0, side, side).to_image()
    };
    image::imageops::resize(&cropped, BOARD_SIZE, BOARD_SIZE, FilterType::Triangle)
}

fn estimate_square_colors(board: &RgbImage) -> ([f32; 3], [f32; 3]) {
    let mut light_sum = [0.0f64; 3];
    let mut light_cnt = 0.0f64;
    let mut dark_sum = [0.0f64; 3];
    let mut dark_cnt = 0.0f64;

    // Sample 4 corner border pixels of each square (typically unobstructed background)
    let offsets = [
        (2, 2),
        (CELL_SIZE - 3, 2),
        (2, CELL_SIZE - 3),
        (CELL_SIZE - 3, CELL_SIZE - 3),
    ];
    for r in 0..8u32 {
        for c in 0..8u32 {
            let is_light = (r + c) % 2 == 0;
            for (dx, dy) in offsets {
                let px = board.get_pixel(c * CELL_SIZE + dx, r * CELL_SIZE + dy);
                if is_light {
                    light_sum[0] += px[0] as f64;
                    light_sum[1] += px[1] as f64;
                    light_sum[2] += px[2] as f64;
                    light_cnt += 1.0;
                } else {
                    dark_sum[0] += px[0] as f64;
                    dark_sum[1] += px[1] as f64;
                    dark_sum[2] += px[2] as f64;
                    dark_cnt += 1.0;
                }
            }
        }
    }

    let light = [
        (light_sum[0] / light_cnt.max(1.0)) as f32,
        (light_sum[1] / light_cnt.max(1.0)) as f32,
        (light_sum[2] / light_cnt.max(1.0)) as f32,
    ];
    let dark = [
        (dark_sum[0] / dark_cnt.max(1.0)) as f32,
        (dark_sum[1] / dark_cnt.max(1.0)) as f32,
        (dark_sum[2] / dark_cnt.max(1.0)) as f32,
    ];
    (light, dark)
}

fn analyze_square_occupancy(
    board: &RgbImage,
    r: usize,
    c: usize,
    bg: [f32; 3],
) -> (bool, f32, f32) {
    let x0 = (c as u32) * CELL_SIZE;
    let y0 = (r as u32) * CELL_SIZE;
    let margin = 8u32;

    let mut fg_pixels = 0u32;
    let mut total_pixels = 0u32;
    let mut fg_luma_sum = 0.0f32;

    for dy in margin..(CELL_SIZE - margin) {
        for dx in margin..(CELL_SIZE - margin) {
            let px = board.get_pixel(x0 + dx, y0 + dy);
            let dr = px[0] as f32 - bg[0];
            let dg = px[1] as f32 - bg[1];
            let db = px[2] as f32 - bg[2];
            let dist = (dr * dr + dg * dg + db * db).sqrt();
            total_pixels += 1;
            if dist > 28.0 {
                fg_pixels += 1;
                fg_luma_sum += 0.299 * px[0] as f32 + 0.587 * px[1] as f32 + 0.114 * px[2] as f32;
            }
        }
    }

    let fg_ratio = fg_pixels as f32 / total_pixels.max(1) as f32;
    let fg_mean_luma = if fg_pixels > 0 {
        fg_luma_sum / fg_pixels as f32
    } else {
        128.0
    };
    (fg_ratio > 0.08, fg_ratio, fg_mean_luma)
}

fn should_flip_auto(raw_grid: &[[Option<(char, f32)>; 8]; 8]) -> bool {
    let mut white_top = 0i32;
    let mut white_bottom = 0i32;
    for (r, row) in raw_grid.iter().enumerate() {
        for (ch, _) in row.iter().flatten() {
            if ch.is_ascii_uppercase() {
                if r < 4 {
                    white_top += 1;
                } else {
                    white_bottom += 1;
                }
            }
        }
    }
    white_top > white_bottom + 2
}

fn build_fen_from_grid(grid: &[[Option<char>; 8]; 8]) -> String {
    let mut ranks = Vec::with_capacity(8);
    for row in grid {
        let mut s = String::new();
        let mut empty = 0u8;
        for cell in row {
            match cell {
                Some(ch) => {
                    if empty > 0 {
                        s.push(char::from(b'0' + empty));
                        empty = 0;
                    }
                    s.push(*ch);
                }
                None => empty += 1,
            }
        }
        if empty > 0 {
            s.push(char::from(b'0' + empty));
        }
        ranks.push(s);
    }
    format!("{} w - - 0 1", ranks.join("/"))
}

pub fn encode_rgb_png_base64(img: &RgbImage) -> String {
    let mut buf = Cursor::new(Vec::new());
    let _ = DynamicImage::ImageRgb8(img.clone()).write_to(&mut buf, ImageFormat::Png);
    BASE64.encode(buf.into_inner())
}

/// Draw a green highlight border on source & destination squares and a connecting line for a UCI move.
pub fn draw_move_overlay(
    board: &RgbImage,
    uci_move: Option<&str>,
    orientation: &str,
) -> (String, Vec<f32>) {
    let mut canvas = board.clone();
    let mut coords = Vec::new();

    if let Some(uci) = uci_move {
        let bytes = uci.as_bytes();
        if bytes.len() >= 4 {
            if let (Some((c1, r1)), Some((c2, r2))) = (
                parse_sq(bytes[0], bytes[1], orientation),
                parse_sq(bytes[2], bytes[3], orientation),
            ) {
                draw_square_border(&mut canvas, c1, r1, Rgb([34, 197, 94]));
                draw_square_border(&mut canvas, c2, r2, Rgb([16, 185, 129]));

                let x1 = (c1 as f32 + 0.5) * CELL_SIZE as f32;
                let y1 = (r1 as f32 + 0.5) * CELL_SIZE as f32;
                let x2 = (c2 as f32 + 0.5) * CELL_SIZE as f32;
                let y2 = (r2 as f32 + 0.5) * CELL_SIZE as f32;
                draw_thick_line(&mut canvas, x1, y1, x2, y2, Rgb([16, 185, 129]));
                coords = vec![x1, y1, x2, y2];
            }
        }
    }

    (encode_rgb_png_base64(&canvas), coords)
}

fn parse_sq(file_b: u8, rank_b: u8, orientation: &str) -> Option<(u32, u32)> {
    if !(b'a'..=b'h').contains(&file_b) || !(b'1'..=b'8').contains(&rank_b) {
        return None;
    }
    let file = (file_b - b'a') as u32;
    let rank = (b'8' - rank_b) as u32;
    if orientation == "w-top" {
        Some((7 - file, 7 - rank))
    } else {
        Some((file, rank))
    }
}

fn draw_square_border(img: &mut RgbImage, col: u32, row: u32, color: Rgb<u8>) {
    let x0 = col * CELL_SIZE;
    let y0 = row * CELL_SIZE;
    let thickness = 3u32;
    for t in 0..thickness {
        for dx in 0..CELL_SIZE {
            img.put_pixel(x0 + dx, y0 + t, color);
            img.put_pixel(x0 + dx, y0 + CELL_SIZE - 1 - t, color);
        }
        for dy in 0..CELL_SIZE {
            img.put_pixel(x0 + t, y0 + dy, color);
            img.put_pixel(x0 + CELL_SIZE - 1 - t, y0 + dy, color);
        }
    }
}

fn draw_thick_line(img: &mut RgbImage, x1: f32, y1: f32, x2: f32, y2: f32, color: Rgb<u8>) {
    let steps = ((x2 - x1).hypot(y2 - y1) as i32).max(1);
    let (w, h) = img.dimensions();
    for s in 0..=steps {
        let t = s as f32 / steps as f32;
        let cx = (x1 + (x2 - x1) * t) as i32;
        let cy = (y1 + (y2 - y1) * t) as i32;
        for dy in -2..=2 {
            for dx in -2..=2 {
                let px = cx + dx;
                let py = cy + dy;
                if px >= 0 && py >= 0 && (px as u32) < w && (py as u32) < h {
                    img.put_pixel(px as u32, py as u32, color);
                }
            }
        }
    }
}
