# 终端 Shell Integration 能力搬运设计

> 目标：把上游终端「shell integration」能力完整搬运到本项目，使终端命令识别从「缓冲区启发式猜测」升级为「由 shell 精确上报」。
> 状态：设计定稿（范围已确认，尚未开始实现）。
> 关联：一期终端选区「添加到对话」已提交（commit `3658d681`）。

---

## 一、背景与目标

### 1.1 问题来源

一期终端选区「添加到对话」已端到端可用：选中文本 → 快照文件 → 文件引用注入 → 模型可见。
但**命令行捕获**依靠提示符正则识别（`promptDetection.ts`），属「尽力而为」，存在三类缺口：

| 缺口 | 表现 | 根因 |
| --- | --- | --- |
| 提示符形态异常 | 快照头写「(未捕获)」 | 正则仅覆盖六类形态（pwsh / bash / Python / cmd / 自定义提示符 / 动态结束符） |
| 首条命令 | 尚无提示符识别点 | 本地驱动需要「上一条提示符」作为命令起点 |
| 多行/续行命令 | 命令行截断或错位 | 缓冲区拼接依赖启发式判断，续行提示符不已知 |

### 1.2 目标

搬运 shell integration（OSC 633 协议族），由 shell 主动上报：
提示符起始、命令起始、命令执行、命令结束（含退出码）、**命令行原文**、工作目录、续行提示符、提示符终结符。

达成后：命令行不再靠猜测，命令边界由序列精确定位；且在 shell 不支持时自动回落现有启发式（零回归）。

### 1.3 非目标（本期明确不做）

- 不做环境变量上报（`EnvJson` / `EnvSingleStart` / `EnvSingleEntry` / `EnvSingleDelete` / `EnvSingleEnd`）
- 不做 Python 虚拟环境自动激活钩子（`VSCODE_PYTHON_*`）
- 不做缓冲区标记（`SetMark`）与右提示符（`H` / `I`）
- 不做提示符样式识别（`PromptType`）
- 不改动一期已交付的快照落盘与引用注入管道
- 不接入全能终端窗口（该窗口暂未开通对话能力，无引用插入入口）

---

## 二、现状分析

### 2.1 上游实现分层（四个层次，互相解耦）

| 层 | 上游文件 | 职责 | 规模 |
| --- | --- | --- | --- |
| 协议解析层 | `src/vs/platform/terminal/common/xterm/shellIntegrationAddon.ts` | 注册 OSC handler、切分序列、路由到能力层、转义还原、nonce 校验 | 866 行 |
| 注入层 | `src/vs/platform/terminal/node/terminalEnvironment.ts` | 判定可注入性、生成 shell 启动参数、生成环境变量混入项、zsh 的 ZDOTDIR 与文件复制 | 425 行 |
| 脚本层 | `src/vs/workbench/contrib/terminal/common/scripts/*` | 各 shell 内改写提示符与钩子，输出 OSC 序列 | bash 493 行 / ps1 291 行 / zsh 4 支 / fish 1 支 |
| 能力层 | `src/vs/platform/terminal/common/capabilities/commandDetectionCapability.ts` | 接收序列事件、维护命令与标记、跳过启发式校正 | 1093 行 |

### 2.2 上游关键机制（读码结论）

**协议（`ShellIntegrationOscPs` + `VSCodeOscPt`）**

| 序列 | 含义 | 载荷 |
| --- | --- | --- |
| `OSC 633 ; A` | 提示符起始 | — |
| `OSC 633 ; B` | 命令起始（用户输入区起点） | — |
| `OSC 633 ; C` | 命令执行（输出开始前） | — |
| `OSC 633 ; D [; code]` | 命令结束 | 可选退出码；空表示未执行命令 |
| `OSC 633 ; E ; <cmd> ; <nonce>` | 显式上报命令行 | 转义后的命令行 + 可选 nonce |
| `OSC 633 ; F` / `G` | 续行起始 / 结束 | — |
| `OSC 633 ; H` / `I` | 右提示符起始 / 结束 | — |
| `OSC 633 ; P ; K=V [; nonce]` | 属性赋值 | `Cwd` / `IsWindows` / `ContinuationPrompt` / `HasRichCommandDetection` / `Prompt` / `PromptType` / `Task` |
| `OSC 133` | FinalTerm 通用族（A/B/C/D） | 无退出码校验来源 |
| `OSC 1337 ; CurrentDir=` | iTerm 风格 cwd | 恒为不可信 |
| `OSC 7 ; file://…` / `OSC 9 ; 9 ; …` | cwd 上报 | 恒为不可信 |

**转义规则**（`serializeVSCodeOscMessage` / `deserializeVSCodeOscMessage`）

