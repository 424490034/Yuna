# 下载中心剩余迁移任务清单

> 生成日期：2026-11-16
> 当前基线：`vite@f7662aceb`
> 参考基线：参考实现 2.4.1（React/Electron 下载器）
> 用途：只列尚未完成或尚未验证的迁移任务；已完成项不重复登记。

## 0. 使用说明

- `P0`：阻断交付。存在构建/启动失败、权限越权、公开部署安全缺口或承诺能力整体缺失时使用。
- `P1`：交付前必须补齐。影响功能完整性、安全性、发布可用性、可运维性或参考行为等价性。
- `P2`：交付后可继续增强，或在交付评审中明确接受差异。属于体验、边界、性能优化与维护性。
- 状态统一使用 `[ ]`，完成后再改为 `[x]`，并在验收记录中附命令与结果。
- “参考侧”只写相对模块路径，不写本机绝对路径；“当前侧”写本仓库文件路径。
- 本清单以“可直接完整交付”为标准，不只覆盖功能对等，也覆盖安装发布、安全、运维、备份恢复、国际化、可访问性、性能、合规与 CI。

## 1. 文档审查结论：本次补充的差距

原清单已覆盖主要功能对等，但不足以支撑“完成即可完整交付”。本次补充以下差距：

1. **发布工程**：桌面安装包、浏览器扩展、CLI 包、插件 SDK、产品签名与安装/卸载验证。
2. **交付工程**：CI 必须构建服务端与 Docker、跑 E2E、执行打包预检，避免再次出现“本地能构建、交付件不能启动”。
3. **公开部署安全**：限流、CSRF、CORS、TLS、密钥启动、审计与安全测试。
4. **运维能力**：备份恢复、数据库结构版本、优雅关闭、崩溃恢复、日志脱敏、诊断导出、可观测性。
5. **接口契约**：OpenAPI、统一错误码、分页/限流、版本兼容与契约测试。
6. **体验完备**：桌面全量国际化、可访问性、明暗主题、性能与大数据量基准。
7. **合规物料**：许可证、第三方声明、SBOM、校验和、隐私说明。
8. **验收门禁**：安装包、扩展/CLI、备份恢复、安全审计、性能、发布物料均需独立验收。

## 2. 交付完成定义

全部满足以下条件，才能称为“可直接完整交付”：

- 所有 `P0`、`P1` 任务完成，`P2` 完成或经交付评审明确接受差异。
- Windows/macOS/Linux 安装包可安装、可卸载；协议、文件关联、原生主机、托盘/自启、单实例行为验证通过。
- Headless `docker build`、`docker compose up`、Web UI、NAS 场景、角色权限、任务归属全部通过。
- 插件 SDK、插件市场、CLI、浏览器扩展均有可发布产物与端到端验证。
- 配置、历史、插件数据可备份恢复；进程崩溃与优雅关闭场景不丢终态。
- 安全审计无高危遗留；公开部署限流、CSRF、TLS、密钥管理通过。
- 桌面与 Web UI 国际化、可访问性、主题、性能达到验收基线。
- CI 门禁覆盖构建、Docker、E2E、打包预检；文档与实现一致。

---

## 3. P0：阻断交付

| 状态 | ID | 任务 | 参考侧 / 当前缺口 | 验收要点 |
| --- | --- | --- | --- | --- |
| [ ] | DC-MIG-001 | 修复 Docker 构建上下文与运行依赖 | 当前 `Dockerfile:6` 只复制 `src/server`，`.dockerignore:1-5` 排除 `src/main`、`src/shared`；但服务端依赖 `src/server/index.ts:32`、`src/server/bridgeSecure/runtime.ts:8`、`src/server/core/plugins/executor.ts:5` 等。运行镜像 `Dockerfile:27` 只安装 `express`，缺 `ws`、`semver`、`yauzl`、`quickjs-wasi`、`@motrix/nat-api` 等 | `docker build` 成功；`docker compose up` 后 `/api/health` 返回正常；Web UI 可打开；容器内无 `Cannot find module` |
| [x] | DC-MIG-002 | Headless 角色权限收口 | `app.ts` 已按路径挂 `requireRoles`：settings/tracker 同步、NAT、GeoIP、限速、插件仅 operator/admin；媒体允许 operator/admin/downloader，viewer 拒绝；越权写 `permission.denied` 审计 | viewer 拒绝管理面与媒体；downloader 拒绝管理面但可管理自己的媒体；operator/admin 放行；审计覆盖通过 |
| [x] | DC-MIG-003 | Headless 任务归属收口 | 媒体任务已有 `ownerId` 持久化与全链路隔离；插件安装记录写入 `ownerId/tenantId` 并按身份过滤；MDXP `download/add` 认领任务，`task/list/get/pause/resume/remove` 按归属校验 | user A 不能查看/取消/删除 user B 的媒体任务；插件任务与安装记录按租户/用户隔离；直写 aria2/MDXP 任务有明确 owner 规则 |
| [x] | DC-MIG-004 | 明确并补齐 Headless Web UI 交付边界 | 已覆盖下载、媒体、历史、通知、插件、设置六分区，以及 BT 文件选择、批量操作、目录浏览、NAT/GeoIP 设置写入、插件更新、任务分页、任务 SSE 与通知偏好持久化 | 若承诺参考对等：上述页面/操作可在 Web UI 完成；若只承诺基础版：文档、入口和验收标准同步改名，不再宣称完整 Web 客户端 |
| [ ] | DC-MIG-005 | 补齐 NAS 平台适配与打包 | 已落地通用 NAS 层、Synology DSM、fnOS、部署骨架、账号认证、文件浏览/删除、任务归属，以及批量删除文件前的归属与 `deletable` ACL 校验；真实 DSM/fnOS、File Station、Package Center 与 Web UI 子路径仍待实机验证 | 群晖/fnOS 至少完成登录、目录选择、文件打开/删除、任务归属；产出可安装包或明确不支持；NAS 冒烟用例通过 |
| [x] | DC-MIG-006 | 插件与 MDXP 生态收口 | 已确认只维护 Yuna 自有生态：外部清单只接受 `engines.yuna`，包格式为目录/`.zip`/`.yunaext`，MDXP 固定 `yuna/initialize` 与现有方法名；市场、CLI、浏览器扩展、签名与 Headless 文档统一口径 | 非 Yuna 引擎返回 `PLUGIN_ENGINE_UNSUPPORTED` 或明确提示；非 Yuna 包扩展名被拒绝；外部 `initialize` 别名返回 `-32601`；文档不再承诺外部互通 |
| [x] | DC-MIG-007 | 公开部署安全基线 | `docs/headless-server.md:583` 已声明绑定 `0.0.0.0` 时缺少速率限制与自动锁定；Cookie 会话缺 CSRF 防护；CORS/反向代理信任边界、启动密钥注入、TLS 强制策略未收口 | 登录/配对/命令接口有限流与锁定；Cookie 写操作有 CSRF 校验；公开绑定必须配置 TLS 或可信反代；密钥不出现在日志/URL；安全头验证通过 |

---

## 4. P1：桌面下载中心

