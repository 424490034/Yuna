# 七期 Wave 0 基线报告

- 生成时间：2026-11-20T00:31:06.007Z
- 分支：port/omp-phase7
- 提交：edff2c9cb
- 外部源码：已验证 (887509b77e)

## 1. 结论

- 基线清单：61/61 有状态
- 剩余单元：25/25 有去向
- 已交付：27 项
- 处置率：100.0%
- 交付率：44.3%
- 加权分：79.30（estimated-baseline）
- 目标分：97.65；目标差：18.35

## 2. 域计分

| 域 | 权重 | 当前 | 目标 | 当前加权 |
|---|---|---|---|---|
| core | 40% | 100% | 100% | 40.00 |
| ide | 25% | 96% | 99% | 24.00 |
| browser | 15% | 92% | 98% | 13.80 |
| cli | 10% | 10% | 90% | 1.00 |
| special | 10% | 5% | 92% | 0.50 |

## 3. 61 项明细

| ID | 类型 | 标题 | 域 | 状态 | 交付 | 缺口 |
|---|---|---|---|---|---|---|
| remaining:auto-graph | remaining | auto-graph | cli | planned | 否 | 无 |
| remaining:autoresearch | remaining | autoresearch | special | planned | 否 | 无 |
| remaining:cli | remaining | cli | cli | planned | 否 | 无 |
| remaining:downloads | remaining | downloads | cli | partial | 否 | 无 |
| remaining:eval | remaining | eval | core | planned | 否 | 无 |
| remaining:ida | remaining | ida | special | planned | 否 | 无 |
| remaining:job-widgets | remaining | job-widgets | cli | partial | 否 | 无 |
| remaining:launch | remaining | launch | cli | planned | 否 | 无 |
| remaining:live | remaining | live | cli | planned | 否 | 无 |
| remaining:markit | remaining | markit | special | partial | 否 | 无 |
| remaining:ovnfs | remaining | ovnfs | core | partial | 否 | 无 |
| remaining:predict | remaining | predict | special | planned | 否 | 无 |
| remaining:spotlight | remaining | spotlight | special | planned | 否 | 无 |
| remaining:stencil | remaining | stencil | special | planned | 否 | 无 |
| remaining:stream | remaining | stream | cli | planned | 否 | 无 |
| remaining:subprocess | remaining | subprocess | cli | partial | 否 | 无 |
| remaining:tiny | remaining | tiny | special | planned | 否 | 无 |
| remaining:vibe | remaining | vibe | cli | planned | 否 | 无 |
| remaining:cli.ts | remaining | cli.ts | cli | planned | 否 | 无 |
| remaining:cli-commands.ts | remaining | cli-commands.ts | cli | planned | 否 | 无 |
| remaining:main.ts | remaining | main.ts | cli | planned | 否 | 无 |
| remaining:index.ts | remaining | index.ts | cli | planned | 否 | 无 |
| remaining:startup-splash.ts | remaining | startup-splash.ts | cli | planned | 否 | 无 |
| remaining:cursor.ts | remaining | cursor.ts | cli | planned | 否 | 无 |
| remaining:cursor-bridge-tools.ts | remaining | cursor-bridge-tools.ts | cli | planned | 否 | 无 |
| phase6:WS-S | phase6-workflow | 子代理与任务编排效率 | core | implemented | 是 | 无 |
| phase6:WS-W | phase6-workflow | 等待与异步唤醒 | core | implemented | 是 | 无 |
| phase6:WS-C | phase6-workflow | 缓存/压缩/上下文 | core | implemented | 是 | 无 |
| phase6:WS-D | phase6-workflow | 会话存储与空闲维护 | core | implemented | 是 | 无 |
| phase6:WS-T | phase6-workflow | 工具/读取/检索 | core | implemented | 是 | 无 |
| phase6:WS-U | phase6-workflow | 辅助服务治理 | core | implemented | 是 | 无 |
| phase6:WS-V | phase6-workflow | Provider/传输效率 | core | implemented | 是 | 无 |
| phase6:WS-BR | phase6-workflow | 浏览器执行效率 | browser | implemented | 是 | 无 |
| phase6:WS-X | phase6-workflow | 观测与验收 | core | implemented | 是 | 无 |
| phase6:WS-E | phase6-workflow | 扩展/MCP/技能 | ide | implemented | 是 | 无 |
| phase6:WS-L | phase6-workflow | LSP/SSH/DAP/终端 | ide | implemented | 是 | 无 |
| phase6:WS-M | phase6-workflow | 记忆/顾问/审查 | ide | implemented | 是 | 无 |
| phase6:WS-P | phase6-workflow | 计划/模式/提示词/命令 | ide | implemented | 是 | 无 |
| phase6:WS-G | phase6-workflow | 联网/导出/分享/流规则 | ide | implemented | 是 | 无 |
| phase6:WS-H | phase6-workflow | 语音/TTS/STT | ide | implemented | 是 | 无 |
| phase6:WS-Q | phase6-workflow | 会话包/外部导入/协作 | ide | implemented | 是 | 无 |
| phase6:WS-R | phase6-workflow | 配置/安全/观测/统计 | ide | implemented | 是 | 无 |
| phase6:WS-AG | phase6-workflow | 图像/Blob/附件 | ide | implemented | 是 | 无 |
| phase6:WS-CM | phase6-workflow | Git/提交 | ide | implemented | 是 | 无 |
| phase6:WS-AP | phase6-workflow | ACP/Headless/外部宿主 | ide | implemented | 是 | 无 |
| phase6:WS-CL | phase6-workflow | Cleanse/代码质量修复 | ide | implemented | 是 | 无 |
| phase6:WS-MD | phase6-workflow | 媒体/文档产出 | ide | implemented | 是 | 无 |
| phase6:WS-ST | phase6-workflow | 统计/用量/成本 | ide | implemented | 是 | 无 |
| phase6:WS-GL | phase6-workflow | 目标/长程任务 | ide | implemented | 是 | 无 |
| phase6:WS-DG | phase6-workflow | Doctor/运行时诊断 | ide | implemented | 是 | 无 |
| phase6:WS-CU | phase6-workflow | 电脑控制/Computer Use | ide | implemented | 是 | 无 |
| phase6:WS-PL | phase6-workflow | 插件生态/Plugin Runtime | ide | implemented | 是 | 无 |
| phase7:WS-71 | phase7-workflow | CLI/TUI/Headless 宿主面 | cli | planned | 否 | 无 |
| phase7:WS-72 | phase7-workflow | Eval 沙箱运行时 | core | partial | 否 | 无 |
| phase7:WS-73 | phase7-workflow | 浏览器引擎扩展 | browser | partial | 否 | 无 |
| phase7:WS-74 | phase7-workflow | 专业工具 | special | partial | 否 | 无 |
| phase7:WS-75 | phase7-workflow | Downloads/Launch/Subprocess | cli | partial | 否 | 无 |
| phase7:WS-76 | phase7-workflow | Graph/Stream/Live/Vibe/Widgets | cli | planned | 否 | 无 |
| phase7:WS-77 | phase7-workflow | AutoResearch/Predict/Tiny/Spotlight | special | partial | 否 | 无 |
| phase7:WS-78 | phase7-workflow | OVNFS/工作区虚拟化 | core | partial | 否 | 无 |
| phase7:WS-79 | phase7-workflow | 对等验收与收口 | core | planned | 否 | 无 |

