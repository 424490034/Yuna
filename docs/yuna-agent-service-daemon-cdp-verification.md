# yuna-agent-service-daemon 端到端验证报告

> 验证对象：常驻服务能力与模型侧任务控制面（守护进程、服务注册表、`service` / `wait` / `cancel` 工具、渲染层服务列表、移除常驻启发式）
> 验证方式：CDP 驱动运行中的 IDE 调试实例（`pnpm start:debug:ide`，cdpPort=9223 / servePort=13114）+ nodeServer RPC 直连验证
> 验证日期：2026-10-21
> 关联变更：`openspec/changes/yuna-agent-service-daemon`

## 一、验证范围

| 范围项 | 覆盖内容 |
|---|---|
| 纯逻辑核心 | 作用域键与运行时目录、凭据、单实例租约、协议类型与校验、拉起方案与就绪探测、日志行处理、注册表、完成通知去重、在场标记、等待内核 |
| 守护进程主体 | 独立进程启动、作用域隔离、协议往返、服务监管（管道 / PTY / 脱离）、持久化与崩溃恢复、崩溃重启退避、就绪握手、日志轮转、完成事件推送 |
| 客户端 | 长驻客户端、按需拉起守护进程、端点解析、在场标记、凭据逐条校验、不可用时降级 |
| 工具装配层 | `run_command` 服务模式（`name` / `ready` / `mode`）、`service` 控制工具、`wait` 等待工具、`cancel` 取消工具、能力门控与工具描述 |
| 渲染层 | 常驻服务列表视图（服务名 / 状态 / 模式 / 就绪信息 + 动作入口）、能力开关接线 |
| 端到端行为 | 服务注册、列举、状态、日志、对话重写后存活、显式停止释放进程 |

**不在本次范围**：脱离型（`detached`）服务的跨应用重启接管（Windows 脱离缺口，与参考实现同等）、崩溃重启策略的长时间退避序列（由单测覆盖）、`wait` 工具等待服务结束的端到端取证。

## 二、验证项与证据

### 2.1 单元与集成层

| 验证点 | 状态 | 证据 |
|---|---|---|
| 作用域键（canonical + sha256 前 16 位）与运行时目录布局 | 通过 | `scopeCore.test.ts`：9 用例 |
| 凭据生成与并发创建（O_EXCL 单一胜出） | 通过 | `credentialCore.test.ts`：4 用例 |
| 单实例租约（原子获取 / 并发互斥 / 死持有者接管 / 释放后可再取） | 通过 | `leaseCore.test.ts`：5 用例 |
| 协议校验（必填缺失 / 未知键拒绝 / 枚举越界 / 端口与超时越界 / 未知 op） | 通过 | `protocolCore.test.ts`：23 用例 |
| 拉起方案（管道 / PTY / 脱离；脱离禁 PTY；Windows 批处理须经 cmd.exe；cmd 承载须按原样传参） | 通过 | `serviceSpawn.test.ts`：8 用例 |
| 日志行处理（头尾截取与钳制 / 关键字过滤 / 游标续读 / 跟随判定） | 通过 | `serviceLogCore.test.ts`：9 用例 |
| 注册表（名称合法性 / 同名替换 / 上限拒绝 / 状态分组 / 状态文案） | 通过 | `serviceRegistryCore.test.ts`：12 用例 |
| 状态机与重启退避（终态 / 指数退避上限 / 稳定运行后失败计数归零 / 重启策略判定） | 通过 | `daemonStateCore.test.ts`：16 用例 |
| 完成通知去重与投递判定（去重键 / 未回执重放 / 来源删除丢弃） | 通过 | `completionCore.test.ts`：7 用例 |
| 在场标记（登记 / 进程死亡失效 / 失效清理） | 通过 | `presenceCore.test.ts`：5 用例 |
| 等待内核（上限归一化 / 完成 / 消息打断 / 超时 / 中止） | 通过 | `waitKernelCore.test.ts`：9 用例 |
| 服务注册入口（命令按平台装配 / 就绪条件归一化 / 日志路径） | 通过 | `persistentServiceRunner.test.ts`：9 用例 |
| 完成通知落库接线（来源删除丢弃 / 存在则投递 / 失败如实回报） | 通过 | `serviceNotification.test.ts`：4 用例 |
| 守护进程主体（鉴权 / 列举 / 停止 / 同名替换 / 运行期切模式被拒 / 持久化落盘 / 崩溃恢复） | 通过 | `daemonServer.test.ts`：10 用例（真实进程拉起与停止） |
| 守护进程脚本路径（开发期 / 生产期 / 缺失检测） | 通过 | `brokerPath.test.ts`：6 用例 |
| 能力门控（schema 不含服务参数 / 显式传入被拒 / 工具齐备 / 描述含服务教学） | 通过 | `runCommandServiceGate.test.ts`：6 用例 |
| 常驻服务完成通知豁免对话代次 | 通过 | `ideAsyncJobs.test.ts`：1 用例 |
| 后台任务一律计入齐活判定（无常驻豁免） | 通过 | `asyncJobManagerCore.test.ts`：1 用例 |
| 渲染层常驻服务列表（能力关闭不渲染 / 条目渲染 / 空态 / 错误原因 / 停止动作） | 通过 | `ServiceListPanel.test.tsx`：5 用例 |

