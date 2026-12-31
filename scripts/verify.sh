#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
(cd ai-service && .venv/bin/python -m pytest -q)
(cd backend && npm test)
(cd frontend && npm test && VITE_API_BASE=/api VITE_ANALYSIS_ENABLED=true VITE_MATCHING_ENABLED=true npm run build)
(cd backend && npm run smoke -- --vision --built)
(cd backend && node release-smoke.js)
(cd backend && node local-smoke.js)
