#!/usr/bin/env bash
# Starts Meeting Intelligence and prints the address when it is up.
# If a port is taken it moves to the next free one on its own, so this
# works on a machine already running other things. Windows: run this in
# Git Bash, which installs with Git.
set -u

if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created .env from .env.example. Add your API keys there when you want to ask questions."
fi

# Start from any ports already chosen (env var, then .env, then defaults),
# so a rerun keeps the ports a previous run settled on.
envApp=$(grep -E '^APP_PORT=' .env | tail -1 | cut -d= -f2)
envDb=$(grep -E '^DB_PORT=' .env | tail -1 | cut -d= -f2)
APP=${APP_PORT:-${envApp:-3000}}
DB=${DB_PORT:-${envDb:-5432}}

# Remember the chosen ports in .env, so a plain docker compose up later
# (for example after adding API keys) reuses them instead of colliding.
persist() {
  if grep -qE "^$1=" .env; then
    sed -i.bak "s/^$1=.*/$1=$2/" .env && rm -f .env.bak
  else
    printf '%s=%s\n' "$1" "$2" >> .env
  fi
}

for attempt in 1 2 3 4 5 6 7 8 9 10; do
  out=$(APP_PORT=$APP DB_PORT=$DB docker compose up -d --build 2>&1)
  status=$?
  if [ $status -eq 0 ]; then
    persist APP_PORT "$APP"
    persist DB_PORT "$DB"
    echo ""
    echo "Meeting Intelligence is running: http://localhost:$APP"
    echo "A fresh database starts with nine demo meetings. Stop the app later with: docker compose down"
    exit 0
  fi
  case "$out" in
    *"port is already allocated"*|*"address already in use"*|*"bind: An attempt was made"*)
      if printf '%s' "$out" | grep -qE ":$APP([^0-9]|$)"; then
        echo "Port $APP is taken, trying $((APP + 1))"
        APP=$((APP + 1))
      elif printf '%s' "$out" | grep -qE ":$DB([^0-9]|$)"; then
        echo "Port $DB is taken, trying $((DB + 1))"
        DB=$((DB + 1))
      else
        echo "$out"; exit 1
      fi
      ;;
    *"Cannot connect to the Docker daemon"*|*"docker daemon is not running"*|*"error during connect"*)
      echo "Docker is not running. Start Docker Desktop and run ./start.sh again."
      exit 1
      ;;
    *)
      echo "$out"; exit 1
      ;;
  esac
done
echo "Could not find a free port after ten tries. Set APP_PORT and DB_PORT in .env and run docker compose up -d"
exit 1
