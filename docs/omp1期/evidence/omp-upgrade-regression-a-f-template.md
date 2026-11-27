# 升级回归六层 A-F 证据模板

> 用途：记录升级回归的自动化入口、手工步骤与跳过原因。
> 依据：`docs/omp1期/63-图像能力与升级回归并行计划.md` §3.6、§4；`docs/omp1期/evidence/omp-phase10-eighth-ten-track-upgrade-acceptance.md` §6。
> 状态：模板，待主控执行后填写。本文不代表任何用例已通过。

---

## 1 自动化入口

| 层 | 覆盖 | Jest 用例 | 命令 |
|---|---|---|---|
| A | 基础启动/窗口/设置读写 | `src/__tests__/upgrade-regression/aStartupSettings.regression.test.ts` | `node scripts/regression/run.mjs --layer=A` |
| B | 会话/流式/中断/恢复 | `src/__tests__/upgrade-regression/bSessionStreamResume.regression.test.ts` | `node scripts/regression/run.mjs --layer=B` |
| C | 工具/审批/read-grep-glob/edit | `src/__tests__/upgrade-regression/cToolsApproval.regression.test.ts` | `node scripts/regression/run.mjs --layer=C` |
| D | Provider/压缩/预算 | `src/__tests__/upgrade-regression/dProviderCompactionBudget.regression.test.ts` | `node scripts/regression/run.mjs --layer=D` |
| E | 界面明暗主题/关键面板 | `src/renderer/packages/ide/src/features/yuna/__tests__/upgradeRegressionTheme.test.ts` | `node scripts/regression/run.mjs --layer=E` |
| F | 升级面 worker 握手/native/relay | `src/__tests__/upgrade-regression/fWorkerRelay.regression.test.ts` | `node scripts/regression/run.mjs --layer=F` |

全量入口：`node scripts/regression/run.mjs --all`
入口清单：`node scripts/regression/run.mjs --list`

> 自动化部分只执行 Jest 用例，不启动应用、不访问网络、不使用账号凭据。

---

## 2 自动化与手工边界

| 项 | 所属层 | 处理 | 状态 | 原因/取证要求 |
|---|---|---|---|---|
| 真实窗口启动与 `ready.json` 就绪 | A | 手工 | skipped | 需要运行 `pnpm start:debug:ide`，记录主进程尾部日志与 ready 文件 |
| 真实流式回答、中断、恢复 | B | 手工 | skipped | 需要模型网络与长会话，记录 RPC 帧日志与恢复后轮次 |
| 工具卡真实渲染与编辑落盘 | C | 手工 | skipped | 需要 IDE 页面操作，记录工具卡与文件差异 |
| 真实 Provider 请求与凭据 | D | 手工 | skipped | 依赖外部网络与账号，禁止写入凭据 |
| 明暗主题实机视觉与文字间距 | E | 手工 | skipped | 需要打开设置/工具/MCP 面板逐项核对，输出截图 |
| worker 原生插件探测 | F | 手工 | skipped | 依赖目标平台打包产物，记录 native probe 与 stderr |
| 浏览器扩展 relay 真实连接 | F | 手工 | skipped | 需要安装扩展并等待自连，记录 `/ext` 探测与 versionMismatch |
| 13 步实机冒烟 | A-F | 手工 | skipped | 见第 3 节，由主控逐步骤记录 |
| 回滚演练 6 步 | F | 手工 | skipped | 涉及安装目录整目录替换，另由回滚演练专项执行 |

---

## 3 13 步冒烟清单（主控执行）

| # | 操作 | 预期 | 状态 |
|---|---|---|---|
| 1 | 启动调试 IDE，等待 `ready.json` 与主窗口 | 主进程无 ERROR | skipped（待执行） |
| 2 | yuna 聊天发一句话触发 worker 懒启动 | 日志含 worker 就绪，版本清单为 19.2.1 | skipped（待执行） |
| 3 | 同会话继续问答 | 流式回答完整 | skipped（待执行） |
| 4 | 读文件、edit 改一行、bash echo | 三张工具卡正常，无 TIMEOUT/CRASHED | skipped（待执行） |
| 5 | edit 制造类型错误 | 诊断卡出现 | skipped（待执行） |
| 6 | lsp 工具首次调用 | 渲染面主题色正常，无运行时异常 | skipped（待执行） |
| 7 | 打开外置浏览器开关（已装扩展） | relay 连接成功，可读网页文本 | skipped（待执行） |
| 8 | computer 截图 | 返回图片 | skipped（待执行） |
| 9 | 后台 eval cell | 结果经 async-result 回填会话 | skipped（待执行） |
| 10 | 子任务派发 | 任务卡片按派发时间排序 | skipped（待执行） |
| 11 | rewind 一轮 | 文件回滚、checkpoint 激活 | skipped（待执行） |
| 12 | 长对话触发压缩 | 摘要卡与压缩日志，归档帧落盘 | skipped（待执行） |
| 13 | 全程观察转发事件 | 新事件被静默忽略，无协议异常告警 | skipped（待执行） |

### e2e 命令序

```bash
pnpm run bundle-ide-tool
pnpm run verify:worker-staging
pnpm exec jest src/main/utils/ai/tools/ide
pnpm run omp:baseline -- --scenarios tools,subagent,wait,compaction
pnpm run test:cdp:e2e
```

> 命令序由主控在集成环境执行；任一步失败时保留日志与产物，不跳步。

---

## 4 执行记录

| 项 | 内容 |
|---|---|
| 执行人 | 待填 |
| 执行时间 | 待填 |
| 分支/提交 | 待填 |
| A 结果 | 待填 |
| B 结果 | 待填 |
| C 结果 | 待填 |
| D 结果 | 待填 |
| E 结果 | 待填 |
| F 结果 | 待填 |
| 失败定位 | 待填 |
| 跳过项复核 | 待填 |

---

## 5 约束

- 自动化用例断言真实模块行为，不以替身结果冒充通过。
- 所有 skip 项必须附原因与补证方式，不以 skip 代替结论。
- 本模板与入口不修改业务实现、构建产物与锁文件。
