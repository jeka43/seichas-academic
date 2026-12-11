#!/bin/sh
# Старт контейнера: модель whisper (один раз), миграции БД, бот.
set -e
if [ ! -s "$WHISPER_MODEL" ]; then
  name=$(basename "$WHISPER_MODEL")
  echo "downloading whisper model $name…"
  mkdir -p "$(dirname "$WHISPER_MODEL")"
  curl -fL --retry 3 -o "$WHISPER_MODEL.part" "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/$name"
  mv "$WHISPER_MODEL.part" "$WHISPER_MODEL"
fi
# Схема БД — миграциями (prisma/migrations), не db push: старт не потеряет данные и не упадёт на «data loss»
npx tsx scripts/migrate.ts
exec npx tsx src/index.ts