- `\` → `\\`
- 分号 `;` 与码位 ≤ `0x20` 的字符 → `\xAB`（两位十六进制，大小写不敏感）
- 还原：正则 `/\\(\\|x([0-9a-f]{2}))/gi` 全局替换

**nonce 信任链**

- 注入层把随机 nonce 经 `VSCODE_NONCE` 传入；脚本读取后立即从环境变量清除。
- 协议层仅当 `arg1 === this._nonce` 时才把 `E`（命令行）与 `P;Cwd=` 视为可信；无 nonce 的 cwd（OSC 7 / 1337 / 9;9）一律不可信。
- pwsh 脚本在 Windows 10 上不发送 nonce（脚本注释说明该 nonce 会被回显到终端），故该场景 `E` 恒为不可信。

**提示符终结符推导**（`_updatePromptTerminator`）

取提示符最后一行：
- `trim()` 后长度为 1 → 返回**未 trim 的整行**；
- 否则自**最后一个空格起**截取（含该空格）。

**富检测门控**

脚本上报 `P;HasRichCommandDetection=True` 后，能力层置位并**停用** conpty 标记校正启发式（序列位置已可信，无需猜测）。

**注入参数表**（`shellIntegrationArgs`）

| shell | 参数 |
| --- | --- |
| Windows pwsh/powershell | `-noexit -command try { . "{0}\shellIntegration.ps1" } catch {}{1}` |
| POSIX pwsh | `-noexit -command . "{0}/shellIntegration.ps1"{1}` |
| bash | `--init-file {0}/shellIntegration-bash.sh` |
| zsh | `-i`（配合 `ZDOTDIR` 指向临时目录，内含 4 支脚本副本） |
| fish | `--init-command source "{0}/shellIntegration.fish"` |

**环境混入**：`VSCODE_INJECTION=1`、`VSCODE_NONCE`、`VSCODE_STABLE`、`VSCODE_SHELL_LOGIN`（登录 shell）、`VSCODE_A11Y_MODE`（仅 Windows PowerShell）。

**脚本侧核心动作**（以 bash / pwsh 为证）

- bash：`PS1` 包装为 `\[633;A\]<原提示符>\[633;B\]`；`PROMPT_COMMAND` 挂 `__vsc_prompt_cmd`；`DEBUG` trap 实现 preexec；执行前发 `E;<cmd>;<nonce>` + `C`；结束时发 `D;<exit>`；启动即发 `P;HasRichCommandDetection=True`、`P;Cwd=`、`P;Prompt=`（非 stable）、`P;ContinuationPrompt=`（非 stable）。
- pwsh：重写 `Global:Prompt` 函数，在返回串中拼接 `D;[code]` + `A` + `P;Cwd=` + `EnvJson` + `B`；PSReadLine 集成段负责命令起始的可达性。

### 2.3 本项目现状与接入点

| 层 | 现状 | 位置 |
| --- | --- | --- |
| pty 创建 | `pty.spawn(shell, args, {name, cwd, env, cols, rows})` | `src/main/utils/aiRuntime/ide/terminal/terminalSessionService.ts:316` |
| shell 解析 | `resolveShell(requested?)` 产出 `{shell, args}`；Windows 默认 `pwsh/.exe → powershell.exe → cmd.exe` | 同文件 `:197-209` |
| pwsh 参数 | `powerShellInteractiveArgs()`：`-NoLogo -NoExit -NoProfile -ExecutionPolicy Bypass -Command <UTF-8 初始化>` | 同文件 `:179-189` |
| bash 参数 | `['-i']`（Linux/macOS，shell 取 `process.env.SHELL \|\| /bin/bash`） | 同文件 `:203,207` |
| zsh / fish | 未特殊处理（沿用默认 `-i`） | — |
| env 装配 | `mergedEnv`（process.env + mise 环境 + opts.env）；含 Windows `Path` 键名改写 | 同文件 `:300-315` |
| 渲染层 xterm | `createTerminalInstance()`：`new XTerm({ allowProposedApi: true })` + Fit/Search/WebGL/Unicode11/WebLinks/Progress | `components/terminalShared/terminalXtermFactory.ts:99-154` |
| 数据通道 | `wirePtyTerminalSession` 订阅 `shell.subscribeTerminalSessionData` → `term.write(data)` | `components/editor/pty/ptyTerminalSessionWiring.ts:71-79` |
| 命令检测 | `createTerminalCommandDetection(term, {getCwd})`，内部为「能力本体 + 本地驱动 + 平台启发式」 | `components/editor/pty/commandDetection/commandDetection.ts` |
| 能力本体接口 | `isInputState / absCursorLine / currentStartLine / notePromptText / beginCommand / executeCommand / invalidateCurrentCommand / resize / eraseInDisplay / setContinuationPrompt / setShellType / setPromptTerminator` | `commandDetectionCapability.ts:20-51` |
| 会话创建入口 | `terminalRpc.ts` 的 `sessionCreate` 动作（payload 直通 `createTerminalSession`） | `src/main/utils/nodeServer/server/ideAsync/terminalRpc.ts:71-102` |
| 会话信息下发 | `TerminalSessionInfo`（id/title/cwd/shell/cols/rows/alive/…） | `terminalSessionService.ts:56-70` |

**结论**：`allowProposedApi: true` 已开启（`registerOscHandler` 可用）；pty 创建与 env 装配集中在一处，注入改造点单一；命令检测已按「能力本体 + 驱动」分层，正好可以把「本地驱动」替换/并行「OSC 驱动」。

### 2.4 差距清单

| # | 差距 | 影响 |
| --- | --- | --- |
| D1 | 无 OSC 解析 | 无法接收任何 shell 上报 |
| D2 | 无脚本资产 | shell 侧不会产生序列 |
| D3 | 无注入逻辑 | 脚本不会被加载，env 无 nonce |
| D4 | 能力本体缺「序列驱动」入口 | 现有入口是「检测到提示符/回车」的启发式语义，缺少 promptStart/commandStart/finished/setCommandLine/setCwd |
| D5 | 无 nonce 生成与信任校验 | 无法区分可信上报与任意输出伪造 |
| D6 | 无富检测门控 | 序列与启发式可能双重触发，导致重复命令 |
| D7 | 无降级判断 | shell 不支持时必须回落启发式 |

---

## 三、搬运总体设计

### 3.1 分层映射（上游 → 本项目落点）

| 上游层 | 本项目新增/改造 | 说明 |
| --- | --- | --- |
| 协议解析层 | **新增** `components/editor/pty/commandDetection/shellIntegrationOsc.ts` | 注册 `parser.registerOscHandler(633)`，切分与转义还原，路由到能力本体 |
| 协议纯函数 | **新增** `components/editor/pty/commandDetection/shellIntegrationOscCodec.ts` | 转义/还原、`K=V` 解析、终结符推导、cwd 归一（纯逻辑，便于单测） |
| 注入层 | **改造** `terminalSessionService.ts`（`resolveShell` → 新增 `buildShellIntegrationInjection`） | 生成参数与环境混入项 |
| 脚本层 | **新增** `resources/shell-integration/`（bash / pwsh / zsh×4 / fish） | 随应用分发 |
| 能力层 | **扩展** `commandDetectionCapability.ts` 入口 | 新增序列驱动入口，保留现有启发式入口 |
| 门控 | **新增** `shellIntegrationGate.ts`（纯逻辑） | 判定是否启用序列驱动、是否停用启发式 |
| 驱动 | **改造** `localCommandDriver.ts` | 由门控决定是否挂载（富检测时卸载） |
| nonce | **新增** `nonce` 生成（渲染层）+ payload 传递 | 渲染层持有以便校验 |

### 3.2 端到端数据流

```
① 渲染层创建会话
   nonce = randomUUID()
   shell.invoke('terminal:rpc', { action:'sessionCreate', args:[{ ..., shellIntegration: { enabled:true, nonce } }] })

