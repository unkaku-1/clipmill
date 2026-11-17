#!/bin/sh
# ClipMill LAN container entrypoint.
#   1. make sure TLS material exists in the persistent certs volume
#   2. make sure the persistent web volume holds the bundle baked into this image
#   3. hand over to nginx (self-signed HTTPS on 443, published as :9000)
set -eu

CERT_DIR="${CLIPMILL_CERT_DIR:-/etc/nginx/certs}"
CRT="$CERT_DIR/clipmill.crt"
KEY="$CERT_DIR/clipmill.key"
SAN_FILE="$CERT_DIR/clipmill.san"
SAN="${CLIPMILL_CERT_SAN:-DNS:localhost,IP:127.0.0.1}"
DAYS="${CLIPMILL_CERT_DAYS:-825}"

WEB_DIR="${CLIPMILL_WEB_DIR:-/usr/share/nginx/html}"
SEED_DIR="${CLIPMILL_SEED_DIR:-/opt/clipmill/dist}"

log() { echo "[clipmill] $*"; }

# ---- 1. TLS ---------------------------------------------------------------
mkdir -p "$CERT_DIR"

need_cert=0
if [ ! -s "$CRT" ] || [ ! -s "$KEY" ]; then
  need_cert=1
else
  previous_san="$(cat "$SAN_FILE" 2>/dev/null || echo '')"
  if [ "$previous_san" != "$SAN" ]; then
    log "TLS SAN changed ('$previous_san' -> '$SAN'), regenerating certificate"
    need_cert=1
  fi
fi

if [ "$need_cert" -eq 1 ]; then
  log "generating self-signed TLS certificate (${DAYS} days) for: $SAN"
  openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days "$DAYS" \
    -keyout "$KEY" -out "$CRT" \
    -subj "/CN=ClipMill LAN/O=ClipMill" \
    -addext "subjectAltName=$SAN" >/dev/null 2>&1
  chmod 600 "$KEY"
  printf '%s' "$SAN" > "$SAN_FILE"
  openssl x509 -in "$CRT" -noout -subject -dates 2>/dev/null || true
else
  log "reusing persisted TLS certificate in $CERT_DIR"
fi

# ---- 2. web bundle --------------------------------------------------------
seed_id="$(cat "$SEED_DIR/.build-id" 2>/dev/null || echo unknown)"
web_id="$(cat "$WEB_DIR/.build-id" 2>/dev/null || echo missing)"

if [ ! -f "$WEB_DIR/index.html" ] || [ "$seed_id" != "$web_id" ]; then
  log "syncing web bundle into persistent volume (volume=$web_id image=$seed_id)"
  mkdir -p "$WEB_DIR"
  find "$WEB_DIR" -mindepth 1 -maxdepth 1 -exec rm -rf {} + 2>/dev/null || true
  cp -a "$SEED_DIR/." "$WEB_DIR/"
  log "web bundle ready: $(cat "$WEB_DIR/.build-id" 2>/dev/null || echo unknown)"
else
  log "web bundle up to date: $web_id"
fi

# ---- 3. serve -------------------------------------------------------------
log "starting nginx (https 443 -> published :9000, http 80 internal/healthcheck)"
exec nginx -g 'daemon off;'