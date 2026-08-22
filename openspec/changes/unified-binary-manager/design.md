---
pulse_change: unified-binary-manager
role: technical-design
canonical_spec: openspec
---

## Context

本项目编码 CLI 工具生命周期目前由 `src/main/utils/aiRuntime/codeCli/packageManager.ts` 直接调用 mise 管理（`mise use -g npm:<pkg>@<ver>`），per-tool 状态（providers/current/version/installStatus）持久化在 `CodeCliStore`（SQLite 单行 JSON），渲染层在 TraceSettings/CodeCli 面板。对照 cherry-studio 的 `BinaryManager.ts`，本项目缺少：版本感知（semver 比对）、自定义工具、fail-closed 卸载、运行时依赖扫描 四项能力。

约束与现状事实：

- 现有 `src/main/utils/binary/` 只做 bundled 二进制解包（`initBinaryManager` 解 rg/mise）与 env 路径工具，与工具生命周期管理正交
- 本项目「通用 Preference」实际是 `AIControlModel`（SQLite），已标注 **`@deprecated`**，且 `init()` 在无 apiKey 时写默认值，不适合承载新状态
- 项目偏好存储惯例为各子系统独立 Settings Store（如 OpenClawSettings 的 query/edit/reset）
- 后端 main 逻辑层强制 TDD（jest），nodeServer 接口默认 POST

## Goals / Non-Goals

**Goals:**

- 提供统一 BinaryManager，首期接管编码 CLI（9 固定 preset + 自定义工具）的安装/升级/卸载/已装版本/最新版本
- 版本感知：安装/升级按 requested 版本 semver 精确比对与验证，应用事实（applied/absent/broken/conflict/unknown）作为唯一决策依据
- 自定义工具：`{ name, tool, requestedVersion? }` 持久化并纳入统一生命周期
- fail-closed 卸载：unknown/conflict 拒绝，卸载后复验 absent
- 运行时依赖扫描：RUNTIME_DEPS + `mise ls --installed --json` 阻断有依赖的卸载
- 存储迁移：CodeCliStore → BinaryPreferenceStore（幂等），渲染层展示应用事实与自定义工具 UI

**Non-Goals:**

- 不做多版本并存/切换（保持单 active 版本模型）
- 不迁移 openclaw/mcp 等其他二进制消费方到统一 BinaryManager（后续阶段）
- 不改变现有 bundled 解包器（`initBinaryManager`）行为
- 自定义工具不接入 provider/gateway/config 渲染链路（provider-less 通用启动）
- 不触碰废弃的 AIControlModel

## Decisions

### D1：BinaryManager 落位现有 `src/main/utils/binary/`
新建 `src/main/utils/binary/BinaryManager.ts`（工具生命周期核心）与 `binaryFacts.ts` / `binarySemver.ts` / `binaryDeps.ts`。现有 `src/main/utils/binary/BinaryManager.ts` 是 bundled 解包器（导出 `initBinaryManager`），与统一管理器同名冲突，**将解包器重命名为 `binaryUnpacker.ts`**（Task 1.5，更新 main.ts / binary/index.ts / 测试引用，行为零变化），把 `BinaryManager.ts` 名让给统一生命周期管理器。

- **备选**：新建 `aiRuntime/binary/` 独立目录 —— 会让二进制能力分散两处，被否决
- **备选**：改造现有 `BinaryManager.ts` 类 —— 会污染解包器职责，被否决
- **备选**：同目录并存不改名 —— 两个 `BinaryManager.ts` 同名语义混淆，用户已否决（2026-08-20 选择「解包器改名」）

### D2：存储用新建 BinaryPreferenceStore，不用废弃 AIControlModel
仿 OpenClawSettings 模式新建 `src/main/utils/nodeServer/store/ai/binaryPreference.ts`（ListModel + `query`/`edit(patch)`/`reset` + 写队列串行化），命名空间 `binary.customTools` / `binary.toolStates`；路由 `/binary/preference/{query,edit,reset}` 注册进 `NodeIPCServerUrl` 与 `router/index.ts`。

- **备选**：写入废弃 AIControlModel —— init 覆盖风险 + 建在废弃机制上，被否决
- **备选**：沿用 CodeCliStore —— 用户已否决（存 codeCli 专属库无法承载通用工具定义）

