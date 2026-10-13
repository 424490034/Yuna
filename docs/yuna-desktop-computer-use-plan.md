# yuna 桌面电脑控制（Computer Use）技术方案

> 日期：2026-10-10
> 状态：**方案待评审**（未进入编码，未创建任何源码文件）
> 前置文档：
> - [yuna-software-agent-mcp-feasibility.md](./yuna-software-agent-mcp-feasibility.md)（选型调研：专业软件走「插件桥 + MCP」，通用桌面控制定位 Phase 3 兜底）
> - [oh-my-pi-tool-integration-plan.md](./oh-my-pi-tool-integration-plan.md)（omp 工具通道现状：捆绑 Bun worker + 工具级 JSONL RPC）
> - [oh-my-pi-tool-port-feasibility.md](./oh-my-pi-tool-port-feasibility.md)（原生层与运行时约束）
>
> **已确认方向（用户拍板）**：目标场景 = 通用桌面自动化兜底；接入形态 = 路线 1 工具级融合；平台范围 = Windows + macOS。
>
> **结论先行**：可行。桌面控制的 Rust 原生层（`DesktopSession`）**已随现有 omp 产物打包分发**，零成本复用；真正的工作是在现有 omp worker 通道内新增一条 computer 工具族，并**只搬运 `capabilities / call / close` 三路**（不引入 Eval 运行时），macOS 额外补 TCC 权限引导链路。

---

## 一、目标与非目标

### 1.1 目标（Phase 1）

让 yuna 的 IDE agent 能感知并操作**本机桌面**：枚举显示器与窗口、截屏、按像素执行鼠标键盘输入、读取无障碍（AX）树并按语义点击/输入，全部经 yuna 既有审批门与文件徽标体系暴露。

### 1.2 非目标（Phase 1 明确不做）

| 不做 | 原因 |
|------|------|
| `computer.run`（跑 JS/Python 脚本串多步） | 需要 Eval 运行时 + prelude 桥，yuna 无此承载面（详见 §三 D1） |
| 专业软件（CAD/PS）的工程级控制 | 自绘 UI 拿不到语义，已由选型报告排除，走插件桥 + MCP |
| Linux 支持 | omp 发布形态 Wayland `capture:false`，X11 需另行验证；本方案仅落 Win/mac |
| 前台控制租约（`control.acquire`） | 交互复杂度高，排在 Phase 2（见 §八） |

---

## 二、现状事实（逐项实读依据）

### 2.1 原生层：已随包分发，零成本复用

| 事实 | 依据（实读） |
|------|-------------|
| 桌面绑定已随 yuna 分发 | `build/omp/vendor/@oh-my-pi/pi-natives/native/desktop.js`、`desktop-adapter.js`、`desktop.d.ts` |
| 官方导出子路径 | `@oh-my-pi/pi-natives` 的 `package.json#exports` 含 `"./desktop"` |
| win32 二进制已分发 | `build/omp/vendor/@oh-my-pi/pi-natives-win32-x64/pi_natives.win32-x64-baseline.node` |
| loader ABI 校验含桌面符号 | `packages/natives/native/loader-state.js` 校验 `bindings.DesktopSession.prototype.{capture,execute,close}` |
| 打包已注册 | `package.json#build.extraResources`：`build/omp/dist/` → `omp/`、`build/omp/vendor/` → `omp/node_modules/` |
| 运行时按需加载且不降级 | `native/desktop.js` 的 `createDesktopSession` 懒加载；`desktop-adapter.js` 在缺方法时**直接抛错，不做降级模拟** |

> 结论：**无需编译 Rust、无需新增打包体积、无需改 `scripts/bundle-omp.mjs`**。

### 2.2 通道：omp worker 外壳可直接复用

| 能力 | 位置 |
|------|------|
| JSONL RPC 帧与解析器 | `src/main/utils/ai/tools/omp/protocol.ts`（现有 `call/describe/dispose/cancel/ping`，白名单 `OMP_TOOL_NAMES` = read/write/edit/grep/glob） |
| 常驻 Bun worker | `src/main/utils/ai/tools/omp/worker/ompWorker.ts`（`BUILTIN_TOOLS[toolName]` 取工厂） |
| 子进程客户端 | `src/main/utils/ai/tools/omp/OmpWorkerClient.ts`（崩溃重启 / 超时 / cancel / 会话 LRU） |
| 客户端共享类型与最小 env | `src/main/utils/ai/tools/omp/clientTypes.ts`（`OMP_WORKER_ENV_KEYS`） |
| IDE 工具集组装点 | `src/main/utils/aiRuntime/ide/chat/ideChatService.ts` 的 `buildIdeToolSet`（L2862 起） |
| 上游工具适配范式 | `src/main/utils/aiRuntime/ide/chat/ideOmpTools.ts`（白名单校验 + 审批门复用 + 写前快照 + 触碰徽标） |

