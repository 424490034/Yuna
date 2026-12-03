# 第十一期 W1 · 02-tools 交付证据

> 工作区：`D:\code\me\yuan-platform-wt11\02-tools`
> 分支：`p14/02-tools`；基线：`c4b832697`（已含 W0 19.4.0）
> 提交 sha：本文件所在提交（`c4b832697` 之后的首个 02-tools 提交）
> 约束：未运行 pnpm/npm/node/npx/bun/jest/tsc/eslint/build/start；未改 lock、catalog、W0 产物。

---

## 1. 覆盖任务

| 任务 | 状态 | 说明 |
|---|---|---|
| 1. W0 配合：catalog 全量名录比对 | 完成（只读） | 仅比对 `ide-tool-catalog.json`，未重新生成 |
| 2. async job id：保持 `bg_` 兼容，可选加宽解析 | 完成 | 当前 id 原样透传；新增 `bg_`/slug 兼容判定为未来预留 |
| 3. edit `notice`/`checkoutNotice` 渲染 | 完成 | 结果 details 存在时渲染为提示行，不当作失败 |
| 4. bash `access`/`changes` 渲染 | 完成 | 字段存在才渲染影响等级与文件卡；19.4.1-only 不补造 |
| 5. P2 设置面：`tools.maxTimeout`/`images.noAutoResize`/`toolInterceptor` | 完成（仅类型/纯读取） | 未改 `defaultSettingsCatalogCore.ts`，注册项见 §5 |

---

## 2. 改动文件

| 文件 | 类型 | 说明 |
|---|---|---|
| `src/shared/ide/toolRenderDetails.ts` | 新增 | 渲染细节跨进程契约：类型、details 归一化、结果文本尾注编解码/去除 |
| `src/main/utils/ai/tools/ide/proxy/ideToolResultDetails.ts` | 修改 | 模型尾注后追加可渲染细节尾注（无字段不产生） |
| `src/main/utils/aiRuntime/ide/chat/ideNativeTools.ts` | 修改 | 原生工具路径把 edit/write/ast_edit/bash 的 details 编码为结果尾注 |
| `src/main/utils/aiRuntime/ide/chat/workerAsyncJobRegistry.ts` | 修改 | 新增 `isCompatibleWorkerJobId`（`bg_<n>` 与两词 slug），不改写当前 id |
| `src/main/utils/aiRuntime/ide/chat/ideProcUrlCore.ts` | 修改 | 注释明确任务 id 不透明（`bg_`/slug 原样透传） |
| `src/main/utils/aiRuntime/ide/settings/toolRuntimeSettingsCore.ts` | 新增 | 三类设置的类型/归一化/纯读取 |
| `src/renderer/packages/ide/src/features/yuna/utils/agentChatSegments.ts` | 修改 | 解码尾注并渲染：edit 提示行、bash 影响等级与 changes 文件卡；所有路径去除尾注 |

未改动：`ideChatService.ts`、`defaultSettingsCatalogCore.ts`、`mcp/types.ts`、`discoveredModelMetadataCore.ts`、`usageJournalCore.ts`、`ide-tool-catalog.json`、`build/ide-tool-poc/package.json`、`bun.lock`。

---

## 3. Catalog 比对结论（W0 配合，只读）

`src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json` 全量工具名录（14）：

```text
read, write, edit, grep, glob, bash, ast_grep, ast_edit,
think, checkpoint, rewind, debug, lsp, eval
```

与 `build/ide-tool-poc/dump-tools.ts` 的 16 项清单减去 W0 预期失败（`hub`、`github`，`dump failed=2`）后**完全一致**，无缺项/多项。`bash` 参数核对：

- 无 `cwd`；
- 含 `notify`；
- `timeout.description` 为 `timeout in seconds; 0 disables the command deadline; nonzero values are clamped to 1-3600`；
- 无工具级 `maxTimeout` 字面量（`maxTimeout` 仅存在于 eval 描述语义）。

结论：W0 生成的 catalog 与本轮工具名录一致，**本轮未重新生成 catalog**。

---

## 4. 渲染实现要点

