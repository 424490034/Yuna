## 1. 注释清理

- [ ] 1.1 清理 `gateway/errors.ts` 中的 `Cherry REST envelope` 注释
- [ ] 1.2 清理 `gateway/adapters/interfaces.ts` 中的 `Cherry MessageStats` 注释

## 2. cherryBuiltinApproval 重命名

- [ ] 2.1 重命名 `cherryBuiltinApproval.ts` 为 `builtinApproval.ts`，更新全部导出（`CHERRY_BUILTIN_*` → `BUILTIN_*`、`toCherryBuiltinRuntimeName` → `toBuiltinRuntimeName`、`cherry-tools` → `builtin-tools`）
- [ ] 2.2 更新 `cherryBuiltinApproval.test.ts` 中的 import 路径、describe/it 文案和常量名
- [ ] 2.3 更新 `toolRegistry.ts` 中的 `mcp__cherry-tools__*` 工具名为 `mcp__builtin-tools__*`
- [ ] 2.4 更新 `settingsBuilder.ts` 中的 `mcp__cherry-tools__*` 白名单

## 3. cherryBuiltinTools 目录重命名

- [ ] 3.1 重命名 `cherryBuiltinTools/` 目录为 `builtinTools/`，更新全部导出（`CHERRY_BUILTIN_TOOL_NAMES` → `BUILTIN_TOOL_NAMES`、`createCherryBuiltinToolsServer` → `createBuiltinToolsServer`、`buildCherryBuiltinToolsGuidance` → `buildBuiltinToolsGuidance`、`cherry-tools` → `builtin-tools`）
- [ ] 3.2 更新 `cherryBuiltinTools/__tests__/index.test.ts` 中的 import 路径、describe/it 文案和常量名
- [ ] 3.3 更新所有引用 `cherryBuiltinTools` 的外部文件 import

## 4. cherryAutonomyTools 目录重命名

- [ ] 4.1 重命名 `cherryAutonomyTools/` 目录为 `autonomyTools/`，更新全部导出（`CHERRY_AUTONOMY_TOOL_NAMES` → `AUTONOMY_TOOL_NAMES`、`CherryAutonomyContext` → `AutonomyContext`、`createCherryAutonomyToolsServer` → `createAutonomyToolsServer`、`buildCherryAutonomyToolsGuidance` → `buildAutonomyToolsGuidance`、`cherry-autonomy-tools` → `autonomy-tools`）
- [ ] 4.2 更新 `cherryAutonomyTools/__tests__/index.test.ts` 中的 import 路径、describe/it 文案、常量名和类型名
- [ ] 4.3 更新所有引用 `cherryAutonomyTools` 的外部文件 import
- [ ] 4.4 更新 `cherryAutonomyTools/index.ts` 中所有日志上下文字符串 `[CherryAutonomyTools:...]` → `[AutonomyTools:...]`

## 5. cherry-assistant 模板名清理

- [ ] 5.1 更新 `BuiltinAgentProvisioner.ts` 中 `cherry-assistant` → `builtin-assistant`
- [ ] 5.2 更新 `BuiltinAgentProvisioner.test.ts` 中的测试路径引用

## 6. CherryIn Provider 重命名

- [ ] 6.1 更新 `initialization.ts` 中全部 CherryIn 相关命名（`CherryInExtension` → `YuanInExtension`、`cherryin` → `yuanin`、`CherryIn Chat` → `YuanIn Chat`、`createCherryIn` → `createYuanIn`）

## 7. codeCli 配置前缀清理

- [ ] 7.1 更新 `codeCli.ts` 中 `cherry-${providerName}` → `cli-${providerName}`

## 8. 验证

- [ ] 8.1 运行 `pnpm run typecheck` 确认无编译错误
- [ ] 8.2 运行 `pnpm run lint` 确认无 lint 错误
- [ ] 8.3 运行 `pnpm test` 确认测试通过
- [ ] 8.4 全局 grep 搜索 `cherry`（排除 git cherry-pick）确认无残留