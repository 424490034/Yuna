# IDE Doctor 引擎移植实施计划（机制重实现）

> 背景：opencode 2.x 旧插件拖死后端 service → `/api/*` 全 503 → TUI 无模型（2026-11-02 实测定位）。
> 需要平台侧沉淀「诊断 + 一键修复」能力。设计参照业界成熟的声明式诊断引擎机制，代码全部按本仓库规范从零实现。

## 一、版权红线（必须遵守）

- 代码**重写不搬运**：只移植机制设计（思想层），禁止复制参考实现的表达层（逐行/逐函数/命名结构），避免 AGPL 传染（本项目 MIT）。
- 注释禁止出现任何参考项目名称（`pnpm run rules:check` 机械拦截，无豁免）。
- 检查项按本仓库实际子系统定义，不凑数。

## 二、机制规格（已从参考实现提炼，本文为唯一规范源）

### 2.1 三层结构

| 层 | 职责 | yuan 落点 |
|---|---|---|
| catalog（共享层） | 检查目录单一事实源：id/domain/tier/scope/fixes/details/requires，编译期校验 registry 实现完整性 | `src/shared/types/doctor.ts` |
| engine（主进程） | 纯检查执行器：requires 拓扑分层（Kahn，未知依赖/环报错）、per-check 超时、AbortSignal 取消、skip 级联（fail/error/skip 阻塞依赖项）、lane 并发限流（p-queue，live=3）、结果按 catalog 顺序输出 | `src/main/utils/diagnostics/doctor/engine.ts` |
| service（主进程） | 运行编排：scope 槽位（同 scope 单 run，重复调用返回 busy+runId）、runId=randomUUID、进度发布、报告 TTL、fix 流程 | `src/main/utils/diagnostics/doctor/service.ts` |

### 2.2 类型语义（shared）

- `DoctorCheckId` 联合 + `DOCTOR_CHECK_CATALOG` 常量（`as const satisfies` 编译期完整校验）。
- `DoctorCheckOutcome = pass{detail?} | skip{detail} | warn|fail{attribution, detail, actions}`；引擎层追加 `skip{skippedBy}` 与 `error{message}`。
- `attribution: 'user-fixable' | 'app-bug' | 'transient'`；evidence 带 `dataClass: 'public'|'local_only'|'consent_required'`（复制/导出视图按 allowlist 投影）。
- `DoctorFixMeta { id, targeted?, reversible, relaunch }`；fix 请求绑定 `{scope, runId, checkId, fixId, target?}`。
- scope：`'global'` / `` `chat:${providerId}/${modelId}` ``（wave 1 仅 global，chat/agent scope 预留）。
- `DOCTOR_REPORT_TTL_MS = 10min`；tier：quick/live（deep 预留）；tier 超时 quick=1s live=15s（检查可覆盖 timeoutMs）。
- i18n key 约定：`doctor.checks.<id>.title` / `doctor.checks.<id>.detail.<variant>`。

### 2.3 fix 三重防护（service 层）

1. runId 绑定 + 报告未过期（TTL），否则 `stale/run_superseded`、`stale/report_expired`；
2. **修复前重新探测**该 check：结果不再提供该 fix → `stale/finding_changed`；
3. **修复后重新探测**并回写报告快照；修复与诊断互斥（scope 槽位占用）。
4. fix 结果：`fixed | requires_relaunch | failed{message} | stale{reason}`。

### 2.4 通信与状态（yuan 适配）

- 走 nodeServer（POST）：`doctor/run`、`doctor/state`、`doctor/fix`（枚举 + LogicStrategyPattern 注册）。
- 进度：cherry 用共享缓存推送；yuan 改为**渲染层轮询** `doctor/state`（run 期间 800ms 间隔），state 形状沿用 `idle/running{results,activeCheckIds}/completed{report}/canceled/failed`。
- 现有 `/ai/code-cli/diagnose`（runCodeCliDoctor）迁移期保留，新页面切新通道。

## 三、检查项映射矩阵（按 yuan 子系统定义）

| check id | 语义 | yuan 承接物 | wave |
|---|---|---|---|
| runtime-managed-tools | 托管工具安装健康（inventory/in-flight/broken/version-mismatch） | 现有 `checkManagedTools` 迁入 | 1 |
| runtime-claude-login | Claude 登录态 | 现有 `checkClaudeCodeLogin` 迁入 | 1 |
| opencode-boot-health | opencode.json plugin 段（2.x 旧插件拖死引导）+ mcp npx 冷启动提示 | 读 `~/.config/opencode/opencode.json`（复用 configWriter 的目标路径解析） | 1 |
| opencode-boot-health/fix `cleanup-legacy-plugins` | 备份后移除 plugin 段（reversible，备份落盘） | 同上 | 1 |
| mcp-servers-connected | 平台 MCP 连接健康（fix: restart） | `aiRuntime/mcp/McpService` | 2 |
| install-update-available | 应用更新可用性 | 宿主 AppUpdater（updateRpc） | 2 |
| storage-disk-space | 磁盘剩余空间 | node `fs.statfs`/`checkDiskSpace` | 2 |
| network-online | 网络连通 | 轻量探测 | 3 |
| logs-recent-findings | 近 7 天日志规则扫描（attribution 归因） | yuan 日志文件盘点后定 | 3 |
| 其余（cherry 账号/macOS 权限/endpoint registry 等） | 无 yuan 对应物 | **不移植**，catalog 不收录 | — |

## 四、波次计划

- **Wave 1（本次）**：shared catalog/types + engine + execution + service + registry + 3 检查（2 迁移 + 1 新增含 fix）+ nodeServer 三通道 + jest TDD。渲染层接入口（CodeCliDiagnoseDialog 改造 + 一键清理按钮 + i18n）。
- **Wave 2**：mcp-servers-connected / install-update-available / storage-disk-space。
- **Wave 3**：network-online / logs-recent-findings（含日志规则扫描器）。
- **Wave 4**：chat/agent scope 上下文诊断（模型维度连通性），视需要。

## 五、验收门

- 后端 jest TDD（engine 层用合成检查测试拓扑/超时/取消/skip；service 层测 TTL/busy/stale/fix 探测；check 层测判定矩阵与 fix 幂等）。
- `pnpm run typecheck`（改动文件）+ eslint（改动文件）+ `pnpm run rules:check`。
- 单文件 ≤250 行、中文注释、无 any。
