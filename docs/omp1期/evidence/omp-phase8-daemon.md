# 第八期 P8-04：统一 daemon 宿主实现与证据

> 范围：每用户独立 daemon 的 P0 闭环：协议、单位身份、租约、空闲、停止、日志、wait/send、attach 隧道、模块契约、换届与 Electron 退出收敛。
> 实现目录：`src/main/utils/aiRuntime/ide/services/daemon/unified/`。

## 1. 架构

| 文件 | 职责 |
|---|---|
| `protocol.ts` | 行分隔 JSON 协议、hello/welcome、op/结果、单位快照/策略、模块契约类型 |
| `paths.ts` / `lock.ts` | 每用户运行时目录、token、pid、Unix socket / Windows 命名管道 / 可选 TCP、单实例锁 |
| `store.ts` | 单位快照、启动规格、模块状态、待回执完成事件的原子持久化 |
| `unitLog.ts` | 单位日志写入、轮转、游标读取、头/尾/关键字过滤 |
| `procRuntime.ts` | 真实子进程拉起、输出捕获、日志/端口就绪、停止、脱离进程监控 |
| `unitEntry.ts` | 单位内部条目、连接视图、完成/通知事件 |
| `unitLifecycle.ts` | 创建、模块打开、停止、重启、模式切换、崩溃恢复 |
| `unitTable.ts` | `(kind, scope, key)` 身份、查找或创建、租约、空闲、上限淘汰、板卡广播、回执 |
| `server.ts` | 监听、鉴权、操作分发、attach 隧道、空闲退出、换届 |
| `client.ts` | 客户端握手、请求关联、事件/重连、隧道、按需拉起 |
| `supervisor.ts` | 监督器与按 pid 兜底回收 |
| `appRuntime.ts` | 主进程单例：启动连接、退出关闭客户端并停止 daemon |
| `daemonEntry.ts` | 独立 Node/Electron 子进程入口 |

启动路径：`main.ts` 在 `app.whenReady()` 后调用 `appRuntime.startUnifiedDaemonForApp()`，按需拉起既有 `brokerEntry.js`（环境变量 `YUNA_DAEMON_UNIFIED=1` 分流到统一 daemon）；退出编排调用 `shutdownUnifiedDaemonForApp()`。客户端发现 daemon 构建较旧时自动发起 `upgrade` 换届。

## 2. 关键语义

- 连接首行 hello（版本 + token），welcome 返回 daemon pid/build 与模块 caps。
- `open` 以 `(kind, scope, key)` 查找或创建；并发 open 收敛到一次创建；默认取得连接绑定租约。
- 租约随连接关闭回收；`hold: leases` 单位在最后一个租约释放后按 `idleMs` 空闲停止。
- `stop` / `restart` / `mode` / `logs` / `wait` / `send` / `call` / `attach` / `register` / `subscribe` 均按协议实现。
- 进程输出落盘并经 `logs` 游标读取；`attach` 后连接切换为原始字节隧道。
- 模块（LSP/MCP/dsm/Browser Relay）只实现 `open/call/attach/stop`；身份、租约、空闲、上限、持久化由核心统一管理。
- 换届：`upgrade` 比较客户端与 daemon 构建；保留 `survive: detached` 单位，停止其余单位，释放锁后拉起客户端构建并带 `YUNA_DAEMON_RESUME` 恢复。
- Electron 退出：`shutdown` 停止全部单位（含脱离单位），随后释放监听、store 与锁；主进程退出编排额外按 pid 兜底回收。

## 3. 测试

命令：

```powershell
node node_modules/jest/bin/jest.js "unified/__tests__" --runInBand --detectOpenHandles
```

结果：4 个测试文件、12 个用例全部通过，进程正常退出（无强制退出）。

覆盖：

- 协议：作用域键、身份、构建比较、默认策略。
- 单位表：真实子进程的租约空闲停止、停止/重启代次、日志就绪与读取、换届保留 detached 并停止普通单位。
- 模块契约：查找或创建、`call`、caps、板卡事件、空闲停止。
- 服务端/客户端：真实本地端点握手、ping、open/list、watch 推送、attach 双向字节、独立守护进程 shutdown 回收（含单位进程）。
- Electron 退出：`shutdownDaemon` 对独立子进程返回已退出，并确认守护进程与单位 pid 均消失。

## 4. 已知限制

- 本宿主以 Node `child_process` 承载进程，换届采用**重新拉起**而非原位 `exec`；`survive: "exec"` 的管道无法跨进程继承，换届时按普通单位停止。`survive: "detached"` 可跨换届/崩溃按 pid 接管。
- PTY 单位明确报错，不在 P0 范围内伪造支持。
- 模块注册表当前为空；P8-05/P8-06/P8-07 通过 `DaemonModule` 契约登记，客户端契约已稳定导出。
- 当前验证平台为 Windows x64；Unix socket / POSIX 进程组路径未在本机实跑，代码按平台分支保留。