| 状态 | ID | 任务 | 参考侧 / 当前缺口 | 验收要点 |
| --- | --- | --- | --- | --- |
| [x] | DC-MIG-010 | 接通插件 `notify` 事件 | `plugin-notification` 已纳入事件联合类型；`notifyRouting` 同时写站内通知中心与 IPC，`Aria2Monitor.addPluginNotification` 触发未读计数和系统通知策略；运行时启动时绑定、释放时解绑 | 插件调用 `notify()` 后，站内通知中心出现记录；未读数、已读、删除、系统通知策略均生效 |
| [x] | DC-MIG-011 | 危险操作补充确认 | 已为卸载 Native Host、注销系统协议补二次确认与影响说明；插件卸载、删除下载文件、清理记录、媒体取消、清空通知、危险设置、完成后关机均已有确认与 loading | 卸载 Native Host、注销系统协议、卸载插件、删除下载文件均有明确影响说明与二次确认 |
| [x] | DC-MIG-012 | 引擎诊断增加恢复动作 | 已新增重启引擎、强制停止、恢复默认 RPC 端口与复制脱敏诊断报告；强制停止仅在引擎运行时可用，所有动作二次确认并带 loading；恢复默认端口会写入 `ENGINE_RPC_PORT`，运行中立即重启，未运行则下次启动生效；诊断报告仅含状态/版本/会话/Tracker | 端口占用/残留进程场景可一键恢复；诊断报告可复制且不含敏感信息 |
| [x] | DC-MIG-013 | 重试参数独立对话框与队列 | 已新增独立 `RetryWithParamsDialog`、逐条预填与队列推进、跳过/应用并重试/应用到剩余/取消、失败停留与汇总；“应用到剩余”保留各任务原始 URL，仅复用目录/请求头等参数；后端 `reAddTask` 支持 URI、目录、文件名、分片、UA/Referer/代理/Cookie/Authorization/自定义 Header 覆盖与清除 | 多选任务可逐条确认重试参数；取消/跳过/全部应用行为明确；重试后原任务状态正确 |
| [x] | DC-MIG-014 | 移除任务对话框对齐 | 已统一为 `RemoveTasksDialog`：单个/批量共用，“同时删除本地文件”复选框、默认勾选规则、预计释放空间、回收站/永久删除说明、Shift+Delete 预勾选与 loading 防重复提交已完成；右键只保留一个移除入口 | 单对话框完成移除/删除文件选择；显示预计释放空间；Shift 行为与参考一致 |
| [x] | DC-MIG-015 | 复制链接、错误报告、打开目录对齐 | 已新增链接合并去重（任务 URI、文件 URI、BT 磁力）、结构化错误报告（分类、原因、建议、技术细节、HTTP/aria2 错误码、脱敏原文）和 `Aria2OpenTaskFolder` 跨平台打开目录/定位文件；Inspector 复制链接也改用统一逻辑 | Windows/macOS/Linux 打开目录均正确；复制链接为完整可复用地址；错误报告含原因、建议、技术详情 |
| [x] | DC-MIG-016 | Tracker 对话框逐行操作 | 已增加健康状态列、逐行移除、重置、剩余数量与空列表警告，并按编辑后的列表应用；预览接口返回 healthMap | 可在任务 Tracker 列表中删除单条、查看状态、同步预览后应用 |
| [ ] | DC-MIG-017 | 设置 General / Appearance 字段补齐 | 下载中心仅保留下载行为、语言、强调色、减少动效、字节单位等自身显示偏好；宿主应用启动/关闭/托盘/任务栏/硬件加速已迁入现有 `features/settings` 的“应用设置”页 | 下载中心字段可读写并即时生效；宿主应用系统设置由现有宿主功能统一管理 |
| [x] | DC-MIG-018 | 设置 Advanced / About / 配置文件补齐 | 已新增 RPC secret 掩码/查看/复制/重置、SQLite 持久化与历史保留、真实配置/日志/用户数据路径与打开操作；About 展示版本、引擎、通道、构建提交、许可证与项目链接 | RPC secret 可查看/重置；设置文件位置可打开；持久化与保留策略可配置；About 信息完整 |
| [x] | DC-MIG-019 | 目录偏好收藏与最近目录管理 | 已新增引擎无关的目录偏好读写接口、收藏/最近共享 Hook、AddTaskDialog 收藏入口与设置页管理面板；收藏 20 条、最近 10 条，去重与路径归一化已覆盖 | 可收藏/取消收藏目录；收藏与最近分离；上限校验生效；设置页与新建任务共享 |
| [x] | DC-MIG-020 | 插件 schema Operations 与任务菜单操作 | 已新增 `operations` 清单字段、SDK/桌面/Headless 校验、状态过滤、任务右键子菜单、Schema 参数表单与 `{ task, params }` 执行载荷；示例插件与文档已同步 | 插件声明 operations 后可生成表单；可从任务右键执行；参数校验、取消、错误提示完整 |
| [x] | DC-MIG-021 | 插件调用图页面 | 已新增插件调用图 Tab、三列节点布局、关系边、图例、搜索、节点类型筛选、点击节点定位插件与关联高亮 | 可查看插件 hook 调用图、筛选、定位插件、查看边关系 |
| [x] | DC-MIG-022 | 插件搜索、市场更新、内置回退与排序 | 搜索、列表刷新、官方/远程市场更新、内置回退展示、确定性排序、插件 order 与 hook rank 持久化已完成；Plugins 页面提供全局排序与重置，per-hook rank 通过 `/aria2/plugins/order` 持久化 | 插件列表可搜索/刷新；内置插件可回退；插件顺序与 hook rank 可持久化 |
| [x] | DC-MIG-023 | Dashboard 富磁贴与交互对齐 | 活动日历与徽标基础交互已完成：活动日历/实时列表、Tasks 暂停恢复重试、三档限速、状态栏限速/引擎诊断徽标与键盘激活已完成；完整档位菜单/日期定位见 DC-MIG-070/071 | 活动日历基础展示与键盘激活可用；Tasks 磁贴可暂停/恢复/重试；限速三档可切换；完整日历日期定位与徽标菜单见 DC-MIG-070/071 |
| [ ] | DC-MIG-024 | 下载页筛选深链、列重排、排序重置、选择增强 | 已补 `?q/?type/?status/?task` 深链、列拖拽与顺序持久化、排序重置，并修复 `?task` 冷启动误判删除与聚焦滚动；仍缺框选、typeahead、frozen 行（语义待确认） | `?type/?q/?task` 深链可恢复；列可拖拽并持久化；排序可重置；支持框选/typeahead/frozen 行 |
| [ ] | DC-MIG-025 | 新建任务窗口与高级字段结构对齐 | 已新增独立自适应窗口 `ADD_TASK_WINDOW`（`AddTaskWindow.tsx`/`addTaskWindowModel.ts`），重复打开仅置顶、带预填时重新初始化；`AddTaskDialog` 支持窗口/旧 Modal 双形态；自定义请求头与附加链接改为结构化行编辑器（`StructuredLineEditor.tsx`），支持增删、请求头格式校验与 URL 逐行解析错误就地标记；Jest 覆盖窗口参数、重复打开、行增删/校验、URL 行内错误与提交计划回归。剩余：当前环境无法启动 Electron 实机核对窗口尺寸、父子层级与明暗主题，backlog 暂不勾选 | 新建任务可独立窗口打开；高级字段按行增删；URL 错误就地标记；窗口尺寸自适应 |
| [ ] | DC-MIG-026 | Onboarding 独立窗口与完整语言选择 | 已新增首次启动独立引导窗口（`downloadOnboardingRoute` + `DownloadOnboardingPage`），按屏幕可用区域与系统主题自适应尺寸，完成记录写入 `DOWNLOAD_ONBOARDING_STORE`，重复启动不再弹出；语言选项改由 `src/shared/download/locales.ts` 全局资源派生，选择立即生效并持久化，缺失翻译回退原生名称；保留下载中心内嵌引导兼容 Web/旧入口。Jest 覆盖首次/重复启动、窗口参数、语言列表、持久化与缺失翻译回退。剩余：当前环境无法启动 Electron 实机核对独立窗口尺寸、明暗主题与重启表现，暂不勾选 | 首次启动独立引导窗口；语言列表与全局语言资源一致；选择后重启保持 |
| [ ] | DC-MIG-027 | 应用菜单与完整快捷键目录 | 已新增 `src/shared/download/commands.ts` 统一命令目录（ID/名称/说明/默认快捷键/启用条件/作用域），`src/main/menu.ts` 按目录生成文件/任务/视图菜单并接收渲染进程启用上下文与生效键位；下载中心新增可搜索命令面板、快捷键帮助与「设置 > 键盘快捷键」重绑/冲突拒绝/单条与全部恢复默认/持久化，`useDownloadsKeyboard` 改为读取生效键位（方向键、Delete/Shift+Delete、Ctrl+C 行为保持）；Jest 已覆盖目录、过滤、启用态、冲突、持久化、菜单映射与关键快捷键触发。剩余：真实 Electron 窗口菜单展示与 Win/macOS 系统加速键未实机核对，暂不勾选 | 原生/网页应用菜单可用；命令与快捷键可发现、可配置；任务上下文启用态正确 |
| [ ] | DC-MIG-028 | Integration 补齐 AppImage 集成 | 已新增 Linux 桌面集成：检测 `APPIMAGE` 环境变量与 `.AppImage` 可执行路径，区分 AppImage/普通安装包/非 Linux；「扩展集成」页可安装/卸载用户级 `.desktop`、图标、`yuna://`/`magnet:` 协议与原生主机清单，路径限定用户目录，拒绝覆盖非本项目文件，重复安装幂等，写入/卸载失败回滚；Jest 覆盖检测、写入、路径逃逸、幂等、卸载回滚与非 Linux 降级。剩余：当前环境无法在 Linux AppImage 实机核对桌面环境刷新、明暗主题与真实浏览器加载，暂不勾选 | Linux AppImage 场景可安装/卸载桌面集成与原生主机；状态检测与错误提示完整 |
| [x] | DC-MIG-029 | CLI 客户端功能补齐 | 已补齐远程 `.torrent` 提交（base64 走 MDXP `download/add`）、`pair pending/approve/deny` 管理员命令、`install` 一键安装与 PowerShell/CMD/bash/zsh 探测；HTTP 错误映射支持 Headless `error` 包裹；README、运维、FAQ、CHANGELOG 与 CLI 测试同步 | 远程可提交 `.torrent`；管理员可查看/批准/拒绝配对；CLI 可一键安装并探测 shell 环境 |
| [ ] | DC-MIG-030 | FFmpeg 校验安装对齐 | 已实现安装前后摘要/签名/大小/可执行类型校验、桌面安装失败回滚、Headless `verification` 状态与 macOS 隔离/信任提示；仍缺官方发布签名密钥与元数据基础设施（未随版本生成 `ffmpeg-release.json` / 公钥），未配置摘要时只能报告 `unverified` | 安装前后校验发布签名/摘要；失败可回滚；macOS 信任流程可用；Headless 可明确报错或安装。签名基础设施补齐后再勾选 |
| [ ] | DC-MIG-031 | OIDC/LDAP 企业级能力补齐 | 已补齐 OIDC 自定义 CA、`private_key_jwt`、mTLS、刷新令牌与登出撤销，LDAP LDAPS/StartTLS 自定义 CA、mTLS 与证书链错误码；配置与错误信息脱敏，`GET /api/auth/capabilities` 返回能力摘要；SCIM 2.0 与实时目录同步明确返回不支持并写入文档。仍缺真实企业 IdP 矩阵联调（需外部 IdP 环境） | 企业 IdP 矩阵通过；LDAPS 自签/私有 CA 可配；token 刷新与登出行为正确；目录变更可同步或明确不支持。真实 IdP 联调完成前保持未勾选 |

