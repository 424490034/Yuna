# 六期 WS-T T7/T8/T9 验收证据

## 1. T7 文件索引并行有序

实现落点：`workspaceWalkCore.ts`、`fsScanCacheCore.ts`。

| 验收项 | 实现 | 证据 |
|---|---|---|
| 大目录首结果更早 | 每个目录的列表结果按波次队列序稳定消费，`onEntries` 在整轮结束前投递首条目录批次 | `workspaceWalkCore.test.ts`「首结果在整轮遍历结束前到达」与 `ompToolsRetrievalE2E.test.ts` S1 延迟用例 |
| 顺序稳定 | 同波目录并发读取、按队列序合成；`order=path` 每层按名排序 | `workspaceWalkCore.test.ts` 随机延迟不影响输出顺序、`order=path` 等价用例 |
| 忽略规则一致 | gitignore 级联在目录与文件两处短路，流式回调与最终结果同源 | `workspaceWalkCore.test.ts`「流式回调遵守 gitignore 规则」 |
| 无重复路径 | 目录/文件均以相对路径去重，预读复用同一任务不重复读取 | `workspaceWalkCore.test.ts`「预读去重：每个目录只读取一次」；并发有界用例仍保证 ≤4 |
| 网络挂载不下降 | 移动平均延迟超过 100µs 才预读，快速本地遍历保持串行消费；并发上限不变 | 延迟 IO 用例同时断言首结果提前、并发 ≤4、完整输出 |

缓存侧：`FsScanCache` 增加失效代数与同键在途扫描合并；失效后拒绝陈旧写回。
证据：`fsScanCacheCore.test.ts` 的并发合并、失效拒绝、空结果再校验用例。

## 2. T8 LSP 文件监听客户端化

实现落点：`ide/lsp` watcher/模式编译/绑定，`workspaceWalkCacheCore.ts` 批量失效。

| 验收项 | 实现 | 证据 |
|---|---|---|
| 外部改动触发诊断 | 客户端转发 `workspace/didChangeWatchedFiles`，假语言服务器收到后重新发布诊断 | `lspWatchedFilesDiagnosticsFlow.test.ts` 端到端用例 |
| node_modules/.git 不监听 | 事件入口先过滤忽略路径；句柄超限降级为逐目录监听时跳过依赖与版本库目录 | `lspWatchedFilesForwarder.test.ts` 内建排除、降级跳过用例 |
| watcher 去重 | 监听按 `递归/单层 + 基准目录` 建键，外层递归覆盖的内层不再打开 | `lspWatchedFilesForwarder.test.ts` 多注册共享基准目录用例 |
| 超限降级不丢全部监听 | `ENOSPC/EMFILE/ENFILE` 触发逐目录监听；单目录失败只跳过该目录 | `lspWatchedFilesForwarder.test.ts` 句柄超限降级用例 |
| 缺失基准目录 | 等待最近已存在祖先，目录出现后重建为递归监听 | `lspWatchedFilesForwarder.test.ts` 缺失目录用例 |
| 缓存联动 | 聚合后的文件路径批量失效文件索引与目录扫描缓存 | `workspaceWalkCacheCore` 批量失效、`FsScanCache.invalidateMany`；绑定层 `onChanges` |
| 基准目录位于忽略目录内 | 忽略规则只看相对基准目录的部分，基准自身正常监听 | `lspWatchedFiles.test.ts` 基准目录位于忽略目录内用例 |

## 3. T9 工具/检索端到端验收

实现落点：`find/__tests__/ompToolsRetrievalE2E.test.ts`。

| 场景 | 验收内容 | 结果 |
|---|---|---|
| S1 长任务缓存 | 流式遍历首结果早于整轮结束、路径无重复、六轮大工具结果截断后 token 低于原值 50% | 通过 |
| S4 压缩 | 分页/截断投影写回既有文件被拒绝，完整内容可写；read selector 写路径被拒绝 | 通过 |
| S1/S4 find 截止 | 验证阶段截止返回 `partial`、`timeout.passages > 0`、文本含 partial 提示 | 通过 |

## 4. 测试与门禁

| 命令 | 结果 |
|---|---|
| `npx jest workspaceWalkCore.test.ts fsScanCacheCore.test.ts --runInBand --forceExit` | 2 套 / 31 用例通过 |
| `npx jest lspWatchedFiles*.test.ts fsScanCacheCore.test.ts workspaceWalkCacheCore.test.ts workspaceFileIndexService.test.ts --runInBand --forceExit` | 6 套 / 63 用例通过 |
| `npx jest src/main/utils/aiRuntime/ide/lsp --runInBand --forceExit` | 32 套 / 277 用例通过（1 套 E2E 按环境开关跳过） |
| `npx jest ompToolsRetrievalE2E.test.ts --runInBand --forceExit` | 1 套 / 5 用例通过 |
| `npx eslint <变更 ts/tsx>` | 通过 |
| `pnpm run typecheck` | 通过 |
| `pnpm run rules:check` | 通过（注释溯源检查 10687 文件无违规） |

## 5. 残余风险

- 真实 NFS/SMB 挂载未在本次机器验证；延迟阈值与并发路径由注入延迟覆盖，网络文件系统需实机复测。
- Windows 递归 `fs.watch` 与 Linux inotify 行为差异由平台承担；句柄超限降级路径用注入错误验证，未在真实 inotify 上限环境压测。
- 端到端诊断使用假语言服务器验证协议帧与注册链路，未启动真实 TypeScript/Python 语言服务。
- 预读只覆盖目录列表，未对 `detail=full` 的 stat 阶段做跨波次预取。
