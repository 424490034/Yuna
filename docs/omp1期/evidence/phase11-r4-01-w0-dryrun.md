# R4-01：W0 临时目录真实跑批验证（19.4.0）

> 只读代理：全部操作在临时目录 `C:\Users\1\AppData\Local\Temp\opencode\r4-w0` 完成，未修改仓库任何文件；仓库内仅新增本 evidence 文件。
> 复现基准：`build/ide-tool-poc/package.json`（19.2.1）与 `dump-tools.ts`；目标版本 `19.4.0`（19.4.1 引擎仍 E404，沿用 deep-01 / r3-07 结论）。
> 结论先行：**`bun install` 与 `bun run dump-tools.ts` 在 19.4.0 真实成功（exit 0）；catalog 落地 14 项工具，bash 无 `cwd`、含 `notify`、`additionalProperties:false`，与预期一致；`[dump] failed=2`（hub/github）属已知非致命失败；runbook 的 `maxTimeout` 机械断言在真实产物下为 False，需改判据。**

---

## 1. 背景

- 下游 worker 锁 `build/ide-tool-poc/package.json` = `@oh-my-pi/pi-coding-agent@19.2.1`，W0 目标定为 `19.4.0`。
- 前序证据（deep-01 runbook、r3-07 实证）已用 `npm view` / `npm pack` / 上游 git 论证版本落点，但**均未真实执行 `bun install` 与 `dump-tools.ts`**。
- 本轮目标：在**隔离临时目录**按 W0 关键步骤（复制 → 改版本 → bun install → dump → catalog 核对）真跑一次，证明命令可执行、产物符合预期、失败点可预期，且不污染仓库。

---

## 2. 临时目录准备

| 项 | 值 |
|---|---|
| 目录 | `C:\Users\1\AppData\Local\Temp\opencode\r4-w0` |
| 复制源 | `build/ide-tool-poc/package.json`、`build/ide-tool-poc/dump-tools.ts`（仅复制，未改源） |
| 复制后 `dump-tools.ts` | 2009 字节 |
| 复制后 `package.json` | 135 字节，改版本前 `"@oh-my-pi/pi-coding-agent": "19.2.1"` |
| 改版本 | 用 `-replace '19\.2\.1','19.4.0'` 改成 `19.4.0`，其余字段不变 |

改后 `package.json`：

```json
{
  "name": "ide-tool-poc",
  "private": true,
  "type": "module",
  "dependencies": {
    "@oh-my-pi/pi-coding-agent": "19.4.0"
  }
}
```

工具链实测：`bun 1.4.5`（`D:\code\me\yuan-platform\resources\binaries\win32-x64\bun.exe`）、`node v24.13.0`、`npm 11.6.2`、registry = `https://registry.npmmirror.com/`。

---

## 3. 安装实测（bun）

命令（在临时目录内执行，`--cwd` 指向临时目录）：

```powershell
& "D:\code\me\yuan-platform\resources\binaries\win32-x64\bun.exe" install --cwd "C:\Users\1\AppData\Local\Temp\opencode\r4-w0"
```

真实输出：

```text
bun install v1.4.5 (a7733435c)
Resolving dependencies
Resolved, downloaded and extracted [155]
Saved lockfile

+ @oh-my-pi/pi-coding-agent@19.4.0

61 packages installed [9.93s]
```

| 指标 | 结果 |
|---|---|
| 退出码 | **0（成功）** |
| 耗时 | **9.93s**（脚本层总耗时 10.1s） |
| 网络 | npmmirror registry，下载 155 个条目，无超时/重试 |
| 包数 | 61 packages installed |
| 是否触发 npm 兜底 | **否**（bun 一次成功） |
| `bun.lock` | 生成成功，`lockfileVersion: 2`，根依赖 `@oh-my-pi/pi-coding-agent: "19.4.0"` |
| `node_modules` 体积 | 342,831,338 字节（约 327 MB） |

关键依赖版本核对（读各 `package.json`）：

| 包 | 版本 | `main` |
|---|---|---|
| `@oh-my-pi/pi-coding-agent` | 19.4.0 | `./src/index.ts` |
| `@oh-my-pi/pi-ai` | 19.4.0 | `./src/index.ts`（经扁平 hoist 解析，未在根 deps 显式声明） |
| `@oh-my-pi/pi-natives` | 19.4.0 | `./native/index.js` |
| `@oh-my-pi/pi-natives-win32-x64` | 19.4.0 | `./pi_natives.win32-x64-baseline.node` |

> 注：`dump-tools.ts` 直接 `import { toolWireSchema } from '@oh-my-pi/pi-ai'`，而临时 `package.json` 未显式声明 `pi-ai`；本次靠 bun 扁平 hoist 从 `pi-coding-agent` 的传递依赖解析成功。真实 W0 场景同样依赖该 hoist 行为（与现仓库 poc 一致），如未来 `nodeLinker`/提升策略变化需显式声明。

