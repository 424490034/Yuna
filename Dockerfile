# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim AS build

WORKDIR /app
COPY src/server ./src/server

WORKDIR /app/src/server
RUN npm install --no-package-lock --no-fund --no-audit --ignore-scripts \
    typescript@5.2.2 express@4.18.2 @types/node@22.18.13 @types/express@5.0.0
RUN ./node_modules/.bin/tsc -p tsconfig.build.json

FROM node:24-bookworm-slim AS runtime

ENV NODE_ENV=production

RUN apt-get update \
    && apt-get install -y --no-install-recommends aria2 ca-certificates tini \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=build /app/dist-server ./dist-server
COPY src/server/web ./web
COPY deploy/nas/aria2-entrypoint.sh /usr/local/bin/aria2-entrypoint.sh

RUN chmod +x /usr/local/bin/aria2-entrypoint.sh \
    && npm install --no-package-lock --omit=dev --no-fund --no-audit --ignore-scripts express@4.18.2 \
    && mkdir -p /downloads /config

ENV YUNA_SERVER_HOST=0.0.0.0
ENV YUNA_SERVER_PORT=17800
ENV YUNA_DOWNLOAD_DIR=/downloads
ENV YUNA_DATA_DIR=/config
ENV YUNA_WEB_DIR=/app/web

EXPOSE 17800
VOLUME ["/downloads", "/config"]

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist-server/index.js"]