### 2.2 端到端层（真实 agent 会话，CDP 驱动）

| 验证点 | 状态 | 证据 |
|---|---|---|
| 守护进程独立启动并提供协议 | 通过 | 独立 Node 子进程启动后写凭据与端口文件；`ping` 请求返回 `{"ok":true,"result":{"op":"ping","projectDir":"..."}}` |
| `run_command` 按名注册常驻服务 | 通过 | agent 实际调用 `{"command":"node -e \"setTimeout(()=>{},60000)\"","name":"e2e-svc"}` → `registered persistent service "e2e-svc" (state=starting, pid=12208, mode=session)` |
| 服务被真实拉起并按预期运行 | 通过 | 守护进程快照 `startedAt=1792578310838` → `exitedAt=1792578370896`（正好 60s，与命令语义一致），`exitCode=0` |
| `service` 工具列举 / 状态 | 通过 | `services:list` → `e2e-svc — starting — up 3s — pid 12208 — session`；`services:status` 同形 |
| 服务日志可读 | 通过 | `services:logs` 返回服务输出（无输出服务返回空串并附「尚未产出输出」提示） |
| **对话重写后服务仍存活** | 通过 | `chat:editResend` 返回 `{"ok":true}` 后，服务进程仍在（`pid=33932 ALIVE`），守护进程快照 `state=starting` 未变 |
| **显式停止后进程释放** | 通过 | `services:stop` → `long-svc — exited`；复查进程列表 → `process released`（无残留） |
| 停止后状态可复查 | 通过 | `services:list`（停止后）→ `long-svc` 状态为 `exited` |
| 渲染层服务列表数据通道可用 | 通过 | `services:capability` → `{"ok":true,"enabled":true}`；`services:list` 经线程标识解析工作区根后返回条目 |
| **常驻服务列表在真实界面中可见** | 通过 | 页面 DOM 检出 `[data-testid="service-list-panel"]`；无服务时显示空态「当前工作区没有常驻服务」 |
| **列表条目渲染完整** | 通过 | 注册 `ui-svc` 后界面条目文本为 `ui-svc running · session · 1m · pid 560 日志 重启 停止`（名称 / 状态 / 模式 / 运行时长 / pid / 三个动作入口） |
| **界面「停止」按钮释放进程** | 通过 | 点击界面「停止」按钮 → 服务进程 `process released`（无残留） |
| **常驻服务完成通知送达模型** | 通过 | 服务自然结束后，对话中出现系统事件消息：`<system-notice>Background job short-svc-… (short-svc) has finished (status: completed). This is a system event, not a new user request.</system-notice>`；守护进程侧 `completions.json` 在回执后清空（`{}`） |
| 能力开关关闭时服务参数不暴露 | 通过 | `runCommandServiceGate.test.ts`：schema 不含 `name` / `ready` / `mode`，显式传入被明确报错 |

## 三、端到端验证中发现并修复的缺陷

以下问题由真实应用验证暴露，均已修复并补充回归用例：