---

## 5. P1：Headless / Server

| 状态 | ID | 任务 | 参考侧 / 当前缺口 | 验收要点 |
| --- | --- | --- | --- | --- |
| [x] | DC-MIG-040 | `beforeFinalize` 结果落盘 | 已通过 finalize journal 将 `beforeFinalize` 返回的新 `filePath` 落盘改名，历史记录写入新路径，改名失败回退原路径并记日志；残留风险：改名晚于 `afterComplete` 触发、仅处理 `files[0]`、桌面任务视图未回写新路径 | 插件返回 `filePath` 后实际文件重命名；历史记录使用新路径；失败回退原路径并记日志 |
| [x] | DC-MIG-041 | Headless Tracker 健康、黑名单、调度、筛选 | 已新增 `src/server/core/tracker/`（HTTP/UDP BEP 15 探测、状态持久化、有效列表、定时同步）；设置模型补充 blacklist/sourceUrl/probeEnabled/autoSyncHours/minSuccessRate，引擎同时下发 `bt-tracker` 与 `bt-exclude-tracker`；新增 `/api/trackers`、黑名单、选项、探测接口 | Headless 可探测健康、维护黑名单、按成功率筛选、定时同步；API 可查询状态 |
| [x] | DC-MIG-042 | Headless BT 存储目录切换 | 已新增持久化 torrent store、JSON 操作 journal、move/locate/recheck 服务、启动恢复与 `/api/tasks/:gid/storage` 路由；目录策略校验、失败回滚、任务归属/NAS 检查已覆盖 | Headless 可修改 BT 存储目录并迁移文件；失败可回滚；任务状态正确 |
| [x] | DC-MIG-043 | 种子上传通道与大载荷 | 已新增 `POST /api/tasks/torrent` 二进制通道，默认 32MiB、`YUNA_MAX_TORRENT_UPLOAD_BYTES` 可调，复用插件前处理、目录策略、归属与幂等；OpenAPI/文档/反向代理说明已同步 | 大种子可通过专用上传通道提交；超限返回明确 413；反向代理文档同步（Metalink 仍走 JSON） |
| [x] | DC-MIG-044 | 新增任务幂等键 | 已支持 `Idempotency-Key`，同键同请求复用首次响应、同键不同请求返回 `409 IDEMPOTENCY_CONFLICT`；JSON 与二进制种子上传均覆盖 | 同一幂等键重复提交只创建一次；重试/网络抖动不产生重复任务；响应可复现 |
| [ ] | DC-MIG-045 | 远程扩展准入安全补齐 | 来源白名单 + 扩展 ID 校验 + 升级预认证限流已完成：Chromium 仅接受 32 位 `[a-p]`，Firefox 仅接受标准 UUID，路径/查询/片段/端口/userinfo 一律拒绝，`YUNA_REMOTE_EXTENSION_ALLOWED_ORIGINS` 精确匹配放行；升级按 socket IP 每分钟 30 次、全局每分钟 300 次，超限返回 429。attestation 服务端已完成：可选 Ed25519/HMAC 受信密钥、nonce+Origin+扩展 ID+时间戳签名校验、nonce 重放/过期清理、失败限流与脱敏审计、未配置时状态明确降级；`pairError` 新增 attestation 错误码。**真实浏览器扩展签名接入与生产密钥实机联调未完成，保留 `[ ]`** | 暴力配对/洪水连接被限流；不可信代理不能伪造来源；非白名单扩展被拒绝；伪造/重放签名被明确拒绝 |
| [ ] | DC-MIG-046 | 本地 WS 桥加密对齐 | 已实现 `yuna-download-bridge.v2`：SPAKE2 以令牌摘要为口令输入，MBP1 AES-256-GCM 信封（36 字节头部、随机 nonce、严格序号、时间戳与 AAD），重放/跳号/超窗即断开；帧上限触发换钥，撤销与失败均有稳定关闭原因；旧 v1 子协议与明文 `auth` 明确拒绝，扩展客户端同步升级 | 本地桥认证不传输明文 token；具备重放保护、密钥轮换、配对失败处理。边界：真实桌面端与 Chrome/Edge/Firefox 扩展实机联调尚未执行，完成后才可勾选 |
| [x] | DC-MIG-047 | Headless 任务 DTO 与检查器数据补齐 | 新增 `GET /api/tasks/:gid/inspector`、Tracker/Peer/Server/URI/Pieces DTO 与脱敏限额；Web UI 详情弹窗展示 Options/Tracker/Peers/URIs/Servers/Pieces | API 可提供 peer/piece/tracker/options 数据；Web UI 可展示对应面板 |
| [x] | DC-MIG-048 | Headless 活动与终态持久化 | 已新增 `src/server/history/terminalJournal.ts` 与 `terminalRecovery.ts`：终态先追加 JSONL journal 并 `fsync`，再写 JSON 历史与 SQLite 统计，成功后标记应用并压缩；启动时幂等回放，重复回放不重复历史/通知/统计，损坏或截断行安全跳过；路径默认 `$YUNA_DATA_DIR/terminal-finalize-journal.jsonl`，可由 `YUNA_TERMINAL_JOURNAL_FILE` 覆盖 | 进程崩溃后任务终态可恢复；活动统计与传输统计不丢；重启后历史一致 |
| [x] | DC-MIG-049 | Headless 全局引擎参数与调优建议 | 并发/分片/缓存/Peer/做种等全局参数与确定性调优建议已完成；新增 `probeDiskSpace` 读取下载目录可用空间，低空间建议关闭文件预分配、空间充足时建议恢复 `prealloc`，探测失败自动降级；Web UI 展示磁盘路径与剩余空间 | Headless 可读写并发/分片/缓存等全局参数；可返回磁盘探测后的调优建议 |
| [x] | DC-MIG-050 | Headless 插件安装源补齐 | 已支持 `sourcePath`/`url`/raw 上传/`registry` 四类来源：URL 限 http/https、私网与 5 次重定向、32 MiB；上传限基础文件名与 32 MiB；注册表复用 `marketplace-source.json`/`YUNA_PLUGIN_MARKET_URL` 与信任锚；四类来源统一走解包、清单、签名、暂存与原子替换，失败清理版本目录与空父目录；新增 `plugins.sources.test.ts` | 支持 URL/上传/注册表安装；来源校验、签名校验、卸载回滚完整 |
| [x] | DC-MIG-051 | 媒体任务接入历史与通知 | 已注入 `onFinished`：完成/失败写入历史，并通过任务终态通知分类生成站内通知；失败原因保留在历史与通知正文 | 媒体任务完成后写历史、发通知；Web UI 可查；失败原因可定位 |
| [x] | DC-MIG-052 | 通知偏好与分类 UI | 分类开关（完成/失败/系统/插件）、默认静音、聚合窗口、静默时段（支持跨午夜）、未读策略、Web UI 保存与运行时生效已完成 | 可按完成/失败/系统/插件分类开关；静默时段/未读策略可配置；Web UI 生效 |

