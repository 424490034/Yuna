# syntax=docker/dockerfile:1

# 构建阶段：使用仓库锁文件安装依赖并编译 Headless 服务端
FROM node:24-bookworm-slim AS build

RUN npm install -g pnpm@10.28.2 --no-fund --no-audit

WORKDIR /app

# 复制工作区清单与源码，构建依赖严格使用 pnpm-lock.yaml
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY packages ./packages
COPY patches ./patches
COPY src/server ./src/server
COPY src/main ./src/main
COPY src/shared ./src/shared
COPY resources/download-plugins/trusted-keys.json ./resources/download-plugins/trusted-keys.json

RUN pnpm install --frozen-lockfile --ignore-scripts
RUN pnpm exec tsc -p src/server/tsconfig.build.json

# 运行依赖阶段：只安装 Headless 运行期清单，锁定版本并剔除构建工具
FROM node:24-bookworm-slim AS runtime-deps

RUN npm install -g pnpm@10.28.2 --no-fund --no-audit

WORKDIR /app

COPY deploy/nas/server-dependencies.json ./package.json
COPY deploy/nas/server-runtime-lock.yaml ./pnpm-lock.yaml
RUN pnpm install --prod --frozen-lockfile --ignore-scripts \
    && pnpm store prune

# 运行阶段：仅保留编译产物、运行依赖、Web UI 与必需资源
FROM node:24-bookworm-slim AS runtime

ENV NODE_ENV=production

RUN apt-get update \
    && apt-get install -y --no-install-recommends aria2 ca-certificates tini \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
LABEL org.opencontainers.image.licenses="MIT"

COPY deploy/nas/server-dependencies.json ./package.json
COPY --from=runtime-deps /app/node_modules ./node_modules
COPY --from=build /app/dist-server ./dist-server
COPY src/server/web ./web
COPY resources/download-plugins/trusted-keys.json ./resources/download-plugins/trusted-keys.json

# 生成运行镜像的 SBOM 与第三方许可证清单
COPY deploy/nas/generate-sbom.mjs /usr/local/bin/generate-sbom.mjs
RUN SOURCE_DATE_EPOCH=1700000000 node /usr/local/bin/generate-sbom.mjs /app/node_modules /app/legal \
    && rm /usr/local/bin/generate-sbom.mjs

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
