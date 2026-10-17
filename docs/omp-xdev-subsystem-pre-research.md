# 未开发子系统 —— 开发预调研报告

> 日期：2026-10-17
> 关联变更：`feat-omp-xdev-tool-port`（一期已闭环；二期仅 `artifact://` 有对等物）
> 目的：盘点「依赖 yuna 尚未开发的子系统」各项的现有基础、可复用度、开发规模与优先级，判定哪些可以先开发。

## 一、共性结论（基础设施已就绪）

内部 URL 路由器与读写分流**可全复用**：
- 路由核心 `ideUrlRouterCore.ts`（`IdeUrlRouter` 单例 / 注册表 / spec 驱动 API）+ 契约 `ideUrlRouterTypes.ts`
- 注册点 `ideXdevRuntimeCore.ts:93-103`（现有 11 scheme）
- 读/写分流 `ideUrlDispatch.ts`（target/选择器/file 管道/审批/tier/打标）+ 上下文 `ideUrlContextCore.ts`

**新增 scheme 只需「实现 handler（spec + resolve/locate/complete/promptDoc）+ 在注册点登记」**，基础设施零改动。这是七项二期 scheme 的共同利好。

## 二、A 类：二期 7 scheme（前置子系统）

| 能力 | 现有基础（文件:行号） | 可复用度 | 规模 | 前置条件 | 主要风险 | 优先级 |
|------|---------------------|---------|------|---------|---------|--------|
| **`omp://` 内置文档** | `resources/builtin-prompts/**`（约 60 md）+ 构建嵌入 `package.json:791-792` + 加载 `builtinPromptCatalog.ts:65`（frontmatter 扫描 + `resolvePromptText`）+ 消费 `ideChatService.ts:8716`/`catalogToolDesc.ts:14` | **高** | **小（≤200）** | 无 | 资源根双候选已处理 | **P1（可立即开发）** |
| **`ssh://` 远程文件** | `ssh2`/`ssh2-sftp-client` 依赖 `package.json:360-361`；`terminalSftpService.ts:99-321` 已有 SSH 连接/凭据/Profile/SFTP 浏览上传下载/远程编辑回传；RPC `terminalRpc.ts` | **高** | **小-中（200-400）** | 无 | backing=remote 不可本地 locate；超时/大文件 | **P1（可立即开发）** |
| **`cfg://` 设置视图** | 存储 `ideYunaSettingsStore.ts:27` + `settingsRpc.ts:38/45/235`；默认值分散渲染层 `useSettings.ts:85-112`/`agentSettingsTypes.ts:221` + 主进程 `settingsRpc.ts:58-63`；键清单 `consts/index.ts:292,306` | 中 | 中-大（400-900） | **定设置项清单 + 建元数据注册表**（id/type/default/description/来源） | 默认值跨进程重复；主进程无法枚举渲染层设置 | P2 |
| **`conflict://` git 冲突块** | git 集成 `gitRpc*.ts`/`gitCore.ts`/`gitStatusZCore.ts`；冲突**仅检测/枚举**（`gitStatusZCore.ts:15/46` UU/DD、`gitRpcWriteActions.ts:49/65`、`gitRpc.ts:810`）；`:conflicts` 选择器仅语法识别 | 中 | 中-大（400-900） | 定冲突写回协议（三版本读取/splice） | CRLF/编码、多块、二进制 | P2 |
| **`issue://` `pr://`** | **无 gh 调用/无 GitHub API/无缓存**；gh 仅可安装预设 `binaryTools.ts:91-96`；`gitRemoteUrl.ts:11-130` 识别 provider 生成 web URL | 低 | **大（>800）** | 定认证（token/gh CLI） | 限流/私有仓库 | P3 |
| **`vault://` Obsidian** | **应用侧零集成**；仅 Idea CLI `ci/src/commands/knowledge.ts`（vault 导出） | 低 | 中-大 | 定 vault 发现策略 | 库管理/解析全缺 | P3 |
| **`security://` 安全扫描** | **无模块**；仅死常量 `consts/index.ts:103-104`；近似项 `ai/security/pathScanner.ts`（路径防护，非依赖扫描） | 低 | **大（>800）** | 定扫描范围/引擎（npm audit/semgrep…） | 需自建扫描后端 | P4 |

## 三、B 类：首期 scheme 的后续增量