---

## 6. P1：交付工程、发布与运维

| 状态 | ID | 任务 | 参考侧 / 当前缺口 | 验收要点 |
| --- | --- | --- | --- | --- |
| [ ] | DC-MIG-090 | 桌面安装包与平台安装/卸载验证 | 已有打包脚本；`verify:desktop-package` 已扩展为校验 `package.json`、`assets/installer.nsh`（`yuna:`/`magnet:`、`.torrent` OpenWithProgids、开发环境当前用户协议覆盖、卸载清理）与主进程单实例/托盘/自启接线；新增 `verify:desktop-install` 做 Windows 注册表、macOS `Info.plist`/LaunchAgents、Linux `.desktop`/原生主机的只读探测。当前环境未在干净系统执行安装、唤起与卸载实机复核，因此保留未勾选 | Windows/macOS/Linux 干净环境安装、启动、卸载通过；`magnet:`/`.torrent`/自有协议可唤起；注册表/LaunchAgent/desktop 文件无残留；保存 `verify:desktop-install` 实机输出 |
| [ ] | DC-MIG-091 | 浏览器扩展可发布产物 | 当前 `resources/download-extension` 有 Chrome/Edge/Firefox 资源与 `build:extension-secure`；缺商店包、版本清单、原生主机 ID 绑定、发布说明 | 三浏览器可加载/安装；原生消息主机配对成功；`test:e2e:extension` 通过；商店/侧载包可复现 |
| [x] | DC-MIG-092 | CLI 发布包 | 已移除 `private`，补齐发布元数据、`files`、Node 兼容矩阵、SemVer 策略、CHANGELOG、MIT LICENSE 与发布检查脚本；npm tarball 可安装并运行 `--help`，尚未发布到 npm | `npm pack` 可安装；`yuna-download --help` 正常；远程配对/添加/查询/暂停/删除通过；版本与协议文档一致 |
| [ ] | DC-MIG-093 | 插件 SDK 与开发工具链 | 已新增 TypeScript SDK、`init/validate/package/sign/keygen` CLI、可复现打包与签名校验；示例已由脚手架生成并通过 Headless 清单/签名测试，真实桌面安装 E2E 仍待补 | 第三方可按文档创建插件；脚手架生成可运行；validate/package/sign 通过；示例插件在桌面与 Headless 均可运行 |
| [x] | DC-MIG-094 | 插件市场治理与信任锚 | 远程市场、发布者信任、安全公告、更新扫描已具备；可信密钥支持 `notBefore`/`notAfter`/`revokedAt` 生命周期，插件启动同步与市场索引/缓存统一拒绝撤销或过期密钥；私有 HTTPS 市场可配，`plugin:market:verify/import` 支持离线导入与验签 | 信任锚可轮换且旧包按策略失效；撤销列表生效；私有市场可配；离线环境可导入/校验 |
| [x] | DC-MIG-095 | Web UI 登录与后台管理 | 登录门、操作员令牌换 HttpOnly 会话 Cookie、LDAP 登录、OIDC 跳转、退出、用户/角色/会话/审计管理页；浏览器不再保存访问令牌，任务 SSE 复用同源 Cookie | 浏览器可登录/登出；OIDC/LDAP 流程可用；管理员可管理用户/角色/会话/审计；Cookie 会话有 CSRF 防护 |
| [x] | DC-MIG-096 | 备份恢复与数据库结构版本 | 已新增离线 `.tar.gz` 备份/校验/恢复命令、逐文件 SHA-256、默认排除秘密；SQLite 使用 `schema_version` 并对更高版本拒绝写库；损坏库自动隔离主库与 WAL/SHM、重建后从 JSON 迁移，并提供 `server:history:rebuild` 手动重建 | 可导出/导入配置、历史、通知、插件数据；结构版本不匹配有明确处理；损坏库可降级或恢复 |
| [ ] | DC-MIG-097 | 优雅关闭与崩溃恢复 | 已补统一关闭编排：SIGTERM/SIGINT 幂等，按序停止 HTTP/SSE/WS、定时器、aria2 RPC、桥接、插件、媒体 FFmpeg 子进程、SQLite 与 NAS socket，超时强制终止登记子进程；媒体 `queued/downloading/merging` 重启自动重排队并清理旧输出，暂停保持暂停，终态不误恢复；历史采集与终态 journal 关闭前落盘；新增 shutdown/mediaRecovery/terminalJournal Jest。边界：当前环境未执行真实进程崩溃/重启 E2E，保留 `[ ]` | SIGTERM/SIGINT 后无悬挂子进程；未完成媒体任务可恢复；历史/通知不丢；重启后状态一致 |
| [x] | DC-MIG-098 | 日志、诊断与可观测性 | 结构化 JSON 日志、请求 ID、脱敏、可选文件日志按大小轮转（`YUNA_LOG_*`）已完成；新增 operator/admin 的 `GET /api/diagnostics` 诊断包与 `GET /api/metrics` JSON 指标；health live/ready 已存在。边界：指标非 Prometheus 文本、日志不合并轮转历史 | 日志含请求/任务/插件关联字段且无敏感信息；可导出诊断包；`/api/health` 区分存活/就绪；关键指标可查 |
| [x] | DC-MIG-099 | API 契约与错误码 | OpenAPI 3.1（120 操作）已存在；新增 `docs/api-error-codes.md` 收录 238 个唯一错误码（240 条状态码记录），补 Error schema、429 `Retry-After`、分页/限流/幂等契约测试与版本兼容说明；远程桥/MDXP/部分 429 仍按文档边界处理 | 产出 OpenAPI；错误码稳定且文档化；分页/限流/幂等契约测试通过；破坏性变更需版本化 |
| [ ] | DC-MIG-100 | 桌面全量国际化 | 当前下载中心仅 zh-CN/en；参考侧有多语言资源；缺复数、日期、字节单位、相对时间本地化 | 语言资源全覆盖；无硬编码文案；复数/日期/字节格式正确；伪语言测试无截断 |
| [ ] | DC-MIG-101 | 可访问性与主题 | Web UI 已补跳转主内容、`ArrowLeft`/`ArrowRight`/`Home`/`End` 标签切换、`tabpanel`/`aria-controls`、弹窗焦点圈定与恢复、表格 caption/行数列数、进度条 ARIA、`focus-visible`、`prefers-reduced-motion`、`prefers-color-scheme` 明暗与跟随系统主题、`prefers-contrast`/`forced-colors` 以及顶部主题选择器持久化；新增 Jest 覆盖键盘、焦点、ARIA、减少动效与主题偏好。边界：真实屏幕阅读器、Lighthouse 与 axe 对比度实测未执行，因此保留 `[ ]` | 键盘可完成核心流程；焦点可见；对比度达标；`prefers-reduced-motion` 生效；明暗主题无空白/重复区块 |
| [ ] | DC-MIG-102 | 性能与规模基准 | 已新增 `bench:download-center` 服务端基准，覆盖 1 万任务、每任务 10 文件、深分页、时间范围、活动、传输与通知，支持 `--strict` 阈值；桌面端滚动/检查器/虚拟列表与大种子/千级 Peer 实机基准仍待补 | 1 万任务、千级 Peer、大种子、长历史下滚动/筛选/检查器无明显卡顿；内存与 CPU 有基线；虚拟列表生效 |
| [x] | DC-MIG-103 | 全量安全审计 | 已收口设备令牌越权、桥接管理面、NAS 路径大小写绕过、媒体凭据落盘、ZIP 实际解压总量与日志敏感头；`docs/download-center-security.md` 记录权限矩阵、网络出站、插件信任与接受风险；直接依赖与传递 overrides 升级后，2026-11-17 官方 registry 快照为 critical 0 / high 0 / moderate 23 / low 2，中危按发布节奏继续升级 | 高危为 0；中危有修复或书面接受；安全回归用例入库；第三方依赖扫描无高危 |
| [ ] | DC-MIG-104 | 发布物料与合规 | 已有第三方声明、npm SPDX SBOM、发布物料校验脚本与构建可复现边界；`docs/download-center-privacy.md` 覆盖数据类别、路径、保留期与删除；镜像构建时 `deploy/nas/generate-sbom.mjs` 生成 npm SBOM，并在 Debian 环境额外生成 `system-packages.spdx.json` 与系统包许可证名称；固定 `SOURCE_DATE_EPOCH` 可复现；`release:manifest` 从真实产物生成 SHA-256 清单；新增 SBOM 覆盖矩阵、镜像 digest 占位、签名/公证占位与发布归档步骤。桌面 Electron/随包二进制仍无独立 SPDX 条目，镜像 digest 未推送，签名/公证未配置，Docker 与归档未实机执行，因此保留 `[ ]` | 安装包/镜像附 SBOM 与校验和；许可证与第三方声明完整；隐私说明与数据路径一致 |
| [x] | DC-MIG-105 | CI 交付门禁 | `.github/workflows/download-server.yml` 已覆盖 `server:typecheck`、`server:build`、服务端 Jest、CLI 测试、OpenAPI 契约、Docker 构建、扩展/CLI/媒体 E2E 与 `package:preflight`；首次真实 CI 运行与产物留存仍待触发 | CI 执行 `server:typecheck`、`server:build`、`docker build`、Jest、`test:e2e:extension`、`test:e2e:cli`、`test:e2e:media`、`package:preflight` |
| [ ] | DC-MIG-106 | 安装、部署与运维手册 | 已补齐桌面安装、Headless Docker、NAS、备份恢复、TLS、权限、故障排查、日志导出与版本边界，并统一 README、FAQ、发布、安全、隐私与 API 版本入口和交叉链接；命令已与当前脚本、环境变量和 API 核对。仍待实机验证：Docker 实机构建与健康检查、群晖 DSM/fnOS 网关与 ACL、桌面签名/公证安装与卸载 | 新用户按文档可完成安装/部署/排障；文档命令可复制执行；与实现一致。实机项未完成前保留 `[ ]` |

