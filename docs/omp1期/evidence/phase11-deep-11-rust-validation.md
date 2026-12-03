# 第十一期第二轮深挖 - 11 Rust 验证专轨（D11）

> 轨道：round 11 Rust 验证专轨（D11）
> 上游：`D:\code\oh-my-pi` @ `2c974c4c`（19.4.1）
> 下游：`D:\code\me\yuan-platform`，已安装 `@oh-my-pi/pi-natives@19.2.1` leaf
> 约束：只在系统层执行 cargo / Node 临时脚本；未改仓库源码；除本 evidence 外未写仓库文件；未执行 pnpm/typecheck/lint/Jest。
> 结论口径：以下均为本机实测，失败/偏差如实记录。

---

## 1. 环境与 PATH

### 1.1 实测版本

| 项 | 值 | 说明 |
|---|---|---|
| Rust stable | `rustc 1.100.1 (20ddd0171 2026-11-25)` / `cargo 1.100.1 (3acc79c0c 2026-11-05)` | 低于上游 `rust-version = "1.101"` |
| Rust nightly | `rustc 1.102.0-nightly (f5cedb83a 2026-11-07)` | `nightly-2026-11-08`，上游 `rust-toolchain.toml` 钉版 |
| CMake | `3.31.6-msvc6` | VS 2022 BuildTools 自带，默认不在 PATH |
| Ninja | `1.12.1` | VS 2022 BuildTools 自带，默认不在 PATH |
| Node | `v24.13.0` | `createRequire` 直载 addon 可用 |
| 原生 addon | `build/ide/node_modules/@oh-my-pi/pi-natives-win32-x64/pi_natives.win32-x64-baseline.node`，155,072,512 字节 | 包版本 `19.2.1` |

关键事实：当前 PowerShell 会话默认 PATH **不含** `%USERPROFILE%\.cargo\bin`，也不含 VS 的 cmake/ninja。所有 cargo 命令均在命令内临时前置 PATH 后执行。

### 1.2 可复用 PATH 注入命令（会话级，已实测）

```powershell
$vswhere  = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$vsRoot   = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
$cargoBin = Join-Path $env:USERPROFILE '.cargo\bin'
$cmakeBin = Join-Path $vsRoot 'Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin'
$ninjaBin = Join-Path $vsRoot 'Common7\IDE\CommonExtensions\Microsoft\CMake\Ninja'
$env:Path = "$cargoBin;$cmakeBin;$ninjaBin;$env:Path"

cmake --version   # 期望：cmake version 3.31.6-msvc6
ninja --version   # 期望：1.12.1
rustc --version   # 期望：1.100.1（在 D:\code\oh-my-pi 内会按 rust-toolchain.toml 切 nightly）
```

持久化（本次**未执行**，避免改系统环境）：

```powershell
[Environment]::SetEnvironmentVariable(
  'Path',
  "$cargoBin;$cmakeBin;$ninjaBin;" + [Environment]::GetEnvironmentVariable('Path','User'),
  'User'
)
```

---

## 2. cargo 测试结果

执行目录 `D:\code\oh-my-pi`，cargo 自动使用 `nightly-2026-11-08`。

| 命令 | 结果 | 耗时（实测） |
|---|---|---|
| `cargo test -p omp-xfs` | **exit 0**，`184 passed; 0 failed; 0 ignored`；doctests `1 passed; 9 ignored` | 总 30.7s（冷编译 23.36s + 单测 5.94s） |
| `cargo test -p omp-diff` | **exit 0**，`12 passed; 0 failed; 0 ignored`；0 doctests | 总 0.4s（热缓存） |

`omp-xfs` 184 个单测按模块统计（脚本按测试名前缀计数，合计 184）：

| 模块 | 数量 | 模块 | 数量 |
|---|---:|---|---:|
| `grep::` | 72 | `walk::` | 37 |
| `fs::` | 21 | `ignore::` | 16 |
| `glob::` | 13 | `watch::` | 10 |
| `pattern::` | 9 | `exec::` | 6 |

说明：

- 唯一告警为 `omp-xfs` 的 `unused dependency serde_json`，不影响测试。
- `omp-xfs` 已覆盖 grep/glob/walk/ignore/pattern/watch 的核心语义，包括 gitignore 级联、路径排序、limit/offset、分页、二进制/长行、并行 worker 一致性。
- 原始日志：`%TEMP%\omp-xfs-test.log`、`%TEMP%\omp-diff-test.log`。

