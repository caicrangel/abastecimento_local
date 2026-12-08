#!/bin/sh
# Entrada do container: espera o banco → migrations → admin inicial (só com banco vazio) → servidor
set -e
cd /app/apps/api

if [ -z "$DATABASE_URL" ]; then
  echo "[entrada] ERRO: DATABASE_URL não definida." >&2
  exit 1
fi

echo "[entrada] aguardando o banco de dados..."
tentativas=0
until node -e "
  const { PrismaClient } = require('@prisma/client');
  const p = new PrismaClient();
  p.\$queryRaw\`SELECT 1\`.then(() => p.\$disconnect().then(() => process.exit(0))).catch(() => process.exit(1));
" >/dev/null 2>&1; do
  tentativas=$((tentativas + 1))
  if [ "$tentativas" -ge 30 ]; then
    echo "[entrada] ERRO: banco indisponível após 30 tentativas. Confira DB_PASSWORD e o serviço db." >&2
    exit 1
  fi
  sleep 2
done

echo "[entrada] aplicando migrations..."
npx --no-install prisma migrate deploy --schema prisma/schema.prisma

echo "[entrada] conferindo administrador inicial..."
node dist/seed-admin.js

echo "[entrada] iniciando o servidor na porta ${PORT:-3000}"
exec "$@"
