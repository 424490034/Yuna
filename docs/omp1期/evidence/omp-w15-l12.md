# 六期 WS-L 扩展包验收（L12）证据

- 分支：`port/omp-fix-acc`
- 基线：`0feffc90e`（本轮补测起点）
- 日期：2026-11-18
- 范围：真实语言服务器、真实调试适配器、真实终端、SSH 协议/SFTP、LSP 拉取诊断与文件监听、权限拒绝、断线重连、无孤儿进程

## 1. 本轮补测方式

| 链路 | 验收方式 | 结论 |
|---|---|---|
| LSP 拉取诊断 | `LspLanguageService` 以真实 stdio JSON-RPC 夹具启动；夹具 `initialize` 声明 `diagnosticProvider`，`textDocument/diagnostic` 返回诊断 | 拉取返回 `pull-initial`，`failed` 为空 |
| LSP watched-files | 夹具在 `initialize` 后发送 `client/registerCapability`（`workspace/didChangeWatchedFiles`）；服务端真实 `fs.watch` 捕获外部写入并转发通知 | 外部写入后再次拉取返回 `pull-after-watch` |
| 真实 SSH 协议 | `ssh2` 启动本机真实 SSH 服务器（RSA 主机密钥、公钥/密码认证、exec）；系统 `ssh` 9.5p1 用生成的 ed25519 公钥登录 | `echo YUNA_L12_SSH_OK` 执行成功，服务端记录到命令 |
| 生产 SFTP | `openTerminalSftpConnection` 走生产 SFTP 服务连接同一 SSH 服务器；`listTerminalSftpDirectory`、`downloadTerminalSftpFile`、`uploadTerminalSftpFile`、`closeTerminalSftpConnection` | 列目录、下载内容一致、上传落盘一致、连接关闭成功 |
| ControlMaster | 本机 Windows OpenSSH 不支持多路复用（探针报 `getsockname failed: Not a socket`），用例按平台 `skipped` | 跳过 |
| ProxyJump | Windows OpenSSH 经 `-J` 连接 `ssh2` 跳板服务器在 KEX 后握手超时，未完成验收；用例明确 `skipped` | 跳过 |
| 真实 sshd | 本机未安装 `sshd` 服务，未提供 `YUNA_SSH_HOST` | 跳过 |

## 2. 既有验收（保留）

| 链路 | 验收内容 | 结果 |
|---|---|---|
| LSP 初始化/补全/重连 | 本机 `typescript-language-server` 真实进程 | 通过 |
| DAP 权限拒绝/真实适配器/求值/收尾 | debugpy 真实进程 | 通过 |
| 终端真实命令/无孤儿 | Windows ConPTY | 通过 |
| SSH 池复用/配额/退避/配置写回 | 纯逻辑与配置核 | 通过 |

## 3. 验证命令与结果

```bash
pnpm exec jest \
  src/main/utils/aiRuntime/ide/__tests__/lspPullWatcherAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/sshProtocolAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/lspDapAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/sshTerminalAcceptance.test.ts \
  --runInBand --silent --forceExit
```

结果：本轮新增 2 套 / 3 条通过、2 条跳过（ControlMaster、ProxyJump）；既有 LSP/DAP/终端/SSH 池用例保持通过。

```bash
pnpm exec eslint \
  src/main/utils/aiRuntime/ide/__tests__/helpers/localSshServer.ts \
  src/main/utils/aiRuntime/ide/__tests__/sshProtocolAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/lspPullWatcherAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/fixtures/lspPullWatcherServer.mjs
pnpm run typecheck
pnpm run rules:check
pnpm run docs:lint
```

结果：ESLint 无告警；类型检查通过；规则校验通过；文档校验通过。

## 4. 边界与阻塞

- 真实 SSH 使用本机 `ssh2` 协议服务器，不等同系统 `sshd`；用户/主机密钥与 SFTP 根目录均为临时夹具。
- ControlMaster 需要支持 OpenSSH 多路复用的平台；ProxyJump 需在可用平台复测。
- LSP 夹具为真实 stdio JSON-RPC 服务器，覆盖拉取诊断与动态 watcher；未覆盖具体语言服务器的全部诊断语义。
- DAP 取证仍只核对调试目标进程清空与会话清空；未覆盖适配器异常崩溃后的自动重连。
