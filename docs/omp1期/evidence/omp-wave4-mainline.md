# 六期第四批并行实现记录（W4~W6、BR2~BR5、T6、U3~U7、V2~V7）

> 执行日期：2026-11-16
> 集成分支：`port/omp-phase6-7`
> 并行分支：`port/omp-w6-w456`、`port/omp-w6-br23`、`port/omp-w6-br45`、`port/omp-w6-t6u35`、`port/omp-w6-u6v23`、`port/omp-w6-v47`
> 上游基线：`887509b77e`

## 1. 范围

| 流 | 任务 | 交付 |
|---|---|---|
| W | W4 + W5 + W6 | 投递四态、重启对账、等待超时文案 |
| BR | BR2 + BR3 | 截图像素/坐标映射、浏览器实例与启动复用 |
| BR | BR4 + BR5 | 孤儿/陈旧标签回收、busy 标签与挂起对话框快速失败 |
| T/U | T6 + U3 + U4 + U5 | todo 批量与退避、记忆相关性/失败暂停、告警脱敏、脱敏性能 |
| U/V | U6 + U7 + V2 + V3 | 技能刷新、辅助服务验收、Bedrock 断流、Gemini 续段 |
| V | V4 + V5 + V6 + V7 | 加密推理重放、账户身份、并发窄括号、模型缓存键 |

## 2. 实现摘要

### W4 投递四态

- 已消费/本次送达/快照接管/迟到四态判定补齐；快照接管识别入口排队推送与本次消费取代的推送。
- 管理端记录取代标记，迟到结果被快照消费后不再二次自动投递。
- 快照新增 `delivered` / `deliveryPending`，RPC 与渲染面板同步“已投递/待投递”。

### W5 重启对账

- 恢复区分心跳存活续跑、心跳超时废弃、已投递跳过、已结算未投递补投一次、已取消不补投。
- 任务日志新增 `delivered` 标记与 `markDelivered`；投递成功/前台消费/线程删除落盘。
- 未投递任务只补回执，不重跑任务体；会话续跑规划新增“仅未投递结果可续跑”。

### W6 等待文案

- 超时文案含等待对象、已等待时长、阶梯档位、下一步建议与下次额度。
- 等待对象使用任务标签/数量或服务名，不泄露内部任务 id；中英双语。

### BR2 截图坐标

- 截图统一 `scale: "css"`，长边上限 2000px，超限等比缩放并输出坐标注记。
- 新增视口截图帧与坐标还原；`click_at`、`mouse_move`、坐标 `drag` 与最近视口截图一致。
- 视口变化拒绝旧坐标；解码失败给出明确注记。

### BR3 实例复用

- 宿主冷启动单飞：同 profile 复用已运行窗口，并发冷启动只拉起一次。
- 页面解析优先复用已绑定页面/空白壳页，已认领页面不抢占；显式 `tabId` 未命中仍诚实失败。

### BR4 孤儿回收

- 窗口重建/关闭/渲染进程崩溃/主框架导航后的挂起命令回收并记录失败日志。
- 控制通道 mock 100 次开/关/取消后 pending、windowBindings、stale、unresponsive、busy 全部归零（真实 Relay 关闭空白页另见 mainline-audit-closure）。
- 陈旧空白标签快速失败并给出 reload/navigate 恢复；Relay 状态暴露 stale 计数。

### BR5 busy/dialog 快速失败

- 同标签在途命令不排队，立即返回 `busy` 并指名占用命令、调用方与耗时。
- 对话框 pending 时页面操作快速让出；结算/超时/窗口清理释放占用。

### T6 todo

- 单次 TodoWrite 支持批量新增/批量回写，省略状态保持现值。
- mid-run nudge 指数退避 12 → 24 → 48 → 96 → 192 次写操作；成功写入重置，失败不重置。

### U3/U4/U5 记忆与脱敏

- U3：任务相关性词面门控，低相关条目过滤；召回失败一次暂停 5 分钟。
- U4：错误提示去 ANSI/控制字符、折叠空白、凭据脱敏、200 字符截断；相同失败冷却去重。
- U5：凭据正则合并字面前缀门、文本级扫描记忆化、批量扫描/脱敏 API；干净大文本零逐条正则。

### U6/U7 技能与验收

- U6：受管技能写入返回 `changed`（忽略仅 `created_at` 变化）；无变化不重写/不刷新；词边界截断。
- U7：辅助服务关闭/仅当前 provider/超时/失败/成功五路径验收，断言主轮不被拖住。

### V2/V3 传输