② 主进程注入
   resolveShell() → buildShellIntegrationInjection(shell, baseArgs)
     ├─ newArgs：追加脚本加载参数（按 shell 分派）
     └─ envMixin：VSCODE_INJECTION=1 / VSCODE_NONCE=<nonce> / VSCODE_STABLE=0
   pty.spawn(shell, newArgs, { env: { ...mergedEnv, ...envMixin } })
   return { ok:true, session:{ ...info } }   // nonce 由渲染层持有，无需回传

③ shell 侧
   脚本加载 → 改写提示符/PROMPT_COMMAND/trap → 输出 `OSC 633` 序列（随 pty 输出流）

④ 渲染层解析
   term.write(data) 过程中解析器捕获序列
     → shellIntegrationOsc handler → 路由 → 能力本体入口

⑤ 能力本体（入口名与 4.5 一致）
   promptStart/commandStart/commandExecuted/commandFinished(exitCode?)
   setCommandLine(cmd, trusted)/setCwd(cwd, trusted)/setContinuationPrompt/setPromptTerminator/setHasRichCommandDetection/setIsWindowsPty

⑥ 查询（一期既有）
   终端选区 → getCommandForLine(绝对行) → 命令行文本 → 快照文件头
```

### 3.3 双通道与门控（关键设计）

```
                    ┌──────────────────────────────┐
pty 输出流 ──write──▶│ xterm parser                 │
                    │  ├─ OSC 633 handler ─────────┼──▶ ①序列驱动（可信时不猜测）
                    │  └─ 其他（buf 变化事件）      │
                    └──────────────────────────────┘
                                   │
                    ┌──────────────▼───────────────┐
                    │ ShellIntegrationGate         │
                    │  sawSequence / richDetect    │
                    └──────┬──────────────┬────────┘
             已收到序列 │              │ 未收到（注入失败/超时）
                           ▼              ▼
                  仅序列驱动        本地启发式驱动（现有实现）
                  （卸载本地驱动）  （提示符识别 + 回车）
                  richDetect → 停用 conpty 校正
