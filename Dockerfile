# Taiyaar (the learner app) plus the one engine model it calls. Nothing else from the repo is shipped:
# no reference host, attack simulator, consented recordings or non-commercial face weights.
FROM node:24-trixie-slim AS build
WORKDIR /app/prep
COPY prep/package.json prep/package-lock.json ./
RUN npm ci
COPY prep/ ./
RUN npx vite build && npm prune --omit=dev

FROM python:3.14-slim-trixie
COPY --from=build /usr/local/bin/node /usr/local/bin/node
RUN pip install --no-cache-dir numpy==2.5.5
WORKDIR /app
COPY --from=build /app/prep/package.json prep/
COPY --from=build /app/prep/node_modules prep/node_modules
COPY --from=build /app/prep/dist prep/dist
COPY prep/server prep/server
COPY prep/shared prep/shared
COPY prep/web/src/content/problems.ts prep/web/src/content/
COPY tools/taiyaar_engine.py tools/
COPY twin/integrity.py twin/trust.py twin/stats.py twin/schema.py twin/
COPY models/integrity_gbm.json models/integrity_release.json models/
# Accounts and assessments live in /data: mount a persistent volume there or they are lost on redeploy.
# There is no code sandbox inside this container, so assessments refuse to start here (see BLOCKED.md).
RUN mkdir /data && chown nobody /data
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8710 PYTHONDONTWRITEBYTECODE=1 DB_PATH=/data/taiyaar.db
USER nobody
EXPOSE 8710
WORKDIR /app/prep
CMD ["node", "server/index.js"]
