# 模型自主调试 SOP（pnpm start:debug）

> 目的：让 AI 模型在本仓库内形成「自主开发 -> 自主调试前端 -> 自主调试后端 -> 自主验证」的闭环。
> 本链路仅用于开发态调试，不进入产品打包链路。

## 一、启动调试会话

```bash
pnpm start:debug
```

该命令为长驻进程，stdout/stderr 重定向到根目录 `output-debug.txt`（已 gitignore）。模型应以非阻塞方式启动，随后通过读取该文件观察构建进度。

脚本注入的环境变量：

| 环境变量 | 默认值 | 作用 |
| -------- | ------ | ---- |
| `YUNA_DEBUG_CDP_PORT` | 9222 | 渲染进程 CDP 远程调试端口 |
| `YUNA_DEBUG_INSPECT_PORT` | 9229 | 主进程 Node Inspector 端口 |
| `YUNA_DEBUG_USER_DATA` | `node_modules/.cache/yuna-debug-userdata` | 隔离 userData，避免与日常实例单实例锁冲突 |

调试实例可与开发者正在运行的 `pnpm dev` 实例并行：userData 隔离、单实例锁独立、nodeServer 端口被占时自动 +1 漂移。

### IDE 专属调试会话（pnpm start:debug:ide）

```bash
pnpm start:debug:ide
```

面向 IDE 窗口（`packages/ide`）的自动化测试场景：**不启动主窗口**，仅拉起 IDE 窗口并做最小化后端初始化，降低启动开销。与 `pnpm start:debug` 完全隔离，**可同时并行运行**。

| 环境变量 | 默认值 | 作用 |
| -------- | ------ | ---- |
| `YUNA_DEBUG_CDP_PORT` | 9223 | IDE 窗口 CDP 远程调试端口 |
| `YUNA_DEBUG_INSPECT_PORT` | 9230 | 主进程 Node Inspector 端口 |
| `YUNA_DEBUG_USER_DATA` | `node_modules/.cache/yuna-debug-userdata-ide` | 独立 userData（单实例锁隔离，保证两套会话可并行） |
| `YUNA_DEBUG_STARTUP` | `ide` | 启动模式：仅启动 IDE 窗口 |

与主窗口会话的差异：

| 项目 | start:debug | start:debug:ide |
| ---- | ----------- | --------------- |
| 主窗口 | 启动 | **不启动** |
| 就绪标记文件 | `ready.json` | `ready-ide.json`（`mode` 字段为 `ide`） |
| stdout 日志 | `output-debug.txt` | `output-debug-ide.txt` |
| 保留的后端链路 | 全量 | 程序目录 + DB + nodeServer(Express) + OTel trace + BinaryManager + Gateway |
| 跳过的主窗口链路 | — | 托盘、全局快捷键、菜单、自动更新器、Aria2、知识库恢复、桌面壁纸/GameMode |

会话生命周期：关闭 IDE 窗口即退出应用（释放 nodeServer 端口）；主进程改动仍由 vite 构建完成回调触发 electronmon 优雅重启，语义与主窗口会话一致。

CDP 驱动脚本需显式指定端口：

```bash
node scripts/cdp-driver.mjs list --port 9223
node scripts/cdp-driver.mjs analyze --port 9223
```

## 二、就绪探测（ready.json）

启动后轮询以下文件：

```
node_modules/.cache/yuna-debug/ready.json
```

字段说明：

| 字段 | 含义 |
| ---- | ---- |
| `pid` | Electron 主进程 PID，可用于存活校验 |
| `mode` | 会话模式：`main`（主窗口会话） / `ide`（IDE 专属会话） |
| `cdpPort` | 渲染进程 CDP 端口 |
| `inspectPort` | 主进程 Inspector 端口 |
| `servePort` | nodeServer 实际监听端口（可能因端口占用而漂移，以此为准） |
| `startedAt` | 就绪时间（ISO 格式） |

> IDE 专属调试会话（`pnpm start:debug:ide`）的就绪标记写为同目录的 `ready-ide.json`，字段结构相同，两类会话并行时各自独立。

判定规则：

- 文件存在 = 调试会话就绪
- 主进程重启窗口期文件会短暂消失（旧进程被硬终止后由新进程启动早期清除、新进程监听成功后重写），消失再出现即重启完成
- 一次源码改动可能触发连续两次重启（watch 双重建各触发一次），ready.json 的 `pid` 会先后更新两次；轮询时建议等待 `pid` 连续多次采样不变（约 5 秒）再发起连接
- 怀疑崩溃残留时，可用 `tasklist /FI "PID eq <pid>"` 校验进程存活
- 会话被外部强杀（强制终止进程树）时会残留文件，下次启动时 vite 会自动清除，不影响轮询

