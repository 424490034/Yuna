# NAS 部署骨架

本目录只放 NAS 相关说明与 aria2 容器入口脚本；compose 示例位于仓库根目录 `docker-compose.yml`。

## 目录规划

```text
<nas-data>/
├── downloads/          # 下载目录，映射到容器 /downloads
└── data/aria2/         # aria2 会话文件，映射到容器 /config
```

## 启动

```bash
cd <repo>
cp .env.example .env
# 必填：ARIA2_SECRET、YUNA_AUTH_TOKEN
docker compose up --build -d
```

访问 `http://<NAS_IP>:17800`。

## 权限

如果 NAS 要求非 root 运行，可在 compose 的 `server` 服务下增加：

```yaml
user: "1000:1000"
```

并确保宿主机 `downloads/` 与 `data/aria2/` 对应对 UID/GID 可写。

## 端口

- 只发布 `17800`。
- aria2 RPC `6800` 仅存在于 compose 内部网络，不对外暴露。

## 升级

```bash
docker compose build --pull
docker compose up -d
```

## 安全

- 不要将 `YUNA_SERVER_HOST` 改回 `127.0.0.1` 后仍从外网访问。
- 使用足够长的 `YUNA_AUTH_TOKEN`，并定期轮换。
- 如需公网访问，请在反向代理层启用 HTTPS 与访问控制。
- `YUNA_ALLOWED_DIRS` 只包含实际下载目录，避免挂载范围过大。