### 2.3 审批门：现成且可直接映射

`src/main/utils/aiRuntime/ide/chat/agentApprovalCore.ts` 提供：
- 权限规则引擎：`resolveToolPermissionFromRules`（deny > ask > allow，无匹配 → delegate）
- 工具名与内容匹配：`toolNameMatches` / `ruleContentMatches`（Bash 匹配命令、写工具匹配路径、**其余工具按 JSON 子串匹配**）
- 默认闸门：`shouldGateShellCommand`（三档 shell 策略）、`shouldGateWriteTool`
- 审批卡语义：`resolveApprovalUiKind`（shell / write 两态）

### 2.4 平台与打包现状

| 项 | 现状 |
|----|------|
| 打包目标 | `package.json#build.mac.target = arm64 + x64`；`win.target = nsis` |
| macOS 签名 | `hardenedRuntime: true`，`entitlements` / `entitlementsInherit` 均指向 `assets/entitlements.mac.plist` |
| macOS 现有 entitlements | 仅 `com.apple.security.cs.allow-jit`、`allow-unsigned-executable-memory`（**无屏幕录制/辅助功能相关**） |
| macOS `extendInfo` | 未配置 |
| 既有桌面/截图能力（会重叠） | `src/main/utils/native/capture.ts`（`enumerateWindows`）、`src/main/utils/nodeServer/server/screenshot/{capture,displays,windows,save,cancel}.ts`、`native/clipboard.ts` |

---

## 三、关键设计决策

### D1（核心）：只搬运 `call` 路，不引入 Eval 运行时

上游 computer 工具的 `action` 有四种：`run | call | capabilities | close`。

- `run` 要在持久 JS/Python 会话里执行代码，依赖 `__omp_prelude__` 桥与 `computer` 全局对象；
- **yuna 没有通用 Eval / 代码执行工具**（`src/main/utils/aiRuntime/core/tools/builtins/` 无 eval 类工具；IDE 工具集亦无）；
- 而 `action: "call"` 是**直调白名单方法表**（上游 `tools/computer/call.ts` 的 `DESKTOP_METHODS` / `WINDOW_METHODS` / `DISPLAY_METHODS` / `ELEMENT_METHODS`，每项标注 `read` / `exec`），**完全不依赖 Eval**。

**决策**：Phase 1 只实现 `capabilities | call | close`。调用粒度从「一段脚本串多步」变为「一次一个动作」——这与 yuna 的逐动作审批门更契合。`run` 留待 Phase 3（且需先评估是否值得引入 Eval 子系统）。

**附带收益**：`call.ts` 的方法表是**纯数据**（方法名 → read/exec），可直接照搬，是审批分级的现成权威。

### D2：复用现有 omp worker，不新建独立 worker

理由：崩溃重启 / 超时 / cancel / 会话 LRU / 打包链路全现成（§2.2）。新增内容集中为「新帧 op + computer 会话管理 + 方法分发」。

风险与对策：computer 是**单活跃 run + 长时持锁**语义（上游 supervisor 亦如此），需与 worker 现有并发模型隔离——见 D6。

### D3：模型可见形态 = 单工具 + action 枚举

沿用上游形态，暴露一个 `computer` 工具，参数 `action: 'capabilities' | 'call' | 'close'`，`call` 携带 `chain`（方法调用序列）。不拆成几十个独立工具，避免工具集膨胀与提示词冗余。

### D4：审批映射（read / exec 两档）

| 档位 | 内容 | 审批语义 |
|------|------|---------|
| read | `capabilities` / `displays` / `display` / `windows` / `window` / `focusedWindow` / `screenshot` / `zoom` / `elementAt` / `focusedElement` / `ref` / `clipboard.read` / `control.state` / `apps.list` / 元素 `value·bounds·attributes·actions·parent·children` / 窗口 `observe·ax·find·menu.items` | 只读放行（受 `toolPermissionRules` 管控） |
| exec | `click` / `doubleClick` / `move` / `drag` / `scroll` / `type` / `press` / `holdKeys` / `holdMouse` / `clipboard.write` / `menu.select` / `raise` / `bringToCurrentSpace` / `apps.open` / `control.acquire` / `control.release` / 元素 `setValue·perform·press·focus` | 走审批门（`delegate` → 交互卡） |

