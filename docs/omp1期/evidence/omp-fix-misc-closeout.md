# 六期审计缺口补齐证据（CL2/CL4/CL6、DG1/DG2/DG4、ST1、MD5、PL9）

- 分支：`port/omp-fix-misc`（已并入 `port/omp-phase6-7`）
- 基线：`0feffc90e`
- 日期：2026-11-18
- 口径：只登记本轮实跑结果；缺少运行时环境的检查器明确标注 skipped/partial。

## 1. CL2 同文件粘性 steer

| 项 | 落点 | 结果 |
| --- | --- | --- |
| 真实消息通道 | `cleanseSubagentBridge.ts` `sendCleanseFollowUp` → `sendSubAgentTaskInput` | 迟到诊断入队原代理，不释放后重派 |
| taskId 回传 | `dispatchCleanseSubagent(request, hooks.onTaskCreated)` | 任务创建即登记，代理释放后清理 |
| 执行器寻址 | `executorAdapter.ts` `worker → taskId` 表 + `followUp` | 仅真实通道可用时暴露；否则保持挂账重派 |
| 服务注入 | `cleanseService.ts` 组装 `followUp` 传入 `runRepairLoop` | 默认真实执行器已接线 |

测试：`executorAdapter.test.ts` 新增“同文件迟到诊断经真实消息通道投递给原代理”。

## 2. CL4 修复范围硬校验

| 项 | 落点 | 结果 |
| --- | --- | --- |
| 文件快照 | `repairDiffGuard.ts` `createFileDiffGuard` | 修复前快照批次文件 |
| 只允许诊断行 | `evaluateRepairDiffScope` | 诊断行外变化 / 行数变化 / 文件缺失均判越界 |
| 失败即停 | `loopCore.ts` 检测 `diff-scope-violation:` | 当轮记录 `scopeViolations` 并停止后续轮次 |
| 不自动提交 | `dispatchCore.ts` 任务书 + 执行器无提交动作 | 保持既有约束 |

测试：`repairDiffGuard.test.ts`（诊断行内变更通过、越界行、行数变化、文件缺失、执行器失败前缀）。

## 3. CL6 真实检查器矩阵

执行环境：Windows；`tsc`、`ruff`、`javac` 可用；`cargo`、`go`、`gradle`、`mvn` 不可用。

| 语言 | 真实路径 | 结果 | 证据 |
| --- | --- | --- | --- |
| TypeScript | `tsc --noEmit --pretty false` | 实跑通过（解析出类型错误 ≥1） | `checkersRealMatrix.test.ts` |
| Python | `ruff check --output-format=json .` | 实跑通过（解析出未使用导入 ≥1） | `checkersRealMatrix.test.ts` |
| Java | `javac -Xlint:all -d .cleanse-out <sources>` | 实跑通过（解析出类型错误 ≥1） | `checkersRealMatrix.test.ts` |
| Go | `go vet -json ./...` | 用例已补，本机缺 `go` 显式 `it.skip`（便携二进制可用则真跑） | `checkersRealMatrix.test.ts` |
| Rust | `cargo clippy --message-format=json` | 用例已补，本机缺 `cargo`/clippy 显式 `it.skip`（便携二进制可用则真跑） | `checkersRealMatrix.test.ts` |

> CL6 验收表为 **partial**：TS/Python/Java 实跑通过；Go/Rust 用例存在且可复现，但本机无工具链，按显式 `it.skip` 标记为未执行，不以缺工具 `return` 冒充通过。

扩展：

- `checkersCore.ts` 增加项目内便携二进制探测（`.cleanse/bin`、`tools/cleanse-bin`、`node_modules/.bin`），离线放置即可真实执行。
- `checkersCatalog.ts` 新增 `javac` 检查器，`sourceArgsExtensions` 逐文件追加源码参数；`executorAdapter` 验证别名允许 `javac` 承担 Java 验证。

测试：`checkersPortable.test.ts`（便携二进制优先、javac 源码参数）。

## 4. DG1 模型可用性

- 新增检查 `runtime-models-available`：读取 IDE 模型解析结果（配置 + 凭据），区分 `no-model-configured` / `credentials-missing` / `unresolvable`，不做网络探测、不阻塞启动。
- 落点：`checks/runtimeModelsCore.ts`、`checks/runtimeModels.ts`、共享目录与注册表、中英文案。

测试：`runtimeModelsSkills.test.ts`。

