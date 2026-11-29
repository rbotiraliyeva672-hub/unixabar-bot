#!/usr/bin/env bash
# UniXabar botini Linux serverga o'rnatish (Ubuntu/Debian).
# Ishga tushirish (sudo SIZ):  bash deploy/install.sh
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
RUN_USER="$(whoami)"

echo "==> Papka: $APP_DIR, foydalanuvchi: $RUN_USER"

sudo apt-get update -y
sudo apt-get install -y python3 python3-venv python3-pip

python3 -m venv "$APP_DIR/venv"
"$APP_DIR/venv/bin/pip" install --upgrade pip
"$APP_DIR/venv/bin/pip" install -r "$APP_DIR/requirements.txt"

if [ ! -f "$APP_DIR/.env" ] && [ -f "$APP_DIR/.env.txt" ]; then
    mv "$APP_DIR/.env.txt" "$APP_DIR/.env"
fi
if [ ! -f "$APP_DIR/.env" ]; then
    echo "XATO: $APP_DIR/.env fayli yo'q. .env.example dan nusxa olib, BOT_TOKEN ni yozing."
    exit 1
fi
chmod 600 "$APP_DIR/.env"

sed -e "s|__APP_DIR__|$APP_DIR|g" -e "s|__USER__|$RUN_USER|g" \
    "$APP_DIR/deploy/unixabar.service" | sudo tee /etc/systemd/system/unixabar.service > /dev/null

sudo systemctl daemon-reload
sudo systemctl enable unixabar
sudo systemctl restart unixabar
sleep 3
sudo systemctl status unixabar --no-pager || true

echo
echo "==> Tayyor. Loglar: sudo journalctl -u unixabar -f"
