# Multi-stage Dockerfile for ChessAI Pure-Rust Backend
FROM rust:1-slim AS builder

WORKDIR /app

# Install build dependencies for pure-Rust compilation
RUN apt-get update && apt-get install -y --no-install-recommends \
    pkg-config \
    && rm -rf /var/lib/apt/lists/*

# Cache dependencies
COPY Cargo.toml Cargo.lock* ./
RUN mkdir -p src && echo "fn main() {}" > src/main.rs && cargo build --release && rm -rf src

# Build actual binary
COPY src ./src
RUN touch src/main.rs && cargo build --release

FROM debian:bookworm-slim AS runtime

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    stockfish \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY --from=builder /app/target/release/chessai-backend /usr/local/bin/chessai-backend
COPY assets ./assets

ENV PORT=8000
ENV STOCKFISH_PATH=/usr/games/stockfish
ENV STOCKFISH_DEPTH=15
ENV STOCKFISH_TIMEOUT_SECS=20
ENV ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
ENV PIECES_DIR=/app/assets/pieces
ENV RUST_LOG=chessai_backend=info,tower_http=info

EXPOSE 8000

CMD ["chessai-backend"]
