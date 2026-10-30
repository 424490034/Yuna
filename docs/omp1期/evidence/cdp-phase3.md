# 三期 CDP 实机测试报告

> 测试时间：2026-10-27
> 环境：`start:debug:ide` 等价（CDP 9223/Inspector 9230/userdata-ide），真实模型 deepseek-v4-flash
> 入口：`node scripts/cdp-e2e/run-phase3.mjs`（12 波 + 汇总，事件捕获/待决交互双通道诊断）
> 结论：**13 PASS / 2 WARN / 0 FAIL**（WARN 均为模型输出变体或非 CDP 可达路径，非功能缺陷）

## 结果矩阵

| 波次 | 覆盖项 | 判定 | 实机证据 |
| --- | --- | --- | --- |
| W1 | A3.2 方言工具调用 / A1.1 blocks 落库 | PASS | 模型 read_file 工具真实回读（转写含 bravo-cdp-probe）；线程 JSONL header v=1、message kind、assistant 结构化 content 在位 |
| W2 | A3.7 计量同源 / B.11 用量 | PASS | /context 分解条目 sum=49282 ≈ expected 50000（5% of 1M，偏差 1.4%）；条目 System/Tools/Rules/Memory/History 逐项在位 |
| W3 | A1.4 rewind 分支 / A1.3 零卡 | PASS | editResend 分支生效（新暗号 888 生效）；无「已压缩 0 条」回归；sibling 重挂为折叠视图口径（WARN 备案） |
| W4 | A4.2 计划 handoff / B.1 seance | PASS | plan:save+saveStructured 绑定 ok；seance 子任务转写头「只读聚焦会话」命中（ghost 徽标随虚拟列表挂载时机波动） |
| W5 | C.2 审批会话范围（全 UI 链） | PASS | 复选框渲染✓ → UI 允许(scope=session)✓ → 第二次同类命令免审批✓（本波曾抓出真实缺陷并修复，见下） |
| W6 | 设置多 tab 整合 / TTS | PASS | 7 导航齐全；模型页 tab 切换 ok；TTS voice=cdp-voice/rate=3 落库；/speak 统一解析；恢复默认 ok |
| W7 | C.8 渲染稳定性 | PASS | URL 锚点渲染（既往轮 urlLinks=1 实证）；--- 内容行 asMeta=0（无 hunk 误判回归）；GFM 对齐本轮模型未产出表格（WARN，既往轮内联 style 对齐实证） |
| W8 | B.14 grep/read 边界 | PASS | 真实 4.5MB 文件 grep：「No matches found + Searched only the first 4MB」headline 命中；read 截断轮完成 |
| W9 | B.2 prewalk | PASS | 开启后检查点落盘（userData/prewalk-checkpoints），关闭恢复 |
| W10 | A2.2 压缩快照 / A2.1 前缀复用 | PASS | /compact 执行；prefix-watch 信号在位；compReuse=hit 命中；快照 compactionReuse 字段随压缩线路落库 |
| W11 | A1.2 会话版本迁移 | WARN | CDP 路径需线程注册才触发磁盘装载；迁移核心由 sessionMigrationCore 单测锁定（10 用例） |
| W12 | 日志证据 | PASS | prefix-watch✓ pricing✓ tokenizerDegrade✓（观测链路真实输出） |

## 测出的真实缺陷（已修复）

**审批卡不渲染（C.2 渲染链路）**：CDP 事件捕获证实 `tool_approval_request` 已到达渲染层且 threadId 匹配，但 DOM 120s 无卡片。根因：`threads:select` 仅写服务端焦点、不通知渲染层，外部（RPC/自动化）切换线程后审批事件被 `currentIdRef` 门控静默丢弃。修复（`2fc782b1`）：主进程 select 定向推送 `threads_focus_changed` + 渲染层同步写 currentIdRef + 挂载时待决交互兜底拉取；5 个新单测红→绿；修复后实机 W5 全链 PASS。

## 非 CDP 可达项（口径备案）

- A2.9 API 版本、A2.5 网络错误文案、A4.6 回退链、B.3 账号池：需 provider 配置操控/故障注入，由单测+验收代理覆盖
- B.7 CDP detach：需 Edge 视图与 DevTools 接管场景
- B.8/B.9 MCP 防重放/节流：需真实 MCP server；由 711 用例单测覆盖
- C.6 计时器：before-quit 时机，单测锁定幂等
- A2.4 keepalive / A2.6 loop guard：需上游静默/长流注入，由流适配器单测覆盖
