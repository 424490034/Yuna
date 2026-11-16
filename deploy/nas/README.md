# NAS 部署骨架

本目录包含两种 NAS 部署方式：

- `deploy/nas/synology/`：DSM 原生包骨架，服务监听包私有 Unix 套接字，经 DSM Nginx 网关访问。
- `deploy/nas/fnos/`：fnOS 原生应用骨架，服务监听应用目录内 Unix 套接字，经 fnOS 网关访问。
- 容器部署仍使用仓库根目录 `docker-compose.yml`，`aria2-entrypoint.sh` 为容器内 aria2 入口。

## 模式选择

| 模式 | `YUNA_AUTH_MODE` | 监听 | 身份来源 |
| --- | --- | --- | --- |
| 默认 Headless | `operator` | `YUNA_SERVER_HOST:YUNA_SERVER_PORT` | 操作员令牌、设备令牌、会话或回环免密 |
| Synology DSM | `synology` | `YUNA_NAS_SOCKET` Unix 套接字 | 受信 DSM 会话与本地管理员账号 |
| fnOS | `fnos` | `YUNA_NAS_SOCKET` Unix 套接字 | 受信 fnOS 网关身份头 |

NAS 模式下不启用内置 TLS，由平台网关负责 TLS 终止；不要同时配置 `YUNA_TLS_*`。

## 通用安全边界

- 只有服务端监听到约定 Unix 套接字且连接非 TCP 时才接受 NAS 身份。
- 目录浏览、文件删除、任务输出校验都要求目标位于授权根目录内，拒绝 `..`、符号链接与跨卷路径。
- 任务与媒体归属沿用 Headless 既有 `ownership/principal`：普通账号只能看到自己的任务，`admin` 可跨账号，未知任务默认归操作员。
- NAS 文件 ACL 与目录授权在每次请求重新查询；平台 API 不可用时拒绝访问，不回退为无限制。

## 容器模式

```bash
cd <repo>
cp .env.example .env
# 必填：ARIA2_SECRET、YUNA_AUTH_TOKEN
docker compose up --build -d
```

访问 `http://<NAS_IP>:17800`。

## 容器权限与端口

- 如果 NAS 要求非 root 运行，可在 compose 的 `server` 服务下增加 `user: "1000:1000"`，并确保挂载目录可写。
- 只发布 `17800`；aria2 RPC `6800` 仅在 compose 内部网络使用。

## 升级与回滚

```bash
docker compose build --pull
docker compose up -d
```

原生包升级与回滚见各平台 README 的「卸载与回滚边界」。
