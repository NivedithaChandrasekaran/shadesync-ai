FROM node:24-bookworm-slim AS build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN VITE_API_BASE=/api VITE_ANALYSIS_ENABLED=true VITE_MATCHING_ENABLED=true npm run build
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev

FROM python:3.12-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends libseccomp2 libgomp1 libstdc++6 ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=build /usr/local/bin/node /usr/local/bin/node
WORKDIR /app/ai-service
COPY ai-service/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY ai-service/*.py ./
RUN python weights.py && node --version
COPY --from=build /app/frontend/dist /app/frontend/dist
WORKDIR /app/backend
COPY --from=build /app/backend/node_modules ./node_modules
COPY backend/package.json backend/swatches.json backend/*.js ./
ENV NODE_ENV=production PORT=10000 PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
USER 10001:10001
EXPOSE 10000
CMD ["node","release.js"]
