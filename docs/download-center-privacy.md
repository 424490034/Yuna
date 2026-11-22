# 下载中心隐私说明

本文说明下载中心在桌面端、Headless 服务、NAS、CLI 与浏览器扩展中处理的数据类别、默认路径、保留期限与删除方式。发布方在对外分发前应补充数据控制主体与联系方式，并按实际部署核对本说明。

## 1. 数据类别

| 类别 | 内容 | 是否默认采集 |
| --- | --- | --- |
| 下载任务 | 任务 GID、URL/磁力、文件名、目录、进度、速率、错误信息、BT 文件列表 | 是，保存在本机 |
| 下载历史 | 终态任务快照、活动日聚合、传输统计 | 是，保存在本机 |
| 通知 | 完成/失败通知、已读状态、静默偏好 | 是，保存在本机 |
| 配置 | 下载目录、代理、Tracker、限速、NAT、GeoIP、通知偏好 | 是，保存在本机 |
| 认证 | 操作员令牌摘要、设备令牌摘要、会话、用户/角色、审计 | 仅在启用认证时 |
| 媒体 | 媒体任务、选集、清晰度、下载状态 | 仅在启用媒体下载时 |
| 插件 | 插件包、安装记录、授权、插件数据、插件秘密 | 仅在安装插件时 |
| 日志 | 请求、任务、插件、错误与安全事件 | 是，保存在本机 |
| 诊断 | NAT 诊断、GeoIP 状态、插件诊断、健康状态 | 按操作触发 |

下载中心不上报遥测；除用户主动配置的 aria2 RPC、Tracker 源、GeoIP 更新、OIDC/LDAP、私有插件市场与插件自身网络能力外，不向外部服务发送数据。

## 2. 默认路径

桌面端数据位于应用用户数据目录；Headless 默认使用 `YUNA_DATA_DIR`（默认 `data/`），下载文件位于 `downloads/` 或配置的下载目录。

| 文件/目录 | 内容 |
| --- | --- |
| `server-settings.json` | 代理、Tracker、限速、NAT、GeoIP、通知偏好 |
| `server-history.json` / `server-history.db` | 历史 JSON 与 SQLite 库 |
| `media-tasks.json` | 媒体任务状态 |
| `terminal-finalize-journal.jsonl` | 任务终态 durable journal |
| `operator-token` | 操作员令牌 |
| `device-tokens.json` | 设备令牌摘要 |
| `auth-users.json` | 用户与角色 |
| `auth-sessions.json` | 会话摘要与 OIDC id/refresh token（文件权限 0600，备份默认排除认证数据） |
| `audit.jsonl` | 审计日志 |
| `plugins/` | 插件包、状态、插件数据与秘密 |
| `backups/` | 离线备份归档 |
| `nat-diagnostics.json` | NAT 诊断快照 |
| `geoip-database.txt` | GeoIP 数据库 |

POSIX 平台敏感文件以 `0600`、目录以 `0700` 权限写入；Windows 依赖用户目录 ACL。

## 3. 网络与第三方

- aria2 RPC 默认仅本机回环；远程部署应使用 TLS、强密钥与网络访问控制。
- Tracker、GeoIP、插件市场地址由用户配置；OIDC/LDAP 连接由管理员配置。
- 插件可能按授权访问网络、文件、通知或 FFmpeg；权限与调用记录保存在本机。
- 浏览器扩展仅与本机或用户配置的 Headless 服务通信；配对令牌保存在扩展受控存储中。

## 4. 保留期限

- 历史默认最多 1000 条，可由 `YUNA_MAX_HISTORY` 调整。
- 通知默认保留 90 天，可由 `YUNA_NOTIFICATION_RETENTION_DAYS` 调整。
- 审计默认最多 10000 条，可由 `YUNA_AUDIT_MAX_ENTRIES` 调整。
- 会话默认 12 小时，可由 `YUNA_SESSION_TTL_MS` 调整。
- 日志与备份按部署方轮转与保留策略执行；备份默认排除认证、插件秘密、桥接凭据与审计。

## 5. 导出、删除与恢复

- 导出：使用 `pnpm run server:backup` 生成离线归档；默认不包含秘密，需显式开启对应 `--include-*` 参数。
- 恢复：停止服务后使用 `pnpm run server:restore`，恢复前先校验归档与结构版本。
- 删除：停止服务后删除数据目录与下载目录；卸载桌面端不保证删除用户数据目录，需按操作系统卸载流程手动清理。
- 插件：卸载插件会删除其安装包与插件数据；秘密由插件秘密存储单独管理。

## 6. 用户权利

用户可在本机查看、导出、更正或删除下载任务、历史、通知、配置、插件与认证数据。需要发布方协助时，应通过发布方提供的支持渠道提交请求；对外发布前请在此补充数据控制主体、联系方式与响应期限。

## 7. 发布前核对

1. 核对本文路径、文件与默认保留期与实现一致。
2. 核对安装包、镜像、NAS 包与 CLI 的隐私说明版本一致。
3. 确认日志、诊断包与备份不包含令牌、密钥、Cookie 或私网地址。
4. 确认卸载与删除说明覆盖桌面端、Docker、NAS 与 CLI。
5. 确认发布物料中的 SBOM、许可证清单与物料清单不包含用户数据、令牌、Cookie 或私网地址。
6. 本文当前不放进桌面安装包或镜像的 `legal/` 目录；对外发布时需在发布页同步同一版本，并按 [`docs/download-center-release.md`](./download-center-release.md) 的归档步骤决定是否纳入物料清单校验。

## 8. 相关文档

- 安装、部署、备份恢复与日志导出：[`docs/download-center-operations.md`](./download-center-operations.md)
- 发布物料与数据路径核对：[`docs/download-center-release.md`](./download-center-release.md)
- 安全边界与接受风险：[`docs/download-center-security.md`](./download-center-security.md)
- 常见问题与排障：[`docs/download-center-faq.md`](./download-center-faq.md)