1. **尾注契约**：主进程把 details 中 `notice`/`checkoutNotice`/`access`/`changes` 归一化后编码为结果文本尾注 `<!--yuna-tool-details:<base64>-->`；渲染层解码后从展示文本中去除，避免模型/卡片看到标记。
2. **edit**：`checkoutNotice` 与 `notice` 渲染为 `info` 提示行（不置 error、不改变成功态）。
3. **bash**：`access`（read/write/execute）渲染为「影响范围」提示行；`changes` 复用 `file_edit` 卡（edit 形态带真实 diff，write 形态带新内容）。
4. **缺失不补造**：任意字段缺失时不生成尾注、不生成段；19.4.0 worker 不产出这些字段时行为与现状一致。
5. **去重**：结构化路径先用原始 `part.result` 解码并剥离尾注，再构建 legacy 预览，避免尾注被 3000 字符截断后丢失或重复渲染。

---

## 5. 设置注册项（移交 04 登记，本轨未改目录）

| 设置键 | 类型 | 默认 | 语义 | 下游消费/对应 |
|---|---|---|---|---|
| `tools.maxTimeout` | number（秒） | `0` | 任意工具超时的全局上限，0 表示不设上限 | 与既有 `agent.maxCommandTimeoutSec` 语义对应；`execChannelCore.resolveCommandTimeoutSec` 已支持全局上限参数 |
| `images.noAutoResize` | boolean | `false` | 图片自动缩放的**反义** opt-out，仅显式 `true` 关闭自动缩放 | 旧 `images.autoResize` 迁移时需取反/丢弃，禁止反向兼容误读 |
| `toolInterceptor.rules` | array | `[]` | 工具调用拦截/改道规则 | 规则字段：`tools`、`suggestedTool`、`whenPolicy`、`pattern`、`flags`、`question`、`threshold`、`message`；本轨只提供类型与纯读取 |

纯读取入口：`readToolRuntimeSettings(root)`，返回 `{ maxTimeoutSec, imagesNoAutoResize, toolInterceptorRules }`。

---

## 6. 测试清单（已写，未运行）

| 测试文件 | 用例覆盖 |
|---|---|
| `src/shared/ide/__tests__/toolRenderDetails.test.ts` | 尾注编解码/中文往返、去除尾注、损坏尾注、空字段不产尾注；edit notice/perFileResults checkoutNotice；bash access + changes（edit diff/write content）；无可渲染字段返回 null |
| `src/main/utils/ai/tools/ide/proxy/__tests__/ideToolResultDetailsRenderMarker.test.ts` | `appendIdeToolDetailsSuffix` 对 edit checkoutNotice、bash access/changes 的透传；无相关字段原样返回 |
| `src/main/utils/aiRuntime/ide/settings/__tests__/toolRuntimeSettingsCore.test.ts` | maxTimeout 归一化/封顶、noAutoResize 仅显式 true、拦截规则保留/丢弃、根记录读取与默认回落 |
| `src/main/utils/aiRuntime/ide/chat/__tests__/workerAsyncJobIdCompat.test.ts` | `bg_`/slug 判定；登记与启动恢复原样保留两种 id |
| `src/main/utils/aiRuntime/ide/chat/__tests__/ideProcUrlCoreJobIdCompat.test.ts` | `proc://` 列表/单任务/终止兼容 `bg_` 与 `cargo-build` |
| `src/renderer/packages/ide/src/features/yuna/utils/agentChatSegmentsToolDetails.test.ts` | edit checkoutNotice/notice 渲染为 info 行；bash access+changes 渲染影响行与文件卡；字段缺失不补造；结构化消息路径（bash tool_call、edit file_edit）附加段且全程无尾注泄漏 |

---

## 7. 未完成 / 风险

1. **19.4.0 不产出这些字段**：`checkoutNotice`/`notice`/`access`/`changes` 为 19.4.1 能力；本轮实现为前向兼容，当前 worker 不触发，行为与现状等价。
2. **edit 预览 `notice` 的流式路径**：ssh:// 延迟预览的 `notice` 属预览更新帧（worker `update`）语义；本轮只消费最终 details 的 `notice`/`checkoutNotice`，流式预览提示未接线（需后续按更新帧补）。
3. **尾注进入模型上下文**：可渲染细节以 HTML 注释尾注附加在结果文本，历史回放时模型可见；19.4.0 无字段故不产生。若后续需完全隐藏，需在历史序列化层剥离。
4. **大 results 尾注截断**：`changes` 内 diff/content 受上游单文件 64 KiB 约束；超长结果经 spill/截断时尾注可能丢失，属既有结果预算行为。
5. **async job id**：本轮未做 slug 迁移；`isCompatibleWorkerJobId` 为未来预留判定，未改写任何当前 id，未新增 `bg_` 字符串假设。
6. **门禁**：按指令未运行任何代码检查/构建/安装；由主控统一执行 typecheck/lint/rules/Jest。