分级依据直接取上游 `call.ts` 的四张表（已实读，逐方法标注）。

### D5：坐标帧语义（照搬，不自行简化）

- 指针 `x, y` = **最近一次同目标全屏截图**中的像素；
- `zoom` 使用该帧内的矩形、**不改变帧**，后续输入仍按全屏帧坐标；
- AX 坐标为**平台原生全局坐标**（Windows 物理像素）；
- **两套坐标禁止混用**（上游 `<rules>` 明确）。

Phase 1 采用「每次动作前的截图即当前帧」的保守实现，避免引入跨调用帧管理。

### D6：单活跃 run + 中止语义

同一时刻只允许一个 computer 调用在执行；重叠时返回明确错误（上游为 `Computer worker is busy`）。中止走 worker 现有 `cancel` 帧；**computer 会话在中断/超时后需重置坐标帧与 AX ref**（上游 `StaleRef` 语义）。

### D7：与既有截图/原生能力的关系（**待确认**）

现状存在两套重叠能力：
- yuna 自研：`native/capture`（窗口枚举）+ `nodeServer/server/screenshot/*`（UI 截图域）+ `native/clipboard`
- 上游 computer：`DesktopSession`（捕获 + 输入 + AX + 菜单 + 剪贴板）

**建议**：computer 作为**模型面向的唯一入口**；`screenshot/` domain 保留给 UI 交互（截图工具）与渲染层既有调用，**底层后续再评估统一**。第一阶段不合并，避免回归面扩大。

### D8：平台权限

- **Windows**：Win32 捕获 + UIA，无授权弹窗；但目标进程若以更高权限（管理员）运行，UIA/输入受 UIPI 限制（见 §十）。
- **macOS**：屏幕录制与辅助功能均为 **TCC 运行时权限**（不是 entitlement），需要引导链路，见 §六。

---

## 四、目标架构

```
┌─ Electron 主进程 (Node) ─────────────────────────────────────────┐
│  buildIdeToolSet (ideChatService)                                │
│   └─ computer 工具（aiTool, action: capabilities|call|close）     │
│        ├─ 审批：read/exec 分级 → agentApprovalCore               │
│        └─ 结果：文本 + （截图）图像块                              │
│  OmpWorkerClient（复用：崩溃重启 / 超时 / cancel / LRU）          │
└──────────────┬───────────────────────────────────────────────────┘
               │ stdin/stdout JSONL（新增 computer 帧）
┌─ 常驻 Bun worker（捆绑 Bun，复用 resources/omp/omp-worker.js）──┐
│  import { DesktopSession } from '@oh-my-pi/pi-natives/desktop'   │
│   ├─ ComputerSession（单活跃 run 守卫 + 坐标帧 + AX ref 生命周期）│
│   ├─ 方法分发（照搬 call.ts 表 + chain 校验）                    │
│   └─ 截图落 os.tmpdir()，路径回传（图像块由主进程读取并转 base64）│
└──────────────────────────────────────────────────────────────────┘
```

**新增/改动文件（预估，Phase 1）**

| 文件 | 改动 |
|------|------|
| `src/main/utils/ai/tools/omp/protocol.ts` | 新增 computer 帧类型与校验（`op: 'computer'` + 结果帧） |
| `src/main/utils/ai/tools/omp/worker/ompWorker.ts` | 挂载 computer 处理器（会话 + 分发） |
| `src/main/utils/ai/tools/omp/worker/computer*.ts`（新增） | 会话管理 + 方法表 + 分发 + 截图落盘 |
| `src/main/utils/ai/tools/omp/OmpWorkerClient.ts` | 新增 computer 调用方法（复用既有超时/取消） |
| `src/main/utils/aiRuntime/ide/chat/computerTool.ts`（新增） | IDE 侧 aiTool 包装（审批 + 图像块 + 路径白名单无关） |
| `src/main/utils/aiRuntime/ide/chat/ideChatService.ts` | `buildIdeToolSet` 注册 computer 工具（受开关控制） |
| 提示词资源 | 搬运并**脱敏改写**上游 `prompts/tools/computer.md` 的规则与安全语义 |

---

## 五、契约设计

### 5.1 模型可见工具（草案）

```ts
computer({
  action: 'capabilities' | 'call' | 'close',
  chain?: Array<{ method: string; args?: unknown[] }>,  // action='call' 必填，1~2 步
})
```