## 4. 残余登记

| ID | 类型 | 负责 | 关闭条件 |
|---|---|---|---|
| R-TUI-01 | 形态适配 | WS-71/76 | TUI 子域全部有等价入口与实机证据 |
| R-WEBKIT-01 | 形态适配 | WS-73 | Chromium/WebKit 真实页面与回退证据 |
| R-PRO-01 | 形态适配 | WS-74 | 真实工具/不可用/拒绝三路径 |
| R-RESEARCH-01 | 产品限制 | WS-77 | 有预算/停止/来源拒绝证据 |
| R-LOCAL-01 | 形态适配 | WS-77 | 无模型/坏模型/超时降级证据 |
| R-OVNFS-01 | 形态适配 | WS-78 | 虚拟/真实目录读写隔离证据 |
| R-SPOTLIGHT-01 | 产品限制 | WS-77 | 本地排序与默认关闭证据 |
| R-CURSOR-01 | 形态适配 | WS-71 | 可选桥关闭时主链无回归 |
| R-WS71-01 | 范围暂缓 | WS-71 | 恢复 WS-71 并完成 CLI/TUI/Headless 命令面与实机证据 |
| R-WS76-01 | 范围暂缓 | WS-76 | 恢复 WS-71 后完成 Graph/Stream/Live/Vibe/Widgets 证据 |
| R-EDGE-01 | 环境/回归 | WS-73/79.7 | 真实 Edge/Chromium 启动与回退证据 |
| R-LSP-01 | 环境/回归 | 79.7/六期 L | 已安装服务器 + 拉取诊断实测 |
| R-MODEL-SELECT-01 | UI/回归 | 79.7 | 条目 ID 与显式模型选择证据 |
| R-BROWSER-S5-01 | 环境/模型 | WS-73.8/79.4 | browser 工具真实调用记录 |
| R-PERF-S1S6-01 | 性能 | 79.4 | 复跑结果与判定记录 |
| R-SSH-01 | 平台 | 79.7 | 补测证据或残余登记 |
| R-PLATFORM-CU-01 | 平台 | 79.7 | 真机证据或残余登记 |
| R-HEIC-01 | 环境 | 79.7 | 成功解码证据或残余登记 |
| R-EXTERNAL-HOST-01 | 环境 | WS-71.12/79.3 | 外部宿主事件与 usage 证据 |
| R-ADVISOR-01 | 模型 | 79.7 | 真实模型调用证据或残余登记 |
| R-UI-WALK-01 | UI | 79.7 | 走查记录与问题关闭 |
| R-PKG-BASE-01 | 不适用 | 79.2 | 处置表与证据索引可复现 |
| R-CRATES-01 | 形态适配 | 79.2 | 13 个 crate 全部有去向与证据 |

