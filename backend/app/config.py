"""Server-side configuration (paths, CORS). Read from the environment or backend/.env."""
from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BACKEND_DIR.parent
load_dotenv(BACKEND_DIR / ".env", override=False)

APP_VERSION = "1.0.0"


ANATOMY_PATH = Path(os.getenv("ANATOMY_PATH") or (ROOT_DIR / "shared" / "anatomy.json"))
ML_ARTIFACTS_DIR = BACKEND_DIR / "ml" / "artifacts"
CORS_ORIGINS = [o.strip() for o in (os.getenv("CORS_ORIGINS") or "http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()]
