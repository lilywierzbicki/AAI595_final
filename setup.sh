#!/bin/bash
# One-time install for the AI Class Website (macOS).
# Finds a Python that is 3.10 or newer, builds backend/.venv, installs the website's libraries.
set -e
cd "$(dirname "$0")"

PY=""
for c in python3.13 python3.12 python3.11 python3.10 /opt/anaconda3/bin/python3 /opt/homebrew/bin/python3 python3; do
  if command -v "$c" >/dev/null 2>&1 && "$c" -c 'import sys; sys.exit(0 if (3,10) <= sys.version_info[:2] <= (3,13) else 1)' 2>/dev/null; then
    PY="$(command -v "$c")"; break
  fi
done
if [ -z "$PY" ]; then
  echo "Could not find Python 3.10–3.13. Install Python 3.13 from https://www.python.org/downloads and run this again."
  exit 1
fi
echo "Using $PY ($("$PY" --version))"

echo "==> Server (backend): creating backend/.venv"
rm -rf backend/.venv
"$PY" -m venv backend/.venv
backend/.venv/bin/python -m pip install --upgrade pip -q
backend/.venv/bin/pip install -r backend/requirements.txt

echo "==> Website (frontend): installing libraries"
# The website reads its images from assets/public through this link.
[ -e frontend/public/assets ] || ln -s ../../assets/public frontend/public/assets
(cd frontend && npm install)

echo ""
echo "All set. Start the app with: Terminal → Run Task… → 2. Start the app"