1. **Windows 下 cmd 承载的命令根本没有执行**：`cmd /d /s /c <命令>` 经 Node 默认参数引用后，引号被 cmd 当作自身语法的一部分，进程立即以 0 退出且无任何输出（探针实测：`alive=false exit=0 out="" err=""`）。修复：经 cmd.exe 承载时按原样传参（`windowsVerbatimArguments`），并去掉会剥掉命令内层引号的 `/s`。
2. **注册完成后服务被立刻停掉**：注册用的短生命周期客户端在调用结束即关闭，在场标记随之删除，守护进程判定「无客户端在场」而空闲退出，把受监管服务一并停掉。修复：在场标记语义改为「本应用进程在此作用域内存活」（与连接是否打开无关，随进程消亡失效），注册改用长驻客户端。
3. **陈旧端口文件导致客户端永不拉起守护进程**：客户端只在端口文件缺失时才拉起守护进程，上一次运行残留的端口文件会让它一直连向已死端口。修复：连接失败即尝试拉起；守护进程退出时清理端口文件与租约。
4. **停止服务后孙进程仍存活**：服务命令经 `cmd /c` / `bash -lc` 承载时，真实命令是孙进程，只终止直接子进程会留下它继续占用端口。修复：停止与崩溃恢复均按进程树终止（Windows `taskkill /T`、POSIX 进程组），POSIX 受监管形态改为自成进程组。
5. **服务端无法解析工作区根**：常驻服务 RPC 最初只按窗口标识取工作区根，而窗口未必绑定工作区，导致「no workspace is open」。修复：与对话侧同源——优先用线程归属的工作区根（复用 `resolveThreadWorkspaceRoot`），回落窗口根。
6. **渲染层读错了响应层级**：常驻服务 RPC 的响应体没有内层 `data` 包装，渲染层却按 `response.data.data` 读取，导致面板恒为空态且不渲染。修复：读取层级与响应体形态对齐（`response.data`），并同步修正类型声明。
7. **渲染层请求缺窗口标识**：nodeServer 的 IDE 专用 RPC 需按窗口解析工作区，渲染层请求未带 `yunaWinId` 时服务端直接拒绝。修复：请求体统一经 `buildServiceBody` 补齐窗口标识。

## 三之二、行为变更说明

| 变更 | 说明 | 替代路径 |
|---|---|---|
| **常驻判定改为模型显式声明** | 后台任务通道不再按命令文本形态（`pnpm dev` / `vite` 等）或运行时长阈值豁免齐活判定；一次性命令在对话边界一律终止 | 长活服务改用 `run_command` 带 `name` 注册为常驻服务（跨对话边界存活）；需交互式长活命令用 `pty:true` |
| **Windows 脱离型服务不可用** | 脱离型（`detached`）模式在 Windows 上无法真正脱离应用作业对象（与参考实现同等缺口） | 用 `persist` 模式（跨应用重启存活，由守护进程监管）替代 |

## 四、说明与边界

- 端到端验证在 **Windows + PowerShell 7（conpty）** 环境完成；posix 族的探针语法与进程组终止由单测覆盖，未在真实 posix shell 下复验。
- **Windows 脱离型服务无法真正脱离应用作业对象**：与参考实现同等缺口；脱离型模式在 Windows 上不保证跨应用存活，验证报告中如实标注。
- **作用域目录被手工删除会造成受监管服务成孤儿**：守护进程的崩溃恢复依赖作用域目录内的持久化快照，目录被删则无法回收旧进程（本次验证中出现过一次孤儿进程，已手工清理）。真实使用中不应删除作用域目录。
- **常驻服务完成通知的端到端投递已取证**：服务结束后以系统事件身份（`<system-notice>`）送达模型，回执后守护进程侧的待投递项被清空。
- **`wait` 工具等待服务结束的端到端取证未执行**：等待内核的四种结束形态由单测覆盖；工具面在真实会话中的等待行为待补。
- **本轮已知未实现的能力项**（详见 `docs/omp-parity-yuna-agent-service-daemon.md` 第五节）：PTY 承载、协议级取消、等待工具的消息打断、机器全局作用域、崩溃时合成的完成事件、作用域目录回收、内部 URL 层的常驻服务感知。
- 能力门控开关的**渲染层**接线由 `ServiceListPanel.test.tsx` 覆盖；设置面板开关的持久化路径与既有开关一致（同一 `agent` 域对象）。

## 五、复现命令

```bash
# 1) 启动调试实例并等待就绪
pnpm start:debug:ide
# 等待 node_modules/.cache/yuna-debug/ready-ide.json 出现（mode=ide、cdpPort=9223）

# 2) 静态检查与单测
pnpm run typecheck
pnpm run lint:changed
pnpm run rules:check
npx jest src/main/utils/aiRuntime/ide/services/daemon src/main/utils/aiRuntime/ide/chat/__tests__ --forceExit

# 3) 守护进程独立冒烟（不经应用）
node scripts/... # 见 docs/yuna-agent-service-daemon-cdp-verification.md 第五节

# 4) CDP 驱动
node scripts/cdp-driver.mjs --port 9223
# 常驻服务 RPC 直连：http://localhost:13114/api/ide/service/rpc
```
