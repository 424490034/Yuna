# 第八期 V1：worker bundle 19.x 兼容验证

> 范围：隔离 staging 中验证 `@oh-my-pi/pi-coding-agent` 18.20.2 / 19.0.1 / 19.1.0 的 worker 握手、工具清单、RPC ping、当前平台 `pi-natives` addon 与 daemon 入口。
> 结论：**19.0.1 通过；19.1.0 被上游发布包缺陷阻断**。生产 bundle 继续固定 18.20.2，本次仅落地新旧 daemon 入口兼容分派，不做版本升级。

## 1. 环境

| 项 | 值 |
|---|---|
| 平台 | Windows x64 |
| Node | v24.13.0 |
| Bun（验证用） | 1.4.5（临时目录安装，不进入仓库） |
| 验证日期 | 2026-11-22 |
| 隔离目录 | `%TEMP%\opencode\omp1901-staging`、`%TEMP%\opencode\omp1820-staging`、`%TEMP%\opencode\omp19-staging` |

## 2. 版本矩阵

| 版本 | 根入口导入 | 当前平台 `pi-natives` | worker 构建 | ready 握手 | ping RPC | daemon 入口 |
|---|---|---|---|---|---|---|
| 18.20.2 | 通过 | 通过 | 通过（33.11 MB） | 通过 | 通过 | `launch/broker` 存在 |
| 19.0.1 | 通过 | 通过 | 通过（33.99 MB） | 通过 | 通过 | `daemon/server` 存在 |
| 19.1.0 | **失败** | 通过 | 未继续 | 未继续 | 未继续 | 未继续 |

## 3. 19.1.0 首个断点

命令：

```powershell
bun root-import.mjs
```

输出：

```text
error: Cannot find module '../../../../../browser-relay/extension/messages' from
'...\node_modules\@oh-my-pi\pi-coding-agent\src\tools\browser\relay\native-host-manifest.ts'
```

定位：`src/tools/browser/relay/native-host-manifest.ts` 引用了发布包不存在的仓库相对路径 `browser-relay/extension/messages`。该文件是 19.1.0 新增，19.0.x 无此文件。
影响：根入口 `@oh-my-pi/pi-coding-agent` 无法导入，worker 无法完成握手；`pi-natives` 子包本身可加载，但不足以绕过根入口。属于上游发布包缺陷，不在本仓修复。

## 4. 19.0.1 通过证据

worker 构建：

```text
Bundled 3923 modules in 2908ms
ideToolWorker.js       33.99 MB
ideTabWorkerEntry.js   19.0 MB
```

握手与 RPC：

```text
READY version=19.0.1 tools=read,security_scan,bash,edit,ast_grep,ast_edit,ask,debug,eval,github,glob,grep,find,lsp,checkpoint,rewind,context_notes,new_context,task,wait,todo,web_search,write,memory_edit,retain,recall,reflect,learn,manage_skill,browser,computer
PING_OK
```

原生 addon（`pi-natives-win32-x64@19.0.1`）：

```json
{"hash":"8DB0","diff":[{"value":"hello world\n","count":1,"added":false,"removed":false}]}
```

daemon 入口（选择器 `__omp_worker_daemon`）：

```text
[ide-tool-worker][dispatch] 派发到 __omp_worker_daemon
[ide-tool-worker][dispatch] daemon host 启动
```

## 5. 18.20.2 回退验证

```text
READY version=18.20.2 tools=read,security_scan,bash,edit,ast_grep,ast_edit,ask,debug,ida,eval,github,glob,grep,find,lsp,checkpoint,rewind,context_notes,new_context,task,wait,todo,web_search,write,memory_edit,retain,recall,reflect,learn,manage_skill,browser,computer
PING_OK
```

选择器 `__omp_worker_daemon_broker` 进入旧 broker 分派，`launch/broker` 存在；旧 bundle 行为不变。

## 6. 已落地改造

`src/main/utils/ai/tools/ide/worker/ideToolWorker.ts`：

- 同时识别 `__omp_worker_daemon`（新）与 `__omp_worker_daemon_broker`（旧）。
- 新选择器优先 `daemon/server`，失败回退 `launch/broker`；旧选择器相反。
- 两个入口都不可用时明确失败（退出码 1），不再把守护进程请求误当普通 worker 启动。
- 两处 import 均置于 try/catch 内，Bun 对缺失子路径保留运行时解析，18/19 两版均可构建。

`ideToolVendor.d.ts` 增加 `daemon/server` 最小声明，主仓不引入引擎依赖树。

## 7. 结论与风险

- **不升级版本**：19.1.0 被上游包缺陷阻断；19.0.1 虽通过，但不是设计锁定目标，暂不替换生产 bundle，保留 18.20.2 回退。
- **可升级条件**：上游修复 `native-host-manifest.ts` 的发布路径后，按 45-19.2 清单把 `build/ide-tool-poc/package.json` 升到 19.1.0，重新 `bun install`/构建并复跑本证据中的握手与 native 调用。
- **风险**：19.x 工具清单新增/移除（如 `ida` 消失、`dsm` 相关能力进入）会改变模型可见工具，需与 P8-06 一并验收；`pi-natives` ABI 必须同版本升级，禁止 JS 包与 native 包版本错配。
