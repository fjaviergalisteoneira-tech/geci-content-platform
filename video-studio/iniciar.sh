#!/bin/sh
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Falta Node.js 20 o superior: https://nodejs.org"; exit 1; }
exec node server.mjs --open