- `chain` 最多 2 步（一层 handle 跳转），与上游 `validateChain` 一致（上游注释指明更长序列改用 `run`，本方案不支持 `run`）。
- 结果：文本（结构化值 / 错误）+ 截图为图像块。

### 5.2 RPC 帧扩展（草案）

```ts
// 主进程 → worker
{ op: 'computer', id, sessionKey, action, chain?, timeoutMs? }
// worker → 主进程（复用既有 ok/error/update 帧形状）
{ type: 'ok', id, result: { text, imagePath?, width?, height?, coordinateWidth?, coordinateHeight? } }
```

复用现有 `OmpJsonlParser` / `encodeOmpFrame` / 错误码（`TIMEOUT` / `CANCELLED` / `TOOL_ERROR`）。

### 5.3 方法分发

worker 内持 `NativeDesktopSession`（上游 `worker.ts` L48-95 的接口面，约 40 个方法）：

- `capabilities` → `session.capabilities`
- `call` → 按 `chain[0].method` 查表分发；命中 `window`/`display`/`ref` 时解析 handle，再执行 `chain[1]`
- `close` → `session.close()`

**关键工作**：`call.ts` 的 facade 方法名（`windows()` / `screenshot()` / `click(x, y)`）与 `NativeDesktopSession` 的会话方法名（`listWindows()` / `capture(target)` / `click(target, x, y)`）**不同构**，需要一层映射（含 target 解析、默认参数、错误归一）。这是 Phase 1 的主要代码量所在。

### 5.4 审批分级表

直接照搬 §三 D4 的四张表；`exec` 类进审批门，`read` 类受规则引擎管控。

---

## 六、平台差异与权限

### 6.1 Windows

- 捕获：Win32 窗口/屏幕捕获；输入：Win32 `SendInput` 级注入；语义：UI Automation。
- 无授权弹窗；坐标统一物理像素。
- 限制：目标进程权限更高时受 UIPI 限制（见 §十）。

### 6.2 macOS（需新增权限引导链路）

| 项 | 做法 |
|----|------|
| 屏幕录制 | 检测 `systemPreferences.getMediaAccessStatus('screen')`；未授权时引导用户到「系统设置 → 隐私与安全性 → 屏幕录制」并提示重启应用 |
| 辅助功能 | 检测 `systemPreferences.isTrustedAccessibilityClient(false)`；未授权时以 `prompt: true` 触发系统提示，并引导到「隐私与安全性 → 辅助功能」 |
| Info.plist | 需**实测确认**是否需要 `build.mac.extendInfo` 补用途描述（TCC 按 responsible process 归属，**子进程归属行为需实测**） |
| 打包 | `hardenedRuntime: true` 下 AX 注入是否受额外约束需实测 |

> ⚠️ 关键未知：Bun 子进程调用 ScreenCaptureKit / AX 时，TCC 授权对象是 yuna 主 app 还是子进程自身。**必须在 POC 中实测**（§八 Phase 0）。

---

## 七、与既有能力的关系（收敛建议）

见 §三 D7。补充原则：
- **不删除**任何既有 `screenshot/` domain 路由与 `native/capture`，避免 UI 场景回归；
- computer 工具**不复用** `screenshot/` domain 的 IPC（它服务于渲染层 UI），直接经 worker → `DesktopSession`；
- 若后续确认收敛，再单独立项（涉及渲染层调用面）。

---

## 八、分阶段实施

### Phase 0：POC（fail-loud，第一道门）

在 worker 内跑通：`import { DesktopSession } from '@oh-my-pi/pi-natives/desktop'` → 构造 session → `capabilities()` 输出 → `listWindows()` → `capture()` 出 PNG → `click()` / `typeText()` 生效。

**判据（任一失败即停下重评）**：
1. win32 addon 能否加载 `DesktopSession`（`pi_natives.win32-x64-baseline.node` 是否含该符号）；
2. `capabilities()` 在 win32 回报的 `capture / input / ax / background_window_input` 是否为真；
3. `capture()` 能否产出有效 PNG；
4. `click/typeText` 是否真实生效；
5. macOS：TCC 授权对象归属（§六）。

### Phase 1：只读 + 基础输入

`capabilities` / read 类方法（`displays/windows/window/focusedWindow/screenshot/zoom`）/ exec 类输入（`click/move/drag/scroll/type/press`）→ 单 `computer` 工具进 IDE 工具集 + 审批映射 + 提示词。

### Phase 2：语义与租约