```

**设计要点**：两条通道**互斥挂载**，避免同一条命令被双份登记（重复命令会让「按行回溯」命中错误对象）。

---

## 四、详细设计

### 4.1 协议层：`shellIntegrationOsc.ts`

**职责**：只做「取序列 → 切分 → 还原 → 路由」，不含业务状态（与上游职责划分一致）。拆两个文件：`shellIntegrationOscCodec.ts`（纯函数，便于单测）与 `shellIntegrationOsc.ts`（注册 handler 与路由）。

```ts
// 伪代码，示意路由结构
export function attachShellIntegrationOsc(term: Terminal, sink: OscSink, nonce: string): IDisposable {
  return term.parser.registerOscHandler(633, (data) => {
    const idx = data.indexOf(';');
    const command = idx === -1 ? data : data.substring(0, idx);
    const args = idx === -1 ? [] : data.substring(idx + 1).split(';');
    switch (command) {
      case 'A': sink.promptStart(); return true;
      case 'B': sink.commandStart(); return true;
      case 'C': sink.commandExecuted(); return true;
      case 'D': sink.commandFinished(args[0] !== undefined ? parseInt(args[0]) : undefined); return true;
      case 'E': sink.commandLine(decode(args[0] ?? ''), args[1] === nonce); return true;
      case 'P': { /* K=V 属性：Cwd / IsWindows / ContinuationPrompt / HasRichCommandDetection / Prompt */ }
      case 'F': case 'G': /* 续行（可选） */ return true;
      default: return false;  // 未识别：交回给 xterm 默认处理
    }
  });
}
```

**sink 接口**（对接 4.5 的能力入口，供 4.7 接线）：

```ts
export interface OscSink {
  promptStart(): void;
  commandStart(): void;
  commandExecuted(): void;
  commandFinished(exitCode?: number): void;
  commandLine(cmd: string, trusted: boolean): void;
  setCwd(cwd: string, trusted: boolean): void;
  continuationPrompt(v: string): void;
  promptTerminator(v: string, lastLine: string): void;
  isWindowsPty(v: boolean): void;
  hasRichCommandDetection(v: boolean): void;
}
```

**必须搬运的纯函数**（可直接单测，无终端依赖）：

- `serializeVscOscMessage(text)` / `deserializeVscOscMessage(text)`：转义与还原。
- `parseKeyValueAssignment(text)`：拆 `K=V`。
- `derivePromptTerminator(prompt)`：取最后一行；`trim()` 后长度为 1 时返回**未 trim 的整行**，否则返回自**最后一个空格起**的子串（含该空格）。
- `normalizeCwd(cwd)`：cwd 归一（统一路径分隔符、剥离控制字符）。

> 复用说明：这些纯函数与现有 `promptDetection.ts` 的启发式并存；序列可信时优先采用，不可信时回落正则。

### 4.2 脚本资产

**落点**：`resources/shell-integration/`

| 文件 | 来源 | 体积 | 一期必要性 |
| --- | --- | --- | --- |
| `shellIntegration.ps1` | 上游 scripts（291 行） | 小 | **必需**（Windows 默认 shell） |
| `shellIntegration-bash.sh` | 上游 scripts（493 行） | 中 | 二期 |
| `shellIntegration-rc.zsh` / `-env.zsh` / `-profile.zsh` / `-login.zsh` | 上游 scripts | 小 | 二期 |
| `shellIntegration.fish` | 上游 scripts | 中 | 二期 |
| `cgmanifest.json` | 上游 scripts（许可清单） | 小 | 随资产复制 |

**裁剪项**（降低体积与风险，均不影响命令识别）：

- Python 自动激活段（`VSCODE_PYTHON_*`）——本项目无该功能的数据源
- 环境变量上报段（`EnvSingle*` / `EnvJson`）——非本期目标
- 无障碍上报段（`VSCODE_A11Y_MODE`）——本项目不启用无障碍终端模式
- **保留** `P;Prompt=` 上报（提示符原文，终结符推导所需）：该段在 pwsh 与 bash 中均受 `VSCODE_STABLE=0` 控制，故本项目取 `VSCODE_STABLE=0`；`P;ContinuationPrompt=` 在 pwsh 于 PSReadLine 可用时上报（不依赖 `VSCODE_STABLE`）、在 bash 需 `VSCODE_STABLE=0`

**打包**：资产须以**文件形态**可被主进程按绝对路径读取（脚本要被 shell 以路径参数加载，不能只留在 asar 内）。采用 `extraResources`：在 `package.json` 的 `build.extraResources` 增加 `{ from: './resources/shell-integration/', to: 'resources/shell-integration/' }`，与既有 `./resources/builtin-prompts/`、`./resources/skills/` 同范式。
> 运行时定位沿用既有双候选解析：打包后 `${process.resourcesPath}/resources/shell-integration`，开发期回退仓库 `resources/shell-integration`（与内置提示词目录的资源根解析方式一致）。

**版本与更新策略**：资产按**固定快照**随应用分发（随安装包版本走），不在运行时联网拉取；脚本头部保留原始许可与版权声明不改写。上游后续修复若需要引入，按“整体替换文件 + 重新跑 8.2/8.3 验证”的方式更新，并在变更说明中记录引入的脚本版本。

### 4.3 主进程注入

**改造点**：`terminalSessionService.ts`

新增纯函数（便于单测）：

```ts
export type ShellIntegrationInjection =
  | { type: 'injection'; newArgs: string[]; envMixin: Record<string, string> }
  | { type: 'unsupported'; reason: string };

