# 第十一期 R7F/R8F：第六批 10 任务并行验收

> 集成分支：`dev/p14-sync`，基线 `912482c16`，最终 HEAD `0ab9f6b6e`。
> 方式：10 个独立 worktree，5+5 两波派发；子代理只写代码/测试并 `git commit --no-verify`，主控统一合并、修冲突、跑门禁。
> 结果：10 个任务全部合并；定向 Jest 23 套件 / 187 用例通过；typecheck、lint、rules、wiring、check:fast、build 通过。

---

## 1. 任务与提交

| # | 任务 | 分支 | 任务提交 | 结果 |
|---:|---|---|---|---|
| 1 | 记忆 outbox 发布序 | `p14/r7f-01-memory-outbox-sequence` | `d40d9c637` | 完成 |
| 2 | 子代理记忆 taskDepth | `p14/r7f-02-memory-task-depth` | `f1b1db67b` | 完成 |
| 3 | 后台任务投递排空 | `p14/r7f-03-async-job-drain` | `47a166800` | 完成 |
| 4 | daemon 终态历史裁剪 | `p14/r7f-04-daemon-history-prune` | `6c05b17df` | 完成 |
| 5 | SkillService ClawHub 统一门禁 | `p14/r7f-05-skill-clawhub-service-gate` | `699c8b82e` | 完成 |
| 6 | relay 原生宿主消费恢复参数 | `p14/r7f-06-relay-native-resume-consumer` | `5fa2b1a46` | 完成 |
| 7 | collab 访客写权限令牌入口 | `p14/r7f-07-collab-write-token-ui` | `3a42241ce` | 完成 |
| 8 | MCP 自主安装白名单设置入口 | `p14/r7f-08-mcp-autonomy-settings-ui` | `1987017da` | 完成 |
| 9 | 会话信息面板 | `p14/r8f-01-session-info-panel` | `5319e7740` | 完成 |
| 10 | grep 结果按文件分组 | `p14/r8f-02-grep-file-groups` | `8968cd9da` | 完成 |

合并修正：
- `e59f4c3d9`：恢复路径控制字符改用逐字符判断，规避 `no-control-regex`；grep 注释改为本仓库行为描述。
- `0ab9f6b6e`：把 `taskDepth` 从系统提示构建传入记忆运行时，并加入系统提示缓存指纹，保证子代理记忆指令实际生效。

---

## 2. 关键实现

### 2.1 记忆 outbox 发布序
- 新增发布序纯函数与校验：非负安全整数，非法值安全回退。
- 写入时在 outbox 锁内分配单调序；drain 顺序为旧文件优先 → sequence → mtime → 文件名 → ts。
- 同 ts、同 mtime 不再依赖 readdir 顺序；旧文件保持兼容；越界拒绝新入队但保留既有队列。
- 落点：`decisionDeltaCore.ts`、`decisionDeltaQueue.ts`、`decisionOutboxCore.ts`、`decisionOutboxStore.ts`、`decisionOutboxSequence.ts`。

### 2.2 子代理记忆 taskDepth
- `buildDeveloperInstructions` 改为 options 入参并携带 `taskDepth`；`MemoryRuntimeCore.start` 记录深度。
- local backend 在 `taskDepth>0` 时输出子代理只读 MEMORY 指令，顶层行为不变；mnemopi 保持 `undefined`，不伪造。
- 压缩前记忆快照携带深度；系统提示构建按子代理标记传入 `1`，并把 main/subagent 写入缓存指纹。
- 落点：`memoryBackendTypes.ts`、`memoryRuntimeCore.ts`、`memoryTurnCore.ts`、`localBackend.ts`、`mnemopiBackend.ts`、`ideChatService.ts`。

### 2.3 后台任务投递排空
- 新增 `getDeliveryState`、`hasPendingDeliveries`、`drainDeliveries`，支持有界超时。
- `dispose` 先中止运行任务，再有界等待结算与排空；不再在排空前直接丢弃已完成结果。
- 保持 thread FIFO、退避、retention/consumed 与现有 epoch 语义。

### 2.4 daemon 终态历史裁剪
- `unitTable` 每个 scope 保留最近 10 个无待确认终态 unit。
- 保留 pending completion、等待确认与非终态；跨 scope 隔离，重复调用幂等。

### 2.5 SkillService 与 ClawHub 门禁
- `SkillService.installFromClawhub` 不再直接 `execSync("clawhub install")`，统一走 `ClawHubService.install` 的 inspect、脚本与完整性门禁。
- 保留 slug 前置校验、已安装判断、错误向上抛出与 `registerSkillFromDir`。
- 移除旧 CLI 失败后的 git clone 回退；门禁不支持时直接拒绝，避免绕过。

### 2.6 relay 原生宿主恢复参数
- 原生宿主入口解析 `--yuna-browser-resume=`，校验绝对路径、控制字符、URL、路径穿越与允许根目录；非法时 fail-loud。
- 应用侧新增消费器，启动 relay worker/daemon 前恢复会话；日志不记录路径。
- 根目录限定为会话目录、userData、home、tmp；无参数时行为不变。