---

## 3. 导出探测（19.2.1 addon）

加载方式（已验证，绕开 ESM loader）：

```js
const { createRequire } = require('node:module');
const addon = 'D:\\code\\me\\yuan-platform\\build\\ide\\node_modules\\@oh-my-pi\\pi-natives-win32-x64\\pi_natives.win32-x64-baseline.node';
const n = createRequire(__filename)(addon);
```

| 导出 | typeof | 备注 |
|---|---|---|
| `grep` | function | Promise，支持 content/count/filesWithMatches |
| `glob` | function | Promise，返回 `{ matches, totalMatches }` |
| `search` | function | 同步，内存内容一次性搜索 |
| `fuzzyFind` | function | Promise，模糊路径搜索 |
| `countTokens` | function | 同步，多编码 |
| `diffLines` | function | 同步，jsdiff `diffLines` 语义 |
| `diffWords` | function | 同步，jsdiff `diffWords` 语义 |
| `diffLineRuns` | function | 同步，仅 counts |
| `diffLineRunsWithin` | function | 同步，带 maxEdits |
| `analyzeBashApproval` | **undefined** | 19.2.1 缺失 |
| `astGrep` / `executeShell` / `FileLock` / `DirectoryWatcher` | function | 其余能力可用 |

其他实测：

- `Object.keys(n).length = 183`。
- 含 `bash|approval|analy` 的导出：`[]`（空）。
- 运行时枚举可用：`GrepOutputMode.Content='content'`、`Count='count'`、`FilesWithMatches='filesWithMatches'`；`FileType.File=1/Dir=2/Symlink=3`；`Encoding` 含 `O200kBase/Cl100kBase/ClaudeV3/ClaudeV47/ClaudeV5/ClaudeV5Sonnet/Qwen3/DeepSeekV3/KimiK2/Glm5/Jev`。

---

## 4. grep 实测

固定夹具：`C:\Users\1\AppData\Local\Temp\opencode\d11-fixture`

```text
.gitignore            -> ignored/  *.log  node_modules/
src/a.ts              -> TODO
src/b.ts              -> TODO + todo
src/nested/c.ts       -> TODO
ignored/secret.ts     -> TODO（应被 .gitignore 排除）
node_modules/pkg/index.ts -> TODO（应被 .gitignore 排除）
.hidden/visible.ts    -> TODO + hidden
notes.md              -> TODO + 中文 + emoji
```

命令：

```powershell
node C:\Users\1\AppData\Local\Temp\opencode\d11-probe.cjs
```

实测结果（`grep({ pattern:'TODO', path:root, glob:'*.ts', mode:'content' })`）：

```json
{
  "matches": [
    { "path": ".hidden/visible.ts", "lineNumber": 1, "line": "// TODO: hidden dir" },
    { "path": "src/a.ts", "lineNumber": 2, "line": "  // TODO: wire grep" },
    { "path": "src/b.ts", "lineNumber": 2, "line": "// TODO: beta cleanup" },
    { "path": "src/nested/c.ts", "lineNumber": 2, "line": "  // TODO: nested gamma" }
  ],
  "totalMatches": 4,
  "filesWithMatches": 4,
  "filesSearched": 4
}
```

对照与边界：

| 项 | 实测 |
|---|---|
| Node 手写递归（跳过 ignored/node_modules） | `MANUAL_COUNT=4`，`MATCH_EQUALS_MANUAL=true` |
| `ignoreCase:true`（pattern `todo`） | `totalMatches=5`，`filesWithMatches=4`（b.ts 多一行） |
| `mode:'count'` | 每文件 `matchCount=1`，`lineNumber=0/line=''` |
| `mode:'filesWithMatches'` | 4 条文件记录，无行内容 |
| `hidden` 缺省 | **true**（`.hidden/visible.ts` 命中；`hidden:false` 时 0 命中） |
| `.gitignore` | 默认生效：`ignored/`、`node_modules/` 均未搜索 |
| 排序 | 按相对路径字典序 + 行号（`.hidden` < `src`） |
| `maxCount:2` | 返回前 2 条，`limitReached=true` |
| `offset:2` | 返回后 2 条，`totalMatches=4` |
| `search`（内存一次性） | `{"matches":[{"lineNumber":1,"line":"// TODO: x"}],"matchCount":1,"limitReached":false}` |

结论：默认 `hidden=true` 是 grep 与 glob 的关键差异；下游 R3 对接时若要保持旧 grep 语义，需要显式传 `hidden`，不能依赖默认值。