---

## 4. dump-tools 实测

脚本读取确认：相对路径 `mkdirSync('generated')` / `writeFileSync('generated/ide-tool-catalog.json')`，**必须在临时目录内以该目录为 cwd 执行**；固定名单 16 个：`read,write,edit,grep,glob,bash,ast_grep,ast_edit,think,hub,github,checkpoint,rewind,debug,lsp,eval`。

命令（workdir = 临时目录）：

```powershell
& "D:\code\me\yuan-platform\resources\binaries\win32-x64\bun.exe" run dump-tools.ts
```

真实输出：

```text
[dump] failed=2 :: hub: 工厂缺失: hub | github: 工厂返回空: github
dumped 16 tools to generated/ide-tool-catalog.json
```

| 指标 | 结果 |
|---|---|
| 退出码 | **0（成功）** |
| 耗时 | 2.3s |
| stderr | `[dump] failed=2` |
| 失败项 | `hub`（19.4.0 注册表已无此工具，改名 `github`/`gitlab`）、`github`（`createIf` 在 isolated session 返回 null）——**与 r3-07 预测完全一致，非致命** |
| 产物 | `C:\Users\1\AppData\Local\Temp\opencode\r4-w0\generated\ide-tool-catalog.json` |
| 产物大小 | **27,529 字节** |
| 产物落地工具数 | **14** |

> 是否复制回仓库：**未复制**。临时产物保留在临时目录，符合“不把产物复制回仓库”的约束。

---

## 5. catalog 核对（对产物直接断言）

```powershell
$c = Get-Content .\generated\ide-tool-catalog.json -Raw | ConvertFrom-Json
```

| 核对项 | 期望 | 实测 | 判定 |
|---|---|---|---|
| 工具总数 | 14 | 14（`read,write,edit,grep,glob,bash,ast_grep,ast_edit,think,checkpoint,rewind,debug,lsp,eval`） | ✅ |
| bash 含 `cwd` | False | **False** | ✅ |
| bash 含 `notify` | True | **True** | ✅ |
| bash `additionalProperties` | false | **false** | ✅ |
| bash 参数键 | command,timeout,pty,async,notify,name,ready | **command,timeout,pty,async,notify,name,ready** | ✅ |
| bash `required` | `["command"]` | `["command"]` | ✅ |
| timeout 描述含上限语义 | 有（钳制） | `timeout in seconds; 0 disables the command deadline; nonzero values are clamped to 1-3600`（在 `parameters.properties.timeout.description`） | ✅（语义达标） |
| 工具级 desc 匹配 `maxTimeout` | （runbook 原断言） | **False**（无 `maxTimeout` 字面量，也无 `clamped` 字面量出现在**工具级 desc**） | ⚠️ 断言需改判据 |

> 重要修正：runbook Step「`$b.description -match 'maxTimeout'`」用**工具级** `bash.description` 判定，19.4.0 工具级描述是一段说明性长文本，既无 `maxTimeout` 也无 `clamped`；上限钳制文案实际落在**参数级** `timeout.description`。因此机械校验应改为 `$c.bash.parameters.properties.timeout.description -match 'clamped to 1-3600'`（另可断言 `-not $c.bash.parameters.properties.cwd` 且 `$c.bash.parameters.properties.notify`）。与 r3-07 第 5 节风险 5 结论一致。

---

## 6. 与 19.2.1 差异（逐工具 JSON 全等比对）

比对对象：仓库跟踪版 `src/main/utils/ai/tools/ide/proxy/ide-tool-catalog.json`（26,181 字节，19.2.1）vs 临时产物（27,529 字节，19.4.0）。按工具整体 JSON 序列化全等判定：

- **完全一致（8）**：`write,edit,ast_grep,think,checkpoint,rewind,debug,lsp`
- **有差异（6）**：`read,grep,glob,bash,ast_edit,eval`

逐项差异：

| 工具 | 差异类型 | 具体 |
|---|---|---|
| **bash** | **参数结构** | **移除 `cwd`，新增 `notify`**；工具描述整段重写（async/service 语义、`notify` 正则、`o2ctl services`、`bg_N` 等待说明） |
| `read` | 描述 | 文案更新：`:50-` 语义澄清、`:raw` 跳过折叠/宽度限制、支持格式增补 `DOCX/PPTX/XLSX/EPUB`、`executable metadata`（参数结构不变） |
| `grep` | 描述 | 删去「No context lines by default; binary files are skipped…」一句（参数结构不变） |
| `glob` | 参数类型 | `limit`：base `type:number` → 19.4.0 `type:integer, minimum:1`（描述不变） |
| `ast_edit` | 描述 | 暂存预览决议文案：`xd://resolve`/`xd://reject` → `resolve`/`reject` 命令语义（参数结构不变） |
| `eval` | 描述 + 参数描述 | 文档 scheme `xd://eval/*` → `help://eval/*`；`sh(command, cwd?, timeout?)` → `sh(command, timeout?)`（去 cwd）；新增「无 `timeout` 单元格 30s 停止」说明；`timeout` 参数描述删去 `(default 30)` 字样（参数键不变） |

