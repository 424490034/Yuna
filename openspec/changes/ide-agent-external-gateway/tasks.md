# 实施任务草案 — IDE 对外智能体网关（MCP + Skill 双形态）

> 说明：本清单是未来开发的参考草案，不是本 solution 工作流的 build checklist。

## Phase 0：契约确认与实测（不写产品代码）

- [ ] P0-1 实测 `threads:messages` 返回体是否**原样**包含 assistant 完整正文（有无展示层裁剪）。
- [ ] P0-2 实测 `agent:toolApprovalRespond` 的**幂等 / 冲突返回码**（双回执场景）。
- [ ] P0-3 实测专属窗口 `closed` 时既有注册表清理与事件回退的**确切时序**。
- [ ] P0-4 确认 MCP SDK `McpServer` + 本机 HTTP（streamableHttp）在 Electron 主进程内的可用性与版本。
- [ ] P0-5 记录结论，冻结 MCP 工具契约（名称 / 入参 / 出参 / 错误码）。

## Phase 1：隐藏 openclaw-editor surface（P0-1，identity）

- [ ] P1-1 `yunaAppWindow.ts`：`YunaWindowSurface` 联合类型加 `openclaw-editor`；`resolveWindowTitle` 加分支。
- [ ] P1-2 `createYunaWindow` layout 种子分支：新增 `openclaw-editor` 分支（**空态，不继承全局「上次工作区」**），并 **`show:false`**。
- [ ] P1-3 `openOrFocusAsyncSurfaceWindow`：显式确认新 surface **不继承**调用方工作区种子。
- [ ] P1-4 新增导出 `newAsyncOpenclawEditorWindow` / `createAsyncOpenclawEditorWindow`。
- [ ] P1-5 `asyncWindow/open.ts`：action 联合类型 + `parseLayoutSurface` 加值。
- [ ] P1-6 `workspaceRpc.ts` `isEditorSurfaceWindow` **必须纳入**新 surface。
- [ ] P1-7 `asyncWindow/manage.ts` `parseLayoutSurface` 加值（surfaceStatus 查询）。
- [ ] P1-8 `yunaAppTray.ts` `getMainYunaWindow`：**显式排除**新 surface。
- [ ] P1-9 渲染层 `AppMainWorkspace.tsx` surface 白名单 / `shellLsPrefix` / `isolatedEditorSurface` / `layoutMode` 映射加值。
- [ ] P1-10 `ideEntry.tsx` `shouldBootstrapExtHost` 判定。
- [ ] P1-11 `shellLayoutStorage.ts` `ShellLayoutMode` 按需扩展；`workspaceWindowRoots.ts` `holderSurface` 语义决策。
- [ ] P1-12 生命周期：窗口 `closed` → 中止外部会话 + 通知订阅方（不裸奔宿主）。
- [ ] P1-13 主进程 Jest 测试（surface 解析 / 身份隔离 / 生命周期）。

### 验收
- [ ] P1-14 新窗口可隐藏创建、独立身份、不污染全局种子；用户窗口无串入事件。

## Phase 2：对外网关路由 + 鉴权（P0-2）

- [ ] P2-1 新增 `/agent-api` 白名单路由（MCP 端点 `/agent-api/mcp`）。
- [ ] P2-2 接入 `ApiKeyManager` 鉴权（头部携带 key）+ `localNetworkCheck`（仅回环可达）。
- [ ] P2-3 定义 MCP 工具契约与「能力白名单」（白名单外 action 未授权）。
- [ ] P2-4 身份绑定：外部调用统一绑定隐藏专属窗口（把外部会话钉到该窗口）。
- [ ] P2-5 主进程 Jest 测试（鉴权失败拒绝 / 白名单外 404 / 身份解析正确）。

### 验收
- [ ] P2-6 无 Key / 错误 Key 被拒且不泄露内部细节；白名单外 action 未授权。

## Phase 3：MCP server yuna-ide-agent（P0，核心）