- V2：Bedrock ConverseStream 无 `messageStop` 即结束扣留 finish，抛可重试 `bedrock_incomplete_stream`，已产出内容保留。
- V3：Gemini `finishReason=CONTINUATION` 且带令牌时同请求体续段，多段 SSE 拼成单流；用量按最后段取值不累加。

### V4~V7 Provider

- V4：识别 stale encrypted reasoning，HTTP 400/流内首帧拒绝时整轮剔除密文重试一次；已拒绝密文后续不再回放。
- V5：按服务凭证派生账户 UUID/设备/会话标识，轮换仅重绑账户维度，缓存断点不漂移。
- V6：并发窄括号请求结束立即释放，增加等待/峰值/释放/排队取消指标；深层子代理与重入不死锁。
- V7：模型目录按 `(providerId, materializationPolicy)` 隔离，失败不覆盖成功，冷启动单飞失败 60s 重试。

## 3. 验证结果

### 3.1 aiRuntime 全量

命令：`npx jest src/main/utils/aiRuntime --runInBand --forceExit`

- 测试套件：1324 passed、1 failed、3 skipped / 1325 of 1328
- 用例：13735 passed、1 failed、14 skipped / 13750
- 唯一失败：`inference/__tests__/resilientDownload.test.ts` 的“上报已下载量、速度与剩余时间”，与本次改动目录无交集，单独重跑稳定失败，属既有环境/时序问题。

### 3.2 设置页与异步任务面板

命令：`npx jest src/renderer/packages/ide/src/features/yuna/components/settings src/renderer/packages/ide/src/features/yuna/components/asyncJobs --runInBand --forceExit`

- 测试套件：81 passed / 81
- 用例：371 passed / 371

### 3.3 门禁

| 项目 | 结果 |
|---|---|
| `pnpm run typecheck` | 通过 |
| 改动文件 `npx eslint` | 通过，0 error |
| `pnpm run rules:check` | 通过，注释溯源 10686 文件无违规 |
| `pnpm run docs:lint` | 通过 |

## 4. 残余风险

- W4/W5：已结算未投递结果未持久化输出正文，重启只能补回执，不能恢复真实输出；worker 作业不参与主进程投递。
- W6：任务标签可能包含命令文本，但不泄露内部 id；默认工具输出仍为英文。
- BR2：CDP 附着页 `viewportSize()` 可能为 null，旧截图尺寸失效依赖 `resized()`；坐标映射只覆盖新增/坐标动作。
- BR3：本仓无外部 Chromium compiled launcher，映射为缓存/唯一页面复用等价能力。
- BR4：Relay 陈旧空白标签已补真实关闭与重新探活校验，见 [omp-mainline-audit-closure.md](./omp-mainline-audit-closure.md) §6；本文早期仅识别上报的结论不再适用。
- BR5：执行中才弹出的 dialog 仍可能等到自身超时；无 `tabId` 命令按窗口级共享占用槽处理。
- U3：相关性为词面门控，语义相近但无词面重合的记忆可能被丢弃；失败暂停为模块级全局状态。
- U5：未做真实 p95 墙钟基准，性能证据为结构性；缓存等价性依赖凭据模式运行时不变。
- U6：刷新节流为进程内 5s，依赖装配侧注入技能重发现回调。
- V2：守卫依赖 `includeRawChunks` 获取 `messageStop` raw 帧；绕过 Provider Extension 的 Bedrock 路径需重新挂载。
- V3：续段仅接管 `streamGenerateContent` + `text/event-stream`，上限 8 段，单段失败不做段内重试。
- V4：流内拒绝集成用例主要覆盖 HTTP 拒绝与后续轮次。
- V5：安装标识为进程级，跨重启设备标识会重新派生。
- V6：指标未接入调试面板/调试包展示。
- V7：本地模型提及列表读取配置项而非发现目录，未从提及 UI 直接触发。
- 新增/修改设置卡与异步任务面板已过组件测试与主题合规，未做 Electron 明暗主题实机截图核对。

## 5. 下一步

- 第五批建议：S2/S5/S8、C2/C5/C6/C7、D3~D7、T7/T8/T9、BR6/BR7、X2~X5。
- 之后进入扩展包 WS-E/WS-L/WS-M/WS-P/WS-G/WS-H/WS-Q/WS-R/WS-AG/WS-CM 等。
- 需补真实链路证据：W4/W5 重启对账、BR2 坐标点击、BR4 真实浏览器 100 次孤儿、V2/V3 真实传输、V4 流内 stale 重放。
