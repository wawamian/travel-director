#!/usr/bin/env bash
set -Eeuo pipefail
IFS=$'\n\t'
umask 077

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
COMPOSE_FILE="${COMPOSE_FILE:-${SCRIPT_DIR}/docker-compose.yml}"
ENV_FILE="${ENV_FILE:-${SCRIPT_DIR}/.env}"
COMPOSE=(docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}")

fail() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

on_exit() {
  status=$?
  if [[ ${status} -ne 0 ]]; then
    printf '\nRESTORE FAILED OR DID NOT COMPLETE CLEANLY.\n' >&2
    printf 'The API may be stopped or unhealthy. Inspect logs and database state before retrying; do not blindly rerun a destructive restore.\n' >&2
  fi
}
trap on_exit EXIT

[[ "$(uname -s)" == "Linux" ]] || fail "Run this script on the Linux Docker host."
command -v docker >/dev/null 2>&1 || fail "Docker with the Compose plugin is required."
[[ -r "${ENV_FILE}" ]] || fail "Environment file is missing or unreadable: ${ENV_FILE}"
[[ -r "${COMPOSE_FILE}" ]] || fail "Compose file is missing: ${COMPOSE_FILE}"
: "${DEPLOY_ENV:?Set DEPLOY_ENV=staging or DEPLOY_ENV=production}"
: "${CONFIRM_ENV:?Set CONFIRM_ENV to exactly match DEPLOY_ENV}"
: "${CONFIRM_RESTORE:?Set CONFIRM_RESTORE to exactly match DEPLOY_ENV}"
: "${CONFIRM_DATABASE:?Set CONFIRM_DATABASE to the actual target database name}"
[[ "${DEPLOY_ENV}" == "staging" || "${DEPLOY_ENV}" == "production" ]] || fail "DEPLOY_ENV must be staging or production."
[[ "${CONFIRM_ENV}" == "${DEPLOY_ENV}" ]] || fail "CONFIRM_ENV does not match DEPLOY_ENV."
[[ "${CONFIRM_RESTORE}" == "${DEPLOY_ENV}" ]] || fail "CONFIRM_RESTORE does not match DEPLOY_ENV."
if [[ "${DEPLOY_ENV}" == "production" && "${CONFIRM_PRODUCTION_WIPE:-}" != "YES" ]]; then
  fail "Production restore requires CONFIRM_PRODUCTION_WIPE=YES. This operation destroys the current public schema."
fi
: "${BACKUP_FILE:?Set BACKUP_FILE to an existing .dump file created by backup.sh}"

TARGET="${BACKUP_FILE}"
[[ "${TARGET}" != "/" && "${TARGET}" != "." && "${TARGET}" != ".." && "${TARGET}" != */ ]] || fail "Unsafe backup path: ${TARGET}"
if [[ "${TARGET}" != /* ]]; then
  TARGET="${PWD}/${TARGET}"
fi
[[ -f "${TARGET}" && -r "${TARGET}" && ! -L "${TARGET}" ]] || fail "Backup must be a readable regular file, not a directory or symlink: ${TARGET}"
[[ -s "${TARGET}" ]] || fail "Backup file is empty: ${TARGET}"
[[ "${TARGET}" == *.dump ]] || fail "Expected a custom-format .dump file created by backup.sh."
PARENT="$(cd -- "$(dirname -- "${TARGET}")" && pwd -P)"
TARGET="${PARENT}/$(basename -- "${TARGET}")"

printf 'HIGH RISK: restoring %s will terminate API connections and replace the current public schema.\n' "${DEPLOY_ENV}" >&2
"${COMPOSE[@]}" config --quiet
"${COMPOSE[@]}" exec -T postgres sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
DATABASE="$("${COMPOSE[@]}" exec -T postgres sh -c 'printf %s "$POSTGRES_DB"')"
[[ -n "${DATABASE}" ]] || fail "Could not determine the target database name."
[[ "${CONFIRM_DATABASE}" == "${DATABASE}" ]] || fail "Database confirmation mismatch. Expected ${CONFIRM_DATABASE}, actual target is ${DATABASE}."

# Validate the custom-format archive before stopping the API or changing data.
"${COMPOSE[@]}" exec -T postgres sh -c 'pg_restore --list > /dev/null' < "${TARGET}"

"${COMPOSE[@]}" stop api
"${COMPOSE[@]}" exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid();" -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"'
"${COMPOSE[@]}" exec -T postgres sh -c 'pg_restore --exit-on-error --no-owner --no-acl --format=custom --username="$POSTGRES_USER" --dbname="$POSTGRES_DB"' < "${TARGET}"
printf 'Database archive restored. Starting API; its normal startup migration will check schema version.\n'

"${COMPOSE[@]}" start api
API_ID="$("${COMPOSE[@]}" ps -q api)"
[[ -n "${API_ID}" ]] || fail "API container was not found after restore."

for _attempt in {1..30}; do
  HEALTH="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "${API_ID}")"
  case "${HEALTH}" in
    healthy)
      printf 'Restore completed and API is healthy. Run application-level verification before reopening traffic.\n'
      exit 0
      ;;
    unhealthy)
      "${COMPOSE[@]}" logs --tail=100 api >&2 || true
      fail "API became unhealthy after restore. Investigate before starting it again."
      ;;
  esac
  sleep 2
done

"${COMPOSE[@]}" logs --tail=100 api >&2 || true
fail "Timed out waiting for API health after restore. Manual verification is required."