---

## 5. glob 实测

同一夹具，命令同上（`d11-probe.cjs`）。

| 调用 | 实测结果 |
|---|---|
| `{pattern:'*.ts', path:root}` | `3` 条：`src/a.ts`、`src/b.ts`、`src/nested/c.ts`；`.hidden/`、`ignored/`、`node_modules/` 均排除 |
| `{pattern:'**/*.ts', path:root}` | 同上 3 条（`*.ts` 默认递归） |
| `{pattern:'**/*.ts', hidden:true}` | 增加 `.hidden/visible.ts`，共 4 条 |
| `{pattern:'*.ts', gitignore:false}` | 增加 `ignored/secret.ts`，共 4 条 |
| `{pattern:'*.ts', gitignore:false, hidden:true, includeNodeModules:true}` | 6 条，含 `node_modules/pkg/index.ts` |
| `{pattern:'*.ts', maxResults:2}` | 返回 `src/a.ts`、`src/b.ts`，`totalMatches=2`（被 limit 截断后计数） |
| `{pattern:'*.ts', sortByMtime:true}` | `src/nested/c.ts`、`src/b.ts`、`src/a.ts`（新→旧） |
| `{pattern:'*.md', path:root}` | `notes.md` |

结构：

- `matches[i] = { path, fileType }`，`path` 为**相对路径、正斜杠**；普通文件 `fileType=1`；目录为 `2`。
- 默认输出按**路径字典序**；`sortByMtime:true` 才按 mtime 倒序。
- 默认 `hidden=false`、`gitignore=true`、`recursive=true`。
- `maxResults` 会先截断再返回，`totalMatches` 等于返回条数（非全量匹配数）。

下游 `openclaw/glob/tool.ts` 的旧语义是：`absolute` 默认 true、`nodir` 默认 true、`dot` 默认 false、`sortBy` 默认 `mtime`、`gitignore:true`、`limit:1000`。**R4 对接时必须做：相对→绝对路径转换、默认排序改 mtime、limit 与 total 语义对齐。**

---

## 6. token 实测

命令同上。默认编码实测等于 `O200kBase`。

| 输入 | 默认 | O200k | Cl100k | ClaudeV3 | ClaudeV47 | ClaudeV5 | ClaudeV5Sonnet | Qwen3 | DeepSeek | Kimi | GLM | Jev |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `hello world` | 2 | 2 | 2 | 2 | 3 | 3 | 3 | 2 | 2 | 2 | 2 | 2 |
| `你好，世界` | 3 | 3 | 6 | 6 | 6 | 5 | 5 | 3 | 3 | 3 | 3 | 4 |
| `😀😀🚀` | 4 | 4 | 7 | 8 | 8 | 7 | 7 | 5 | 6 | 6 | 5 | 6 |
| `const x = 1; // 你好 😀` | 10 | 10 | 11 | 13 | 13 | 13 | 13 | 10 | 11 | 11 | 10 | 11 |

补充：

- `countTokens(['hello world','你好，世界'],'O200kBase') = 5`，与逐条相加一致（数组返回总和）。
- 与下游已用的 `gpt-tokenizer@3.4.0` 对拍 5 个样本，`O200kBase` 计数**全部一致**（2/3/4/10/10）。
- Claude 三个版本并不等价：`ClaudeV3` 与 `ClaudeV47/V5` 在 ascii/中文/emoji 上均有差异，R2 的模型→编码映射不能简单把 Claude 全归一到 `ClaudeV3`。
- 中文/emoji 在不同 BPE 间差异显著（中文 3~6，emoji 4~8），必须按目标模型选择 encoding。

---

## 7. 19.4.1 差异

以上游已生成的 `packages/natives/native/index.d.ts`（19.4.1）与下游 `pi-natives@19.2.1` 的 `native/index.d.ts` 做集合对比：

| 类别 | 19.4.1 | 19.2.1 | 差异 |
|---|---:|---:|---|
| 顶层函数 | 135 | 131 | 新增 7、移除 3 |
| class | 34 | 30 | 新增 4 |
| enum | 24 | 22 | 新增 2 |

19.2.1 缺失、19.4.1 新增的函数（7 个，与运行时探测一致）：

