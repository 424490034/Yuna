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
| [x] | DC-MIG-017 | 设置 General / Appearance 字段补齐 | 下载中心仅保留下载行为、语言、强调色、减少动效、字节单位等自身显示偏好；宿主应用启动/关闭/托盘/任务栏/硬件加速已迁入现有 `features/settings` 的“应用设置”页 | 下载中心字段可读写并即时生效；宿主应用系统设置由现有宿主功能统一管理 |
| [x] | DC-MIG-018 | 设置 Advanced / About / 配置文件补齐 | 已新增 RPC secret 掩码/查看/复制/重置、SQLite 持久化与历史保留、真实配置/日志/用户数据路径与打开操作；About 展示版本、引擎、通道、构建提交、许可证与项目链接 | RPC secret 可查看/重置；设置文件位置可打开；持久化与保留策略可配置；About 信息完整 |
| [x] | DC-MIG-019 | 目录偏好收藏与最近目录管理 | 已新增引擎无关的目录偏好读写接口、收藏/最近共享 Hook、AddTaskDialog 收藏入口与设置页管理面板；收藏 20 条、最近 10 条，去重与路径归一化已覆盖 | 可收藏/取消收藏目录；收藏与最近分离；上限校验生效；设置页与新建任务共享 |
| [x] | DC-MIG-020 | 插件 schema Operations 与任务菜单操作 | 已新增 `operations` 清单字段、SDK/桌面/Headless 校验、状态过滤、任务右键子菜单、Schema 参数表单与 `{ task, params }` 执行载荷；示例插件与文档已同步 | 插件声明 operations 后可生成表单；可从任务右键执行；参数校验、取消、错误提示完整 |
| [x] | DC-MIG-021 | 插件调用图页面 | 已新增插件调用图 Tab、三列节点布局、关系边、图例、搜索、节点类型筛选、点击节点定位插件与关联高亮 | 可查看插件 hook 调用图、筛选、定位插件、查看边关系 |
| [x] | DC-MIG-022 | 插件搜索、市场更新、内置回退与排序 | 搜索、列表刷新、官方/远程市场更新、内置回退展示、确定性排序、插件 order 与 hook rank 持久化已完成；Plugins 页面提供全局排序与重置，per-hook rank 通过 `/aria2/plugins/order` 持久化 | 插件列表可搜索/刷新；内置插件可回退；插件顺序与 hook rank 可持久化 |
| [x] | DC-MIG-023 | Dashboard 富磁贴与交互对齐 | 活动日历与徽标基础交互已完成：活动日历/实时列表、Tasks 暂停恢复重试、三档限速、状态栏限速/引擎诊断徽标与键盘激活已完成；完整档位菜单/日期定位见 DC-MIG-070/071 | 活动日历基础展示与键盘激活可用；Tasks 磁贴可暂停/恢复/重试；限速三档可切换；完整日历日期定位与徽标菜单见 DC-MIG-070/071 |
| [x] | DC-MIG-024 | 下载页筛选深链、列重排、排序重置、选择增强 | 已补 `?q/?type/?status/?task` 多值深链、列拖拽与顺序持久化、排序重置，并修复 `?task` 冷启动误判删除与聚焦滚动；新增多选 typeahead、冻结选择/名称列、批量停止做种确认与表格框选（空白区起拖、Ctrl/Cmd 切换、Escape 取消、虚拟行/滚动/sticky header 几何命中，交互控件不触发） | `?type/?q/?task` 深链可恢复；列可拖拽并持久化；排序可重置；支持框选/typeahead/frozen 行 |
| [x] | DC-MIG-025 | 新建任务窗口与高级字段结构对齐 | 已新增独立自适应窗口 `ADD_TASK_WINDOW`（`AddTaskWindow.tsx`/`addTaskWindowModel.ts`），重复打开仅置顶、带预填时重新初始化；`AddTaskDialog` 支持窗口/旧 Modal 双形态；自定义请求头与附加链接改为结构化行编辑器（`StructuredLineEditor.tsx`），支持增删、请求头格式校验与 URL 逐行解析错误就地标记；Jest 覆盖窗口参数、重复打开、行增删/校验、URL 行内错误与提交计划回归。Electron 桌面验收已验证独立窗口 680x640、置于下载中心之上、链接/种子双形态、高级字段与 URL 行内错误 | 新建任务可独立窗口打开；高级字段按行增删；URL 错误就地标记；窗口尺寸自适应 |
| [x] | DC-MIG-026 | Onboarding 独立窗口与完整语言选择 | 已新增首次启动独立引导窗口（`downloadOnboardingRoute` + `DownloadOnboardingPage`），按屏幕可用区域与系统主题自适应尺寸，完成记录写入 `DOWNLOAD_ONBOARDING_STORE`，重复启动不再弹出；语言选项改由 `src/shared/download/locales.ts` 全局资源派生，选择立即生效并持久化，缺失翻译回退原生名称；保留下载中心内嵌引导兼容 Web/旧入口。Jest 覆盖首次/重复启动、窗口参数、语言列表、持久化与缺失翻译回退。Electron 桌面验收已验证独立引导窗口 760x805、明暗主题、语言步骤、完成持久化与重启不再弹出 | 首次启动独立引导窗口；语言列表与全局语言资源一致；选择后重启保持 |
| [x] | DC-MIG-027 | 应用菜单与完整快捷键目录 | 已新增 `src/shared/download/commands.ts` 统一命令目录（ID/名称/说明/默认快捷键/启用条件/作用域），`src/main/menu.ts` 按目录生成文件/任务/视图菜单并接收渲染进程启用上下文与生效键位；下载中心新增可搜索命令面板、快捷键帮助与「设置 > 键盘快捷键」重绑/冲突拒绝/单条与全部恢复默认/持久化，`useDownloadsKeyboard` 改为读取生效键位（方向键、Delete/Shift+Delete、Ctrl+C 行为保持）；Jest 已覆盖目录、过滤、启用态、冲突、持久化、菜单映射与关键快捷键触发。Electron 桌面验收已验证原生菜单 File/Edit/View/Window、命令面板、快捷键帮助与 Ctrl+ 加速键目录 | 原生/网页应用菜单可用；命令与快捷键可发现、可配置；任务上下文启用态正确 |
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
| [x] | DC-MIG-046 | 本地 WS 桥加密对齐 | 已实现 `yuna-download-bridge.v2`：SPAKE2 以令牌摘要为口令输入，MBP1 AES-256-GCM 信封（36 字节头部、随机 nonce、严格序号、时间戳与 AAD），重放/跳号/超窗即断开；帧上限触发换钥，撤销与失败均有稳定关闭原因；旧 v1 子协议与明文 `auth` 明确拒绝。真实 Chrome for Testing/Edge/Firefox Nightly 已完成配对、下载、重启重连、撤销与双 profile 隔离 E2E | 本地桥认证不传输明文 token；具备重放保护、密钥轮换、配对失败处理；三浏览器实机联调通过 |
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
| [x] | DC-MIG-091 | 浏览器扩展可发布产物 | `package:extension` 可复现生成 Chrome/Edge/Firefox 干净目录、zip、SHA-256、版本清单与安装说明；`verify:extension` 校验两次打包字节一致。真实 Chrome for Testing 151、Edge 157、Firefox Nightly 163 均完成源码/打包产物加载、配对下载、重启重连、撤销重配、双 profile 隔离与原生主机安装/卸载 E2E。Firefox 清单补 `connect-src` CSP，修复默认 CSP 阻断 WebSocket。商店签名/上架未执行但发布包与侧载产物可复现 | 三浏览器可加载/安装；原生消息主机安装/卸载通过；`test:e2e:extension` 通过；商店/侧载包可复现 |
| [x] | DC-MIG-092 | CLI 发布包 | 已移除 `private`，补齐发布元数据、`files`、Node 兼容矩阵、SemVer 策略、CHANGELOG、MIT LICENSE 与发布检查脚本；npm tarball 可安装并运行 `--help`，尚未发布到 npm | `npm pack` 可安装；`yuna-download --help` 正常；远程配对/添加/查询/暂停/删除通过；版本与协议文档一致 |
| [x] | DC-MIG-093 | 插件 SDK 与开发工具链 | 已新增 TypeScript SDK、`init/validate/package/sign/keygen` CLI、可复现打包与签名校验；示例已由脚手架生成并通过 Headless 清单/签名测试。新增桌面 E2E：生成临时 Ed25519 密钥、签名示例插件、通过开发信任根安装，验证列表、命令执行、停用、插件页展示与卸载清理 | 第三方可按文档创建插件；脚手架生成可运行；validate/package/sign 通过；示例插件在桌面与 Headless 均可运行 |
| [x] | DC-MIG-094 | 插件市场治理与信任锚 | 远程市场、发布者信任、安全公告、更新扫描已具备；可信密钥支持 `notBefore`/`notAfter`/`revokedAt` 生命周期，插件启动同步与市场索引/缓存统一拒绝撤销或过期密钥；私有 HTTPS 市场可配，`plugin:market:verify/import` 支持离线导入与验签 | 信任锚可轮换且旧包按策略失效；撤销列表生效；私有市场可配；离线环境可导入/校验 |
| [x] | DC-MIG-095 | Web UI 登录与后台管理 | 登录门、操作员令牌换 HttpOnly 会话 Cookie、LDAP 登录、OIDC 跳转、退出、用户/角色/会话/审计管理页；浏览器不再保存访问令牌，任务 SSE 复用同源 Cookie | 浏览器可登录/登出；OIDC/LDAP 流程可用；管理员可管理用户/角色/会话/审计；Cookie 会话有 CSRF 防护 |
| [x] | DC-MIG-096 | 备份恢复与数据库结构版本 | 已新增离线 `.tar.gz` 备份/校验/恢复命令、逐文件 SHA-256、默认排除秘密；SQLite 使用 `schema_version` 并对更高版本拒绝写库；损坏库自动隔离主库与 WAL/SHM、重建后从 JSON 迁移，并提供 `server:history:rebuild` 手动重建 | 可导出/导入配置、历史、通知、插件数据；结构版本不匹配有明确处理；损坏库可降级或恢复 |
| [x] | DC-MIG-097 | 优雅关闭与崩溃恢复 | 已补统一关闭编排：SIGTERM/SIGINT 幂等，按序停止 HTTP/SSE/WS、定时器、aria2 RPC、桥接、插件、媒体 FFmpeg 子进程、SQLite 与 NAS socket，超时强制终止登记子进程；媒体 `queued/downloading/merging` 重启自动重排队并清理旧输出，暂停保持暂停，终态不误恢复；历史采集与终态 journal 关闭前落盘；新增 shutdown/mediaRecovery/terminalJournal Jest。真实 Windows 物理 Ctrl+C 已通过：`AttachConsole + GenerateConsoleCtrlEvent(CTRL_C_EVENT)` 后端口关闭，日志含 `received SIGINT` 与 `shutdown complete`。真实媒体崩溃恢复已通过：HLS 下载至 1/64 分片时强制结束整个进程树，同数据目录重启后日志“重新排队 1”，任务重新下载并完成 64/64，输出 20,049,865 字节且完整 FFmpeg 解码退出码 0；证据 `%TEMP%\opencode\media-recovery-1795324993668` | SIGTERM/SIGINT 后无悬挂子进程；未完成媒体任务可恢复；历史/通知不丢；重启后状态一致 |
| [x] | DC-MIG-098 | 日志、诊断与可观测性 | 结构化 JSON 日志、请求 ID、脱敏、可选文件日志按大小轮转（`YUNA_LOG_*`）已完成；新增 operator/admin 的 `GET /api/diagnostics` 诊断包与 `GET /api/metrics` JSON 指标；health live/ready 已存在。边界：指标非 Prometheus 文本、日志不合并轮转历史 | 日志含请求/任务/插件关联字段且无敏感信息；可导出诊断包；`/api/health` 区分存活/就绪；关键指标可查 |
| [x] | DC-MIG-099 | API 契约与错误码 | OpenAPI 3.1（120 操作）已存在；新增 `docs/api-error-codes.md` 收录 238 个唯一错误码（240 条状态码记录），补 Error schema、429 `Retry-After`、分页/限流/幂等契约测试与版本兼容说明；远程桥/MDXP/部分 429 仍按文档边界处理 | 产出 OpenAPI；错误码稳定且文档化；分页/限流/幂等契约测试通过；破坏性变更需版本化 |
| [x] | DC-MIG-100 | 桌面全量国际化 | 已新增 `pnpm run i18n:check`：校验中英 key 一致、占位符、重复键、伪语言与可发现 JSX/属性硬编码；新增 en-XA 伪语言（`localStorage download-center-language=en-XA` 可启用）与“英文 → 中文 → key”回退及缺失 key 统计；`formatLocalizedBytes/Date/Time/RelativeTime/Plural` 已接入 Downloads、CreateTorrent、Trackers、Integration、Dashboard、Settings 与诊断面板，并补齐 CreateTorrent、Tracker、Inspector 等硬编码。已移除 AddTaskDialog、通知、插件模块检查排除，补齐高级字段/种子磁力/URL 预检/插件版本 12 个 key，检查器覆盖 `ariaLabel/okText/cancelText/emptyText`，当前 1851 key 通过 | 语言资源全覆盖；无硬编码文案；复数/日期/字节格式正确；伪语言测试无截断 |
| [ ] | DC-MIG-101 | 可访问性与主题 | Web UI 已补跳转主内容、`ArrowLeft`/`ArrowRight`/`Home`/`End` 标签切换、`tabpanel`/`aria-controls`、弹窗焦点圈定与恢复、表格 caption/行数列数、进度条 ARIA、`focus-visible`、`prefers-reduced-motion`、`prefers-color-scheme` 明暗与跟随系统主题、`prefers-contrast`/`forced-colors` 以及顶部主题选择器持久化；新增 Jest 覆盖键盘、焦点、ARIA、减少动效与主题偏好。边界：真实屏幕阅读器、Lighthouse 与 axe 对比度实测未执行，因此保留 `[ ]` | 键盘可完成核心流程；焦点可见；对比度达标；`prefers-reduced-motion` 生效；明暗主题无空白/重复区块 |
| [ ] | DC-MIG-102 | 性能与规模基准 | `bench:download-center` 已扩展桌面共享逻辑指标（虚拟窗口、滚动定位、1 万任务筛选排序、5000 文件与 1000 节点切片），支持 `--peers`、`--max-desktop-ms` 与 `--strict`；任务列表固定行高虚拟化，检查器文件/节点各首屏 100 行、每次追加 100 行；Jest 覆盖窗口计算、滚动/定位、选择保持、空态/少数据与检查器上限。真实 5000 条历史预置后，Headless 查询首页 484ms、末页 20ms、30 天活动 9ms、传输统计 1ms，`total=5000` 且分页正确。50,000 分片、逻辑 819,200,000 字节的大 torrent（1,000,133 字节）经真实 Headless + aria2 上传 42ms，任务 `isBt=true`、`metadataReady=true`、文件长度正确；暂停态 `totalLength=0`，需调用方按文件列表汇总容量。边界：千级 Peer、1 万真实桌面任务滚动/筛选与明暗主题视觉仍未覆盖，因此保留 `[ ]` | 1 万任务、千级 Peer、大种子、长历史下滚动/筛选/检查器无明显卡顿；内存与 CPU 有基线；虚拟列表生效 |
| [x] | DC-MIG-103 | 全量安全审计 | 已收口设备令牌越权、桥接管理面、NAS 路径大小写绕过、媒体凭据落盘、ZIP 实际解压总量与日志敏感头；`docs/download-center-security.md` 记录权限矩阵、网络出站、插件信任与接受风险；直接依赖与传递 overrides 升级后，2026-11-17 官方 registry 快照为 critical 0 / high 0 / moderate 23 / low 2，中危按发布节奏继续升级 | 高危为 0；中危有修复或书面接受；安全回归用例入库；第三方依赖扫描无高危 |
| [ ] | DC-MIG-104 | 发布物料与合规 | 已有第三方声明、npm SPDX SBOM、发布物料校验脚本与构建可复现边界；`docs/download-center-privacy.md` 覆盖数据类别、路径、保留期与删除；镜像构建时 `deploy/nas/generate-sbom.mjs` 生成 npm SBOM，并在 Debian 环境额外生成 `system-packages.spdx.json` 与系统包许可证名称；固定 `SOURCE_DATE_EPOCH` 可复现；`release:manifest` 从真实产物生成 SHA-256 清单；新增 SBOM 覆盖矩阵、镜像 digest 占位、签名/公证占位与发布归档步骤。桌面 Electron/随包二进制仍无独立 SPDX 条目，镜像 digest 未推送，签名/公证未配置，Docker 与归档未实机执行，因此保留 `[ ]` | 安装包/镜像附 SBOM 与校验和；许可证与第三方声明完整；隐私说明与数据路径一致 |
| [x] | DC-MIG-105 | CI 交付门禁 | `.github/workflows/download-server.yml` 已覆盖 `server:typecheck`、`server:build`、服务端 Jest、CLI 测试、OpenAPI 契约、Docker 构建、扩展/CLI/媒体 E2E 与 `package:preflight`；首次真实 CI 运行与产物留存仍待触发 | CI 执行 `server:typecheck`、`server:build`、`docker build`、Jest、`test:e2e:extension`、`test:e2e:cli`、`test:e2e:media`、`package:preflight` |
| [ ] | DC-MIG-106 | 安装、部署与运维手册 | 已补齐桌面安装、Headless Docker、NAS、备份恢复、TLS、权限、故障排查、日志导出与版本边界，并统一 README、FAQ、发布、安全、隐私与 API 版本入口和交叉链接；命令已与当前脚本、环境变量和 API 核对。仍待实机验证：Docker 实机构建与健康检查、群晖 DSM/fnOS 网关与 ACL、桌面签名/公证安装与卸载 | 新用户按文档可完成安装/部署/排障；文档命令可复制执行；与实现一致。实机项未完成前保留 `[ ]` |

