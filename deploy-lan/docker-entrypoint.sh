#!/bin/sh
# ClipMill LAN container entrypoint.
#   1. make sure the persistent web volume holds the bundle baked into this image
#   2. hand over to nginx (plain HTTP on port 80)
set -eu

WEB_DIR="${CLIPMILL_WEB_DIR:-/usr/share/nginx/html}"
SEED_DIR="${CLIPMILL_SEED_DIR:-/opt/clipmill/dist}"

log() { echo "[clipmill] $*"; }

# ---- web bundle -----------------------------------------------------------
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

# ---- serve ----------------------------------------------------------------
log "starting nginx (http 80, no TLS)"
exec nginx -g 'daemon off;'