export function buildShellIntegrationInjection(params: {
  shell: string;               // 已解析的 shell 可执行名/路径
  baseArgs: string[];          // 现有参数（如 pwsh 的 UTF-8 命令）
  scriptRoot: string;          // 脚本目录绝对路径
  nonce: string;
  isLogin?: boolean;
}): ShellIntegrationInjection;
```

**各 shell 参数生成**（承接上游参数表，并结合本项目现有参数合并）：

| shell | 现有参数 | 注入后参数 | 注意 |
| --- | --- | --- | --- |
| pwsh / powershell（Windows） | `-NoLogo -NoExit -NoProfile -ExecutionPolicy Bypass -Command <UTF-8>` | 保留 UTF-8 段，末尾追加 `. '<script>\shellIntegration.ps1'` | 保留 `-NoProfile`（已定稿，见第五章 A） |
| bash | `['-i']` | `['--init-file', '<script>/shellIntegration-bash.sh']` | 脚本内部会 `source ~/.bashrc`，行为等价于交互 shell |
| zsh | `['-i']` | `['-i']` + `ZDOTDIR=<临时目录>` + 复制 4 支脚本 | 二期；ZDOTDIR 与用户配置隔离需实测 |
| fish | 未处理 | `['--init-command', 'source "<script>/shellIntegration.fish"']` | 二期 |
| cmd.exe | `['/k','chcp 65001>nul']` | 不支持 | 保留启发式 |

**环境混入**：

```
VSCODE_INJECTION = 1
VSCODE_NONCE     = <nonce>        // 渲染层生成，随 payload 传入
VSCODE_STABLE    = 0              // 保留提示符原文上报（终结符推导与续行提示符所需）
```

> 取舍说明：非稳定档位会上报 `P;Prompt=`（提示符原文，用于推导终结符与校正命令起始列）。若取 `VSCODE_STABLE=1`，该上报不触发，终结符只能继续由缓冲区启发式推导（准确度略降），两项取值需与 4.2 的裁剪项保持一致。

**参数合并注意（pwsh 现有实现）**：当前 `-Command` 承载 UTF-8 初始化脚本（`[Console]::OutputEncoding = …`）。注入需把两条命令合成同一 `-Command` 串（用 `;` 连接）或改为「先加载脚本、再设编码」，需保持编码设置仍生效。

**shell 支持判定**：仅当可识别的 shell（pwsh/powershell/bash/zsh/fish）且平台符合时注入；否则返回 `unsupported` 并静默回落启发式。

### 4.4 nonce 生成与信任校验

- **生成位置**：渲染层（会话创建前 `crypto.randomUUID()`），随 `sessionCreate` payload 下发。
  - 理由：渲染层是校验方，自己生成可天然持有，无需再经会话信息回传一次。
  - 备选：主进程生成并写入 `TerminalSessionInfo.shellIntegrationNonce`（改动更大，不推荐）。
- **校验语义**（承接上游 `setCommandLine` / `_updateCwd`）：
  - `E;<cmd>;<nonce>`：命令行原文**始终采用**（来源为 shell 脚本自身，可信度 `high`）；`nonce` 匹配（`trusted`）时才额外把原文**强制同步**给提示符输入模型（`setConfidentCommandLine`），不可信时不覆盖其推导结果。
  - `P;Cwd=<path>;<nonce>`：`nonce` 匹配 → cwd 可信；否则仅作只读参考（不覆盖启发式结果）。
  - cwd 协议族 `OSC 7` / `OSC 1337` / `OSC 9;9` 无 nonce 位，恒为不可信。
- **必须按上述语义实现的原因（Windows 10）**：pwsh 脚本在 Windows 10 上刻意不发 nonce（见 2.2），此时 `E` 恒为不可信。若实现成「仅可信才采用命令行」，Windows 10 下命令行将永远取不到，功能整体退化。故「不可信」只表示「可能被任意输出伪造」，**不等于丢弃**。
- **风险**：nonce 一经脚本读取即从 shell 环境清除，但同机进程仍可能读取到（上游文档亦承认这一点）。本项目的用途（命令识别）敏感度低，可接受。

### 4.5 能力本体入口扩展

在 `commandDetectionCapability.ts` 的对外接口上新增「序列驱动」入口（保留现有启发式入口不动）：

| 新增入口 | 对应序列 | 行为 |
| --- | --- | --- |
| `promptStart()` | `A` | 调整上一条命令的结束标记，登记本次提示符起始标记 |
| `commandStart()` | `B` | 在光标处登记命令起始标记与列 |
| `commandExecuted()` | `C` | 登记执行标记与列 |
| `commandFinished(exitCode?)` | `D` | 结算耗时、置结束标记、入库并触发结束事件 |
| `setCommandLine(cmd, trusted)` | `E` | 始终采用上报原文为命令行（`high` 可信度）；`trusted` 时才强制同步提示符输入模型（见 4.4 的 Windows 10 说明） |
| `setCwd(cwd, trusted)` | `P;Cwd=` | 更新会话工作目录（供快照头与命令归属使用） |
| `setContinuationPrompt(v)` | `P;ContinuationPrompt=` | 已有 setter，直接透传（pwsh 于 PSReadLine 可用时上报；bash 需 `VSCODE_STABLE=0`） |
| `setPromptTerminator(v, lastLine)` | `P;Prompt=` | 已有 setter，需补 `lastLine` 入参（用于起始列校正）；**依赖 `VSCODE_STABLE=0`** |
| `setIsWindowsPty(bool)` | `P;IsWindows=` | 决定是否启用 conpty 校正启发式 |
| `setHasRichCommandDetection(bool)` | `P;HasRichCommandDetection=` | 置位后停用启发式（门控关键） |

**复用现有内部逻辑**：命令完结入库、`promoteToFullCommand`、`resolveCommandForLine` 均可原样复用；差异仅在「命令行来源」与「标记来源」。

### 4.6 门控与降级

新增纯逻辑 `shellIntegrationGate.ts`：

```ts
export type ShellIntegrationMode = 'osc' | 'heuristic';