## 三、前端（渲染进程）调试

**推荐方式：仓库内置零依赖驱动脚本 `scripts/cdp-driver.mjs`**（Node ≥ 22 自带 WebSocket/fetch），
直接附加到 Electron 的 CDP 端口，不依赖外部 MCP 配置：

| 子命令 | 用途 |
| ------ | ---- |
| `list` | 枚举窗口 target（多窗口发现） |
| `analyze` | 页面分析：标题/URL/正文/按钮/输入框/链接统计与可见元素文本 |
| `snapshot` | 可访问性快照：可交互元素缩进树 |
| `screenshot <path>` | 截图保存 PNG（默认 `node_modules/.cache/yuna-debug/screen.png`） |
| `click "tag:text 文本"` / `click "css选择器"` | 点击元素（文本支持 title/aria-label 匹配） |
| `fill "选择器" "文本"` | 填表（兼容 React 受控组件与 contenteditable 输入区） |
| `eval "表达式"` | 执行任意 JS 并返回结果 |
| `wait <ms>` | 等待（HMR 生效 / 界面加载） |

> `--port` / `--target` 可选参数须置于子命令之后（如 `node scripts/cdp-driver.mjs analyze --port 9222`）。
> PowerShell 中 CSS 选择器含双引号时用单引号包裹整个参数（如 `node scripts/cdp-driver.mjs click 'input[placeholder="搜索"]'`）。

```bash
node scripts/cdp-driver.mjs analyze
node scripts/cdp-driver.mjs click "button:text 新建会话"
node scripts/cdp-driver.mjs fill "[contenteditable]" "你好"
node scripts/cdp-driver.mjs screenshot node_modules/.cache/yuna-debug/screen.png
```

注意事项（实测经验）：

- **首次加载偶发空白**：应用启动后偶发渲染层停在 `interactive`（React 未挂载，`analyze` 返回空 UI）；此时执行 `node scripts/cdp-driver.mjs eval "location.reload()"` 并 `wait` 数秒即可恢复，属应用启动时序偶发问题
- **click 覆盖范围**：click 使用 CDP 真实鼠标事件（坐标点击），兼容 antd 等依赖指针事件的组件；但本应用为定制化桌面 UI，个别控件（历史会话侧栏、桌面搜索框等）可能被遮挡或需特殊事件序列而点击无效，此时用 `eval` 读取/调用其状态逻辑兜底
- `click "tag:text 文本"` 的文本匹配覆盖 `innerText` / `title` / `aria-label`

Chrome DevTools MCP（`list_pages` / `take_snapshot` / `evaluate_script` 等）仅在 MCP 配置指向 9222 时才能驱动真实窗口；
若 MCP 连接到独立浏览器（`list_pages` 仅见 about:blank），请改用上面的脚本。

渲染层代码（`src/renderer`）改动经 vite HMR 即时生效，无需重启会话。

## 四、后端（主进程 / nodeServer）调试

四个通道按需组合：

1. **stdout 日志通道**：读 `output-debug.txt`，含 vite 构建日志、Electron 进程输出、morgan HTTP 访问日志与未捕获崩溃堆栈。
2. **electron-log 通道**：读 `node_modules/.cache/yuna-debug-userdata/logs/main.log`，含主进程结构化持久日志。
3. **Inspector 通道**：连接 `localhost:9229`（Node Inspector 协议），可断点、单步、查看调用栈；也可用 `chrome://inspect` 或任意 CDP Client attach。
4. **HTTP 通道**：nodeServer 为 Express 服务，直接请求实际接口验证 handler 逻辑：

```bash
curl http://127.0.0.1:<servePort>/api/<路由>
```

`servePort` 以 ready.json 为准；`/api` 路由受内网回环校验保护，本机请求可正常访问。

RPC 调用约定（避坑）：

- **所有业务 RPC 路由统一挂在 `/api` 前缀下**（渲染层 axios `baseURL` 已自动携带）；裸路径直连必 404，如 `POST /ide/chat/rpc` 会 404，正确写法为 `POST /api/ide/chat/rpc`
- RPC 请求体为统一信封：`{ "action": "<动作名>", "args": [<按位入参>], "yunaWinId": "<窗口身份，部分动作可省略>" }`
- 实测示例（IDE 内置 agent 对话 RPC，路由常量定义见 `src/main/utils/nodeServer/consts/router.ts` 的 `NodeIPCServerUrl`）：

