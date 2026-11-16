# fnOS 平台包骨架

本目录提供 Headless Server 以 fnOS 原生应用方式运行的部署骨架。服务只监听应用目录内 Unix 套接字，通过 fnOS 网关访问；任务、媒体与文件归属绑定网关身份。

## 权限与目录

```text
${TRIM_APPDEST}/
├── server/                 # Headless Server 构建产物
├── runtime/bin/node        # 内置 Node
├── app.sock                # 应用监听套接字（0600）
└── downloads/              # 默认共享下载目录
${TRIM_PKGVAR}/
└── yuna/                   # 令牌、归属、历史与设置
```

- `config/privilege` 要求以 `yuna` 包账号运行，不能以 root 启动。
- `config/resource` 声明 `yuna/downloads` 共享目录和文件共享/ACL 查询权限。
- `app.sock` 只允许包账号访问；若设备网关无法连接，应修正安装权限，禁止改为全局可写。
- 下载根目录来自 `TRIM_DATA_SHARE_PATHS`，并通过平台文件 ACL 再次校验；API 失败时拒绝访问，不降级为无限制。

## 安装与启动

1. 将 `dist-server` 与内置 Node 放入 `${TRIM_APPDEST}/server`、`${TRIM_APPDEST}/runtime`。
2. 按构建结果填充 `manifest` 的版本与平台占位符。
3. 安装后由 fnOS 生命周期脚本启动；`cmd/main` 只接受 `start`、`stop`、`status`。
4. 使用 fnOS 管理员账号打开应用。

## 监听与网关身份

- 应用只监听 `$TRIM_APPDEST/app.sock`；不监听 TCP。
- 网关必须注入 `x-trim-userid`、`x-trim-username`、`x-trim-isadmin`。
- 身份头只在受信 Unix 监听上生效；来自 TCP、路径不符或缺少管理员声明时返回 401/403。
- `x-trim-isadmin=true` 映射为 `admin`，其它合法值映射为 `downloader`，普通账号只能看到自己的任务。

## 环境变量

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `YUNA_AUTH_MODE` | 是 | 固定 `fnos` |
| `YUNA_NAS_SOCKET` | 是 | 必须位于 `${TRIM_APPDEST}` 内 |
| `TRIM_APPDEST` / `TRIM_PKGVAR` | 是 | fnOS 注入的应用目录 |
| `TRIM_DATA_SHARE_PATHS` | 否 | 共享目录列表，Linux 使用冒号分隔 |
| `TRIM_API_TOKEN` | 是 | fnOS 文件 API 令牌，每次调用读取，不落盘 |
| `YUNA_NAS_GATEWAY_SOCKET` | 否 | 默认 `/var/run/trim_open_gateway_apiscope.socket` |
| `YUNA_NAS_ROOTS` | 否 | 覆盖共享目录列表 |
| `YUNA_DATA_DIR` | 否 | 默认 `${TRIM_PKGVAR}/yuna` |
| `YUNA_ARIA2_RPC_URL` / `YUNA_ARIA2_SECRET` | 是 | aria2 RPC 地址与密钥 |
| `YUNA_NAS_ADMIN_ROLE` / `YUNA_NAS_USER_ROLE` | 否 | 默认 `admin` / `downloader` |

## 健康检查

```sh
curl --unix-socket "${TRIM_APPDEST}/app.sock" http://localhost/api/health
```

`/api/health` 无需身份，返回 200 表示进程存活；`/api/nas/status` 需要网关身份，用于确认当前账号、角色和授权根目录。

## 卸载与回滚边界

- `install_callback`、`uninstall_callback`、`upgrade_callback` 不删除共享目录和私有状态；fnOS 负责最终数据保留策略。
- 卸载前先停止服务；重新安装同版本可恢复任务与归属，旧凭据需重新通过网关认证。
- 回滚时保留 `${TRIM_PKGVAR}/yuna` 与下载目录；若共享目录或 ACL 变化，旧任务仍按当前权限重新校验，越权任务不可见。
- 回滚不会恢复已撤销的文件 ACL；管理员需在 fnOS 中重新授权。
- `app.sock` 在退出时删除；启动时若发现遗留套接字会被清理，若被其它进程占用则拒绝启动。

## 未验证边界

- fnOS 网关头注入、共享目录查询与 ACL 接口字段需要实机确认。
- 账号锁定/降权、共享目录移除、升级后的套接字权限需要真机演练。
- 应用市场发布、跨架构构建与 ARM/x86 原生包验证不在本骨架范围内。