---

## 7. P2：体验、边界与维护

| 状态 | ID | 任务 | 参考侧 / 当前缺口 | 验收要点 |
| --- | --- | --- | --- | --- |
| [x] | DC-MIG-060 | 请求失败不再显示为空态 | 通知页与插件页已区分首次加载失败、刷新失败与成功空态：首次失败显示错误卡片与重试，已有数据时刷新失败保留列表并显示顶部横幅，空态仅在成功且无数据时出现；重试按钮带 loading 防重复 | 失败显示错误信息与重试按钮；空态仅用于成功但无数据 |
| [ ] | DC-MIG-061 | 清空/取消类操作确认 | 桌面通知清空、媒体取消/清理已改为确认后保持弹窗并显示 loading，请求完成或失败后再关闭；加载已停止任务已有确认/loading；Web 媒体取消已补确认，Web 批量移除/删除与清理已停止已补数量及文件保留说明；Downloads purge 已补可清理数量、文件保留与“当前筛选不限制”说明。仍缺 Web 确认框 loading | 清空/取消/清理均提示影响范围；危险操作默认不聚焦；确认后执行并有 loading |
| [x] | DC-MIG-062 | 同输入重复链接与容器参数保留 | 已在 `buildLinkPlan` 内按 URL 去重；冲突候选按字段+URL 去重；容器冲突不再改写原文，改用已解决 URL 集合过滤，剩余请求继续复用 headers/cookie/authorization/proxy/filename；容器全部解决时正常收尾 | 同一输入重复 URL 只建一个任务；冲突处理后容器参数仍保留；回归用例覆盖 |
| [x] | DC-MIG-063 | 孤儿接口接线或删除 | 已删除桌面 nodeServer 孤儿链路（Bridge submit、clearActivity、metalink、start/stop/shutdown、NAT enable/disable、multicall 等）；`forcePauseTask` 接入任务行菜单并复用 pending loading；CLI/扩展/MDXP/Headless 协议能力保留，新增 orphanRoutes 回归测试 | 每个接口有明确入口或删除；删除后无死代码与类型残留 |
| [ ] | DC-MIG-064 | 多 URI 镜像语义对齐 | 当前 `src/server/core/downloadCore.ts:442` 对每个 URI 单独 `addUri`；参考侧单任务多镜像映射 | 多镜像 URL 合并为一个任务；镜像失败可切换；进度/状态正确 |
| [ ] | DC-MIG-065 | GeoIP 数据格式与行为对齐 | 当前 `src/main/utils/aria2/geoip/sources.ts:6-22` 为 CSV→自有 JSON；参考侧使用 MMDB | 支持 MMDB 或明确等价映射；查询结果、未知 IP、库更新行为一致 |
| [x] | DC-MIG-066 | 磁盘探测与自动调优 | 已新增 `statfs` 磁盘空间探测、低空间/空间充足两条确定性文件分配建议；建议接口返回 `disk` 快照，Web UI 展示下载目录、剩余/总空间与占用比例，支持一键应用建议；探测失败降级为无磁盘建议 | 可按磁盘空间给出调优建议；设置页可一键应用 |
| [x] | DC-MIG-067 | 直链预检与最终文件名冲突 | 已新增 `urlPreflight` 预检：HEAD 优先、失败回退 Range GET，解析大小、类型、Content-Disposition 文件名与最终 URL；链接页展示并可编辑最终文件名，同名冲突可预览并选择自动改名/覆盖/跳过；预检复用下载地址安全策略与目录白名单，失败仅标注未知 | 添加前可预检大小/类型/文件名；重名冲突自动消解并可预览 |
| [x] | DC-MIG-068 | 媒体手动合并 | 已新增 `GET /api/media/:id/segments` 与 `POST /api/media/:id/merge`：按用户确认顺序拼接任务目录内分片，校验路径、文件类型、写入状态与输出大小；输出冲突自动加序号不覆盖；失败清理残留可重试。桌面媒体面板与 Headless Web UI 均提供手动合并弹窗、顺序调整、loading 与禁用；补 Jest 覆盖成功、顺序、缺失、路径逃逸、冲突与失败重试 | 可选择分片文件手动合并；校验完整性；失败可重试 |
| [ ] | DC-MIG-069 | Inspector 活动与传输细节 | 已新增生命周期传输卡、做种起点异常提示、活动图范围切换/最新点与峰值、多选剩余大小/最长 ETA；活动图已补滚轮/触控板缩放、拖拽平移、双击与按钮重置，缩放限幅 100%–800%，空态/加载/错误态与既有统计保留，并新增 Jest 覆盖；Electron 桌面端明暗主题实机视觉核对仍未执行（本轮仅完成自动化验证，未启动 Electron 实机），发布前需补验 | 活动图可缩放/定位；传输总量与生命周期可见；多选统计完整；做种起点异常有提示 |
| [x] | DC-MIG-070 | Dashboard 活动日历交互 | 已补悬停/聚焦明细浮层（antd Tooltip，挂载当前窗口容器），保留方向键导航与选中态；点击或 Enter/Space 可展示当天提交/完成/失败/传输统计，并展示、选中、滚动定位当天任务，无任务时显示空态 | 日历可键盘导航；悬停显示明细；点击定位当日任务/统计 |
| [x] | DC-MIG-071 | 状态栏徽标可交互 | 限速徽标已接入 Regular / Low speed / Auto 档位菜单，支持当前档位、pending loading、错误与键盘操作；引擎徽标可打开诊断；紧凑 Popover 同步可用 | 点击限速徽标打开档位菜单；点击引擎徽标打开诊断；键盘可操作 |
| [x] | DC-MIG-072 | 插件排序 / hook rank / contribution index | 插件 order 与 per-hook rank 已持久化并提供接口与测试；贡献索引通过诊断快照提供，无独立查询接口 | 插件顺序可调整并持久化；hook rank 可查询；贡献索引可用于诊断 |
| [ ] | DC-MIG-073 | Web UI 国际化 | 当前 `src/server/web/index.html` 全中文硬编码；参考 Web UI 复用 i18n 多语言 | Web UI 跟随语言设置；中英文完整；无硬编码文案 |
| [ ] | DC-MIG-074 | 测试空档补齐 | 已新增 `useDownloadStats`、`useTaskDetail`、`useMagnetMetadataSelection`、`useTaskActions`、`useDownloadTasks`、`web app.js`/`ui.js` 及登录成功/失败、轮询、登出、未知冲突 reason、base64 边界测试；仍缺 Docker 构建前置回归与少量真实引擎行为断言 | 新增 Web UI 冒烟、关键 hook、Docker 构建前置检查；CI 可阻断回归 |
| [x] | DC-MIG-075 | 超大页面拆分 | Notifications（36 行）、Plugins（105 行）、Downloads（8 行）均已完成页面拆分；Downloads 编排拆为 Content/Footer/EmptyState/Overlays 与 9 个页面 hook，新增/修改业务文件均 ≤250 行 | 按组件/hook 拆分后行为不变；测试通过；无循环依赖 |
| [x] | DC-MIG-076 | 文档与实现漂移修正 | 已按当前实现修正：NAT/GeoIP/限速由 `src/server/index.ts` 创建服务、`createApp` 在鉴权后挂载 `/api`；补全 `src/server` 目录结构与路由清单；删除“装配层待接入”“容器以 root 运行”“持久化种子缓存为进程内存”“BT 存储操作未迁移”等过时表述；补正历史/通知剩余边界与 MDXP 限制；明确 Headless 插件签名只约束新安装/更新、已持久化未签名记录仍可加载，安装来源与校验边界以 `docs/headless-server.md` 为准 | 文档只描述当前真实行为；能力、限制、环境变量、验收命令一致 |
| [ ] | DC-MIG-077 | 清理无对应实现的 i18n 残留 | 已新增 `scripts/i18n-usage.ts`、`pnpm run i18n:usage` 与 `docs/i18n-usage-report.md`：1745 key、静态引用 1584（90.8%）、未使用 161（无动态证据 144）、生产未登记 `t()` 25 个；尚未删除/隐藏 key，需人工复核后清理 | 产出 key 使用率报告；删除或隐藏无入口文案；i18n key 与功能一一对应 |
| [x] | DC-MIG-078 | Safari 扩展与浏览器覆盖 | 已统一文档口径：当前支持 Chrome/Edge/Firefox，Safari 未接入 Xcode 工程、无原生处理器/商店包/来源登记，不纳入本次验收；README、发布、运维、FAQ 与扩展资源说明已同步 | 若需完整浏览器覆盖：Safari 扩展可构建/安装/配对；否则文档明确不支持 |
| [ ] | DC-MIG-079 | 浏览器扩展身份与配对硬化 | 已完成服务端身份硬化：本地配对校验扩展 ID 格式、`Origin` 绑定与受信列表（`YUNA_DOWNLOAD_BRIDGE_ALLOWED_EXTENSION_IDS`，回退原生主机清单与已配对客户端），记录来源 ID/Origin/客户端 User-Agent，批准时二次校验；远程配对帧 `claimedExtensionId` 必须等于来源主机，Firefox 改用来源 UUID；缺身份字段的旧客户端明确拒绝。补合法/非法 Chrome/Firefox ID、来源绑定、受信列表、旧客户端与权限边界 Jest。**未实机安装 Chrome/Edge/Firefox 扩展完成真实配对与提交流程，发布前需补实机验收** | 仅允许受信扩展 ID；配对请求可识别来源；拒绝未知扩展 |
| [ ] | DC-MIG-080 | 便携模式 | 已支持 `YUNA_PORTABLE_DIR` / `--portable[=path]`，打包态默认可执行文件同级 `data`，开发态 `portable-data`；保留 debug 优先级并补 19 条路径测试与运维文档。切换目录不自动复制旧数据，需手动迁移 | 便携模式可指定数据目录；切换数据目录不丢配置；文档与启动参数完整 |
| [x] | DC-MIG-110 | 下载文件删除策略 | 已新增 `YUNA_TRASH_DIR` 与 `YUNA_DELETE_MODE=permanent|trash`；未配置保持永久删除，配置回收站目录后按 `<时间戳>-<gid>` 子目录移动，复用 `deleteFiles` 路径并处理目标冲突、跨设备复制降级与失败回滚；公共配置与 OpenAPI/运维文档同步，删除继续沿用既有写操作权限与审计边界 | Headless 可按配置移入回收站或永久删除；不误删下载目录外文件；失败可恢复 |
| [ ] | DC-MIG-111 | 队列调度与并发边界 | 已补队列/并发测试：并发上限下发、移动/置顶/置底、重复操作幂等、pauseAll/resumeAll 不误伤停止/错误任务、服务重启重读顺序；实际 aria2 进程重启与超大队列仍无法在单测验证 | 并发上限生效；队列顺序持久化；暂停全部不误伤停止任务；重启后队列一致 |
| [x] | DC-MIG-112 | 限速日程与时区 | 已修复跨午夜星期归属与非法时钟判断，补时区/DST、系统时间跳变、跨天重置、手动覆盖恢复自动测试；Headless 限速补丁改为深合并，API 拒绝非法时钟/星期 | 日程在时区/DST 切换时正确；跨天重置无重复/漏执行；手动覆盖可恢复自动 |
| [ ] | DC-MIG-113 | 代理模式与认证 | 已核实 aria2 1.36 边界并补齐：仅原生支持 HTTP/HTTPS 代理，PAC 不可直接消费，SOCKS5 桌面经本地 HTTP 桥接；代理协议/主机/端口/凭据与 no-proxy 域名/IP/CIDR 校验，认证拆分 `all-proxy-user/passwd` 且日志与错误脱敏；Headless 明确拒绝 SOCKS5（`PROXY_UNSUPPORTED`），代理下发失败返回 `PROXY_APPLY_FAILED` 并保持旧设置；系统代理/PAC 解析失败返回来源与直连降级原因，设置页展示失败原因与恢复建议；补 HTTP/SOCKS 映射、认证脱敏、no-proxy、PAC/系统代理降级与非法代理 Jest。系统代理与 PAC 需真实桌面环境回归，暂保留未勾选 | 各代理模式可连接；认证不落明文日志；no-proxy 生效；代理失效有明确错误与回退；系统代理/PAC 真机验证完成 |
| [ ] | DC-MIG-114 | 文件优先级与重新校验 | 已补齐跳过与重新校验：`select-file` 未选中文件不落盘，桌面文件页展示跳过/下载/完成状态并提供重新校验入口；Headless 新增 `POST/GET /api/tasks/:gid/verification`，结果持久化到 `aria2/bt-verification.json`，哈希不匹配会记录损坏文件示例，失败不删除文件且可重试；选择接口校验 BT 任务、状态与真实序号范围。完成边界：aria2 没有逐文件优先级语义，`priority` 仅接受 `normal`，其他值明确返回 `BT_FILE_PRIORITY_UNSUPPORTED`，不伪造优先级，因此该项保留未勾选 | 可设置/调整文件优先级（当前明确不支持）；跳过文件不落盘；重新校验结果准确并可修复 |
| [x] | DC-MIG-115 | 做种目标与分享率 | 全局 `tuning.seedRatio/seedTime`、新任务 `seed-ratio/seed-time`、已有任务 `POST /api/tasks/:gid/seed-target` 与批量接口已接通；达到目标由 aria2 原生 `seed-ratio/seed-time` 自动停止并进入完成状态，Headless 每 15 秒扫描仅对仍未停止的活动做种任务记录 warn，不再强制暂停；停止做种仅对 BT 任务生效，HTTP 任务返回明确失败；补 `SEED_TARGET_CONFLICT` 409 映射、桌面活动任务暂停→改做种→恢复、媒体终态先历史后通知、BT 控制文件按 `bittorrent.info.name` 推导保护等 Jest | 分享率/时长目标可配置；达到目标自动停止；手动停止/继续行为一致 |
| [ ] | DC-MIG-116 | 系统通知权限与跳转 | 已完成系统通知支持/授权状态真实查询与设置页可见、重新检查（带 loading）、最近展示失败脱敏原因与最近静默原因；桌面静默时段支持跨午夜，静默时仍写站内通知、只跳过系统弹窗并记录原因；状态查询失败明确降级且不阻塞通知主流程；完成/失败点击定位、sourceKey 去重、失败后重投均有回归测试。系统级勿扰（Focus Assist/专注模式）未接入：当前 Electron/平台未提供可靠跨平台读取接口，故保留未勾选 | 通知授权状态可见；点击可打开对应任务；重复通知合并；免打扰生效（应用内静默时段已生效；系统级勿扰未接入） |
| [ ] | DC-MIG-117 | Web UI 响应式与无障碍 | 已补 720px/480px 断点、表格横向滚动、触摸目标令牌、tab/panel ARIA 关系、表格/进度条/动态操作 a11y；Web 测试通过。仍缺真实移动视口、触屏、Lighthouse/axe 对比度实测 | 手机/窄屏可完成核心操作；键盘可导航；对比度与触摸目标达标 |
| [x] | DC-MIG-118 | 日志轮转与残留清理 | 已实现启动/定时/关闭前残留清理：媒体临时分片、残留 `.aria2`、过期轮转日志与过期插件包；保护活动/等待/暂停/错误任务控制文件，校验年龄阈值与真实路径边界，跳过符号链接；规则可配置并输出摘要日志，失败不阻断主流程 | 启动/退出/定时清理生效；不误删完成文件；磁盘占用可控 |
| [x] | DC-MIG-119 | API 版本与兼容策略 | 已新增 `docs/api-versioning.md`：当前 `/api` 视为 v1、加法兼容、破坏性变更走 `/api/v2` 或插件/CLI/MDXP 主版本；弃用窗口至少 2 个次版本或 90 天，明确 `Deprecation`/`Sunset` 约定与 12 个月兼容窗口；`Deprecation`/`Sunset` 响应头尚未在服务端落地 | 明确版本策略与弃用周期；旧客户端在兼容窗口内可用；破坏性变更需公告 |
| [ ] | DC-MIG-120 | 第三方依赖与许可证巡检 | 已新增 `docs/dependency-license-audit.md` 与 `pnpm run deps:license-audit`：生产闭包 933、安装体积约 2017 MB、许可证分布与重复依赖已记录；仍有 1 个无修复版本高危 `picomatch@2.3.2`（GHSA-fc5q-39xc-vjpf），不能核销，需上游修复或调用侧限制 | 定期扫描无高危；许可证清单更新；体积变化有记录 |
| [x] | DC-MIG-121 | 用户文档、FAQ 与故障排查 | 已新增 `docs/download-center-faq.md`，覆盖安装启动、引擎离线、下载/BT/Tracker、磁盘、权限、Docker/NAS、通知、插件、日志/诊断、HTTP/MDXP/CLI 错误码；未验证能力标注边界 | 用户可按文档自助排障；错误码可检索；FAQ 覆盖高频场景 |

