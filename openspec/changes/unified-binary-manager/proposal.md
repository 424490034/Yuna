## Why

本项目编码 CLI 工具生命周期目前由 codeCli 模块用 mise 直接管理（`packageManager.ts`），缺少 cherry-studio BinaryManager 的四项关键能力：**版本感知（semver 比对）**、**自定义工具**、**fail-closed 卸载**、**运行时依赖扫描**。补齐后可让工具管理更健壮——安装/升级目标版本精确验证、卸载在状态异常或存在依赖时明确拒绝、用户可自定义 CLI 工具——同时保持现有 9 个预设工具行为不变。

## What Changes

- 新增统一 BinaryManager（工具生命周期核心），落位 `src/main/utils/binary/`，首期接管编码 CLI（9 固定 preset + 自定义工具），与现有 bundled 解包器（rg/mise）共存不冲突
- 新增应用事实计算（`applied/absent/broken/conflict/unknown`）与 semver 版本感知：安装/升级目标版本时按 semver 精确比对并验证，不再只认 active 版本
- 新增自定义工具：定义 `{ name, tool, requestedVersion? }` 持久化，与固定 preset 统一走同一套安装/升级/卸载/查询链路；启动为 provider-less 通用启动
- 新增 fail-closed 卸载：以实时应用事实决策，`unknown`/`conflict` 拒绝卸载，卸载后复验 absent
- 新增运行时依赖扫描：`RUNTIME_DEPS`（npm→node）+ `mise ls --installed --json`，存在依赖者时阻断卸载并返回依赖清单
- 新增 BinaryPreferenceStore（独立 SQLite ListModel + query/edit/reset 路由），存储 `binary.customTools` / `binary.toolStates`
- **BREAKING**：CodeCliStore 持久层迁移至 BinaryPreferenceStore（首读幂等自动迁移，存量数据无感知）
- codeCli 后端 install/remove/upgrade/checkVersion/getLatestVersion 改薄委托 BinaryManager；provider/gateway/config 渲染/launch/DSH 等专属逻辑保留不迁入
- 渲染层 CodeCli 面板：版本状态卡展示应用事实（broken/conflict），新增自定义工具管理 UI（添加/编辑/删除）

## Capabilities

### New Capabilities

- `binary-tool-management`: 统一二进制工具生命周期管理能力——安装/升级/卸载/版本事实/最新版本/自定义工具/运行时依赖扫描，首期服务编码 CLI，后续可扩展其他工具

### Modified Capabilities

- 无（现有 `binary-management` 仅覆盖 bundled 二进制解包，本次不改变其需求）

## Impact

- **代码**：
  - 新增 `src/main/utils/binary/`：`BinaryManager.ts`（生命周期核心）、`binaryFacts.ts`、`binarySemver.ts`、`binaryDeps.ts`
  - 重命名 `src/main/utils/binary/BinaryManager.ts`（现解包器）→ `binaryUnpacker.ts`，`BinaryManager.ts` 名让给统一生命周期管理器（更新 main.ts / binary/index.ts / 测试引用，行为零变化）
  - 新增 `src/main/utils/nodeServer/store/ai/binaryPreference.ts` + `router/ai/binaryPreference.ts`
  - 修改 `src/main/utils/aiRuntime/codeCli/`：`packageManager.ts`（收敛/删除）、`handlers.ts`（委托）、`runtime.ts`（安装编排改用事实）
  - 修改渲染层 `TraceSettings/components/CodeCli/`：VersionStatusCard、useCliVersionStatuses、useCliToolInstall、useCliActions + 新增自定义工具管理
  - 复用既有 `src/shared/types/binary.ts` 契约（`CustomToolDefinition` / `BinaryApplication` / `BinaryToolSnapshot` / `BinaryRemoveResult`）与 `src/shared/data/presets/binaryTools.ts`（`validateBinaryToolDefinition` / `isRuntimeDependency` / `BINARY_INSTALL_PREFERENCE_KEY`），**codeCli.ts 不新增类型**
- **API**：新增 `/binary/preference/{query,edit,reset}`、`/binary/custom-tool/{add,remove}` 等 nodeServer 路由（默认 POST）
- **存储**：CodeCliStore → BinaryPreferenceStore 迁移（幂等）
- **依赖**：新增 `@lobehub/icons`（渲染层工具品牌图标）；复用现有 mise
- **测试**：jest 单测覆盖新模块（后端 TDD 强制）