下游影响判定：

1. `IDE_TOOL_NAMES` 的 12 个文件工具在 19.4.0 catalog 中**全部存在**；`getIdeToolCatalogEntry` 无 fail-loud 风险。
2. `ideToolProxies.test.ts` 断言 `read.description` / `edit.parameters` 等于 catalog 对应项——`edit` 未变，`read` 描述随 catalog 同步刷新，测试自动跟随，不破坏。
3. **新增需登记的下游观察点**：`eval` / `ast_edit` 描述中的 `xd://` 协议引用被上游改为 `help://`/`resolve`。下游主进程/渲染侧对 `xd://` 的消费是**下游自建设备传输协议**（`src/main/.../worker/ideToolWorkerSession.ts`、`IdeToolWorkerClient.ts` 等），与上游 eval/ast_edit 描述文本无耦合；但若后续直接把 catalog 描述透传给 LLM，`ast_edit` 的「写入 `xd://resolve` 决定暂存」指引将与下游实际协议不一致，需在 W0 计划中明确以哪一侧为准。
4. `glob.limit` 由 number 收紧为 integer(min 1)，下游代理若对 limit 做非整数/0 传参需注意（catalog 仅声明，实际校验在上游）。

---

## 7. 失败与替代

| 环节 | 是否失败 | 说明 / 替代 |
|---|---|---|
| `bun install 19.4.0` | 否 | 一次成功（exit 0，9.93s）。未触发 npm 兜底。若失败，兜底命令：`npm install --registry=https://registry.npmmirror.com/`（临时目录内），注意 npm 不会生成 `bun.lock`，需再验证锁文件语义。 |
| `bun run dump-tools.ts` | 否（退出 0） | `failed=2` 属**预期内非致命**（hub 已不存在、github isolated 返回 null），不影响 14 项落地。 |
| runbook `maxTimeout` 机械断言 | **判据失效** | 工具级 desc 无该字面量；改用参数级 `timeout.description -match 'clamped to 1-3600'`。 |
| `pi-ai` 未在根 deps 声明 | 潜在脆弱点 | 本次靠扁平 hoist 成功；如需稳健可显式加 `"@oh-my-pi/pi-ai": "19.4.0"`（注意需与 `pi-coding-agent` 同版本，防版本哨兵）。 |

其它真实环境注意（未触发但需保留）：Windows 文件锁（跑批前关闭在跑的 dev/Electron 实例）；`build/ide/` 产物被 gitignore；根 `pnpm-lock.yaml` 全程不可动（本次仅临时目录，零污染）。

---

## 8. 结论

1. **W0 关键步骤在 19.4.0 真实可执行**：`bun install`（9.93s，61 包，exit 0）+ `bun run dump-tools.ts`（2.3s，exit 0）均成功，无网络/解析失败，无需 npm 兜底。
2. **产物符合预期**：catalog 落地 **14** 项工具；**bash 无 `cwd`、含 `notify`、`additionalProperties:false`、`required=["command"]`**；timeout 上限钳制文案位于**参数级** desc（`clamped to 1-3600`）。
3. **与 19.2.1 差异可控**：8 项完全一致；6 项有差异——`bash`（去 cwd + notify，核心目标）、`eval`（去 sh.cwd、scheme→help://）、`ast_edit`（resolve 语义文案）、`read`/`grep`/`glob`（描述或 limit 类型微调）。`IDE_TOOL_NAMES` 12 项齐全，无 fail-loud。
4. **需在 W0 计划中修正/登记**：(a) `maxTimeout` 机械断言改参数级判据；(b) eval/ast_edit 的 `xd://`→`help://`/`resolve` 文案变化与下游协议的对齐口径；(c) `failed=2`（hub/github）作为预期值写入验证基线；(d) `pi-ai` hoist 依赖的显式化评估。
5. **仓库零污染**：所有安装与产物仅在 `C:\Users\1\AppData\Local\Temp\opencode\r4-w0`，未复制回仓库；本文件为唯一写入的仓库文件。

---

*证据边界：真实执行 `bun install` / `bun run dump-tools.ts` 于临时目录；catalog 断言与差异比对基于临时产物与仓库跟踪 catalog；未修改仓库任何源码/锁/构建产物。*