/** 判定会话使用的命令识别通道；富检测确认前先用启发式，确认后切换 */
export function decideMode(state: {
  richCommandDetection: boolean;   // 收到 P;HasRichCommandDetection=True
  sawSequence: boolean;            // 至少收到一条 633 序列
  shellSupported: boolean;         // 注入成功
}): ShellIntegrationMode;
```

**切换规则**：

1. 注入失败 / shell 不支持 → `heuristic`（现状，零回归）。
2. 注入成功但序列未到达（超时，例如脚本加载失败）→ `heuristic`（兜底）。
3. 收到任一 633 序列 → 切到 `osc`，**卸载**本地驱动的提示符识别与回车处理，只保留清屏（`CSI J`）与尺寸事件。
4. `P;HasRichCommandDetection=True` → 停用 conpty 标记校正启发式（序列位置已可信）。

**手动开关（运维兜底）**：新增一个终端设置项（如 `terminal.shellIntegration.enabled`，默认开启）。关闭时**不注入**参数与环境变量，渲染层也不挂载 OSC 适配器，整条链路回到现有启发式；用于线上异常时无需改代码即可一键回退。
> 说明：该开关与自动降级相互独立——自动降级处理「shell 不支持/脚本加载失败」，手动开关处理「功能已生效但结果异常」。
> 落地任务：一期 T9（见第七章）；默认开启，关闭时后端不注入、前端不挂载适配器。

### 4.7 渲染层接线

在 `usePtyTerminalEngine` 装配处（现有 `createTerminalCommandDetection` 调用点）：

```ts
const det = createTerminalCommandDetection(term, { getCwd: () => cwdRef.current });
const oscSub = attachShellIntegrationOsc(term, {
  promptStart: () => det.promptStart(),
  commandStart: () => det.commandStart(),
  commandExecuted: () => det.commandExecuted(),
  commandFinished: (code) => det.commandFinished(code),
  commandLine: (cmd, trusted) => det.setCommandLine(cmd, trusted),
  setCwd: (cwd, trusted) => det.setCwd(cwd, trusted),
  continuationPrompt: (v) => det.setContinuationPrompt(v),
  promptTerminator: (v, lastLine) => det.setPromptTerminator(v, lastLine),
  hasRichCommandDetection: (v) => det.setHasRichCommandDetection(v),
  isWindowsPty: (v) => det.setIsWindowsPty(v),
}, nonce);
```

`oscSub` 与 `det` 在终端卸载时一同 `dispose()`（随终端实例生命周期）。

`TerminalWindowSurface`（全能终端窗口）本期**不接入**：该窗口暂未开通对话能力，没有引用插入入口。接入方式与上述完全一致，待其开通对话后另行接线。

---

## 五、关键决策点（已定稿）

| # | 决策 | 结论 | 说明 |
| --- | --- | --- | --- |
| A | pwsh 是否保留 `-NoProfile` | **保留** | 把脚本加载并入同一 `-Command` 串，避免用户 profile 覆盖编码初始化 |
| B | 搬运范围 | **完整搬运（已确认）** | 协议 + 注入 + 脚本全量落地；脚本沿用公开实现，不自造简化版 |
| C | 门控切换时机 | 收到首条序列即切 + 超时兜底 | 控制权尽早交接；注入失败或脚本未加载时回落启发式 |
| D | cwd 来源优先级 | 序列 `P;Cwd=`（可信）优先，否则回落启发式 | 不可信来源不覆盖启发式结果 |
| E | 覆盖范围 | **仅编辑器底部终端（已确认）** | 全能终端窗口暂未开通对话能力，本期不接线 |
| F | 资产打包方式 | 采用 `extraResources` | 沿用仓库既有资源分发范式（见 4.2），开发期回退仓库 `resources/` |
| G | 手动开关（运维兜底） | 一期纳入（T9） | 终端设置项默认开启；关闭时后端不注入、前端不挂载适配器（见 4.6） |

---

## 六、风险与合规

| 风险 | 等级 | 说明与缓解 |
| --- | --- | --- |
| cmd.exe 无支持 | 中 | 上游同样不支持；Windows 默认 shell 已是 pwsh，cmd 场景保留启发式即可 |
| zsh `ZDOTDIR` 与用户配置冲突 | 高（若做 zsh） | 上游用临时目录 + sticky bit 隔离；需实机验证 4 支脚本的加载顺序（`.zshenv`/`.zprofile`/`.zshrc`/`.zlogin`） |
| pwsh 多行提示符与 PSReadLine 版本差异 | 中 | 上游脚本已处理；需在 pwsh 5.1 与 7.x 两版实测 |
| 脚本加载失败静默降级 | 低 | 门控超时回落启发式；日志记录注入失败原因 |
| 许可与合规 | 高 | 脚本携带 Microsoft 版权头，采用 MIT：需在 `THIRD_PARTY_NOTICES.md` 登记来源与许可；仓库注释溯源校验（`scripts/check-comment-sanitize.mjs`）的扩展名白名单不含 `.ps1/.sh/.zsh/.fish`，脚本不会被扫描，但仍需人工确认无内部敏感信息 |
| nonce 可被同机进程读取 | 低 | 上游同样存在；本用途敏感度低 |
| 与启发式双重登记 | 中 | 由门控保证互斥挂载（3.3 / 4.6） |

---

## 七、实施分期与任务拆解

### 一期：pwsh 端到端（Windows 默认）

| 任务 | 产物 | 预估 |
| --- | --- | --- |
| T1 协议纯函数 | `shellIntegrationOscCodec.ts` + 单测（转义/还原/K=V/终结符推导） | 0.3 天 |
| T2 OSC 适配器 | `shellIntegrationOsc.ts` + 单测（序列路由、nonce 校验） | 0.5 天 |
| T3 注入逻辑 | `buildShellIntegrationInjection` + 单测（各 shell 参数表） | 0.5 天 |
| T4 脚本资产 | `resources/shell-integration/shellIntegration.ps1` + 打包配置 | 0.3 天 |
| T5 能力入口扩展 | `commandDetectionCapability` 新增序列入口 + 单测 | 0.5 天 |
| T6 门控与降级 | `shellIntegrationGate.ts` + 单测 | 0.3 天 |
| T7 渲染层接线 | `usePtyTerminalEngine` 挂载 + nonce 生成与传递 | 0.3 天 |
| T8 pwsh 实机验证 | pwsh 5.1 / 7.x 双版本命令识别对照 | 0.5 天 |
| T9 手动开关 | 终端设置项 `terminal.shellIntegration.enabled` + 接线 | 0.2 天 |
| **小计** | | **约 3.4 天** |

### 二期：bash / zsh / fish

| 任务 | 预估 |
| --- | --- |
| bash 脚本资产 + `--init-file` 注入 + 实机验证 | 0.8 天 |
| fish 脚本资产 + `--init-command` 注入 + 实机验证 | 0.5 天 |
| zsh ZDOTDIR 隔离 + 4 支脚本 + 实机验证 | 1.2 天 |
| **小计** | **约 2.5 天** |

> 全能终端窗口本期不纳入（该窗口暂未开通对话能力）；待其开通对话后按第 4.7 节同一接线方式补做。

---

## 八、验证方案

### 8.1 单元测试（纯逻辑，必做）

| 用例 | 断言 |
| --- | --- |
| 转义/还原往返 | `deserialize(serialize(s)) === s`，覆盖 `\`、`;`、`\n`、码位 ≤ 0x20 |
| 转义反例 | `\x3b` 还原为 `;`；`\\` 还原为 `\`；非法 `\xZZ` 保持原样 |
| 参数表 | 各 shell 生成的 `newArgs` 与预期一致；不支持 shell 返回 `unsupported` |
| nonce 校验 | 匹配 → 命令行可信且强制同步提示符模型；不匹配/缺失 → 命令行仍采用（`high`），但不覆盖提示符模型的推导结果（Windows 10 场景） |
| 终结符推导 | 单字符行（`trim()` 后长度 1）返回未 trim 整行：`$ ` → `$ `；否则自最后一个空格起：`me@host ❯` → ` ❯`（含前导空格） |
| 门控 | 注入失败 → heuristic；收到序列 → osc；`rich=true` → 停用启发式 |

### 8.2 集成测试（headless 缓冲区）

复用一期已有的 `@xterm/headless` 驱动方式（`headlessCommandDetection.test.ts` 的模式）：

1. 构造 headless 终端并挂载 OSC 适配器 + 能力本体。
2. 写入模拟序列流：`\x1b]633;P;HasRichCommandDetection=True\x07` → `A` → 提示符文本 → `B` → 命令文本 → `E;<cmd>;<nonce>` → `C` → 输出 → `D;0` → `A` → …
3. 断言：
   - `commands.length` 与预期一致（无重复登记）
   - 每条命令的 `command` 等于 `E` 上报的原文（含转义还原后的多行命令）
   - `getCommandForLine(输出行)` 命中的命令正确
   - `hasRichCommandDetection` 置位后启发式不再产生额外命令

### 8.3 实机验证（必做，不可用单测替代）

按 `docs/agent-debug.md` 起 `pnpm start:debug`，走 CDP：

| 场景 | 预期 |
| --- | --- |
| pwsh 触发普通命令 → 选中输出 → 添加到对话 | 快照头「命令」为原文（无「(未捕获)」），且不再带提示符前缀 |
| 多行命令（含续行） | 命令行完整、换行保留 |
| 命令含 `;` / 换行 / 中文 | 转义还原正确 |
| 快速连续执行多条命令 | 命令条数与顺序正确，无重复 |
| 关闭注入 / cmd.exe | 回落启发式，功能不退化 |
| 清屏后选中输出 | 视口内命令已移除，不误归属 |

### 8.4 门控（提交前）

`pnpm run typecheck` / `pnpm run lint:changed` / `pnpm run rules:check`（含注释溯源与依赖放置）/ `pnpm test` 全绿。

---

## 九、工作量估算

| 范围 | 预估 |
| --- | --- |
| 一期（pwsh 端到端，含单测 + 集成 + 实机 + 手动开关） | **约 3.4 天** |
| 二期（bash / fish / zsh） | **约 2.5 天** |
| 合计（完整搬运，仅编辑器底部终端） | **约 5.9 天** |

跨 shell 实机验证是主要不确定项（每类 shell 的 prompt 钩子形态与第三方提示符框架交互均需逐一确认）。

---

## 十、不搬运清单（明确裁剪，避免范围蔓延）

| 上游能力 | 裁剪理由 |
| --- | --- |
| `EnvJson` / `EnvSingleStart` / `EnvSingleEntry` / `EnvSingleDelete` / `EnvSingleEnd` | 面向扩展的环境变量 API，本项目无消费方 |
| `VSCODE_SHELL_ENV_REPORTING` / `VSCODE_ENV_REPLACE/PREPEND/APPEND` | 同上 |
| Python 自动激活钩子（`VSCODE_PYTHON_*_ACTIVATE`） | 本项目无 Python 环境管理功能 |
| `SetMark` / `BufferMarkDetection` | 面向命令导航 UI，无消费方 |
| `H` / `I`（右提示符） | 序列未定稿（上游自标 WARNING） |
| `PromptType` 检测 | 仅用于提示符美化，无消费方 |
| `Task` 属性 / `setIsCommandStorageDisabled` | 面向任务终端的命令存储控制 |
| `serialize` / `deserialize`（跨进程回放） | 本项目无 pty 回放链路 |
| `getOutputMatch` / `getLinesForCommand` / `getPromptRowCount` / `getCommandRowCount` | 面向输出匹配 API，无消费方 |
| Windows conpty 标记校正的全量搬运 | 一期已按需搬运；富检测生效后本就不需要 |
| `OSC 133`（FinalTerm）/ `1337` / `7` / `9;9` cwd 族 | 可选增强；如后续需要可低成本追加（解析结构已预留） |

---

## 附：实施顺序建议

```
T1 协议纯函数 ──┬─▶ T2 OSC 适配器 ──┐
                │                    ├─▶ T7 渲染层接线 ──▶ T8 实机验证 ──▶ 门控
T3 注入逻辑 ────┼─▶ T4 脚本资产 ─────┤
                └─▶ T5 能力入口扩展 ──┤
                    T6 门控与降级 ────┘
```

T1/T3/T5/T6 均为纯逻辑，可并行编写并各自单测；T9（手动开关）与 T7 同批接线；T8 为端到端闸门，通过后才进入二期。