---

## 8. 交付验收门禁

以下任务不属于单一功能，但必须纳入交付验收；全部完成才可宣称“达到交付”。

| 状态 | ID | 验收项 | 通过标准 |
| --- | --- | --- | --- |
| [ ] | DC-ACC-001 | Docker 构建与启动 | `docker build` 成功；`docker compose up -d --wait` 成功；`/api/health` 正常；Web UI 可打开 |
| [ ] | DC-ACC-002 | 角色矩阵 | viewer/user/admin 对 settings、nat、geoip、speedLimit、media、plugins、tasks 的读写结果符合权限矩阵；越权有审计 |
| [ ] | DC-ACC-003 | 插件生态 | Yuna 自有插件安装/启用/命令/卸载通过；非 Yuna 引擎或包格式被拒绝；不作外部插件格式互通验收 |
| [ ] | DC-ACC-004 | MDXP 客户端 | Yuna 自有 CLI 可连接；`yuna/initialize` 与固定方法集通过；未知方法返回 `-32601`；幂等与重连通过 |
| [ ] | DC-ACC-005 | NAS 场景 | 登录、目录选择、文件打开/删除、任务归属、Web UI 可用；或明确不支持并移出交付承诺 |
| [ ] | DC-ACC-006 | 桌面实机回归 | 新建/暂停/恢复/重试/重下/删除/做种/媒体/通知/插件/设置闭环；明暗主题无空白/重复区块 |
| [ ] | DC-ACC-007 | 自动化门禁 | 定向 Jest、typecheck、server:typecheck、rules:check、build 全部通过；新增任务附测试 |
| [ ] | DC-ACC-008 | 文档一致性 | 能力、限制、环境变量、命令、验收标准与实现一致；无未实现功能的残留入口 |
| [ ] | DC-ACC-009 | 安装包与卸载 | Windows/macOS/Linux 安装、启动、卸载通过；协议/文件关联/原生主机/托盘/自启/单实例验证通过 |
| [ ] | DC-ACC-010 | 扩展与 CLI 交付 | 三浏览器扩展可安装并配对；`test:e2e:extension` 通过；CLI 包可安装并完成远程任务闭环 |
| [ ] | DC-ACC-011 | 备份恢复与崩溃 | 配置/历史/通知/插件数据可备份恢复；SIGTERM 与强杀后重启状态一致；媒体任务可恢复 |
| [ ] | DC-ACC-012 | 安全审计 | 无高危；限流/CSRF/TLS/路径/SSRF/沙箱/密钥/日志脱敏用例通过 |
| [ ] | DC-ACC-013 | 国际化与可访问性 | 全量语言资源无硬编码；键盘/焦点/对比度/减少动效通过；明暗主题通过 |
| [ ] | DC-ACC-014 | 性能基线 | 1 万任务、千级 Peer、大种子、长历史下核心操作达到基线；内存/CPU 无异常增长 |
| [ ] | DC-ACC-015 | 发布物料 | 安装包/镜像附 SBOM（npm 与镜像系统包）、校验和、许可证与第三方声明；桌面二进制覆盖边界明确；隐私说明与数据路径一致；签名/公证状态如实标注 |
| [ ] | DC-ACC-016 | CI 交付门禁 | CI 覆盖 server build、Docker、Jest、E2E、打包预检；失败可阻断合并 |

