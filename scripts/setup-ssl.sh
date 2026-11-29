#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

LE_CONFIG_DIR="$HOME/.config/letsencrypt"
LE_WORK_DIR="$HOME/.local/share/letsencrypt/work"
LE_LOGS_DIR="$HOME/.local/share/letsencrypt/logs"
SECRETS_DIR="$HOME/.secrets/certbot"
CREDS_FILE="$SECRETS_DIR/duckdns.ini"
ENV_LOCAL_FILE="$REPO_ROOT/.env.local"
CERTS_DIR="$REPO_ROOT/certs"

info() {
  printf '[setup-ssl] %s\n' "$*"
}

warn() {
  printf '[setup-ssl] Warning: %s\n' "$*" >&2
}

die() {
  printf '[setup-ssl] Error: %s\n' "$*" >&2
  exit 1
}

trim() {
  local value="$1"
  value="${value//$'\r'/}"
  value="${value#"${value%%[![:space:]]*}"}"
  value="${value%"${value##*[![:space:]]}"}"
  printf '%s' "$value"
}

normalize_subdomain() {
  local raw
  raw="$(trim "$1")"
  raw="${raw#https://}"
  raw="${raw#http://}"
  raw="${raw%%/*}"
  raw="$(printf '%s' "$raw" | tr '[:upper:]' '[:lower:]')"
  raw="${raw%.duckdns.org}"
  printf '%s' "$raw"
}

has_duckdns_plugin() {
  local bin="$1"
  [[ -n "$bin" && -x "$bin" ]] || return 1
  "$bin" plugins \
    --config-dir "$LE_CONFIG_DIR" \
    --work-dir "$LE_WORK_DIR" \
    --logs-dir "$LE_LOGS_DIR" 2>/dev/null | grep -qi 'dns-duckdns'
}

find_certbot_with_plugin() {
  local candidate=""
  if [[ -x "$HOME/.local/bin/certbot" ]] && has_duckdns_plugin "$HOME/.local/bin/certbot"; then
    printf '%s' "$HOME/.local/bin/certbot"
    return 0
  fi
  candidate="$(command -v certbot 2>/dev/null || true)"
  if [[ -n "$candidate" ]] && has_duckdns_plugin "$candidate"; then
    printf '%s' "$candidate"
    return 0
  fi
  return 1
}

install_via_pipx() {
  export PATH="$HOME/.local/bin:$PATH"
  if ! pipx list 2>/dev/null | grep -q 'package certbot '; then
    info "Installing certbot with pipx..."
    pipx install certbot
  fi
  info "Installing certbot-dns-duckdns plugin into pipx certbot environment..."
  pipx inject certbot certbot-dns-duckdns
  pipx ensurepath >/dev/null 2>&1 || true
}

ensure_certbot_and_plugin() {
  mkdir -p "$LE_CONFIG_DIR" "$LE_WORK_DIR" "$LE_LOGS_DIR"

  local candidate=""
  candidate="$(find_certbot_with_plugin || true)"
  if [[ -n "$candidate" ]]; then
    CERTBOT_BIN="$candidate"
    info "Found certbot with dns-duckdns plugin: $CERTBOT_BIN"
    return 0
  fi

  local os_name
  os_name="$(uname -s)"

  if [[ "$os_name" == "Darwin" ]]; then
    if ! command -v brew >/dev/null 2>&1; then
      die "Homebrew is required on macOS. Install it from https://brew.sh and re-run this script."
    fi

    if ! brew list --formula certbot >/dev/null 2>&1; then
      info "Installing certbot with Homebrew..."
      brew install certbot
    fi

    local brew_certbot_prefix
    brew_certbot_prefix="$(brew --prefix certbot)"
    local brew_pip="$brew_certbot_prefix/libexec/bin/pip"
    local brew_python="$brew_certbot_prefix/libexec/bin/python"
    local brew_certbot_bin="$brew_certbot_prefix/bin/certbot"

    if [[ -x "$brew_pip" ]]; then
      info "Installing certbot-dns-duckdns into Homebrew certbot environment..."
      "$brew_pip" install --quiet certbot-dns-duckdns || true
    elif [[ -x "$brew_python" ]] && "$brew_python" -m pip --version >/dev/null 2>&1; then
      info "Installing certbot-dns-duckdns into Homebrew certbot environment..."
      "$brew_python" -m pip install --quiet certbot-dns-duckdns || true
    fi

    if [[ -x "$brew_certbot_bin" ]] && has_duckdns_plugin "$brew_certbot_bin"; then
      CERTBOT_BIN="$brew_certbot_bin"
      info "Verified certbot with dns-duckdns plugin: $CERTBOT_BIN"
      return 0
    fi

    info "Falling back to pipx for isolated certbot + certbot-dns-duckdns install..."
    if ! command -v pipx >/dev/null 2>&1; then
      brew install pipx
    fi
    install_via_pipx
  elif [[ "$os_name" == "Linux" ]]; then
    if ! command -v pipx >/dev/null 2>&1 || ! command -v curl >/dev/null 2>&1; then
      if command -v apt-get >/dev/null 2>&1; then
        info "Installing pipx and curl with apt..."
        sudo apt-get update
        sudo apt-get install -y pipx curl
      elif command -v dnf >/dev/null 2>&1; then
        info "Installing pipx and curl with dnf..."
        sudo dnf install -y pipx curl
      elif command -v pacman >/dev/null 2>&1; then
        info "Installing python-pipx and curl with pacman..."
        sudo pacman -Sy --noconfirm python-pipx curl
      else
        die "Unsupported Linux package manager. Install pipx and curl, then run: pipx install certbot && pipx inject certbot certbot-dns-duckdns"
      fi
    fi
    install_via_pipx
  else
    die "Unsupported OS: $os_name. On Windows, run scripts/setup-ssl.ps1 in PowerShell."
  fi

  candidate="$(find_certbot_with_plugin || true)"
  if [[ -n "$candidate" ]]; then
    CERTBOT_BIN="$candidate"
    info "Verified certbot with dns-duckdns plugin: $CERTBOT_BIN"
    return 0
  fi

  die "certbot or certbot-dns-duckdns could not be verified. Check your certbot installation and try again."
}

write_duckdns_credentials() {
  local token="$1"
  mkdir -p "$HOME/.secrets" "$SECRETS_DIR"
  chmod 700 "$SECRETS_DIR"
  (
    umask 077
    printf 'dns_duckdns_token = %s\n' "$token" > "$CREDS_FILE"
  )
  chmod 600 "$CREDS_FILE"
}

update_env_local() {
  local env_file="$1"
  local domain="$2"
  local token="$3"
  local tmp_file
  tmp_file="$(mktemp "${env_file}.tmp.XXXXXX")"
  chmod 600 "$tmp_file"

  if [[ -f "$env_file" ]]; then
    while IFS= read -r line || [[ -n "$line" ]]; do
      case "$line" in
        DUCKDNS_DOMAIN=*|DUCKDNS_TOKEN=*)
          continue
          ;;
        *)
          printf '%s\n' "$line" >> "$tmp_file"
          ;;
      esac
    done < "$env_file"
  fi

  printf 'DUCKDNS_DOMAIN=%s\n' "$domain" >> "$tmp_file"
  printf 'DUCKDNS_TOKEN=%s\n' "$token" >> "$tmp_file"
  mv "$tmp_file" "$env_file"
  chmod 600 "$env_file"
}