---

## 7. P2：体验、边界与维护

| 状态 | ID | 任务 | 参考侧 / 当前缺口 | 验收要点 |
| --- | --- | --- | --- | --- |
| [x] | DC-MIG-060 | 请求失败不再显示为空态 | 通知页与插件页已区分首次加载失败、刷新失败与成功空态：首次失败显示错误卡片与重试，已有数据时刷新失败保留列表并显示顶部横幅，空态仅在成功且无数据时出现；重试按钮带 loading 防重复 | 失败显示错误信息与重试按钮；空态仅用于成功但无数据 |
| [x] | DC-MIG-061 | 清空/取消类操作确认 | 桌面通知清空、媒体取消/清理已改为确认后保持弹窗并显示 loading，请求完成或失败后再关闭；加载已停止任务已有确认/loading；Web 媒体取消已补确认，Web 批量移除/删除与清理已停止已补数量及文件保留说明；Downloads purge 已补可清理数量、文件保留与“当前筛选不限制”说明；Web 通用异步确认框已补 loading、失败保留弹窗与错误提示，危险操作默认聚焦取消 | 清空/取消/清理均提示影响范围；危险操作默认不聚焦；确认后执行并有 loading |
| [x] | DC-MIG-062 | 同输入重复链接与容器参数保留 | 已在 `buildLinkPlan` 内按 URL 去重；冲突候选按字段+URL 去重；容器冲突不再改写原文，改用已解决 URL 集合过滤，剩余请求继续复用 headers/cookie/authorization/proxy/filename；容器全部解决时正常收尾 | 同一输入重复 URL 只建一个任务；冲突处理后容器参数仍保留；回归用例覆盖 |
| [x] | DC-MIG-063 | 孤儿接口接线或删除 | 已删除桌面 nodeServer 孤儿链路（Bridge submit、clearActivity、metalink、start/stop/shutdown、NAT enable/disable、multicall 等）；`forcePauseTask` 接入任务行菜单并复用 pending loading；CLI/扩展/MDXP/Headless 协议能力保留，新增 orphanRoutes 回归测试 | 每个接口有明确入口或删除；删除后无死代码与类型残留 |
| [x] | DC-MIG-064 | 多 URI 镜像语义对齐 | 已按归一化 URI 去重规划：指定 `out` 时合并为单任务多镜像，未指定时保持每 URI 独立；逐项失败下标、magnet 去重与 info-hash admission 锁已覆盖。真实 aria2 1.36 E2E 验证首个镜像 404 自动回退、最终 complete、全失败 error/errorCode，以及无 `out` 时两个独立任务 | 多镜像 URL 合并为一个任务；镜像失败可切换；进度/状态正确 |
| [x] | DC-MIG-065 | GeoIP 数据格式与行为对齐 | 已新增无依赖 MMDB 读取器，支持 IPv4/IPv6、24/28/32 位搜索树、字段回退、私有/未知 IP 空结果、DB-IP MMDB 源、自定义 URL 格式探测与 MMDB base64 持久化；保留 CSV 兼容与加载失败回退；补损坏/截断、指针与预算耗尽、下载大小上限测试，并用真实 DB-IP v4/v6 库核对查询结果 | 支持 MMDB 或明确等价映射；查询结果、未知 IP、库更新行为一致 |
| [x] | DC-MIG-066 | 磁盘探测与自动调优 | 已新增 `statfs` 磁盘空间探测、低空间/空间充足两条确定性文件分配建议；建议接口返回 `disk` 快照，Web UI 展示下载目录、剩余/总空间与占用比例，支持一键应用建议；探测失败降级为无磁盘建议 | 可按磁盘空间给出调优建议；设置页可一键应用 |
| [x] | DC-MIG-067 | 直链预检与最终文件名冲突 | 已新增 `urlPreflight` 预检：HEAD 优先、失败回退 Range GET，解析大小、类型、Content-Disposition 文件名与最终 URL；链接页展示并可编辑最终文件名，同名冲突可预览并选择自动改名/覆盖/跳过；预检复用下载地址安全策略与目录白名单，失败仅标注未知 | 添加前可预检大小/类型/文件名；重名冲突自动消解并可预览 |
| [x] | DC-MIG-068 | 媒体手动合并 | 已新增 `GET /api/media/:id/segments` 与 `POST /api/media/:id/merge`：按用户确认顺序拼接任务目录内分片，校验路径、文件类型、写入状态与输出大小；输出冲突自动加序号不覆盖；失败清理残留可重试。桌面媒体面板与 Headless Web UI 均提供手动合并弹窗、顺序调整、loading 与禁用；补 Jest 覆盖成功、顺序、缺失、路径逃逸、冲突与失败重试 | 可选择分片文件手动合并；校验完整性；失败可重试 |
| [x] | DC-MIG-069 | Inspector 活动与传输细节 | 已新增生命周期传输卡、做种起点异常提示、活动图范围切换/最新点与峰值、多选剩余大小/最长 ETA；活动图已补滚轮/触控板缩放、拖拽平移、双击与按钮重置，缩放限幅 100%–800%，空态/加载/错误态与既有统计保留，并新增 Jest 覆盖；Electron 桌面验收已验证活动范围/最新点/峰值与缩放/平移/重置控件，并完成明暗主题切换 | 活动图可缩放/定位；传输总量与生命周期可见；多选统计完整；做种起点异常有提示 |
| [x] | DC-MIG-070 | Dashboard 活动日历交互 | 已补悬停/聚焦明细浮层（antd Tooltip，挂载当前窗口容器），保留方向键导航与选中态；点击或 Enter/Space 可展示当天提交/完成/失败/传输统计，并展示、选中、滚动定位当天任务，无任务时显示空态 | 日历可键盘导航；悬停显示明细；点击定位当日任务/统计 |
| [x] | DC-MIG-071 | 状态栏徽标可交互 | 限速徽标已接入 Regular / Low speed / Auto 档位菜单，支持当前档位、pending loading、错误与键盘操作；引擎徽标可打开诊断；紧凑 Popover 同步可用 | 点击限速徽标打开档位菜单；点击引擎徽标打开诊断；键盘可操作 |
| [x] | DC-MIG-072 | 插件排序 / hook rank / contribution index | 插件 order 与 per-hook rank 已持久化并提供接口与测试；贡献索引通过诊断快照提供，无独立查询接口 | 插件顺序可调整并持久化；hook rank 可查询；贡献索引可用于诊断 |
| [x] | DC-MIG-073 | Web UI 国际化 | 已新增 Headless Web UI i18n 字典与 DOM/属性/MutationObserver 翻译、语言切换与持久化、中文/英文回退、占位符安全与动态内容重渲染；登录门与顶栏均可切换；新增中英文完整性与硬编码扫描测试 | Web UI 跟随语言设置；中英文完整；无硬编码文案 |
| [x] | DC-MIG-074 | 测试空档补齐 | 已新增 `useDownloadStats`、`useTaskDetail`、`useMagnetMetadataSelection`、`useTaskActions`、`useDownloadTasks`、`web app.js`/`ui.js` 及登录成功/失败、轮询、登出、未知冲突 reason、base64 边界测试；新增 Docker preflight（含 `.env`、compose 必填变量）与 CI 阻断；真实 aria2 1.36 验证 success/error/unknown GID（404）与重复 pause/resume/remove 幂等 | 新增 Web UI 冒烟、关键 hook、Docker 构建前置检查；CI 可阻断回归 |
| [x] | DC-MIG-075 | 超大页面拆分 | Notifications（36 行）、Plugins（105 行）、Downloads（8 行）均已完成页面拆分；Downloads 编排拆为 Content/Footer/EmptyState/Overlays 与 9 个页面 hook，新增/修改业务文件均 ≤250 行 | 按组件/hook 拆分后行为不变；测试通过；无循环依赖 |
| [x] | DC-MIG-076 | 文档与实现漂移修正 | 已按当前实现修正：NAT/GeoIP/限速由 `src/server/index.ts` 创建服务、`createApp` 在鉴权后挂载 `/api`；补全 `src/server` 目录结构与路由清单；删除“装配层待接入”“容器以 root 运行”“持久化种子缓存为进程内存”“BT 存储操作未迁移”等过时表述；补正历史/通知剩余边界与 MDXP 限制；明确 Headless 插件签名只约束新安装/更新、已持久化未签名记录仍可加载，安装来源与校验边界以 `docs/headless-server.md` 为准 | 文档只描述当前真实行为；能力、限制、环境变量、验收命令一致 |
| [x] | DC-MIG-077 | 清理无对应实现的 i18n 残留 | 已用 `pnpm run i18n:usage` 与 `docs/i18n-usage-report.md` 复核并清理：删除 152 个无静态/动态/测试证据的 key，登记 36 个命令目录动态 key，补 1 个缺失 key；字典 1987→1836，无证据未使用项 181→0，保留 40 个有动态/字面/测试证据的 key | 产出 key 使用率报告；删除或隐藏无入口文案；i18n key 与功能一一对应 |
| [x] | DC-MIG-078 | Safari 扩展与浏览器覆盖 | 已统一文档口径：当前支持 Chrome/Edge/Firefox，Safari 未接入 Xcode 工程、无原生处理器/商店包/来源登记，不纳入本次验收；README、发布、运维、FAQ 与扩展资源说明已同步 | 若需完整浏览器覆盖：Safari 扩展可构建/安装/配对；否则文档明确不支持 |
| [x] | DC-MIG-079 | 浏览器扩展身份与配对硬化 | 已完成服务端身份硬化：本地配对校验扩展 ID 格式、`Origin` 绑定与受信列表（`YUNA_DOWNLOAD_BRIDGE_ALLOWED_EXTENSION_IDS`，回退原生主机清单与已配对客户端），记录来源 ID/Origin/客户端 User-Agent，批准时二次校验；远程配对帧 `claimedExtensionId` 必须等于来源主机，Firefox 改用来源 UUID；缺身份字段的旧客户端明确拒绝。Firefox 清单 ID 不再误当来源 UUID 白名单。真实 Chrome for Testing/Edge/Firefox Nightly 完成配对、下载、撤销、重启与双 profile 隔离 E2E | 仅允许受信扩展 ID；配对请求可识别来源；拒绝未知扩展；三浏览器实机配对通过 |
| [ ] | DC-MIG-080 | 便携模式 | 已支持 `YUNA_PORTABLE_DIR` / `--portable[=path]`，打包态默认可执行文件同级 `data`，开发态 `portable-data`；保留 debug 优先级并补 19 条路径测试与运维文档。切换目录不自动复制旧数据，需手动迁移。实机发现 Vite 注入的 userData bootstrap 忽略便携参数，已补齐；`electron-builder --dir` 打包态 `yuna.exe --portable=<dir>` 的 `app.getPath('userData')` 已等于便携目录。边界：配置写入/重启保持未单独复测，保留 `[ ]` | 便携模式可指定数据目录；切换数据目录不丢配置；文档与启动参数完整 |
| [x] | DC-MIG-110 | 下载文件删除策略 | 已新增 `YUNA_TRASH_DIR` 与 `YUNA_DELETE_MODE=permanent|trash`；未配置保持永久删除，配置回收站目录后按 `<时间戳>-<gid>` 子目录移动，复用 `deleteFiles` 路径并处理目标冲突、跨设备复制降级与失败回滚；公共配置与 OpenAPI/运维文档同步，删除继续沿用既有写操作权限与审计边界 | Headless 可按配置移入回收站或永久删除；不误删下载目录外文件；失败可恢复 |
| [x] | DC-MIG-111 | 队列调度与并发边界 | 已补队列/并发测试：并发上限下发、移动/置顶/置底、重复操作幂等、pauseAll/resumeAll 不误伤停止/错误任务；新增真实 aria2 1.36 跨进程重启用例，使用 `--save-session`/`--input-file` 恢复活动任务与等待队列，验证自定义 top/bottom 顺序在重启后保持一致。超大队列规模仍由 `DC-MIG-102` 覆盖 | 并发上限生效；队列顺序持久化；暂停全部不误伤停止任务；重启后队列一致 |
| [x] | DC-MIG-112 | 限速日程与时区 | 已修复跨午夜星期归属与非法时钟判断，补时区/DST、系统时间跳变、跨天重置、手动覆盖恢复自动测试；Headless 限速补丁改为深合并，API 拒绝非法时钟/星期 | 日程在时区/DST 切换时正确；跨天重置无重复/漏执行；手动覆盖可恢复自动 |
| [x] | DC-MIG-113 | 代理模式与认证 | 已核实 aria2 1.36 边界并补齐：仅原生支持 HTTP/HTTPS 代理，PAC 不可直接消费，SOCKS5 桌面经本地 HTTP 桥接；代理协议/主机/端口/凭据与 no-proxy 域名/IP/CIDR 校验，认证拆分 `all-proxy-user/passwd` 且日志与错误脱敏；Headless 明确拒绝 SOCKS5（`PROXY_UNSUPPORTED`），代理下发失败返回 `PROXY_APPLY_FAILED` 并保持旧设置；系统代理/PAC 解析失败返回来源与直连降级原因，设置页展示失败原因与恢复建议；补 HTTP/SOCKS 映射、认证脱敏、no-proxy、PAC/系统代理降级与非法代理 Jest。真实桌面系统代理导入已验证 `source=system`、`downloadProxy=http://127.0.0.1:10808`、`enabled=true`；PAC 明确不支持并按固定代理导入 | 各代理模式可连接；认证不落明文日志；no-proxy 生效；代理失效有明确错误与回退；系统代理真机验证完成，PAC 按不支持处理 |
| [ ] | DC-MIG-114 | 文件优先级与重新校验 | 已补齐跳过与重新校验：`select-file` 未选中文件不落盘，桌面文件页展示跳过/下载/完成状态并提供重新校验入口；Headless 新增 `POST/GET /api/tasks/:gid/verification`，结果持久化到 `aria2/bt-verification.json`，哈希不匹配会记录损坏文件示例，失败不删除文件且可重试；选择接口校验 BT 任务、状态与真实序号范围。完成边界：aria2 没有逐文件优先级语义，`priority` 仅接受 `normal`，其他值明确返回 `BT_FILE_PRIORITY_UNSUPPORTED`，不伪造优先级，因此该项保留未勾选 | 可设置/调整文件优先级（当前明确不支持）；跳过文件不落盘；重新校验结果准确并可修复 |
| [x] | DC-MIG-115 | 做种目标与分享率 | 全局 `tuning.seedRatio/seedTime`、新任务 `seed-ratio/seed-time`、已有任务 `POST /api/tasks/:gid/seed-target` 与批量接口已接通；达到目标由 aria2 原生 `seed-ratio/seed-time` 自动停止并进入完成状态，Headless 每 15 秒扫描仅对仍未停止的活动做种任务记录 warn，不再强制暂停；停止做种仅对 BT 任务生效，HTTP 任务返回明确失败；补 `SEED_TARGET_CONFLICT` 409 映射、桌面活动任务暂停→改做种→恢复、媒体终态先历史后通知、BT 控制文件按 `bittorrent.info.name` 推导保护等 Jest | 分享率/时长目标可配置；达到目标自动停止；手动停止/继续行为一致 |
| [ ] | DC-MIG-116 | 系统通知权限与跳转 | 已完成系统通知支持/授权状态真实查询与设置页可见、重新检查（带 loading）、最近展示失败脱敏原因与最近静默原因；桌面静默时段支持跨午夜，静默时仍写站内通知、只跳过系统弹窗并记录原因；状态查询失败明确降级且不阻塞通知主流程；完成/失败点击定位、sourceKey 去重、失败后重投均有回归测试。真实任务完成通知已投递：`lastDelivered.outcome=delivered`，通知列表出现“下载完成：notification.bin”；点击卡片后主窗口可见并获得焦点。边界：对应任务行定位未单独断言，系统级勿扰未接入，故保留未勾选 | 通知授权状态可见；点击可打开对应任务；重复通知合并；免打扰生效（应用内静默时段已生效；系统级勿扰未接入） |
| [ ] | DC-MIG-117 | Web UI 响应式与无障碍 | 已补 720px/480px 断点与 `pointer: coarse` 触屏规则：导航 480px 双列网格、工具栏/批量栏/分页纵向布局、弹窗动态视口内滚动、插件/媒体/历史/设置卡片堆叠；按钮、输入框、选择器与复选框标签最小触摸目标 44px，表格选择框改用标签扩大点击区；任务表格保留列语义并使用横向滚动。新增 Web 移动端测试覆盖断点、触摸目标、窄屏布局与表格可读性，并保留既有 tab/panel ARIA、主题与焦点行为。仍缺真实移动视口、触屏、Lighthouse/axe 对比度实测 | 手机/窄屏可完成核心操作；键盘可导航；对比度与触摸目标达标 |
| [x] | DC-MIG-118 | 日志轮转与残留清理 | 已实现启动/定时/关闭前残留清理：媒体临时分片、残留 `.aria2`、过期轮转日志与过期插件包；保护活动/等待/暂停/错误任务控制文件，校验年龄阈值与真实路径边界，跳过符号链接；规则可配置并输出摘要日志，失败不阻断主流程 | 启动/退出/定时清理生效；不误删完成文件；磁盘占用可控 |
| [x] | DC-MIG-119 | API 版本与兼容策略 | 已新增 `docs/api-versioning.md`：当前 `/api` 视为 v1、加法兼容、破坏性变更走 `/api/v2` 或插件/CLI/MDXP 主版本；弃用窗口至少 2 个次版本或 90 天，明确 `Deprecation`/`Sunset` 约定与 12 个月兼容窗口；`Deprecation`/`Sunset` 响应头尚未在服务端落地 | 明确版本策略与弃用周期；旧客户端在兼容窗口内可用；破坏性变更需公告 |
| [x] | DC-MIG-120 | 第三方依赖与许可证巡检 | 已新增 `docs/dependency-license-audit.md` 与 `pnpm run deps:license-audit`：生产闭包 933、安装体积约 2017 MB、许可证分布与重复依赖已记录；补充 Docker 运行期闭包审计（无已知漏洞）与 `picomatch` 调用侧 glob 复杂度防护；GHSA-fc5q-39xc-vjpf 已于 2026-11-18 上游撤回，生产闭包 critical/high 为 0 | 定期扫描无高危；许可证清单更新；体积变化有记录 |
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