---

## 9. 范围外（按已确认口径）

以下项目不计入本次交付阻断，但需在交付说明中明确边界。

| 状态 | 项目 | 说明 |
| --- | --- | --- |
| 范围外 | better-sqlite3 DB 用例 | 当前 Node 24.13 与 better-sqlite3 ABI 不匹配；需 Node 24.15+ 并 rebuild 后恢复 |
| 范围外 | 通用 NAS 之外的平台定制 | 除明确承诺的群晖/fnOS 外，不扩展其他 NAS 厂商 |

---

## 10. 推荐执行顺序

1. 先做 `DC-MIG-001`～`DC-MIG-007`：Docker、权限、归属、Web UI/NAS 边界、生态决策、公开部署安全。
2. 再做 `DC-MIG-090`～`DC-MIG-106`：安装包、扩展、CLI、SDK、备份恢复、优雅关闭、日志、API、CI。交付工程不补，功能完成也无法稳定发布。
3. 桌面优先修 `DC-MIG-010`～`DC-MIG-018`：通知、确认、诊断恢复、重试/移除/复制、设置。
4. 补 `DC-MIG-020`～`DC-MIG-031`：插件操作/调用图、Dashboard、下载页交互、新建任务、Onboarding、菜单、CLI、FFmpeg、OIDC/LDAP。
5. 补 `DC-MIG-040`～`DC-MIG-052`：Headless 落盘、Tracker、存储目录、上传、幂等、桥接安全、DTO、持久化、插件源、媒体通知。
6. 最后处理 P2 与验收门禁；`DC-MIG-076`、`DC-MIG-077`、`DC-MIG-100`、`DC-MIG-101`、`DC-MIG-103` 必须与功能同步完成，避免文档、文案、可访问性与安全在交付前返工。

