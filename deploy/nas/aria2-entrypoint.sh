#!/bin/sh
set -eu

: "${ARIA2_SECRET:?ARIA2_SECRET is required}"

mkdir -p /config /downloads
touch /config/aria2.session

exec aria2c \
  --dir=/downloads \
  --enable-rpc=true \
  --rpc-listen-all=true \
  --rpc-allow-origin-all=true \
  --rpc-listen-port=6800 \
  --rpc-secret="$ARIA2_SECRET" \
  --continue=true \
  --auto-file-renaming=true \
  --allow-overwrite=false \
  --save-session=/config/aria2.session \
  --save-session-interval=30 \
  --input-file=/config/aria2.session \
  --max-concurrent-downloads="${ARIA2_MAX_CONCURRENT_DOWNLOADS:-5}" \
  --enable-dht=true \
  --enable-peer-exchange=true \
  --bt-enable-lpd=true \
  --check-certificate=true \
  --ca-certificate="${ARIA2_CA_CERTIFICATE:-/etc/ssl/certs/ca-certificates.crt}"