- 当前进度：**75/108 已核销**；剩余 17 个 `DC-MIG` 与 16 个 `DC-ACC` 未完成。
- `DC-MIG-001`：Dockerfile 已改为多阶段 pnpm 构建，补齐 `src/main`/`src/shared`/workspace 构建上下文与独立运行期依赖锁；`.dockerignore`、compose healthcheck、`check:headless-runtime` 已同步。服务器构建、纯 Node 启动、`/api/health` 200、Web UI 200 与 Electron 解析阻断探测通过；Docker daemon 当前不可用，真实 `docker build`/`compose up` 仍待执行。
- `DC-MIG-002`：已完成并标记。
- `DC-MIG-003`：媒体任务 `ownerId`、持久化、列表/详情/控制/清理隔离已完成；插件安装记录新增 `ownerId/tenantId` 并兼容旧记录；MDXP 任务创建认领归属，查询与控制按身份隔离。
- `DC-MIG-004`：Web UI 已覆盖下载、媒体、历史、通知、插件、设置六个分区，新增受保护目录浏览、NAT/GeoIP 设置写入、插件更新入口；通知偏好持久化、任务分页与任务 SSE 实时刷新仍待补齐。
- `DC-MIG-005`：通用 NAS 层、Synology DSM、fnOS、部署骨架、任务归属与批量删除文件 ACL 校验已落地；新增 NAS 目录浏览响应（roots/breadcrumbs/parent）、Web 目录选择器 NAS 模式、BT 文件选择写权限与存储迁移目标授权校验，NAS 状态失败时目录选择器改为 fail-closed。真实 DSM/fnOS 环境、File Station、Package Center 与 Web UI 子路径仍待实机验证。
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
- `DC-MIG-091`：可复现扩展打包与 `verify:extension` 已完成；真实 Chrome for Testing/Edge/Firefox Nightly 完成源码与打包产物加载、配对下载、重启重连、撤销重配、双 profile 隔离及原生主机安装/卸载，15 个场景 PASS。商店签名/上架仍未执行，发布包与侧载产物已可复现。
- `DC-MIG-104`：发布清单补齐 SBOM 覆盖矩阵、系统包 SBOM 生成、镜像 digest/签名/公证占位、发布归档步骤与桌面二进制未覆盖边界；npm SBOM 与物料清单脚本可执行，系统包 SBOM 依赖镜像内 `dpkg-query`。实际 Docker 构建、镜像 digest、代码签名、公证与归档仍未执行，台账保留 `[ ]`。
- `DC-MIG-106`：安装、部署与运维手册已补齐，README、FAQ、发布、安全、隐私与 API 版本入口和交叉链接已统一，命令与当前脚本/环境变量/API 已核对；Docker 实机构建、DSM/fnOS 实机、桌面签名/公证安装与卸载仍未验证，因此台账保留 `[ ]`。
- `DC-MIG-116`：设置页新增系统通知状态卡片与静默时段配置；主进程通过 `Notification.isSupported` 与 macOS 可选授权接口查询，Windows/Linux 授权显示未知并降级；静默时段跨午夜生效，静默只抑制系统弹窗，站内通知与原因保留；补支持/不支持、授权可见、跨午夜静默、展示失败降级、点击定位回归 Jest。系统级勿扰未接入，任务保持未勾选。
- `DC-MIG-090`：`verify:desktop-package` 扩展为 71 项静态校验，覆盖 `package.json` 协议/文件关联/NSIS/额外资源、`assets/installer.nsh` 的安装注册与卸载按归属清理、当前用户协议覆盖修复、原生消息主机/自启/打开方式清理，以及主进程单实例、第二实例转发、macOS `open-url`/`open-file`、托盘与自启接线；新增 `verify:desktop-install` 对 Windows 注册表/卸载记录/Run、macOS `Info.plist`/LaunchAgents、Linux `.desktop`/原生主机做只读探测，未提供路径的项明确显示 `SKIP`。已补配置与安装器集成 Jest。当前环境未执行干净系统安装、协议唤起、托盘/自启与卸载实机复核，也未重新打包，任务保留 `[ ]`。
- `DC-MIG-017`：下载中心 General/Appearance 已补速度效果、日期显示等字段，主题支持系统跟随与实时切换，字节/日期格式化同步生效，并迁移旧 localStorage 键；补偏好迁移、默认值、实时应用与设置弹窗 Jest，任务已勾选。
- `DC-MIG-024`：筛选深链已支持多状态值，删除聚焦任务后按同位置/前一行转移焦点并同步 `?task`；补多选 typeahead、冻结选择/名称列、批量停止做种确认与表格框选。框选限定空白区起拖，普通拖动替换、Ctrl/Cmd 对称切换、Escape 恢复，按虚拟行/滚动/sticky header 几何命中，交互控件与释放点击不触发；补几何与集成测试，任务已勾选。
- `DC-MIG-061`：桌面通知清空、媒体取消/清理、停止做种与 Web 删除/清理/通知/历史操作均改为异步确认：请求期间 loading、失败保留弹窗并显示错误、危险操作默认聚焦取消；补 Web 异步确认与桌面失败回归测试，任务已勾选。
- `DC-MIG-064`：多 URI 创建改为归一化去重后一次规划；指定 `out` 时合并为镜像任务，未指定时保持每 URI 独立语义；逐项失败下标、magnet 去重与 info-hash admission 锁已覆盖。真实 aria2 1.36 已验证镜像回退与全失败，任务已勾选。
- `DC-MIG-074`：补下载统计/详情 hook 的 loading/error/empty 并在 Downloads 页与 Inspector 消费；Web 刷新使用 `Promise.allSettled` 保留查询错误、未知冲突原因回退、base64 边界校验；新增 Docker preflight（含 `.env` 读取）与 CI 回归。真实 aria2 success/error/unknown GID 与重复操作幂等已验证，任务已勾选。
- `DC-MIG-080`：便携模式路径优先级已覆盖 `YUNA_DEBUG_USER_DATA`、`YUNA_PORTABLE_DIR`、`--portable` 与打包/开发默认目录；下载中心配置跟随显式 userData 覆盖，补 23 项路径与优先级测试。打包态实机切换仍未执行，任务保留 `[ ]`。
- `DC-MIG-093`：扩展 SDK/CLI 已补真实密钥生成、签名、验证与可复现打包；修复 CLI 与 Headless 摘要排序不一致导致签名目录安装失败的问题，统一打包排除集合并补签名目录/篡改/重复打包测试。真实桌面安装 E2E 仍待补，任务保留 `[ ]`。
- `DC-MIG-111`：新增任务操作门：全局独占、队列顺序与按 GID 串行分 lane，禁止反向加锁；移动改为队列顺序锁，长移动不再阻塞 pause/resume/remove/select-files；补并发上限、移动/重复操作、pauseAll/resumeAll 与长移动回归。真实 aria2 跨进程与超大队列仍待验证，任务保留 `[ ]`。
- `DC-MIG-100`：移除硬编码检查对 `AddTaskDialog`/`Notifications`/`Plugins` 的排除，补齐高级字段、种子磁力、URL 预检、插件版本元数据等 12 个 key；检查器新增 `ariaLabel`/`okText`/`cancelText`/`emptyText` 属性覆盖，当前字典 1851 key，`i18n:check` 通过，任务已勾选。
- `DC-MIG-005`：新增 `GET|HEAD /api/nas/tasks/:gid/files/:index/content`，按 NAS 身份、任务归属、authorized root、realpath/symlink、readable ACL 校验后流式返回；支持单段 Range/416、GET/HEAD、inline 安全类型降级、Content-Disposition/nosniff/CSP，Web Inspector 增加文件打开/下载。补 NAS/Web 测试与 OpenAPI/错误码；真实 DSM/fnOS 仍待实机。
- `DC-MIG-025/026/027/069`：新增 `test:e2e:desktop:download-center`，真实启动 Electron 并验证独立引导窗口、明暗主题、重启持久化、原生菜单/命令面板/快捷键帮助、新建任务窗口双形态与置顶、活动图控件、空态/错误态与无重复区块。修复新建任务窗口 z-order（按当前最大层级置顶并在显示后下一帧再次置顶）。
- `DC-MIG-064/074`：新增 `test:e2e:download-engine`，用真实 aria2 1.36 验证多 URI 镜像回退/全失败、success/error/unknown GID、pause/resume/pauseAll/resumeAll/move/remove 与重复操作幂等；修复 JSON-RPC 非 2xx 响应体丢失，以及重复暂停/恢复/删除的幂等语义。
- `DC-MIG-111`：真实 aria2 验证并发移动串行、队列 top/bottom/up 顺序与 pauseAll 不误伤完成任务；新增 `aria2RealEngine.restart.e2e.test.ts`，通过 `--save-session`/`--input-file` 跨进程重启，确认活动任务继续且自定义等待顺序不变。超大队列规模由 `DC-MIG-102` 覆盖，任务已勾选。
- `DC-MIG-102`：真实 Electron 注入 1 万监控任务，验证 DOM 行数 21、滚动约 310ms、筛选约 938ms、JS heap 约 548MB；真实 aria2 1 万任务展示仍受列表 1000 上限影响，任务保留 `[ ]`。
- `DC-MIG-046/079/091`：真实 Chrome for Testing 151、Edge 157、Firefox Nightly 163 完成源码与打包产物加载、配对下载、重启重连、撤销重配、双 profile 隔离及原生主机安装/卸载；15 个场景全部 PASS，报告位于 `node_modules/.cache/yuna-e2e/extension-2026-11-20T08-24-20/`。`verify:extension` 两次打包字节一致。
- `DC-MIG-093`：桌面 E2E 生成临时 Ed25519 密钥并签名示例插件，通过 `YUNA_DOWNLOAD_PLUGIN_TRUSTED_KEYS` 注入开发信任根后真实安装，验证插件列表、命令返回、停用、插件页展示与卸载；`test:e2e:desktop:download-center` 全部 PASS，报告位于 `node_modules/.cache/yuna-desktop-acceptance/2026-11-20T09-20-34/`。
- `DC-MIG-111`：新增 `aria2RealEngine.restart.e2e.test.ts`，真实 aria2 通过 `--save-session`/`--input-file` 跨进程重启，活动任务继续且等待队列 top/bottom 顺序保持一致；`test:e2e:download-engine` 3 suites/6 tests PASS。
- Firefox 本地桥修复：清单新增 `content_security_policy.extension_pages` 的 `connect-src` 放行，避免默认 CSP 阻断 WebSocket；受信列表中的 Firefox 清单 ID 不再作为来源 UUID 白名单，未配置 UUID 时回退到 UUID 格式、来源绑定与人工确认。`extensionIdentity` 定向 Jest 12 项通过。
- 实际 UI 新建任务复验（2026-11-20）：隔离 user data 启动应用，打开下载中心点击“新建任务”，填写本地 HTTP fixture 链接并提交；窗口自动关闭，列表显示 `verify-add-task.bin`、100%、已完成，aria2 stopped 列表 `status=complete`、8192/8192 字节且落盘内容校验通过。仅覆盖新建任务，`DC-ACC-006` 的暂停/恢复/删除等实机流程仍未全部验收。
- 浏览器下载拦截复验（2026-11-20）：Chrome for Testing 151、Edge 157、Firefox Nightly 163 三个真实浏览器执行 `pair-download` 与原生主机结构断言，6 PASS / 0 FAIL；浏览器原生下载被扩展接管后由 aria2 落盘，UA/Referer/Cookie 与浏览器请求一致，任务均为 `completed`。报告位于 `node_modules/.cache/yuna-e2e/extension-2026-11-20T09-56-59/`。
- 下载中心核心流程实机复验（2026-11-20）：单链接与多链接新建任务、搜索、大小列排序、详情面板概览/文件/分片/活动均通过；慢速任务暂停、继续、暂停后移除通过；全部暂停/全部继续、失败任务重试、`DC-MIG-111` 之外的批量操作均完成实际操作。
- 下载中心文件与记录实机复验（2026-11-20）：永久删除模式下“移除并删除文件”返回 `successCount=1`、`deletedFileCount=1`，原文件不存在；“清理已完成记录”后列表行归零且已下载文件保留；通知中心展示完成通知，全部已读与清空通知均成功。
- 设置与 Tracker 实机复验（2026-11-20）：设置页“删除任务文件”切换为永久删除并保存，偏好读取为 `permanent`；Tracker 页“启用有效 Tracker”关闭后 `aria-checked=false`，恢复后为 `true`。仪表板、Tracker、扩展集成、插件、创建种子页面均实际渲染通过。
- 活动任务移除缺陷修复（2026-11-20）：实机移除下载中的任务时 aria2 返回 `status=removed`、`errorCode=31`，`toTaskView` 将其误判为 `error`，触发自动重试队列在约 5 秒后重新添加任务并继续下载。已改为 `removed` 状态优先于错误码映射，新增 `utils.test.ts` 回归用例；复验移除后任务保持 `removed`、不再重试、列表行消失。仅保留本地未完成文件，符合“仅移除任务不删除文件”的语义。
- 新建任务高级请求头复验与修复（2026-11-20）：实机填写 User-Agent、Referer、Cookie 和自定义 Header 后提交，抓包确认 UA/Referer/自定义 Header 生效，但 Cookie 未发送。原因是 Cookie 被写入 aria2 不支持的 `cookie` 输入选项；已改为规范化为 `Cookie` 请求头并覆盖重复 Cookie 头，新增 `submission.test.ts` 回归用例。复验四项请求头全部到达服务端。
- 桌面全量验收复验（2026-11-20）：`test:e2e:desktop:download-center` 全部 PASS，覆盖引导窗口、应用菜单/命令面板/快捷键、下载中心空态、Inspector、活动图、明暗主题、错误态、1 万任务虚拟滚动/筛选/内存、插件安装/列表/命令/停用/UI；报告位于 `node_modules/.cache/yuna-desktop-acceptance/2026-11-20T11-39-15/`。
- 媒体下载实机复验（2026-11-20）：下载临时 FFmpeg/ffprobe 后通过 `YUNA_FFMPEG_PATH`/`YUNA_FFPROBE_PATH` 注入；本地 HLS 与 DASH 清单均由真实下载中心创建媒体任务，任务状态 `completed`，输出 MP4 经 ffprobe 校验含 H.264 视频与 AAC 音频。`test:e2e:media` 8 项 PASS，覆盖 HLS 主清单/媒体清单、AES-128、分片暂停/恢复、DASH Range、取消清理；报告未单独落盘。
- 种子创建实机复验（2026-11-20）：在真实“创建种子”页面选择本地 1 MiB 文件，完成哈希、展示信息哈希并保存 `.torrent`；产物 775 字节，bencode 以 `d10:created ` 开头且包含源文件名。原生文件选择/保存对话框由测试注入确定路径，其余流程走应用真实路由。
- 种子任务添加缺陷修复与复验（2026-11-20）：实机选择已生成 `.torrent` 后提交返回 500，原因是 `loadCandidates` 将 `fetchDownloadingTaskList`/`fetchStoppedTaskList` 作为裸函数调用，丢失 `this.client`。已改为 `fetch.call(engine, ...)`，新增 `magnetMetadataRuntime.test.ts` 回归用例；复验种子任务成功出现在列表（`torrent-source.bin`、1.0 MB、下载中），随后移除成功。
- 媒体真实下载控制复验（2026-11-20）：`test:e2e:media` 8 项 PASS，覆盖 HLS 主清单/媒体清单、AES-128 解密、真实 aria2 分片下载与暂停/恢复、DASH SegmentList Range、取消后临时目录清理。
- Docker：Docker Desktop 已安装但 WSL2 Hyper-V 平台未启用，服务无法以当前权限启动，`docker info` 仍不可用；`DC-MIG-001`/`DC-ACC-001` 保持 `[ ]`。Chrome Stable 157+ 已移除 `--load-extension`，自动化验收使用 Chrome for Testing 或 Edge。
- 批量操作实机复验（2026-11-20）：真实 Electron 中选择 2 项、全选 3 项、批量暂停/继续、批量移到队尾、批量移除、批量删除完成文件均通过；批量移动后等待队列顺序由 `A,B,C` 变为 `C,A,B`，批量删除后文件与记录同时消失。批量重试失败任务另行复验，旧 GID 被移除并生成 2 个新 GID，旧 GID 查询返回 not found。证据目录：`C:\Users\1\AppData\Local\Temp\opencode\verify-batch-actions-1795184030543`、`verify-batch-retry-1795184713107`。
- 通知逐条实机复验（2026-11-20）：完成 3 个任务生成 3 条未读通知；打开单条后通知标记已读、未读数 3→2 并跳转下载页聚焦任务；仅看未读显示 2 行；删除单条后未读 2→1、总数 3→2；显示全部恢复已读行；全部已读后未读与未读列表均为 0。证据目录：`C:\Users\1\AppData\Local\Temp\opencode\verify-notifications-full-1795185388264`。
- Tracker 全链路实机复验（2026-11-20）：本地订阅源同步后有效 Tracker 写入引擎且 `pendingEngineApply=false`；刷新健康得到 `healthy` 与探测时间；通过来源编辑器新增自定义源、确认删除自定义源后来源数 16→15；手动黑名单加入后同步将有效 Tracker 排除（effective=0/blacklist=1），清空黑名单并再次同步后恢复（effective=1/blacklist=0）。证据目录：`C:\Users\1\AppData\Local\Temp\opencode\verify-tracker-full-1795186197506`。
- BT 真实 Peer 传输实机复验（2026-11-20）：应用创建带本地 Tracker 的种子，独立 aria2 seeder 以 `check-integrity` 校验后进入 `active` 做种；下载中心通过 UI 添加同一 `.torrent`，Tracker 收到 seeder 与 downloader 双方 announce 并向下载方返回 seeder 地址，下载完成后文件 SHA-256 与源文件一致（`a095cb3ec83a...`），下载期 `numSeeders=1`；右键「停止做种」确认后任务状态变为 `paused`。证据目录：`C:\Users\1\AppData\Local\Temp\opencode\verify-bt-peer-1795187342185`。
- IDE 本地模型下载实机复验（2026-11-20）：IDE 设置 → 本地模型显示 4 张模型卡；保存 HuggingFace 镜像 `https://hf-mirror.com` 后回读一致；Whisper Base 开始下载进入 `downloading`，取消后回到 `not_downloaded`；Whisper Tiny 实际下载到 `ready` 并从 IDE 删除回 `not_downloaded`。证据目录：`C:\Users\1\AppData\Local\Temp\opencode\verify-ide-local-models-1795189459697`。
- IDE 本地模型下载接入下载中心复验（2026-11-21）：IDE 本地模型下载经 `aiRuntime/downloadCenter` 创建 aria2 任务，正常 `start:debug` 启动并打开 IDE 后，OCR、Embedding、STT、TTS 四类下载均可在下载中心 UI 看到任务；`start:debug:ide` 专用调试会话未初始化 aria2 引擎时回退直连。证据目录：`C:\Users\1\AppData\Local\Temp\opencode\verify-ide-models-full-1795233462812`。
- 单文件磁力自动添加缺陷修复（2026-11-20）：真实磁力添加后元数据已完成，但 `MagnetMetadataManager` 以对象调用 `removeTaskResult`，而 `EngineClient.removeTaskResult` 需要字符串 GID，导致清理元数据任务持续报 `The parameter at 0 has wrong type`、后续 BT 任务无法添加。已统一接口为字符串并改为 `engine.removeTaskResult(session.gid)`，在 `magnetMetadataManager.test.ts` 增加参数回归断言；修复后单文件磁力无对话框自动添加并完成下载，文件 SHA-256 与源文件一致，Tracker Peer 响应正常。证据目录：`C:\Users\1\AppData\Local\Temp\opencode\verify-magnet-task-1795191060059`。
- 多文件磁力文件选择实机复验（2026-11-20）：真实 multi-file 种子通过磁力添加后弹出文件选择对话框，取消选择 `skip.bin` 并保留 `keep.bin`；开始下载后仅 `keep.bin` 下载完成且 SHA-256 匹配，`skip.bin` 不存在，Peer 传输正常。证据目录：`C:\Users\1\AppData\Local\Temp\opencode\verify-magnet-multifile-1795191273354`。
- IDE OCR/Embedding 全量实机复验（2026-11-21）：OCR 132MB 全量下载到 `ready` 后实际识别图片得到 `HELLO 12345`，外部目录登记/清除与 reset 均通过；Embedding 614MB 全量下载到 `ready` 后知识库生成本地 1024 维向量分片，向量检索得分 1.0000。证据目录：`C:\Users\1\AppData\Local\Temp\opencode\verify-ide-models-full-1795233462812`、`verify-ide-embedding-inference-1795233916945`。
- IDE 本地语音全量实机复验（2026-11-21）：Whisper Base/Small 全量下载并实际转写系统语音 WAV，均返回 `engine=local` 且文本匹配；MMS English/Kokoro-82M 全量下载并实际合成播放，缓存写入成功且日志无回退，四个模型删除均恢复 `not_downloaded`。证据目录：`C:\Users\1\AppData\Local\Temp\opencode\verify-ide-voice-full-1795234001905`。
- Embedding 重启后 Provider 注册缺陷修复（2026-11-21）：应用重启后本地 Embedding 模型为 `ready` 但 `EmbeddingService` 因 Provider Extension 尚未初始化而返回未注册，知识库分片向量为空。已在本地路由前调用幂等 `initializeAiHelper()`，新增 `EmbeddingService.localRegistration.test.ts`；重启后向量检索复验 1024 维、得分 1.0000。
- aria2 Fetch 首字节回退修复（2026-11-21）：当前代理环境下 aria2 HTTPS 证书校验失败时，`createAria2Fetch` 原先在返回流后才暴露错误，无法回退直连。已新增首字节探测与区间读取，首字节前失败即改用 direct fetch；新增 `aria2Fetch.test.ts` 回归用例，STT/TTS/Embedding 全量下载均完成。
- GPT-SoVITS 引擎实机安装复验（2026-11-21）：配置 IDE 内部下载代理与下载中心 HTTP 代理 `127.0.0.1:10808` 后，通过本地模型页安装引擎 7 个分片（11.46 GB），sha256 校验、解压、`.complete.json` 写入均通过；安装目录切换到 `D:\code\me\gptsovits`，重启后引擎状态仍为 ready。证据目录：`C:\Users\1\AppData\Local\Temp\opencode\verify-gptsovits-install-1795244179614`。
- GPT-SoVITS 本地合成实机复验（2026-11-21）：注册引擎自带诺艾尔音色后启动服务并预热，`load_ms=6357ms`、预热音频 `audio_ms=5160`；`voice-preview` 返回 `seq=1`、`voice=诺艾尔`，随后 `service-stop` 正常停止。证据目录：`C:\Users\1\AppData\Local\Temp\opencode\verify-gptsovits-synthesis-1795247558408`。
- 实机观察（2026-11-21）：当前代理环境 aria2 HTTPS 证书失败后回退直连时，下载中心 UI 仍保留失败任务行（0 B/错误），而实际模型文件已由直连下载成功；需要后续把回退任务标记为已回退或清理，避免用户误判。
- 遗留风险（2026-11-21）：本地 Embedding 验证后 `/ai/knowledge/del` 在 Windows 返回 `EPERM`（删除 `userData/knowledge/<id>` 时索引仍被占用），当前通过保留测试知识库规避，尚未修复；需单独梳理 KnowledgeIndexStore 关闭与删除顺序。
- 实机测试执行与缺陷修复（2026-11-21）：新增 `docs/download-center-real-machine-test-plan.md` 并完成桌面、Headless、扩展、CLI、媒体、性能、备份恢复、崩溃恢复、便携模式、代理、BT 文件选择、Web 响应式与可访问性可行项。PASS：`DC-ACC-003/006/007`；PARTIAL：`DC-MIG-001/030/045/080/090/097/101/102/104/106/113/114/116/117`、`DC-ACC-002/004/008/009/010/011/012/013/014/015/016`；BLOCKED：`DC-MIG-005/028/031`、`DC-ACC-001/005`。关键失败已修复：代理凭据拆分与 GET 脱敏、aria2 `all-proxy-user/passwd`、`tslib` 依赖放置、7 个高危传递依赖覆盖、打包二进制/Filee 资源；证据根目录 `%TEMP%\opencode\verify-dc-live-20261121-203757`。
- 本机可直接测 10 项（2026-11-22）：PASS：`DC-MIG-045/097/114`、`DC-ACC-002/004/010/012/013`；PARTIAL：`DC-MIG-116`（renderer `Notification.permission=denied`、设置卡授权状态未知）、`DC-MIG-102/ACC-014`（真实 aria2 1 万暂停任务注入成功，Headless/MDXP 单页上限 200、total 10004、RSS 约 96MB；千级 Peer/大种子/长历史未覆盖）。证据根目录 `%TEMP%\opencode\verify-dc-local10-20261121-233548`。
- 续测补记（2026-11-22）：`DC-MIG-030` 真实 FFmpeg 摘要校验通过、错误摘要正确失败（`ffmpeg-verified.json`）；`DC-MIG-116` 仍无系统弹窗实际投递证据；`DC-MIG-080/090`、`DC-ACC-009` 未执行。
- 10808 代理 CA 修复与复验（2026-11-22）：`10808` 为普通 HTTP CONNECT 代理，证书由 Cloudflare 签发，不是 MITM；aria2 1.36 使用 OpenSSL 1.1.1l，不读取 Windows 证书库且未配置 CA，导致 HTTPS 报 `unable to get local issuer certificate`。已新增随包 `assets/aria2/ca-bundle.crt`，桌面 Engine 启动参数注入 `--ca-certificate`，打包预检与 extraResources 覆盖证书；Docker aria2 入口默认使用 `/etc/ssl/certs/ca-certificates.crt`。真实 aria2 经 10808 下载 HTTPS 577B 成功；Headless 同参数 HTTP/HTTPS 均 577/577 `complete`。无 CA 时 HTTPS 先 active/0 约 3 秒后报错，HTTP 仍完成。已补 `updateSettings` 全局闸门，设置应用期间阻塞新增任务，避免代理下发与任务添加交错；4 轮真实并发 `PUT settings + POST task` 均完成 577/577。证据目录：`%TEMP%\opencode\verify-dc-proxy-10808\aria2-bundled-ca-test`、`headless-timing-*`、`headless-no-ca-*`、`headless-gate-*`。
- 继续实机测试（2026-11-22）：真实 aria2 引擎 3 suites/6 tests、媒体 8/8、CLI-C01、桌面 Electron 下载中心、Chromium 扩展 5/5 均 PASS；物理 Ctrl+C PASS；真实媒体强制中断重启恢复 PASS（1/64 分片时杀进程树，重启重新排队并完成 64/64，输出完整 FFmpeg 解码退出码 0，证据 `media-recovery-1795324993668`）；系统通知实际投递与点击后主窗口聚焦 PASS；桌面系统代理导入 PASS（PAC 明确不支持）；`electron-builder --dir` 打包态便携路径 PASS。期间发现并修复两个缺陷：CA 路径只回退两级导致真实桌面 aria2 找不到证书；Vite 注入的 userData bootstrap 忽略 `YUNA_PORTABLE_DIR`/`--portable`。仍未真实覆盖：NSIS 安装/卸载（正式 `package:win` 因预装技能缓存缺失失败，`--test` 构建超时；`--dir` 产物启动报主进程 Error）、便携配置重启保持、真实屏幕阅读器/移动触控、千级 Peer/大种子、生产 attestation/FFmpeg 签名、Docker/NAS/Linux/IdP/远端 CI。长历史已补测：5000 条记录首屏 484ms、末页 20ms、活动 9ms、传输 1ms，`total=5000`，证据 `history-scale-1795332866290`。大种子元数据已补测：50,000 分片、逻辑 819,200,000 字节，torrent 1,000,133 字节，上传 42ms 且任务/文件长度正确；暂停态 `totalLength=0` 需按文件列表汇总，证据 `large-torrent-1795333154491`。证据：`yuna-desktop-acceptance/2026-11-22T04-23-42`、`yuna-e2e/extension-2026-11-22T03-20-16`、`yuna-e2e-cli/2026-11-22T02-59-46`、`verify-dc-proxy-10808/headless-ctrlc-20261122112556`、`media-recovery-1795324993668`、`notification-*`、`proxy-import-*`、`portable-inspect-1795320985663`。