- [ ] P3-1 在 yuna in-process MCP 注册表新增内置 server `yuna-ide-agent`。
- [ ] P3-2 实现工具：`workspace_get` / `thread_list` / `thread_messages` / `chat_send` / `chat_status` / `chat_gate_respond`（内部映射既有 IDE RPC）。
- [ ] P3-3 streamableHttp 传输：暴露 `/agent-api/mcp`。
- [ ] P3-4 stdio shim：新增 `yuna-mcp-ide-agent` 启动脚本（经回环 HTTP 调 `/agent-api`），随应用分发。
- [ ] P3-5 「提交 + 轮询 + 拉取完整结果」推荐流程内置为工具语义（`chat_status` 退避轮询）。
- [ ] P3-6 主进程 Jest 测试（工具映射 / 错误码 / 完整正文返回）。

### 验收
- [ ] P3-7 任意 MCP 客户端可端到端完成提交与取完整结果；超 2 万字符正文完整。

## Phase 4：门回执闭环（P0-4）

- [ ] P4-1 事件外发通道：`subscribe` / `unsubscribe`（房间 `ide-chat:<threadId>`）+ 断线清理。
- [ ] P4-2 在 `pushIdeChatEvent` 旁路定向 emit（带窗口→线程映射，不广播）。
- [ ] P4-3 事件：`chat.stream.delta`（节流）/ `chat.status` / `chat.gate.request` / `chat.gate.resolved` / `chat.turn.done`。
- [ ] P4-4 `chat.gateRespond` → `agent:toolApprovalRespond` 回执闭环。
- [ ] P4-5 背压：每线程每客户端独立限速。
- [ ] P4-6 主进程 Jest 测试（订阅隔离 / 断线清理 / 门回执推进）。

### 验收
- [ ] P4-7 门事件可推可达；外部回执后会话继续至终结，无永久挂起。

## Phase 5：编码 CLI 注入链路（hermes + openclaw，安装感知）

- [ ] P5-1 `buildPlatformMcpForCli` 新增 hermes / openclaw 方言投影，并按 `shareWithOpenclaw` 过滤。
- [ ] P5-2 `configBuilders/hermes.ts` 扩展 `config.yaml` 增加 MCP / 网关接入段（保留既有 model 段与用户内容）。
- [ ] P5-3 `buildConfigFiles` 新增 openclaw 分支（写入其 MCP 配置）。
- [ ] P5-4 内置 seed：`yuna-ide-agent` 作为 `isBuiltin` + `shareWithOpenclaw=1` 条目写入 `McpServerStore`。
- [ ] P5-5 安装感知：探测 hermes / openclaw 是否安装；未安装 → 待注入队列 + 可复制片段。
- [ ] P5-6 `configWriter` 原子写入校验（保留用户自定义段落）。
- [ ] P5-7 主进程 Jest 测试（方言投影 / 过滤 / 安装探测 / 原子写入）。

### 验收
- [ ] P5-8 已安装时配置正确注入；未安装时不报错且提供可复制片段。

## Phase 6：Skill 封装 + 默认智能体设置

- [ ] P6-1 产出 `SKILL.md`（端口发现 `ready.json` / 鉴权 / 接口清单 / 推荐流程 / 门回执 / WS 非权威纪律 / 错误码）。
- [ ] P6-2 双落点：`.yuna/skills/<slug>/`（恒可用）、`~/.openclaw/skills/<slug>/`（openclaw 存在时）。
- [ ] P6-3 设置 `agent` 域新增 `defaultComposerMode`（写入校验用 `parseIdeComposerMode`）。
- [ ] P6-4 `chat:send` 缺省解析：`payload.mode` → `agent.defaultComposerMode` → `agent`。
- [ ] P6-5 IDE 设置-通用新增「外部网关」开关（默认关闭）。

### 验收
- [ ] P6-6 openclaw 可依文档完成端到端调用；缺省 mode 生效且可配置。

## Phase 7：打磨与边界

- [ ] P7-1 轮询退避 + WS 状态事件辅助（避免轮询风暴）。
- [ ] P7-2 令牌 / Key 泄漏防护（不硬编码，支持 revoke）。
- [ ] P7-3 多屏 / 置顶 / 崩溃恢复的窗口健壮性。
- [ ] P7-4 打包验证（shim 分发 / asarUnpack / 权限）。
- [ ] P7-5 全量 typecheck / lint / 测试。
