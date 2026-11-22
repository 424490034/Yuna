# Synology DSM 平台包骨架

本目录提供 Headless Server 以 DSM 原生包方式运行的部署骨架。服务只监听包私有 Unix 套接字，由 DSM Nginx 网关转发请求；不开放额外 TCP 端口，也不保存 DSM 密码。

## 目录与权限

```text
/var/packages/yuna/
├── target/server/          # Headless Server 构建产物
├── target/runtime/bin/node # 打包内置 Node
├── var/web.sock            # 应用监听套接字（yuna:http 0660）
├── var/data/               # 令牌、任务归属、历史、设置
└── var/directories.json    # 授权下载根目录
```

- `conf/privilege` 要求以 `yuna` 包账号运行并加入 DSM `http` 组，不能以 root 启动。
- `web.sock` 归属 `yuna:http`，权限 `0660`；仅包账号与受信 Nginx 网关组可连接。
- `directories.json` 只允许 `/volume<数字>/<共享目录>` 形式，启动与每次文件操作都会重新校验真实路径、符号链接和平台 ACL。
- 下载目录本身必须已存在并在 DSM 共享文件夹权限中授予 `yuna` 账号读写权限；应用不会在卷丢失时重建目录。

## 安装与启动

1. 将 `dist-server` 与内置 Node 放入 `target/`，按实际构建版本填充 `INFO` 的 `@VERSION@`、`@ARCH@`、`@CHECKSUM@`。
2. 安装前复制 `directories.sample.json` 为 `/var/packages/yuna/var/directories.json`，把 `roots` 改为实际共享目录。
3. 在 Package Center 手动安装并启动。
4. 打开 DSM 桌面入口，访问 `/yuna/`。

## 监听与网关

- 应用只监听 `YUNA_NAS_SOCKET=$SYNOPKG_PKGVAR/web.sock`。
- Nginx 配置见 `app/nginx/yuna.conf`，必须注入：
  - `x-yuna-dsm-remote-addr`
  - `x-yuna-dsm-server-addr`
  - `x-yuna-dsm-server-port`
  - `x-yuna-dsm-scheme`
- 缺少任一上下文头、连接来自 TCP、或套接字不是约定路径时，服务返回 401/403，不降级为匿名访问。
- 认证使用当前 DSM 会话 Cookie 经本地 SCGI 只读接口校验账号、管理员身份和文件 ACL；Cookie 不落盘、不返回客户端。

## 环境变量

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `YUNA_AUTH_MODE` | 是 | 固定 `synology` |
| `YUNA_NAS_SOCKET` | 是 | 包内 Unix 套接字绝对路径 |
| `YUNA_NAS_CONFIG_FILE` | 否 | 默认 `$SYNOPKG_PKGVAR/directories.json` |`n| `YUNA_NAS_SOCKET_GROUP` | 否 | 套接字附加组，默认 `http`；当前账号必须已加入该组 |
| `YUNA_NAS_ROOTS` | 否 | 配置文件的兜底根目录，Linux 使用逗号或冒号分隔 |
| `YUNA_DATA_DIR` | 否 | 默认 `$SYNOPKG_PKGVAR/data` |
| `YUNA_ARIA2_RPC_URL` | 否 | 默认 `http://127.0.0.1:6800/jsonrpc` |
| `YUNA_ARIA2_SECRET` | 是 | aria2 独立进程的 RPC 密钥 |
| `SYNOPKG_PKGVAR` / `SYNOPKG_PKGDEST` | 是 | DSM 注入的包目录 |
| `YUNA_NAS_ADMIN_ROLE` | 否 | 平台管理员映射，默认 `admin` |
| `YUNA_NAS_USER_ROLE` | 否 | 普通账号映射，默认 `downloader` |

## 健康检查

```sh
curl --unix-socket /var/packages/yuna/var/web.sock http://localhost/api/health
```

期望 HTTP 200，`status` 为 `ok` 或 `degraded`。`/api/nas/status` 需要有效 DSM 会话，只用于排查身份与根目录。

## 卸载与回滚边界

- `preuninst` 停止服务；`postuninst` 不删除 `var/data`、`directories.json` 与下载文件。
- 卸载后重新安装同版本会恢复原任务、设置与归属；旧 DSM 会话需要重新打开应用。
- 回滚时先停止当前包，再安装旧版 SPK，保留 `var` 数据目录；若根目录设备或 inode 变化，应用会拒绝旧授权，需要管理员重新确认目录。
- 回滚不撤销 DSM 共享文件夹权限，管理员需自行核对 `yuna` 账号权限。
- `web.sock` 在退出时删除；异常退出后启动脚本会清理遗留套接字，若发现其它进程仍占用则拒绝启动。

## 未验证边界

- 真实 DSM 版本的 SCGI 接口字段、会话 Cookie 过期行为与 File Station ACL 需要实机确认。
- 卷掉线、共享目录替换、账号降权、DSM 升级后的 Nginx 配置兼容性需要真机演练。
- Web UI 子路径静态资源在当前骨架中未做适配，需在网关层补齐或使用独立入口。