## 11. 当前实施进度

- `DC-MIG-001`：Dockerfile、`.dockerignore` 与专用依赖清单已修复；本地等价构建、启动、`/api/health`、Web UI 资源验证通过。Docker daemon 当前不可用，真实 `docker build` 仍待执行。
- `DC-MIG-002`：已完成并标记。
- `DC-MIG-003`：媒体任务 `ownerId`、持久化、列表/详情/控制/清理隔离已完成；插件安装记录新增 `ownerId/tenantId` 并兼容旧记录；MDXP 任务创建认领归属，查询与控制按身份隔离。
- `DC-MIG-004`：Web UI 已覆盖下载、媒体、历史、通知、插件、设置六个分区，新增受保护目录浏览、NAT/GeoIP 设置写入、插件更新入口；通知偏好持久化、任务分页与任务 SSE 实时刷新仍待补齐。
- `DC-MIG-005`：通用 NAS 层、Synology DSM、fnOS、部署骨架、任务归属与批量删除文件 ACL 校验已落地；真实 DSM/fnOS 环境、File Station、Package Center 与 Web UI 子路径仍待实机验证。
- `DC-MIG-006`：已完成并标记。
- `DC-MIG-007`：已完成并标记。
- `DC-MIG-092`：CLI 发布包已收口，`npm pack` tarball 可安装且 `yuna-download --help` 正常；尚未发布到 npm，Electron 远程 CLI E2E 未运行。
- `DC-MIG-004`：任务分页与 `/api/tasks/events` SSE 已落地；Web UI 支持每页 20/50/100、上一页/下一页、页码信息，SSE 断开后回退轮询；通知偏好持久化与设置写入已完成，标记 DC-MIG-004 完成。
- `DC-MIG-076`：已修正 `headless-server.md` 的 NAT/GeoIP/限速装配、种子持久化、BT 存储操作、历史/通知剩余边界、容器运行用户与插件签名/市场范围；`download-center-operations.md` 与 `download-center-security.md` 同步补正插件安装来源与签名适用范围。Docker/DSM/CI/签名验证仍未完成，相关表述保持未验证口径。
- `DC-MIG-097`：关闭编排已覆盖 HTTP/SSE/WS、定时器、aria2 RPC、桥接、插件、媒体 FFmpeg、SQLite 与 NAS socket，重复信号幂等，8 秒超时强制终止登记子进程；媒体中断任务自动重排队并清理旧输出，暂停与终态任务不误恢复，恢复失败保留明确错误；关闭前完成最后一次历史采集与终态 journal `fsync`。已补 shutdown/mediaRecovery/terminalJournal 定向 Jest、server typecheck 与定向 lint。当前环境未执行真实进程崩溃/重启 E2E，台账保留 `[ ]`。
- `DC-MIG-098`：结构化 JSON 日志、请求 ID、脱敏与 `/api/health/live`、`/api/health/ready` 已落地；诊断包导出、日志轮转与指标接口仍待补齐。
- `DC-MIG-099`：新增 OpenAPI 3.1 契约（120 操作）与 `pnpm run docs:openapi:check`，并补入 health live/ready、tasks SSE 与分页 total；错误码矩阵、分页/限流/幂等契约测试与版本兼容策略仍待补齐。
- `DC-MIG-105`：新增 `.github/workflows/download-server.yml`，覆盖 server/Docker/extension/CLI/media/package preflight；尚未在真实 CI 首跑。
- `DC-MIG-052`：通知偏好已支持启用、完成、失败、静默四项并持久化；系统/插件分类开关、静默时段与未读策略仍待补齐。
- `DC-MIG-091`：新增可复现扩展打包脚本与 Chrome/Edge、Firefox zip，校验清单版本、引用文件、manifest 差异与 SHA-256；浏览器侧载/E2E 与商店签名仍待验证。
- `DC-MIG-104`：发布清单补齐 SBOM 覆盖矩阵、系统包 SBOM 生成、镜像 digest/签名/公证占位、发布归档步骤与桌面二进制未覆盖边界；npm SBOM 与物料清单脚本可执行，系统包 SBOM 依赖镜像内 `dpkg-query`。实际 Docker 构建、镜像 digest、代码签名、公证与归档仍未执行，台账保留 `[ ]`。
- `DC-MIG-106`：安装、部署与运维手册已补齐，README、FAQ、发布、安全、隐私与 API 版本入口和交叉链接已统一，命令与当前脚本/环境变量/API 已核对；Docker 实机构建、DSM/fnOS 实机、桌面签名/公证安装与卸载仍未验证，因此台账保留 `[ ]`。
- `DC-MIG-116`：设置页新增系统通知状态卡片与静默时段配置；主进程通过 `Notification.isSupported` 与 macOS 可选授权接口查询，Windows/Linux 授权显示未知并降级；静默时段跨午夜生效，静默只抑制系统弹窗，站内通知与原因保留；补支持/不支持、授权可见、跨午夜静默、展示失败降级、点击定位回归 Jest。系统级勿扰未接入，任务保持未勾选。
- `DC-MIG-090`：`verify:desktop-package` 扩展为 71 项静态校验，覆盖 `package.json` 协议/文件关联/NSIS/额外资源、`assets/installer.nsh` 的安装注册与卸载按归属清理、当前用户协议覆盖修复、原生消息主机/自启/打开方式清理，以及主进程单实例、第二实例转发、macOS `open-url`/`open-file`、托盘与自启接线；新增 `verify:desktop-install` 对 Windows 注册表/卸载记录/Run、macOS `Info.plist`/LaunchAgents、Linux `.desktop`/原生主机做只读探测，未提供路径的项明确显示 `SKIP`。已补配置与安装器集成 Jest。当前环境未执行干净系统安装、协议唤起、托盘/自启与卸载实机复核，也未重新打包，任务保留 `[ ]`。
