#!/usr/bin/env bash
set -Eeuo pipefail

deployment_dir="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
environment_file="${1:-/etc/prettylisavpn/deployment.env}"
deploy_mode="${2:-deploy}"
if [[ "$deploy_mode" != "deploy" && "$deploy_mode" != "rollback" ]]; then
    printf 'Usage: deploy.sh [env-file] [deploy|rollback]\n' >&2
    exit 1
fi

if [[ ! -f "$environment_file" ]]; then
    printf 'Environment file does not exist: %s\n' "$environment_file" >&2
    exit 1
fi

# A retired pre-HA host must never reactivate stale database writers, including rollback.
# Both secrets/deployment.env and releases/<identity>/deployment.env are valid
# entry points. Resolve directory symlinks, then check every ancestor marker.
retirement_directory="$(CDPATH= cd -- "$(dirname -- "$environment_file")" && pwd -P)"
while :; do
    if [[ -e "$retirement_directory/HA_RETIRED" ]]; then
        printf 'Deployment refused: this host is retired after the HA cutover.\n' >&2
        exit 1
    fi
    [[ "$retirement_directory" == / ]] && break
    retirement_directory="$(dirname -- "$retirement_directory")"
done

environment_mode="$(stat -c '%a' "$environment_file")"
if [[ "$environment_mode" != "600" ]]; then
    printf 'Environment file must have mode 600; found %s: %s\n' \
        "$environment_mode" "$environment_file" >&2
    exit 1
fi

for command_name in docker curl getent sed python3; do
    if ! command -v "$command_name" >/dev/null 2>&1; then
        printf 'Required command is missing: %s\n' "$command_name" >&2
        exit 1
    fi
done

read_environment_value() {
    local value
    value="$(sed -n "s/^${1}=//p" "$environment_file" | tail -n 1)"
    value="${value#\'}"
    value="${value%\'}"
    printf '%s' "$value"
}

api_domain="$(read_environment_value API_DOMAIN)"
backend_image="$(read_environment_value BACKEND_IMAGE)"
application_version="$(read_environment_value APPLICATION_VERSION)"
project_name="$(read_environment_value COMPOSE_PROJECT_NAME)"
project_name="${project_name:-prettylisavpn}"
fleet_worker_enabled="$(read_environment_value FLEET_WORKER_ENABLED)"
fleet_worker_enabled="${fleet_worker_enabled:-true}"
if [[ "$fleet_worker_enabled" != "true" && "$fleet_worker_enabled" != "false" ]]; then
    printf 'FLEET_WORKER_ENABLED must be true or false.\n' >&2
    exit 1
fi

if [[ ! "$api_domain" =~ ^([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$ ]]; then
    printf 'API_DOMAIN must be an unquoted public DNS hostname: %s\n' "$api_domain" >&2
    exit 1
fi

if [[ -z "$backend_image" || "$backend_image" == *:latest ]]; then
    printf 'BACKEND_IMAGE must be an immutable digest or unique release tag, not latest.\n' >&2
    exit 1
fi

if [[ -z "$application_version" ]]; then
    printf 'APPLICATION_VERSION must be set.\n' >&2
    exit 1
fi

if ! getent ahosts "$api_domain" >/dev/null 2>&1; then
    printf 'API_DOMAIN does not resolve yet: %s\n' "$api_domain" >&2
    printf 'Create DNS records manually before deployment; this script never changes DNS.\n' >&2
    exit 1
fi

# Owner-managed enrollment is separate from CI-generated deployment credentials.
# Persist resolved paths so a later plain Compose recreation uses the same files.
python3 "$deployment_dir/deployment_config.py" prepare --environment-file "$environment_file"
unset DASHBOARD_DIR FLEET_ENV_FILE FLEET_CREDENTIALS_DIR CARDLINK_ENV_FILE \
    DEMO_ENV_FILE PLATEGA_ENV_FILE PUBLIC_WEBSITE_DIR \
    FLEET_ENV_REQUIRED DEMO_ENV_REQUIRED CARDLINK_ENV_REQUIRED PLATEGA_ENV_REQUIRED
compose=(docker compose --project-name "$project_name" \
    --env-file "$environment_file" --file "$deployment_dir/compose.yaml")
if [[ "$(read_environment_value FLEET_ENV_REQUIRED)" == "true" && "$fleet_worker_enabled" == "true" ]]; then
    compose+=(--profile fleet)
fi

"${compose[@]}" config --quiet
if [[ "$fleet_worker_enabled" == "false" ]]; then
    # A repeated test deployment must also stop a previously enabled worker.
    "${compose[@]}" --profile fleet stop fleet-worker
fi
if [[ "$deploy_mode" == "rollback" ]]; then
    # A rollback must use an already retained artifact and must not rebuild or pull.
    docker image inspect "$backend_image" >/dev/null
elif [[ "${SKIP_BACKEND_PULL:-0}" == "1" ]]; then
    "${compose[@]}" pull caddy
else
    "${compose[@]}" pull
fi

if [[ "$deploy_mode" == "deploy" ]]; then
    printf 'Applying database migrations...\n'
    "${compose[@]}" run --rm --no-deps -T backend alembic upgrade head </dev/null
else
    printf 'Application rollback: keeping the database schema unchanged.\n'
fi

printf 'Recreating application containers...\n'
"${compose[@]}" up --detach --remove-orphans --pull never --wait --wait-timeout 120
python3 "$deployment_dir/deployment_config.py" verify --environment-file "$environment_file" \
    --compose-file "$deployment_dir/compose.yaml" --project "$project_name"

curl --fail --silent --show-error --retry 12 --retry-delay 5 \
    --retry-connrefused --max-time 10 "https://${api_domain}/health" >/dev/null
curl --fail --silent --show-error --retry 12 --retry-delay 5 \
    --retry-connrefused --max-time 10 "https://${api_domain}/ready" >/dev/null

version_response="$(curl --fail --silent --show-error --retry 12 --retry-delay 5 \
    --retry-connrefused --max-time 10 "https://${api_domain}/version")"
if ! python3 -c '
import json, sys
try:
    value = json.load(sys.stdin)
    valid = value["application_version"] == sys.argv[1]
except (ValueError, KeyError, TypeError):
    valid = False
sys.exit(0 if valid else 1)
' "$application_version" <<<"$version_response"; then
    printf 'Version check failed: deployed application did not report the expected version.\n' >&2
    exit 1
fi

printf 'Deployment passed health, readiness, and version checks.\n'