```bash
curl -X POST http://127.0.0.1:13114/api/ide/chat/rpc \
  -H "Content-Type: application/json" \
  -d '{"action":"threads:listLight","args":[{}],"yunaWinId":""}'
```

- 探测服务是否存活时不要用 `/api/health`（无此路由），改用任一真实 RPC 的 `threads:listLight` 等轻量动作
- **`chat:send` 必须携带真实 `yunaWinId`，否则轮内按窗口路由的交互事件（`tool_approval_request` 等）推不到渲染层**：表现为消息流正常展示、但审批卡/提问卡等单实例 UI 状态不渲染（事件按发起轮保存的 `yunaWinId` 定向推送，空值即丢失）。正确做法是先从 CDP 读取真实窗口身份再发起：

```bash
node scripts/cdp-driver.mjs eval --port 9223 "new URLSearchParams(location.search).get('yunaWinId')"
```

  实测案例（2026-09-17 审批无超时语义验证）：用空 `yunaWinId` 派发子任务，主进程 `chat:pendingInteractions` 可见审批挂起、但 DOM 中无审批卡，曾误判为 UI 未刷新；改用真实 `yunaWinId` 重新派发后审批卡正常渲染。**验证涉及 UI 展示的交互门时，主进程状态与 DOM 必须双重取证，缺一不可**
- **审批门设计语义（对齐 Async `toolApprovalGate`）**：审批等待器无时间超时——后台子任务发起审批后需一直等待用户操作，哪怕长时间无响应也不得自动拒绝/清理（超时兜底 `SUB_AGENT_APPROVAL_TIMEOUT_MS` 与 `approval_timeout` 事件已全链路移除）；等待器仅在用户响应、轮次 signal 中止、子任务终态对账（`resolveApprovalWaitersForAgent`）时释放

主进程逻辑层修改遵循 TDD：优先补 `pnpm test -- <测试文件路径>` 单测，再进行运行时验证。

## 五、主进程改动与重启语义

- 修改 `src/main` 下代码 -> vite 重新构建 `dist-electron/main` -> 构建完成回调（onstart）中主动调用 electronmon 的 `restart()`：先终止旧进程，**等待其 exit 事件后再拉起新进程**加载新产物（消除新实例与旧进程的单实例互斥量竞争）
- 重启时序由构建完成事件驱动，不在构建中途重启，避免加载未写完整的 chunk 导致应用崩溃挂死
- Windows 上终止为硬终止（TerminateProcess），渲染层与开发服务器之间的 TCP 连接会被内核重置；vite.config.ts 内置了连接中断类 socket 错误的兜底（`[yuna-dev-guard]` 日志），防止开发进程因未处理的 `ECONNRESET` 崩溃
- 重启后 CDP / Inspector 连接需重连；ready.json 消失再出现即代表重启完成
- preload 改动经构建完成回调触发窗口刷新（reload）；渲染层改动走 HMR，均不重启主进程

## 六、会话收尾与状态重置

- 停止调试：终止 `pnpm start:debug` 进程即可（正常终止时 vite 退出钩子会关闭托管的 Electron 并删除 ready.json；外部强杀进程树时 Electron 与 ready.json 由下次启动自动清理）
- 重置调试数据：删除 `node_modules/.cache/yuna-debug-userdata` 目录（含调试实例的 store、数据库与日志）

## 七、典型自主测试回路

1. 非阻塞启动 `pnpm start:debug`，轮询 ready.json 等待就绪（`pid` 连续两次采样不变）
2. 窗口发现与页面分析：`node scripts/cdp-driver.mjs list` → `analyze` → `snapshot`，识别可交互元素与功能入口
3. 视觉验证：`screenshot` 保存 PNG 后对比期望样式
4. 功能调用：`click` / `fill` / `eval` 操作真实界面，触发后端请求
5. 副作用验证：读 `output-debug.txt` 与 `node_modules/.cache/yuna-debug-userdata/logs/main.log`（后端是否收到请求、有无报错）
6. 前端问题：改渲染层代码 → HMR 生效 → 重新 `analyze` / `screenshot` 复验
7. 后端问题：改主进程代码 → 自动优雅重启 → ready.json 消失再出现 → 重新 `list` 连接新窗口复验；优先补 `pnpm test -- <测试文件路径>` 单测
8. 每次修改后按项目规范执行指定文件的 eslint / typecheck，最后统一运行相关单测