| 能力 | 现有基础（文件:行号） | 可复用度 | 规模 | 前置条件 | 优先 |
|------|---------------------|---------|------|---------|------|
| **插件技能 containRoot** | `extractSkillsCore.ts:21`（`.yuna/skills`）+ `diskSkillsCompatCore.ts:10`（.claude/.cursor/.opencode 兼容）+ `SkillService.ts:27,513-546`（安装源 + plugin.json 镜像）+ `pluginCore.ts:7-25`/`pluginFs.ts:164-167`（插件包 skillsDir） | **高** | **小-中** | 技能元数据补 `pluginRoot/containRoot` | P1 |
| **ACP 工具权限门**（xdev decorateExecution） | `codeCliAcp/permission-router.ts:20-28,80-112`（通用权限队列 + 超时拒绝）+ `connection.ts:372-380`（request_permission）+ xdev 已有 tier（`ideXdevProtocol.ts:60-91`），`decorateExecution` 仅声明未赋值 | 中 | 小-中 | 适配 permission-router 为设备门 + 接线 | P1 |
| **internal-URL 补全 UI** | Composer 宿主已有：`ComposerAtMenu.tsx:87-246` + `useComposerAtMention.ts`（@ 文件/知识库）+ `ComposerSlashMenu.tsx:84-296` + `useComposerSlashCommand.ts` | 中高 | 中 | 新增 scheme 触发/解析并接现有 popover | P2 |
| **AgentRegistry 工件索引** | `chatRpc.ts:398-441`（单快照 threads/messages/subAgentTasks）+ `readSnapshot` 未导出（`:727`）+ `subAgentCore.ts:152`（按 threadId 内存注册表）+ `subAgentTranscriptCore.ts:22-37`（轨迹 md）+ `agentDataDirectory.ts:133-174`（`userData/agents/<id>/`） | 中低 | 中 | 导出跨会话枚举 + agent→thread→artifact 索引 | P2 |
| **JSONL / 会话分支** | IDE 主链路仅 electron-store 单快照（`chatRpc.ts:398-441`）；**DSH 旁路已有 JSONL**（`compositionBuilder.ts:263`、`DshRuntimeConnection.ts:283`）+ ACP fork（`codeCliAcp.ts:507`） | 中（DSH） | 中-大 | 双写/迁移 + current-full 语义 + branch 字段 | P3 |
| **IRC / 多代理通信** | `team/ideTeamOrchestrator.ts:1380-1398`（`request_from_peer`/`escalate_to_lead`）+ OpenClaw 群聊（`groupChat/message.ts:35-140`、`mention.ts`）+ DSH `list_agents/send_message` | 中 | 中 | 选定复用通道 + `agent://` 写投递鉴权 | P3 |
| **记忆后端矩阵** | `.yuna/memory` + `MEMORY.md`（`memdir.ts:4,22`）+ `MemoryService.ts`（FTS5 sqlite）+ `mastraInstance.ts`（LibSQL）+ 知识库向量（`KnowledgeSearchService.ts:341-385`） | 中 | **大** | 抽象 `MemoryBackend` 接口 + id 解析路由 | P3 |
| **launch/services 守护** | 无（`ideProcUrlCore.ts:171-175` 明确拒绝 persist/session/detached）；`asyncJobManagerCore.ts` 是一次性 job | 低 | **大** | 服务注册表 + 驻留/重启/日志/端口/健康检查 | P4 |

## 四、可立即开发清单（P1：复用度高、规模小）

1. **`omp://` handler**（≤200 行）——包装 `resources/builtin-prompts` 语料：`read omp://` 列文档、`read omp://<name>` 读正文。**零新前置**。
2. **`ssh://` handler**（200-400 行）——复用 `terminalSftpService` 的连接/SFTP 能力：`ssh://host/path` 读文件/列目录（backing=remote）。
3. **插件技能 containRoot**（小-中）——技能元数据补 `pluginRoot` + `resolveContainedPath` 包裹校验（复现上游安全层）。
4. **ACP 工具权限门接线**（小-中）——把 `permission-router` 适配为设备执行门并赋值 `decorateExecution`（设备执行权限装饰闭环）。

## 五、开发顺序建议

```
P1（小，可立即启动）  omp:// → ssh:// → 插件技能 containRoot → ACP 门接线
P2（中，需先定契约）  cfg://（先建设置元数据注册表）→ conflict://（冲突写回协议）→ AgentRegistry 索引 → 补全 UI
P3（中-大）           JSONL/branch（DSH 可参考）→ IRC（复用 OpenClaw 群聊）→ 记忆多后端
P4（大，独立立项）    security 扫描 / vault / gh-GitHub / launch-services 守护
```

**规模合计（粗估）**：P1 约 1–2k 行（4 项）；P2 约 2–4k 行；P3 约 3–5k 行；P4 各项均 >800 行、需独立变更立项。

**共性技术前置**：P2 的 `cfg://` 建议先行建立「设置项元数据注册表」（一次性投入，同时受益于设置页回显与校验）。
