# 六期 WS-L 扩展包验收（L12）证据

- 日期：2026-11-18
- 分支：`port/omp-w15-acc`
- 基线提交：`93b86183f`
- 范围：真实语言服务器、真实调试适配器、真实终端、SSH 连接池与配置、权限拒绝、断线重连、无孤儿进程

## 1. 验收方式

本批只做验收与证据，不重复实现既有能力。新增集成验收测试：

`src/main/utils/aiRuntime/ide/__tests__/lspDapAcceptance.test.ts`、`sshTerminalAcceptance.test.ts`，进程探针辅助位于同目录 `helpers/processProbe.ts`

真实工具可用性在用例启动前探测：缺失时整组明确 `skipped`，不编造结果。

## 2. 环境

| 工具 | 版本/状态 |
|---|---|
| TypeScript 语言服务器 | 4.3.3（本机全局安装，真实进程） |
| debugpy | 1.8.22（Python 3.11，真实进程） |
| 终端 shell | Windows `cmd.exe`（真实 pty） |
| SSH 服务器 | 未安装 `sshd`，未提供 `YUNA_SSH_HOST`，真实连接跳过 |

## 3. 场景与结果

| 链路 | 验收内容 | 结果 |
|---|---|---|
| LSP 初始化 | 生产 `LspJsonRpcClient` 启动真实服务器，initialize 返回 `completionProvider` | 通过 |
| LSP 文档与补全 | `didOpen` 示例 TypeScript 文档后请求补全，返回非空结果集 | 通过 |
| LSP 重连 | 停止首个会话后重新初始化，能力声明仍可用；退出后对应进程数为 0 | 通过 |
| DAP 权限拒绝 | `processApproved` 未置真时拒绝启动并提示需要用户审批，不产生会话 | 通过 |
| DAP 真实适配器 | debugpy 完成初始化、`launch` 到入口暂停，状态为 `stopped` | 通过 |
| DAP 求值 | 暂停帧上求值 `1 + 1`，结果含 `2` | 通过 |
| DAP 收尾 | `terminate` 后会话清空，等待 1.5 秒后调试目标 python 进程数为 0 | 通过 |
| 终端真实命令 | pty 执行 `echo YUNA_L12_TERMINAL_OK`，退出码 0，输出命中标记 | 通过 |
| 终端无孤儿 | 退出后会话 pid 不再存活 | 通过 |
| SSH 复用/配额 | 同目标两次申请得到不同连接，达到并发上限后拒绝，释放后复用空闲连接 | 通过 |
| SSH 断链退避 | 首次断链重连延迟 500ms，第二次 1000ms，断链后可重新申请 | 通过 |
| SSH 配置保留 | 增改 Host 保留 `ProxyCommand` 等未知指令，删除目标不影响其它 Host | 通过 |
| 真实 SSH 连接 | 未提供真实服务器，明确 `skipped` | 跳过 |

## 4. 验证命令与结果

```bash
pnpm exec jest \
  src/main/utils/aiRuntime/ide/__tests__/lspDapAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/sshTerminalAcceptance.test.ts \
  --runInBand --silent --forceExit
```

结果：2 套 / 6 条通过、1 条跳过（真实 SSH）。

```bash
pnpm exec eslint \
  src/main/utils/aiRuntime/ide/__tests__/lspDapAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/sshTerminalAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/helpers/processProbe.ts
pnpm run typecheck
pnpm run rules:check
pnpm run docs:lint
```

结果：ESLint 无告警；类型检查通过；规则校验通过；文档校验通过。

## 5. 边界与阻塞

- 真实 SSH 服务器：本机未安装 `sshd` 服务，也没有可用的 `YUNA_SSH_HOST`，因此只验证连接池、退避与配置写回，不声称完成真实远程连接验收。配置 `YUNA_SSH_HOST=<host>` 且具备免交互登录后可执行该用例。
- 真实 LSP 服务器依赖本机全局安装；缺少 `typescript-language-server` / `pylsp` / `clangd` 时整组跳过，联网下载型 E2E 需显式开启既有 `YUNA_LSP_E2E`。
- 终端用例在无控制台的 Jest 进程中运行 Windows ConPTY，node-pty 的 console 列表辅助进程会向 stderr 输出 `AttachConsole failed`；该信息不改变用例结果，收尾使用 `--forceExit` 避免 pty 句柄阻止 Jest 退出。
- DAP 取证只核对调试目标 python 进程清空与会话清空；未覆盖适配器自身异常崩溃后的自动重连。