## 5. DG2 / DG4 安全修复白名单

| 修复 | 白名单类型 | 落点 | 回滚/复探（`reversible=false`） |
| --- | --- | --- | --- |
| 托管二进制重装 | `binary-install` | `runtime-managed-tools:reinstall` → `BinaryManager.installTool` | 失败保留旧安装槽，不可回滚；服务层修复后复探 |
| 系统技能导入 | `skill-install` | `runtime-skills-health:import-system-skill` → `SkillService.importSystem` | 导入失败不写入，无可回滚动作；服务层修复后复探 |

- loading 沿用诊断对话框 `fixingId`（既有实现）。
- 新增检查 `runtime-skills-health` 只提示“可导入”，避免把正常未导入技能误判为故障。

测试：`fixWhitelist.test.ts`（新白名单类型）、`runtimeModelsSkills.test.ts`（技能候选判定）。

## 6. ST1 step 用量生产者

- 新增 `subagentUsagePurposeCore.ts`：用途解析与去重键构造。
- TaskCreate 步骤图派生任务标记 `usagePurpose='step'`；子代理轮遥测/归因/成本闸统一使用解析后的用途与键。
- `title` 生产者：`titleUsageCore.recordTitleUsageOnce`（purpose=title）。
- `background` 生产者：keepAlive 子代理事件携带 `background: true`。

测试：`subagentUsagePurposeCore.test.ts`、`subagentUsageDedupeWiring.test.ts`。

## 7. MD5 IDE generate_image 落盘

- MCP 内置 `generate_image` 生成后调用 `persistGeneratedImage`，成功时返回本地路径，失败保留远程 URL。
- HEIC 成功路径：`generatedImageStoreService` 以最小 HEIC 文件头真实落盘为 `.heic`。

测试：`builtinTools/__tests__/index.test.ts`（本地路径返回）、`generatedImageStoreService.test.ts`（HEIC 落盘）。

## 8. PL9 真实市场包生命周期

- `pluginEcosystemPackagedLifecycle.test.ts` 先生成真实 zip 打包产物：插件目录 + `plugin.sig`（Ed25519 真实签名）+ 带 `sha256` 摘要的市场清单，再解压到独立市场目录。
- 随后走真实安装 → 运行时贡献 → `listMarketplaceUpdates` → `runMarketplaceUpdates({mode:'auto'})` 自动升级 → 禁用/启用 → 卸载；签名校验命中可信密钥并写入 `signatureStatus=verified`。
- 自动升级使用默认可信密钥来源；测试注入内存可信密钥表，Ed25519 校验仍走真实实现。
- 与既有 fixture 用例并存；本轮用例不再手写目录充当打包产物。

## 9. 验证命令与结果

```text
pnpm exec jest src/main/utils/aiRuntime/ide/cleanse/__tests__/executorAdapter.test.ts \
  src/main/utils/aiRuntime/ide/cleanse/__tests__/repairDiffGuard.test.ts \
  src/main/utils/aiRuntime/ide/cleanse/__tests__/checkersPortable.test.ts \
  src/main/utils/aiRuntime/ide/cleanse/__tests__/checkersRealMatrix.test.ts --runInBand
# 通过

pnpm exec jest src/main/utils/diagnostics/doctor --runInBand
# 11 suites / 62 tests 通过

pnpm exec jest src/main/utils/aiRuntime/ide/chat/__tests__/generatedImageStoreService.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/subagentUsagePurposeCore.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/subagentUsageDedupeWiring.test.ts \
  "src/main/utils/aiRuntime/mcp/builtins/builtinTools/__tests__/index.test.ts" --runInBand
# 通过

pnpm exec jest "src/main/utils/aiRuntime/ide/plugins/__tests__/pluginEcosystemPackagedLifecycle.test.ts" --runInBand
# 通过

pnpm exec eslint <本轮改动文件>   # 通过
pnpm run typecheck                # 通过
```

## 10. 未实测 / 阻塞

1. Go/Rust 真实检查器：本机无 `go` / `cargo`，用例以显式 `it.skip` 标记未执行（便携二进制可用时真跑），CL6 验收表为 partial。
2. DG2 二进制重装与技能导入未在真实网络/真实系统技能目录下触发：只验证白名单、判定与修复接线；需要联网环境时再补一次实机修复演练。
3. 未启动 Electron 实机核对诊断对话框与插件面板视觉；本批仅改文案键与服务逻辑，无新增视觉结构。