| Rust | JS | crate | 下游当前使用 |
|---|---|---|---|
| `analyze_bash_approval` | `analyzeBashApproval` | `shell.rs` | 未使用（全仓无原生调用） |
| `has_seccomp_tracking` | `hasSeccompTracking` | `changes.rs` | 未使用 |
| `list_processes_with_env_prefix` | `listProcessesWithEnvPrefix` | `ps.rs` | 未使用（下游用 19.2.1 的 `listProcessesWithEnv`） |
| `render_html` | `renderHtml` | `web.rs` | 未使用（下游自有 TS `htmlToMarkdown`/`renderHtmlWithBrowser`） |
| `resolve_snapcompact_font` | `resolveSnapcompactFont` | `snapcompact.rs` | 未使用 |
| `resolve_touch_scope` | `resolveTouchScope` | `changes.rs` | 未使用 |
| `spawn_breakaway` | `spawnBreakaway` | `rawproc.rs` | 未使用 |

19.4.1 新增的 class / enum（19.2.1 无）：

| 类别 | 新增项 |
|---|---|
| class | `MessageCounter`、`Reader`、`ShellDeadline`、`TouchSession` |
| enum | `ShellAccess`、`ThinkingReplay` |

19.2.1 有、19.4.1 已移除的函数（3 个）：

| JS | 说明 |
|---|---|
| `htmlToMarkdown` | 下游同名的是自研 TS 函数，非原生调用，不受影响 |
| `listProcessesWithEnv` | 下游未使用 |
| `snapcompactSupportedChars` | 下游未使用 |

`analyzeBashApproval` 19.4.1 签名：

```ts
export declare function analyzeBashApproval(
  command: string,
  dialect?: 'bash' | 'zsh'
): BashApprovalAnalysis
```

判断：

- **R1-R4 不依赖上述任何新增导出**。R1 用 `diffLines/diffWords/diffLineRuns`、R2 用 `countTokens`、R3 用 `grep`、R4 用 `glob`，19.2.1 全部具备（函数集合差集不含这五个）。
- `analyzeBashApproval`、`ShellDeadline`、`ShellAccess`、`TouchSession`、`MessageCounter`、`ThinkingReplay` 对应 67 号计划 §4-09 第 4 条「新 native 能力接入」，**属于 09-peripheral，不是 R1-R4 的前置**。
- 19.4.1 对 R1-R4 的价值是版本一致性与缺失导出 fail-loud，而非功能刚需；若暂不升级，必须在加载层做 `typeof fn === 'function'` 能力探测，禁止直接调用缺失导出。
- 19.2.1 的 `index.d.ts` 中也不存在 `analyzeBashApproval`，与运行时一致；19.4.1 d.ts 中存在该签名。

---

## 8. R1-R4 验收命令与预期输出

前置（所有命令）：

```powershell
$env:Path = "$env:USERPROFILE\.cargo\bin;C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin;C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\Common7\IDE\CommonExtensions\Microsoft\CMake\Ninja;$env:Path"
```

### R0 加载兜底（R1-R4 共用）

```powershell
node -e "const{createRequire}=require('node:module');const n=createRequire(process.cwd()+'\\x')('D:/code/me/yuan-platform/build/ide/node_modules/@oh-my-pi/pi-natives-win32-x64/pi_natives.win32-x64-baseline.node');for(const k of ['grep','glob','countTokens','diffLines','diffWords','diffLineRuns'])if(typeof n[k]!=='function')throw new Error('missing '+k);console.log('ok',Object.keys(n).length)"
```

预期：`ok 183`，缺失任一导出即抛错（fail-loud）。

### R1 diff

```powershell
cd D:\code\oh-my-pi; cargo test -p omp-diff
node C:\Users\1\AppData\Local\Temp\opencode\d11-compare.cjs
```

预期：

- `test result: ok. 12 passed; 0 failed`。
- 8 组语料 `linesEq true wordsEq true`（simple / no-trailing-newline / insert-middle / unicode / emoji / words-punct / words-zh / empty），即与 `diff@9.0.0`（jsdiff）逐项等价。
- `diffLines('a\nb\n','a\nc\n')` 输出 `[{value:'a\n',count:1,added:false,removed:false},{value:'b\n',count:1,added:false,removed:true},{value:'c\n',count:1,added:true,removed:false}]`。

### R2 tokenizer

```powershell
node C:\Users\1\AppData\Local\Temp\opencode\d11-probe.cjs
node C:\Users\1\AppData\Local\Temp\opencode\d11-compare.cjs
```

预期：