## 5. 性能状态

- 状态：referenced-archive
- 需要复跑：是
- 覆盖场景：S1, S2, S3, S4, S5, S6
- 说明：S7~S14 尚未定义；仅引用六期归档，未在本批次复跑

## 6. 未交付缺口

- remaining:auto-graph (planned)：manifest 标记为 planned
- remaining:autoresearch (planned)：manifest 标记为 planned
- remaining:cli (planned)：manifest 标记为 planned
- remaining:downloads (partial)：manifest 标记为 partial
- remaining:eval (planned)：manifest 标记为 planned
- remaining:ida (planned)：manifest 标记为 planned
- remaining:job-widgets (partial)：manifest 标记为 partial
- remaining:launch (planned)：manifest 标记为 planned
- remaining:live (planned)：manifest 标记为 planned
- remaining:markit (partial)：manifest 标记为 partial
- remaining:ovnfs (partial)：manifest 标记为 partial
- remaining:predict (planned)：manifest 标记为 planned
- remaining:spotlight (planned)：manifest 标记为 planned
- remaining:stencil (planned)：manifest 标记为 planned
- remaining:stream (planned)：manifest 标记为 planned
- remaining:subprocess (partial)：manifest 标记为 partial
- remaining:tiny (planned)：manifest 标记为 planned
- remaining:vibe (planned)：manifest 标记为 planned
- remaining:cli.ts (planned)：manifest 标记为 planned
- remaining:cli-commands.ts (planned)：manifest 标记为 planned
- remaining:main.ts (planned)：manifest 标记为 planned
- remaining:index.ts (planned)：manifest 标记为 planned
- remaining:startup-splash.ts (planned)：manifest 标记为 planned
- remaining:cursor.ts (planned)：manifest 标记为 planned
- remaining:cursor-bridge-tools.ts (planned)：manifest 标记为 planned
- phase7:WS-71 (planned)：manifest 标记为 planned
- phase7:WS-72 (partial)：manifest 标记为 partial
- phase7:WS-73 (partial)：manifest 标记为 partial
- phase7:WS-74 (partial)：manifest 标记为 partial
- phase7:WS-75 (partial)：manifest 标记为 partial
- phase7:WS-76 (planned)：manifest 标记为 planned
- phase7:WS-77 (partial)：manifest 标记为 partial
- phase7:WS-78 (partial)：manifest 标记为 partial
- phase7:WS-79 (planned)：manifest 标记为 planned
