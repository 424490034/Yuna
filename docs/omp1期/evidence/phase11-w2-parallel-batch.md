# Phase 11 · W2 并行批次验收（10 任务）

> 集成分支：`dev/p14-sync`，基线 `5daa27a99`，合并后 HEAD `ee7037ac1`。
> 范围：09/10 交付与 LSP，R7 纯逻辑与数据正确性，R8 进程树与探针。
> 约束：功能分支不推送；OAuth/Devin Provider 仍不在本期。

## 1. 任务与结果

| # | 分支 | 内容 | 提交 | 结论 |
|---:|---|---|---|---|
| 1 | `p14/par-01-lsp` | LSP tsserver 退出识别、跨 checkout 路径归一、诊断严重度排序 | `f158b48d2` | 已合并 |
| 2 | `p14/par-02-delivery` | 引擎版本单一来源、native 交付校验、19.4.0 双变体保留 | `04c5f442f`、`9c3f2c913` | 已合并 |
| 3 | `p14/par-03-cmd` | 命令位置/切片参数、参数策略、子代理递归防护 | `9ea3c3588` | 已合并 |
| 4 | `p14/par-04-goals` | 目标续跑无进展抑制、记账串行化 | `ec7d48933` | 已合并 |
| 5 | `p14/par-05-fork-stats` | Fork 计费基线、AIU、缺价语义、agentType | `329268ac7` | 已合并 |
| 6 | `p14/par-06-relay` | relay 退避抖动、guest 重加入预算与超时 | `5c0120fd6` | 已合并 |
| 7 | `p14/par-07-commit` | 提交信息归一化、提交校验与诊断接线 | `40386699b` | 已合并 |
| 8 | `p14/par-08-jobs` | 后台任务驱逐墓碑、RPC 墓碑查询与归属隔离 | `315237dca` | 已合并 |
| 9 | `p14/par-09-daemon` | daemon 通知批次化、ready.port 启动前预检 | `8380ae538` | 已合并 |
| 10 | `p14/par-10-proc` | 进程树终止原语、eval 有界探针、Python ready 超时 | `112207fd7` | 已合并 |

## 2. 合并期修复

- 19.4.0 的 win32-x64 leaf 主文件仍为 `pi_natives.win32-x64-baseline.node`；native 校验改为版本感知：`<19.4.1` 允许单 addon/baseline/modern，`>=19.4.1` 才强制单 addon。
- `IdeEvictedJob` 补充 `threadId`，RPC 测试夹具同步。
- `FakePythonChild` 补充 `emitError`，覆盖探针 ENOENT 分支。
- 提交正文归一化“首字母大写”与测试预期对齐。
- 集成修复提交：`ee7037ac1`。

## 3. 门禁结果

- `pnpm run typecheck`：通过。
- `pnpm run rules:check`：通过。
- `pnpm run check:wiring`：通过。
- `pnpm run check:fast`：通过（docs/rules/i18n/lint:changed）。
- `git diff --check`：通过。
- 受影响 Jest：35 套件通过，368 用例通过，1 跳过，0 失败。

## 4. 行为要点

- LSP：tsserver 退出进入失败态并触发会话重建；路径键 realpath + win32 大小写归一；诊断按 severity→range→source→code 稳定排序。
- 版本：期望引擎版本从 `build/ide-tool-poc/package.json` 派生；脚本与主进程不再多点硬编码；arm64 缺失/不一致 fail-loud。
- 命令：位置参数仅在命令声明 `positionalArgs` 时启用，保留整串回退；`/a:b`、`allowArgs`、`subcommandOptional` 生效；子代理自递归阻断。
- 目标：续跑轮比较 activity 指纹，空/相同抑制下一轮；记账 FIFO，abort 预算 steer 只发一次。
- 计费：fork 后 own 从 0 起算；AIU/缺价保持 unknown，不写 0；agentType 维度贯通账本、rollup、看板。
- 协作：relay 退避带 ±25% 抖动；guest 5 分钟最多 3 次自动重加入，welcome/快照块 30s 超时。
- 提交：Unicode 折叠、摘要/正文归一、scope/长度/一致性校验；错误阻断、告警提示。
- 后台任务：驱逐写墓碑，256 上限，owner 隔离，立即回收清排队投递。
- daemon：通知按 200ms 批窗、50 行上限、30 批停止；端口占用启动前拒绝。
- eval：探针与 worker 启动共享 deadline，进程树终止；worker 首帧 ready 独立超时。

## 5. 未完成与风险

- 69 UI 排版批次尚未开始；本轮不涉及明暗双主题实机核对。
- LSP tsserver 退出日志依赖实际打包措辞，需实机复核正则。
- 命令 `allowArgs=false` 使部分内置命令带参被拒绝，属行为变化。
- relay 初始 hello 也计入 3 次重加入预算，若产品要求首连不计数需调整。
- Fork 统计侧父前缀去重原语已提供，但上层合并调用仍需接线。
- 未执行真实打包、原生 addon 加载与多窗口实机烟测。