- `TOKENS ascii {"default":2,"O200kBase":2,...}`；`default` 恒等于 `O200kBase`。
- `TOKENS_ARRAY_SUM=5` 且等于逐条相加。
- `TOKEN_CMP` 5 个样本 native `O200kBase` 与 `gpt-tokenizer@3.4.0` 全部相等。
- 中文/emoji 在 `Cl100k/Claude*/Qwen/DeepSeek/Kimi/GLM/Jev` 间存在差异，映射表需按模型落表。

### R3 grep

```powershell
node C:\Users\1\AppData\Local\Temp\opencode\d11-probe.cjs
```

预期（夹具 `d11-fixture`）：

- `GREP_RESULT_JSON`：`totalMatches=4`、`filesWithMatches=4`、`filesSearched=4`，路径为 `.hidden/visible.ts`、`src/a.ts`、`src/b.ts`、`src/nested/c.ts`。
- `MATCH_EQUALS_MANUAL=true`、`MANUAL_COUNT=4`。
- `GREP_IGNORECASE_TOTAL=5`。
- `GREP_HIDDEN_OFF_TOTAL=0`、`GREP_HIDDEN_ON_TOTAL=2`（pattern `hidden`，同文件两行）。
- `GREP_MAXCOUNT2` 返回 2 条且 `limitReached=true`；`GREP_OFFSET2` 返回 2 条且 `totalMatches=4`。
- 验收判定：固定夹具上原生结果集与旧递归实现逐条一致；下游需显式传 `hidden`，避免默认 true 放大结果。

### R4 glob

```powershell
node C:\Users\1\AppData\Local\Temp\opencode\d11-probe.cjs
```

预期（夹具 `d11-fixture`）：

- `GLOB_TS_JSON`：3 条 `src/a.ts`、`src/b.ts`、`src/nested/c.ts`，`totalMatches=3`。
- `GLOB_HIDDEN_PATHS`：4 条（含 `.hidden/visible.ts`）。
- `GLOB_NO_GITIGNORE_PATHS`：4 条（含 `ignored/secret.ts`）。
- `GLOB_INCLUDE_NODE_MODULES_PATHS`：6 条（含 `node_modules/pkg/index.ts`）。
- `GLOB_MAX2`：2 条，`totalMatches=2`。
- `GLOB_SORT_MTIME_PATHS`：`src/nested/c.ts`、`src/b.ts`、`src/a.ts`。
- 验收判定：gitignore 级联正确（ignored/node_modules 默认排除）；默认路径排序与下游 mtime 排序不一致，适配层必须显式 `sortByMtime` 或自行排序；相对路径需转绝对路径。

---

## 9. 阻塞与风险

1. **PATH 未持久化**：cargo 与 VS cmake/ninja 默认均不在 PATH；本 evidence 只验证了会话级注入，未改用户/系统环境变量。新机/CI 需按 §1.2 固化。
2. **版本偏斜**：本机 leaf 为 19.2.1，上游为 19.4.1；7 个新函数缺失，其中 `analyzeBashApproval` 是 09-peripheral 的接入项，不是 R1-R4 前置。直接调用缺失导出会 `undefined is not a function`，必须能力探测/d.ts 校验。
3. **ESM loader 风险未消除**：Node v24 下 `import.meta.dir` 为 `undefined`；本次全部走 `createRequire(.node)` 已验证可用，但未验证 Electron 主进程走 `native/index.js` 的路径。R1-R4 落地建议统一显式 `createRequire` 兜底。
4. **grep/glob 默认语义与下游旧实现有差异**：grep `hidden` 默认 true（旧工具多按 dot=false）；glob 默认相对路径、路径排序、`totalMatches` 为截断后值（旧工具绝对路径、默认 mtime、limit 前统计候选）。R3/R4 适配层必须显式对齐，不能裸替换。
5. **omp-natives 全量重编未验证**：未在本机重编 `pi_natives`（webrtc/opus/tokenizers/resvg/syntect/pdf + 三平台 SDK 成本过高）；所有结论基于已发布 19.2.1 addon 的实测。
6. **仅验证 win32-x64**：`win32-arm64` / `darwin` / `linux` 未验证，沿用现有 `natives-matrix` 门禁。
7. **fuzzyFind 未做深度语义对拍**：仅确认导出为 function 且 `fuzzyFind({query:'src',path:...})` 返回 `{matches:[{path:'src/',isDirectory:true,score:130}],totalMatches:1}`；R1-R4 不依赖它，未继续展开。