### D3：版本模型 = 单 active + 版本感知
每工具一个 active 版本（`mise use -g`），不做多版本并存。版本感知体现在：安装/升级以 requested 为契约，安装后经 `computeApplicationFact` 在 `mise ls --json` 中按 semver（`isSameVersion`）精确匹配 requested（非仅认 active 条目），匹配失败则安装判定失败（事实 `broken`）；`getInstalledVersion(name)` 返回 active/唯一版本供展示。应用事实 `computeApplicationFact` 作为 install/remove 决策唯一依据。

### D4：安装/升级配方
- 安装：`requested = targetVersion ?? definition.requestedVersion ?? 'latest'` → `mise use -g <runtime> <tool>@<requested>` + `mise reshim` → semver 精确验证
- 应用事实判定：`applied` 且无 target → no-op；`applied` 但 target 版本不同 → 定向安装
- 升级：仅显式 `targetVersion` 时执行 `mise prune <tool>` + `mise reshim` + 可运行性复验（对齐 cherry：普通安装不清理旧版本）

### D5：卸载 fail-closed + 依赖扫描
`removeTool` 以实时应用事实决策：`unknown`/`conflict` → 拒绝并返回原因；`absent` → 直接成功；`applied`/`broken` → `mise unuse -g` + `mise uninstall --all <tool>` + `mise reshim`，随后复验 absent。卸载前调用 `binaryDeps.installedRuntimeDependents`：以 `RUNTIME_DEPS`（npm→node）扫描 `mise ls --installed --json`，有依赖者返回 `dependency_blocked` + 依赖清单阻断。

### D6：自定义工具 provider-less + 通用启动
自定义工具 `{ name, tool, requestedVersion? }` 存 `binary.customTools`，与固定 preset 统一走 BinaryManager 生命周期。name 需唯一且不与 preset id 冲突；tool recipe 白名单（`npm:` 前缀或 registry 可执行名）；requestedVersion 需合法 semver。启动为 provider-less：UI 复用现有终端选择 + `getBinaryExecutionEnv`，直接 spawn executable，**不接入** provider/gateway/config 渲染。

### D7：codeCli 后端薄委托边界
`handlers.ts` 的 `install/remove/upgrade/checkVersion/getLatestVersion` 改为薄委托 `BinaryManager`；provider 启用/切换、gateway、config 文件渲染、launch、DSH 等专属逻辑**保留在 codeCli**。`packageManager.ts` 的 mise 执行逻辑迁入 BinaryManager 后收敛删除（迁移前排查导出引用）。`CodeCliStore` 降级为一次性兼容读（迁移完成后写路径全部走 BinaryPreferenceStore）。

## Risks / Trade-offs

- [存量 CodeCliStore 数据丢失] → Phase1 幂等迁移 + 只读兼容回退 + 损坏空配置兜底，不阻塞自愈
- [现有 9 preset 行为回归] → Phase3 回归验收保行为不变；升级 prune 策略（仅显式 target）对齐现状
- [自定义工具语义缺失（无 preset 的 launch args/modelProtocol）] → 明确 provider-less + 通用启动边界，不强行接入 provider/gateway
- [BinaryManager 与解包器同名混淆] → 解包器改名 `binaryUnpacker.ts`（Task 1.5），`BinaryManager.ts` 名让给统一管理器；`binary/index.ts` 新增导出注释
- [并发安装/卸载竞态] → BinaryManager 操作互斥 + BinaryPreferenceStore 写队列
- [mise 隔离范围失控] → 全部扫描/清理限定 `~/.yuan-platform/bin/mise` 命名空间
- [废弃 AIControlModel 误用风险] → 明确 D2，代码不触碰该存储

## Migration Plan

1. **Phase 0**：领域模型与事实计算（纯函数 + TDD）—— 复用既有 `binary.ts` 契约（回退 codeCli.ts 重复类型）、`binarySemver`、`binaryFacts`
2. **Phase 1**：BinaryPreferenceStore + 幂等迁移 + 路由注册（TDD）
3. **Phase 2**：统一 BinaryManager 核心（TDD）—— install/upgrade/remove/query/latest + 依赖扫描 + fail-closed
4. **Phase 3**：codeCli 后端委托迁移（回归）—— handlers 薄委托、runtime 编排改用事实、CodeCliStore 兼容读
5. **Phase 4**：渲染层 UI —— 应用事实展示 + 自定义工具管理 + 通用启动

**回滚策略**：Phase 1 迁移为"写新读旧"双向兼容（CodeCliStore 保留只读）；任一阶段可回退至上一阶段，不改动现有 9 preset 行为。

## Open Questions

- 无遗留阻塞项。自定义工具启动交互细节（终端选择 UI 复用方式）在 Phase 4 实现时细化，不改变本设计决策。
