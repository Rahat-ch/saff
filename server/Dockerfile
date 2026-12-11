FROM node:24-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production \
    TILAWA_CACHE_DIR=/app/.cache/tilawa \
    PORT=8787

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY scripts ./scripts
# Bake the model (~68 MB) into the image so the first request doesn't wait for a download.
RUN node scripts/fetch-model.ts

USER node
EXPOSE 8787
CMD ["node", "src/index.ts"]
