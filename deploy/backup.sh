#!/usr/bin/env bash
set -Eeuo pipefail
IFS=$'\n\t'
umask 077

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
COMPOSE_FILE="${COMPOSE_FILE:-${SCRIPT_DIR}/docker-compose.yml}"
ENV_FILE="${ENV_FILE:-${SCRIPT_DIR}/.env}"
COMPOSE=(docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}")
TEMP_FILE=""

fail() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

cleanup() {
  if [[ -n "${TEMP_FILE}" && -f "${TEMP_FILE}" ]]; then
    rm -f -- "${TEMP_FILE}"
  fi
}
trap cleanup EXIT

[[ "$(uname -s)" == "Linux" ]] || fail "Run this script on the Linux Docker host, not inside Windows/macOS."
command -v docker >/dev/null 2>&1 || fail "Docker with the Compose plugin is required."
[[ -r "${ENV_FILE}" ]] || fail "Environment file is missing or unreadable: ${ENV_FILE}"
[[ -r "${COMPOSE_FILE}" ]] || fail "Compose file is missing: ${COMPOSE_FILE}"
: "${DEPLOY_ENV:?Set DEPLOY_ENV=staging or DEPLOY_ENV=production}"
: "${CONFIRM_ENV:?Set CONFIRM_ENV to exactly match DEPLOY_ENV}"
[[ "${DEPLOY_ENV}" == "staging" || "${DEPLOY_ENV}" == "production" ]] || fail "DEPLOY_ENV must be staging or production."
[[ "${CONFIRM_ENV}" == "${DEPLOY_ENV}" ]] || fail "CONFIRM_ENV does not match DEPLOY_ENV; refusing to back up."

"${COMPOSE[@]}" config --quiet
"${COMPOSE[@]}" exec -T postgres sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"'

if [[ -n "${BACKUP_FILE:-}" ]]; then
  TARGET="${BACKUP_FILE}"
else
  BACKUP_DIR="${BACKUP_DIR:-${SCRIPT_DIR}/backups}"
  TARGET="${BACKUP_DIR}/${DEPLOY_ENV}_$(date -u +%Y%m%dT%H%M%SZ).dump"
fi

[[ "${TARGET}" != "/" && "${TARGET}" != "." && "${TARGET}" != ".." ]] || fail "Unsafe backup path: ${TARGET}"
[[ "${TARGET}" != */ ]] || fail "Backup target must be a file, not a directory: ${TARGET}"
if [[ "${TARGET}" != /* ]]; then
  TARGET="${PWD}/${TARGET}"
fi
PARENT="$(dirname -- "${TARGET}")"
BASENAME="$(basename -- "${TARGET}")"
[[ "${BASENAME}" != ".env" && "${BASENAME}" != "docker-compose.yml" ]] || fail "Refusing to overwrite a configuration file."
mkdir -p -- "${PARENT}"
PARENT="$(cd -- "${PARENT}" && pwd -P)"
TARGET="${PARENT}/${BASENAME}"
[[ ! -e "${TARGET}" ]] || fail "Backup already exists; choose a new path instead of overwriting: ${TARGET}"
TEMP_FILE="${TARGET}.partial.$$"
[[ ! -e "${TEMP_FILE}" ]] || fail "Temporary file already exists: ${TEMP_FILE}"

printf 'Creating %s database backup; no existing file will be overwritten.\n' "${DEPLOY_ENV}"
"${COMPOSE[@]}" exec -T postgres sh -c 'pg_dump --format=custom --no-owner --no-acl --username="$POSTGRES_USER" --dbname="$POSTGRES_DB"' > "${TEMP_FILE}"
[[ -s "${TEMP_FILE}" ]] || fail "pg_dump produced an empty file."

# The destination was checked above; use no-clobber as a second race guard.
mv -n -- "${TEMP_FILE}" "${TARGET}"
[[ ! -e "${TEMP_FILE}" ]] || fail "Refusing to overwrite an existing destination: ${TARGET}"
TEMP_FILE=""
chmod 600 "${TARGET}"
if command -v sha256sum >/dev/null 2>&1 && [[ ! -e "${TARGET}.sha256" ]]; then
  sha256sum "${TARGET}" > "${TARGET}.sha256"
  chmod 600 "${TARGET}.sha256"
fi

printf 'Backup completed: %s\n' "${TARGET}"
printf 'Keep an encrypted off-host copy. Test restoration on staging before relying on this backup.\n'