detect_shell_rc() {
  case "${SHELL:-}" in
    */zsh)
      printf '%s' "$HOME/.zshrc"
      ;;
    */bash)
      printf '%s' "$HOME/.bashrc"
      ;;
    *)
      if [[ "$(uname -s)" == "Darwin" ]]; then
        printf '%s' "$HOME/.zshrc"
      else
        printf '%s' "$HOME/.bashrc"
      fi
      ;;
  esac
}

upsert_shell_export() {
  local rc_file="$1"
  local key="$2"
  local value="$3"
  local tmp_file
  touch "$rc_file"
  tmp_file="$(mktemp "${rc_file}.tmp.XXXXXX")"

  local updated=0
  while IFS= read -r line || [[ -n "$line" ]]; do
    if [[ "$line" == "export ${key}="* ]]; then
      if [[ $updated -eq 0 ]]; then
        printf 'export %s="%s"\n' "$key" "$value" >> "$tmp_file"
        updated=1
      fi
    else
      printf '%s\n' "$line" >> "$tmp_file"
    fi
  done < "$rc_file"

  if [[ $updated -eq 0 ]]; then
    printf 'export %s="%s"\n' "$key" "$value" >> "$tmp_file"
  fi

  cat "$tmp_file" > "$rc_file"
  rm -f "$tmp_file"
}

detect_lan_ip() {
  local ip=""
  if [[ "$(uname -s)" == "Darwin" ]]; then
    ip="$(ipconfig getifaddr en0 2>/dev/null || true)"
    if [[ -z "$ip" ]]; then
      ip="$(ipconfig getifaddr en1 2>/dev/null || true)"
    fi
    if [[ -z "$ip" ]]; then
      local default_if
      default_if="$(route -n get default 2>/dev/null | awk '/interface:/ {print $2; exit}' || true)"
      if [[ -n "$default_if" ]]; then
        ip="$(ipconfig getifaddr "$default_if" 2>/dev/null || true)"
      fi
    fi
  else
    if command -v ip >/dev/null 2>&1; then
      ip="$(ip route get 1.1.1.1 2>/dev/null | awk '{for (i=1; i<=NF; i++) if ($i == "src") {print $(i+1); exit}}' || true)"
    fi
    if [[ -z "$ip" ]] && command -v hostname >/dev/null 2>&1; then
      ip="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
    fi
  fi
  printf '%s' "$ip"
}

