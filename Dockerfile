# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim AS build

WORKDIR /app

# 安装构建期依赖（含仅用于类型解析的开发依赖）
COPY deploy/nas/server-dependencies.json ./package.json
RUN npm install --no-package-lock --no-fund --no-audit --ignore-scripts

# server 源码依赖 main/shared 目录，必须一并进入构建上下文
COPY src/server ./src/server
COPY src/main ./src/main
COPY src/shared ./src/shared

RUN ./node_modules/.bin/tsc -p src/server/tsconfig.build.json

FROM node:24-bookworm-slim AS runtime

ENV NODE_ENV=production

RUN apt-get update \
    && apt-get install -y --no-install-recommends aria2 ca-certificates tini \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
LABEL org.opencontainers.image.licenses="MIT"

# 仅安装生产依赖，避免把构建工具带入运行时
COPY deploy/nas/server-dependencies.json ./package.json
RUN npm install --no-package-lock --omit=dev --no-fund --no-audit --ignore-scripts \
    && npm cache clean --force

# 生成镜像内 SBOM 与第三方许可证清单
COPY deploy/nas/generate-sbom.mjs /usr/local/bin/generate-sbom.mjs
RUN SOURCE_DATE_EPOCH=1700000000 node /usr/local/bin/generate-sbom.mjs /app/node_modules /app/legal \
    && rm /usr/local/bin/generate-sbom.mjs

COPY --from=build /app/dist-server ./dist-server
COPY src/server/web ./web
COPY deploy/nas/aria2-entrypoint.sh /usr/local/bin/aria2-entrypoint.sh

RUN chmod +x /usr/local/bin/aria2-entrypoint.sh \
    && mkdir -p /downloads /config \
    && chown -R node:node /app /downloads /config

ENV YUNA_SERVER_HOST=0.0.0.0
ENV YUNA_SERVER_PORT=17800
ENV YUNA_DOWNLOAD_DIR=/downloads
ENV YUNA_DATA_DIR=/config
ENV YUNA_WEB_DIR=/app/web
ENV YUNA_CONTAINER_ROLE=server

EXPOSE 17800
VOLUME ["/downloads", "/config"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD ["node", "-e", "const role=process.env.YUNA_CONTAINER_ROLE;if(role==='aria2'){require('node:child_process').execFileSync('aria2c',['--version'],{stdio:'ignore'});process.exit(0)}fetch('http://127.0.0.1:'+(process.env.YUNA_SERVER_PORT||'17800')+'/api/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

USER node
STOPSIGNAL SIGTERM

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist-server/server/index.js"]
