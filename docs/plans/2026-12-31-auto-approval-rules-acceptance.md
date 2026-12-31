# 自动审批门实机验收记录

- 日期：2026-12-31
- 工作区：`D:\code\me\worktrees\yuan-auto-approval-rules`（分支 `feat/auto-approval-rules`，提交 `816790ad7`）
- 调试实例：`pnpm run start:debug:ide`，端口隔离 `PORT=3015` / `YUNA_DEBUG_CDP_PORT=9229` / `YUNA_DEBUG_INSPECT_PORT=9237` / `YUNA_DEBUG_USER_DATA=node_modules/.cache/yuna-debug-userdata-ide-3015`
- 驱动方式：agent-browser CDP 连接 9229 驱动真实 IDE 页面

## 环境准备（worktree 首次启动的产物补齐）

worktree 缺 gitignore 的本地产物，启动前从主仓补齐（均为构建产物，非源码）：

1. `build/ide/vendor/@yuna-platform/ide-natives/`（native addon 148MB + 清单）
2. `rust/ide/.cache/win32-x64/*.json`（构建缓存清单；`rust/ide/dist`、`rust/ide/packages/natives/native` 产物副本参与指纹）
3. `resources/binaries/win32-x64/`（bun.exe 等 83 个文件）

> 备注：electron 二进制（`node_modules/electron/dist`）首次 `pnpm install` 未下载成功，从主仓复制后 electronmon 才能拉起进程。**后续会话在 worktree 启动调试实例前建议先核对该目录存在。**

## 验收结果

### 正向场景

| # | 场景 | 结果 |
|---|---|---|
| 1 | 含自动审批模块的应用完整启动 | ✅ 主进程构建产物含 `autoReviewGateCore`/`requestCore`/`autoReviewGateWiring` chunk；判定策略全文、`AUTO_REVIEW_*` 结果码、门挂接符号全部在产物中 |
| 2 | cordis 组合行挂载 | ✅ 全部 bundle row overlay applied 无错误；内置 MCP（sequentialthinking/fetch）连接成功 |
| 3 | 设置面 rules 档切换 | ✅ 「执行与安全」→ Shell 命令权限 → 规则内放行切换成功 |
| 4 | 自动审批说明卡（新增 UI） | ✅ rules 档下「自动审批（实验）」说明卡按条件渲染，含审查流程描述与 token 成本提示（截图 `.yuna-acceptance-settings.png`） |
| 5 | composer 权限档同步 | ✅ 输入栏权限标签实机显示「规则内放行」 |
| 6 | 消息落库与 user/message 镜像 | ✅ 消息发出后聊天块正常追加，无镜像错误日志 |

### 破坏性/异常场景

| # | 场景 | 结果 |
|---|---|---|
| 7 | 无模型凭据的全新 userData 发消息 | ✅ 轮次不派发但不崩溃、无 auto-review 错误（新 userData 无模型配置属预期，挂接代码未产生任何异常日志） |
| 8 | 进程树清理 | ✅ 验收后按进程树清理，端口 3015/9229/9237 全部释放，零残留 electron/node 进程 |

### 门判定逻辑（单测覆盖，30/30 全绿）

- 免审捷径：整批安全调用免审放行并记录豁免
- 整批停止：拒绝任一调用时同批已放行调用落 `AUTO_REVIEW_STOPPED`
- 严格规则：禁止调用被放行判为无效裁决
- 失败兜底：无人可问 fail-closed / 询问允许放行 / 询问拒绝落 `AUTO_REVIEW_USER_REJECTED` / 取消落 cancel
- 连击引导：此前 2 次连拒后第 3 次拒绝附行为引导附言

## 限制说明

- 端到端「模型产生工具调用→审查器真实裁决→盾牌标注」全链路未跑通：调试实例 userData 为全新环境，未配置模型凭据，消息无法路由到模型。挂接正确性由构建产物符号验证 + 决策管线单测 + 门位置静态核对覆盖。
- 后续补验建议：在已配置模型的工作区以 rules 档发起真实工具任务，核对审查请求 token 增量与盾牌标注。

## 代码检查汇总（实机前完成）

| 检查项 | 结果 |
|---|---|
| `lint:changed` | ✅ 30 文件通过 |
| `typecheck:changed` | ✅ main + renderer 双单元通过 |
| `rules:check` | ✅ 全部机械校验 PASS（含注释脱敏） |
| autoReview 新测试 | ✅ 30/30 |
| 既有审批回归 | ✅ 76/76 |
| cordis 插件全量回归 | ✅ 615/615 |
| chatRpc/ideAsync | ⚠️ 59 失败为基线既有（`rg ENOENT`，stash 对照确认与改动无关） |
