## Why

项目采用 MIT 协议开源，代码库中存在大量源自 Cherry Studio（AGPL 协议）的注释引用、命名空间和文件命名，构成版权合规风险。此前已清理了注释中的直接引用，但内部命名空间（`cherry-tools`、`cherryBuiltin*`、`cherryAutonomy*`、`cherry-assistant`、`CherryIn*` 等）仍保留在代码中，需要彻底脱敏。

## What Changes

- **BREAKING**: `cherryBuiltinApproval.ts` → 重命名为 `builtinApproval.ts`，全部导出常量/函数重命名
- **BREAKING**: `cherryBuiltinTools/` 目录 → 重命名为 `builtinTools/`，全部导出重命名
- **BREAKING**: `cherryAutonomyTools/` 目录 → 重命名为 `autonomyTools/`，全部导出重命名
- **BREAKING**: MCP server 名称 `cherry-tools` → `builtin-tools`，`cherry-autonomy-tools` → `autonomy-tools`
- **BREAKING**: 工具运行时名 `mcp__cherry-tools__*` → `mcp__builtin-tools__*`
- **BREAKING**: `cherry-assistant` 模板目录名 → `builtin-assistant`
- **BREAKING**: `CherryInExtension` / `cherryin` / `CherryIn Chat` → `YuanInExtension` / `yuanin` / `YuanIn Chat`
- 清理 `gateway/errors.ts` 和 `gateway/adapters/interfaces.ts` 中的 Cherry Studio 注释
- 清理 `codeCli.ts` 中的 `cherry-${providerName}` 配置前缀 → `cli-${providerName}`
- 更新所有测试描述文案和 import 路径
- 更新所有涉及 cherry 引用的日志上下文字符串

## Capabilities

### New Capabilities

<!-- 本次变更为纯重构，不涉及新能力引入 -->

### Modified Capabilities

<!-- 本次变更为纯重构，不涉及规格变更 -->

## Impact

- **aiRuntime/runtimes/claudeCode/**: `cherryBuiltinApproval.ts` + 测试文件 + `toolRegistry.ts` 工具名 + `settingsBuilder.ts` 白名单
- **aiRuntime/mcp/builtins/**: `cherryBuiltinTools/` + `cherryAutonomyTools/` 两个目录及全部文件/测试
- **aiRuntime/agents/builtin/**: `BuiltinAgentProvisioner.ts` 中的 `cherry-assistant` 模板名
- **aiRuntime/gateway/**: `errors.ts` + `adapters/interfaces.ts` 注释
- **aiHelper/aiCore/**: `initialization.ts` 中的 `CherryInExtension` 相关
- **nodeServer/server/ai/**: `codeCli.ts` 中的 `cherry-` 配置前缀
- 所有修改均为纯重命名/重构，不涉及业务逻辑变更
- 约 180+ 处引用需修改，涉及 15+ 个文件