AX 元素族（`observe/ax/find/ref/elementAt/focusedElement` + 元素动作）、`menu.items/select`、`apps.list/open`、`control.acquire/release/state`（含前台确认 UI）。

### Phase 3（可选）：`run`

需先评估是否值得引入 Eval 运行时；否则长期不做。

---

## 九、测试点（jest）与验收

| 层 | 用例 |
|----|------|
| 协议 | computer 帧编解码、半包/粘包、超时、cancel、错误码 |
| worker 分发 | 方法表查表正确性（read/exec 归属）、`chain` 长度与未知方法拒绝、handle 跳转解析、单活跃 run 守卫 |
| 会话生命周期 | 中止后坐标帧/AX ref 重置、`close` 后调用失败、LRU 淘汰 |
| 审批映射 | read 类不进审批门、exec 类进审批门、规则引擎 deny/allow 命中、`avoidPrompt` 时降级 deny |
| IDE 工具包装 | 结果文本 + 图像块形态、错误文本透传、开关关闭时不注册 |
| 集成冒烟（真实 Bun + 真实 addon） | win32：capabilities/捕获/输入；CMake 风格的 fail-loud 断言 |
| 实机验收（CDP，按 docs/agent-debug.md） | 真实模型调用 `computer`：screenshot → click → 复检；审批卡渲染与拒绝路径；中止恢复 |

---

## 十、风险与对策

| 风险 | 等级 | 对策 |
|------|------|------|
| win32 addon 缺 `DesktopSession` 符号或后端不可用 | 高 | Phase 0 第一项 fail-loud；失败则回退「自研 native 扩展」（路线 3） |
| macOS TCC 授权对象不确定（子进程 vs 主 app） | 高 | POC 实测；必要时改由主进程做捕获、worker 只做输入 |
| 上游 `pi-natives` 版本升级漂移（desktop ABI 变化） | 中 | 版本锁定（沿用既有 `@oh-my-pi/*` 锁定策略）+ 冒烟套件门禁 |
| 单活跃 run 与 worker 并发模型冲突 | 中 | 明确 busy 错误语义 + 独立队列；长任务超时终止后重置会话 |
| UIPI（目标进程高权限）导致输入/AX 静默无效 | 中 | `capabilities()` 探测 + 动作后复检；错误显式上报，不静默重试 |
| 截图大图进入上下文导致 token 膨胀 | 中 | 沿用上游坐标安全上限思路（按模型能力限制最大边长）；`silent` 选项控制是否回图 |
| 与既有 screenshot domain 重叠引发维护分叉 | 低 | §七 原则：不删不改、单独立项收敛 |
| 提示词携带参考实现溯源表述被 `rules:check` 拦截 | 低 | 搬运的提示词与注释**必须改写为通用表达**（脱敏），不出现上游项目名 |

---

## 十一、待确认决策点（评审时请拍板）

| # | 决策点 | 选项 |
|---|--------|------|
| 1 | Phase 1 是否支持 `chain` handle 跳转（`window(id).click(...)`） | A. 支持（更实用，需 handle 解析）/ B. 先只支持 desktop 级方法（更简单） |
| 2 | 工具命名 | A. `computer`（与上游契约一致，模型熟悉度高）/ B. 其他命名 |
| 3 | 截图回传形态 | A. 落 tmp 后转 base64 图像块（与上游一致）/ B. 仅返回路径，由模型按需读取 |
| 4 | macOS 是否 Phase 1 同步交付 | A. 先 Windows 跑通，macOS 紧随 / B. 双平台同步（叠加 TCC 未知数） |
| 5 | 审批默认档 | A. exec 全走审批 / B. 允许按规则预授权（沿用 `toolPermissionRules`，默认无规则=全问） |
| 6 | Phase 0 POC 产物是否入库 | A. 临时目录验证后删除 / B. 转为常驻冒烟脚本（推荐，纳入打包自检） |

---

## 十二、参考（上游实现位置，仅作对照）

- 工具契约与审批：`packages/coding-agent/src/tools/computer.ts`
- 直调方法表（read/exec 分级）：`packages/coding-agent/src/tools/computer/call.ts`
- worker 会话接口面：`packages/coding-agent/src/tools/computer/worker.ts`（`NativeDesktopSession`，L48-95）
- supervisor（单活跃 run / 超时 / 重启）：`packages/coding-agent/src/tools/computer/supervisor.ts`
- 模型面向说明与安全语义：`packages/coding-agent/src/prompts/tools/computer.md`、`packages/coding-agent/src/prompts/system/computer-use.md`
- 平台支持矩阵：`docs/computer-use.md`
