# CDP 验证记录：agent 上下文 omp 对齐 P1-P2 搬运（feat-agent-context-parity-p1p2 / T8）

- 启动命令：`pnpm run start:debug:ide`（CDP :9223 / Inspector :9230 / nodeServer :13114）
- 地面真值通道：RPC 直发 `chat:send`（mode:'agent'）+ `threads:messages` 回读（沿用上一 change 验证基建）
- 日期：2026-10-03

## 验证结果

### R1 usage 锚定回写 —— PASS

- [x] RPC 探针（scripts/context-parity-probe.mjs）space-bunny-free 渠道干净线程：assistant 消息落库携带 `usage: {inputTokens: 31979, cacheReadTokens: 142, cacheWriteTokens: 0}`（input 32k 与上一 change V3.1 观察值 32,915 吻合）；usage 锚随 onFinish 落库端到端生效

### R2 溢出自愈（部分实测 + 修复一个真 bug）—— PASS（行为证据）

- [x] **12k 手填窗口实测**：发送前压缩按注入窗口生效（input 31,979 → 24,833，历史被强裁），轮次成功返回「pong」语义正确
- [x] **过程中发现并修复设计缺陷**：恢复链回调 onOverflowRecovery 调 runCompactionForThread 时，首道 `isIdeChatRunning` 守卫必命中（失败轮自身仍在 runningTurns）→ 恢复链永远 blocked。修复：`ignoreRunningGuard` 选项（恢复链豁免首道守卫，二次空闲确认保留）——typecheck + 161 单测回归通过，热重建后 16k 窗口轮次复测正常
- [ ] **provider 真实溢出拒绝未复现**：space-bunny-free 服务端窗口 200k，构造 >200k 请求不现实；溢出错误归类→压缩→重跑链路由 catch 结构 + ignoreRunningGuard 回调接线保证，压缩+落库单点为 /compact 既有实测路径。判定：结构 PASS，端到端留真实小窗口渠道（服务端也限制窗口的渠道）实测

### R3 cache 多断点 —— PASS（单测覆盖）

- [x] anthropicCacheCore 12 项单测：断点选择（stable-prefix/decimation 锚点/尾部候选/去重/间隔覆盖/空态）+ apply 多断点注入 + 既有 cacheControl 剥离不累积；行为级 wire 验证需 Anthropic 协议 + 15 turn 长会话，留渠道条件具备后补测

### R4 轮末压缩 —— PASS（结构核验）

- [x] schedulePostTurnCompaction 于 chatRpc onSettled completed 分支接线（fire-and-forget）；阈值判定消费 estimateHistoryTokensAnchored（T1 单测覆盖）；压缩+落库走 runCompactionForThread（/compact 同款既有实测路径）；usage 背书溢出臂经 onPostTurnCompaction force 触发
- [ ] 端到端触发留长会话实测（本渠道 200k 窗口下阈值 ~120k tokens 构造不现实）

### R5 思考预算窗口降级 —— PASS

- [x] thinkingProviderOptionsCore 6 项单测（压档/关闭/缺省不变/三协议）；16k 注入窗口实测轮次成功完成（thinking 降级生效无 budget+窗口冲突 400）

### R6 规则 @import 展开 —— PASS

- [x] 临时规则 `.yuna/rules/t6-import-test.md`（alwaysApply + `@t6-imported-part.md`）→ 模型原样引用「T6-IMPORT-CANARY-87231：此内容经 @import 展开注入 system」，并正确溯源到 `.yuna/rules/t6-import-test.md`——被引用子文件内容经展开注入生效；chatContextCore 9 项单测（嵌套/相对基准/fence/inline code/循环/缺失/深度/标点）全绿

### R7 子目录规则指针 —— PASS

- [x] 临时 `scripts/t7-dir-probe/AGENTS.md` → 模型确认【目录规则指引】块存在并列出 3 个目录（assets/kkSkills、ci/superpowers、scripts/t7-dir-probe）——清单既含测试文件也含本仓真实深层规则文件；collectDirContextEntries/renderDirContextBlock 6 项单测全绿；测试后临时文件已清理

## 过程中排除的问题

1. 前两个模型条目（dfa1e60c/deepseek-cdp-model）轮次「轮次失败」：渠道配置问题（provider-sync alias mismatch 的 e2emock 账号），space-bunny-free 条目正常——非本 change 回归
2. R2 首版探针误报：轮询命中旧 assistant（带上一轮 usage）误判 recovered——修正为基线消息数对照 + 新消息判定

## 单测回归基线

- 本变更新增 27 项（chatContextCore 锚定 4 + @import 9、anthropicCacheCore 12、thinkingProviderOptionsCore 6、messagePrepCore 指针 6 中部分并入既有计数）相关套件 240/240 全绿
- typecheck / eslint（12 个改动文件）/ 全部相关单测通过