sync_duckdns_ip() {
  local domain="$1"
  local token="$2"
  local ip="$3"
  local response

  if ! command -v curl >/dev/null 2>&1; then
    die "curl is required to sync your LAN IP to DuckDNS."
  fi

  response="$(
    printf 'url = "https://www.duckdns.org/update?domains=%s&token=%s&ip=%s"\n' "$domain" "$token" "$ip" \
      | curl -sS --max-time 15 -K -
  )" || die "Could not reach DuckDNS to update IP for ${domain}.duckdns.org."

  if [[ "$response" != "OK" ]]; then
    die "DuckDNS IP sync failed for ${domain}.duckdns.org (response: ${response:-empty}). Check your subdomain and token."
  fi
}

main() {
  printf '\n=== Local Party Arcade: DuckDNS Let'\''s Encrypt SSL Setup ===\n\n'

  local raw_domain=""
  read -r -p "DuckDNS subdomain (e.g. yourname-party): " raw_domain
  local domain
  domain="$(normalize_subdomain "$raw_domain")"
  if [[ -z "$domain" ]]; then
    die "DuckDNS subdomain cannot be empty."
  fi
  if [[ ! "$domain" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]]; then
    die "Invalid DuckDNS subdomain: '$domain'. Use only letters, numbers, and hyphens."
  fi

  local raw_token=""
  read -rs -p "DuckDNS token (input hidden): " raw_token
  printf '\n'
  local token
  token="$(trim "$raw_token")"
  unset raw_token
  if [[ -z "$token" ]]; then
    die "DuckDNS token cannot be empty."
  fi
  if [[ ! "$token" =~ ^[A-Za-z0-9._-]+$ ]]; then
    die "Invalid DuckDNS token format. Copy the token directly from https://www.duckdns.org."
  fi

  local fqdn="${domain}.duckdns.org"
  CERTBOT_BIN=""
  ensure_certbot_and_plugin

  info "Writing DuckDNS credentials to $CREDS_FILE (mode 600)..."
  write_duckdns_credentials "$token"

  info "Requesting Let's Encrypt certificate for $fqdn (waiting ~60s for DNS propagation)..."
  "$CERTBOT_BIN" certonly \
    --non-interactive \
    --agree-tos \
    --register-unsafely-without-email \
    --keep-until-expiring \
    --authenticator dns-duckdns \
    --dns-duckdns-credentials "$CREDS_FILE" \
    --dns-duckdns-propagation-seconds 60 \
    --config-dir "$LE_CONFIG_DIR" \
    --work-dir "$LE_WORK_DIR" \
    --logs-dir "$LE_LOGS_DIR" \
    -d "$fqdn"

  local live_dir="$LE_CONFIG_DIR/live/$fqdn"
  local fullchain="$live_dir/fullchain.pem"
  local privkey="$live_dir/privkey.pem"
  if [[ ! -f "$fullchain" || ! -f "$privkey" ]]; then
    die "Certificate files were not found under $live_dir."
  fi

  mkdir -p "$CERTS_DIR"
  ln -sfn "$fullchain" "$CERTS_DIR/dev.pem"
  ln -sfn "$privkey" "$CERTS_DIR/dev-key.pem"
  info "Linked certs/dev.pem and certs/dev-key.pem."

  update_env_local "$ENV_LOCAL_FILE" "$domain" "$token"
  info "Saved DUCKDNS_DOMAIN and DUCKDNS_TOKEN to .env.local (mode 600)."

  local rc_file
  rc_file="$(detect_shell_rc)"
  local add_domain_choice=""
  read -r -p "Export DUCKDNS_DOMAIN in $rc_file for future shells? [y/N] " add_domain_choice
  if [[ "$add_domain_choice" =~ ^[Yy]$ ]]; then
    upsert_shell_export "$rc_file" "DUCKDNS_DOMAIN" "$domain"
    info "Updated DUCKDNS_DOMAIN in $rc_file."

    local add_token_choice=""
    read -r -p "Also export DUCKDNS_TOKEN in $rc_file? (Not required; .env.local already stores it) [y/N] " add_token_choice
    if [[ "$add_token_choice" =~ ^[Yy]$ ]]; then
      upsert_shell_export "$rc_file" "DUCKDNS_TOKEN" "$token"
      info "Updated DUCKDNS_TOKEN in $rc_file."
    fi
  fi

  local lan_ip
  lan_ip="$(detect_lan_ip)"
  if [[ -z "$lan_ip" ]]; then
    warn "Could not detect your local IPv4 address automatically. Connect to Wi-Fi and sync DuckDNS before starting."
  else
    info "Syncing $fqdn -> $lan_ip on DuckDNS..."
    sync_duckdns_ip "$domain" "$token" "$lan_ip"
    info "DuckDNS updated: $fqdn -> $lan_ip (OK)."
  fi

  printf '\nSetup complete! Next step:\n'
  printf '  pnpm play\n\n'
  printf 'Open the Main Display URL printed by pnpm play in Chrome on your TV or laptop.\n'
}

main "$@"
