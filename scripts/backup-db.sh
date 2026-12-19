#!/usr/bin/env bash
# Ночная копия базы Uzum Analytics: pg_dump в сжатом формате, проверка, чистка старых.
#
# Запускает таймер uzum-backup.timer (systemd --user, шаблоны в deploy/systemd/).
# Переменные (DATABASE_URL, APP_ENCRYPTION_KEY для сообщения в Telegram) приходят
# из ~/uzum/.env через EnvironmentFile юнита — сам скрипт .env не читает.
#
# Куда:   ~/backups/uzum/uzum-ГГГГ-ММ-ДД_ЧЧММ.dump (время Ташкента), хранятся
#         BACKUP_KEEP_DAYS дней (по умолчанию 14). Копия на том же диске: спасает от
#         ошибки в данных и неудачной схемы, но не от поломки самого диска.
# Ошибка: сообщение в Telegram (как у автодеплоя), подробности — journalctl --user -u uzum-backup.
#
# Клиент PostgreSQL 17 (pg_dump, pg_restore, psql) лежит в ~/pgsql/client/root: распакован
# из пакетов apt.postgresql.org (postgresql-client-17, libpq5) без установки в систему —
# в Ubuntu 24.04 есть только клиент 16, а он не снимает копию с сервера 17.
#
# Ручной запуск:  systemctl --user start uzum-backup.service
# Восстановление — только в НОВУЮ базу, рабочую не трогать:
#   PGC=~/pgsql/client/root; export LD_LIBRARY_PATH=$PGC/usr/lib/x86_64-linux-gnu
#   $PGC/usr/lib/postgresql/17/bin/pg_restore --no-owner --no-privileges --exit-on-error --dbname=<новая база> ~/backups/uzum/uzum-….dump
# (--no-privileges: в копии есть права для роли агентов uzum_agent_ro, которой в новой базе может не быть;
#  19.12.2026 такое восстановление проверено на отдельном временном сервере — 38 таблиц, без ошибок.)

set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL не задан — запускать через uzum-backup.service}"

APP="$(cd "$(dirname "$0")/.." && pwd)"
PGC="${PG_CLIENT_ROOT:-$HOME/pgsql/client/root}"
BIN="$PGC/usr/lib/postgresql/17/bin"
export LD_LIBRARY_PATH="$PGC/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
DIR="${BACKUP_DIR:-$HOME/backups/uzum}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"

fail() {
  rm -f "${TMP:-}"
  echo "ошибка: $1" >&2
  (cd "$APP" && timeout 60 npx --no-install tsx apps/api/scripts/notify-telegram.ts \
    "🚨 Uzum Analytics: ночная копия базы не сделана — $1. Подробности: journalctl --user -u uzum-backup") || true
  exit 1
}

# Строка подключения Prisma → переменные libpq: так пароль не виден в списке процессов,
# а параметр ?schema=public (pg_dump его не понимает) отбрасывается.
urldecode() { printf '%b' "${1//%/\\x}"; }
url="${DATABASE_URL%%\?*}"; url="${url#*://}"
creds="${url%%@*}"; rest="${url#*@}"; hostport="${rest%%/*}"
export PGUSER PGPASSWORD PGHOST PGPORT PGDATABASE
PGUSER="$(urldecode "${creds%%:*}")"
PGPASSWORD="$(urldecode "${creds#*:}")"
PGHOST="${hostport%%:*}"
PGPORT="5432"; [ "$hostport" != "$PGHOST" ] && PGPORT="${hostport##*:}"
PGDATABASE="$(urldecode "${rest#*/}")"

[ -x "$BIN/pg_dump" ] || fail "нет клиента PostgreSQL 17 в $BIN"

mkdir -p "$DIR"; chmod 700 "$DIR"
FILE="$DIR/uzum-$(TZ=Asia/Tashkent date +%F_%H%M).dump"
TMP="$FILE.part"

"$BIN/pg_dump" --format=custom --compress=6 --no-owner --file="$TMP" || fail "pg_dump завершился с ошибкой"
[ -s "$TMP" ] || fail "копия пустая"
"$BIN/pg_restore" --list "$TMP" >/dev/null || fail "копия не читается (pg_restore --list)"
mv "$TMP" "$FILE"; chmod 600 "$FILE"

find "$DIR" -maxdepth 1 -name 'uzum-*.dump' -mtime +"$KEEP_DAYS" -delete
echo "готово: $FILE ($(du -h "$FILE" | cut -f1)); копий в $DIR: $(find "$DIR" -maxdepth 1 -name 'uzum-*.dump' | wc -l)"
