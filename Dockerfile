# --- whisper.cpp: статический whisper-cli ---
FROM debian:bookworm-slim AS whisper
RUN apt-get update && apt-get install -y --no-install-recommends build-essential cmake curl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /src
RUN curl -fsSL https://github.com/ggml-org/whisper.cpp/archive/refs/tags/v1.9.5.tar.gz | tar xz --strip-components=1
RUN cmake -B build -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF -DGGML_NATIVE=OFF -DCMAKE_BUILD_TYPE=Release \
 && cmake --build build -j"$(nproc)" --target whisper-cli \
 && cp build/bin/whisper-cli /usr/local/bin/whisper-cli

# --- бот ---
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg python3 curl ca-certificates libgomp1 openssl \
 && rm -rf /var/lib/apt/lists/*
COPY --from=whisper /usr/local/bin/whisper-cli /usr/local/bin/whisper-cli
# Codex CLI: вход делается один раз — docker compose exec bot codex login --device-auth
RUN npm install -g @openai/codex@0.169.0
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY prisma ./prisma
COPY prisma.config.ts tsconfig.json ./
RUN DATABASE_URL=postgresql://x@localhost/x npx prisma generate
COPY src ./src
COPY scripts ./scripts
RUN npm run check:widget
ENV NODE_ENV=production WHISPER_MODEL=/models/ggml-small.bin
ENTRYPOINT ["sh", "scripts/docker-entrypoint.sh"]