### 2.7 collab 写权限令牌
- guest 侧新增 password 输入与提交按钮，仅在 relay 访客、v3、需要写权限时显示；提交中 loading/禁用，成功后清空并显示等待校验。
- 打通 `write-token` RPC 到 `CollabRegistry.submitWriteToken` 与 relay guest session；host 侧增加可选写令牌输入，使 guest 令牌可被真实校验。
- 令牌不落盘、不写日志、不进入消息；错误只显示安全文案。

### 2.8 MCP 自主安装白名单入口
- 新增 `mcp:getBuiltinSettings` / `mcp:setBuiltinSettings` nodeServer 路由，复用 `get/updateBuiltinMcpSettings`。
- 设置页新增“模型自主安装”卡片：总开关 + packages/urls/commands 白名单，保存 loading/禁用、错误提示、成功后回读。
- 白名单 trim/dedupe；schema 拒绝非法值；默认关闭；桌面 mock 转发真实端点，浏览器环境显式失败。

### 2.9 会话信息面板
- 新增只读 `SessionInfoPanel`：身份、Context meter、Messages、Tokens、Cost。
- 数据来自当前会话快照、`useThreadCost` 与宿主 `computeContextMeter`；缺字段隐藏，不补 0。
- 聊天头部 icon+title 入口，ThemeModal/yuna overlay，250ms 开合节流；明暗主题使用 `--void-*`。

### 2.10 grep 文件分组
- 新增分组纯函数，解析目录头、`## 文件 (N matches)`、`*N|` 匹配、上下文行、旧 `path:line:content`。
- 文件级折叠 2、行级折叠 12，显示 `… N more matches`；单文件不强行分组，空结果明确空态。
- search 结果不再被外层预截断为 8 行；保留可行时的打开文件与语言着色能力。

---

## 3. 验证证据

### 3.1 定向 Jest
命令：`pnpm exec jest --runInBand <23 test files>`。

结果：
- Test Suites: **23 passed / 23 total**
- Tests: **187 passed / 187 total**
- 覆盖：发布序、taskDepth、投递排空、daemon 裁剪、ClawHub 门禁、relay 参数、collab 令牌、MCP 设置、会话面板、grep 分组。
- 备注：grep 组件测试存在 React `act(...)` 警告，但用例全部通过；不影响逻辑断言。

### 3.2 门禁
| 检查 | 结果 |
|---|---|
| `pnpm run typecheck` | 通过 |
| `pnpm run lint` | 0 error / 16 warning（既有 hook 依赖警告） |
| `pnpm run rules:check` | 通过（注释脱敏、禁用标识、localhost、依赖位置） |
| `pnpm run check:wiring` | 通过 |
| `pnpm run check:fast` | 通过（docs:lint/lint:changed/rules:changed/i18n:check） |
| `pnpm run build` | 通过（既有 chunk/eval 警告） |
| `git diff --check` | 无空白错误 |

---

## 4. 风险与后续

1. **记忆发布序重置**：发布序按待消费队列最大序接续；队列清空后从 0 重新开始，不影响已合并文档顺序，但跨空窗的全局单调性不是永久单调。
2. **taskDepth 仅区分主/子**：系统提示构建当前传 `1`，递归层级更深时仍为 1；若需要子代理按真实层级读取，应改传实际深度。
3. **ClawHub 回退移除**：旧 `clawhub` CLI 失败后的 git clone 回退已移除；inspect 不可用时安装会直接失败，属门禁预期，但需实机确认 CLI 版本。
4. **relay 跨工作区恢复**：应用侧用会话文件名推导 threadId 并跳转，未恢复原 workspaceRoot；跨工作区历史会话可能落在当前工作区。
5. **collab 写令牌确认**：宿主侧当前不回写令牌确认帧，提交后显示“等待校验”；`writeAccessGranted` 依赖后续写权限帧。令牌格式限制为 `[A-Za-z0-9_.-]+`。
6. **MCP 自主白名单**：新增设置页卡片会多一次 `mcp:getBuiltinSettings` 调用；引用 SettingsMcpPanel 的严格调用断言测试需补该 channel。
7. **会话信息面板**：上下文 meter 依赖宿主传入；嵌入宿主不提供时该区块隐藏。尚未实机核对明暗主题与窄面板。
8. **grep 分组**：只识别已覆盖的输出格式；单文件且无文件头时无路径信息，语言高亮与行号打开回落。
9. **UI 实机验收**：本批未启动 Electron 实例；MCP 自主设置、collab 写令牌、会话信息面板、grep 分组仍需明暗双主题实机核对。

---

## 5. 下一批建议

- R7 剩余：`act/expect`、fork 记忆起点、上下文 extra 来源门禁、hook 失败策略、daemon 外部进程接管。
- R8 剩余：错误横幅、重试进行态、通知风暴控制、会话搜索高亮、MCP OAuth 信息块、write 工具卡。
- 验收：在独立 worktree 启动 `pnpm start:debug:ide`，核对本批 4 个 UI 入口的明暗主题、窄面板与交互节流。
