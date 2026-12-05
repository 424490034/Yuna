# 第十一期第三轮 R3-10：Rust / 压缩性能基线真实测量

> 只读测量：未修改任何仓库源码；临时基准脚本仅位于 `C:\Users\1\AppData\Local\Temp\opencode\r3-10-*.cjs`。
> 上游参照：`D:\code\oh-my-pi` 19.4.1；下游实测：`D:\code\me\yuan-platform` 已安装的 `@oh-my-pi/pi-natives@19.2.1`。
> 本轮目标：为 R1(diff) / R2(tokenizer) / R3(grep) / R4(glob) 给出真实收益倍数、前提条件与回退边界。

---

## 1. 背景与测量口径

### 1.1 实测环境

| 项 | 值 |
|---|---|
| OS / Shell | Windows / PowerShell 7 |
| Node | v24.13.0 |
| CPU | AMD Ryzen 9 7950X（16C/32T） |
| 内存 | 33,454,469,120 B（约 31.2 GiB） |
| 原生 addon | `build/ide/node_modules/@oh-my-pi/pi-natives-win32-x64/pi_natives.win32-x64-baseline.node`，155,072,512 B，版本 19.2.1 |
| 加载方式 | `createRequire(__filename)(addonPath)`，`Object.keys(natives).length === 183` |
| 对比库 | `diff@9.0.0`、`gpt-tokenizer@3.4.0`、`globby@16.2.1`（fast-glob 3.3.3） |

能力探测结果：`diffLines` / `diffWords` / `diffLineRuns` / `structuredPatchHunks` / `countTokens` / `grep` / `glob` 均为 function；`Encoding` 枚举在 19.2.1 仅有 11 项（缺 Qwen2/MiniMax/Llama4/Gemma3/Gemma4/Gemini4）。

### 1.2 计时方法

- 每个基准先做 1 次预热，再连续测量 3 次，取**中位数**；同时记录各次原始耗时与 `process.memoryUsage()` 的 heap/rss 增量中位数。
- 每轮测量前强制 `global.gc()`（脚本以 `--expose-gc` 运行），减少上一轮对象残留干扰。
- diff 语料由确定性 LCG 生成，`oldText` 与 `newText` 做定点增删改（每 97 行改、每 211 行删、每 173 行插），保证各实现输入完全一致。
- 一致性判定：diff 对比 added/removed/chunks 与内容滚动哈希；token 对比计数；grep 对比 total/filesWith；glob 对比排序后的完整路径集合。

### 1.3 临时脚本

```
r3-10-common.cjs        计时/内存/语料公共库
r3-10-diff.cjs          jsdiff vs native diffLines/diffWords
r3-10-token.cjs         gpt-tokenizer vs native countTokens
r3-10-token-overhead.cjs 短文本单调用开销 + 重复/唯一长文本
r3-10-corpus.cjs        生成 1261 文件 / 1.58 MB 固定语料
r3-10-grep.cjs          旧 JS 递归正则 vs native grep
r3-10-glob.cjs          globby vs native glob
```

语料规模：diff 覆盖 1 KB / 8 KB / 1 MB / 10 MB；token 覆盖 64 KB / 256 KB / 550 KB / 1 MB；grep/glob 固定为 1261 个文件、1,617,804 B，其中实际搜索 1021 个文件（`node_modules/` 200 个、`ignored/` 30 个、`logs/*.log` 10 个被 gitignore/硬跳过）。

---

## 2. diff 基准（R1）

命令示例：

```powershell
node r3-10-diff.cjs lines 1024 ascii
node r3-10-diff.cjs lines 10240 ascii
node r3-10-diff.cjs lines 1024 crlf
node r3-10-diff.cjs lines 1024 chinese
node r3-10-diff.cjs words 1024 ascii
node r3-10-diff.cjs words 1024 chinese
```

### 2.1 diffLines

| 语料 | 规模 | jsdiff 中位数 | native 中位数 | 倍数 | jsdiff heap | native heap | 结果一致 |
|---|---|---:|---:|---:|---:|---:|---|
| ascii 1 KB | 15 行 | 0.035 ms | 0.018 ms | 1.97x | 0.02 MB | 0 MB | 是 |
| ascii 8 KB | 112 行 | 0.184 ms | 0.032 ms | 5.82x | 0.08 MB | 0.01 MB | 是 |
| ascii 1 MB | 14,279 行 | 19.39 ms | 5.96 ms | **3.25x** | 3.38 MB | 1.08 MB | 是 |
| CRLF 1 MB | 14,086 行 | 18.94 ms | 5.44 ms | **3.48x** | 4.42 MB | 1.08 MB | 是 |
| 中文 1 MB | 11,141 行 | 13.59 ms | 3.80 ms | **3.57x** | 0.47 MB | 1.02 MB | 是 |
| ascii 10 MB | 142,983 行 | 1,828.14 ms | 183.04 ms | **9.99x** | 75.63 MB | 10.83 MB | 是 |

### 2.2 diffWords

| 语料 | 规模 | jsdiff 中位数 | native 中位数 | 倍数 | jsdiff heap | native heap | 结果一致 |
|---|---|---:|---:|---:|---:|---:|---|
| ascii 64 KB | 897 行 / ~1.6 万词 | 6.22 ms | 2.01 ms | 3.09x | 2.38 MB | 0.07 MB | 是 |
| ascii 1 MB | 14,279 行 | 216.68 ms | 42.56 ms | **5.09x** | 21.46 MB | 1.06 MB | 是 |
| 中文 1 MB | 11,141 行 | 316.54 ms | 58.07 ms | **5.45x** | 13.16 MB | 0.99 MB | 是 |

### 2.3 观察

- 所有语料下 `added/removed/chunks/内容哈希` 完全一致，说明 native `diffLines` / `diffWords` 与 jsdiff@9 的语义等价在 ASCII、CRLF、中文上都成立。
- 收益随规模增长：1 MB 行级约 3.2~3.6x，10 MB 达约 10x；原因是 jsdiff 的内存与 Myers 开销增长更快，而 native 在 Rust 侧处理且堆增量小。
- 10 MB 时 jsdiff 单次耗时约 1.8 s、heap 增量约 76 MB，若在渲染进程同步执行会造成明显卡顿甚至内存压力；native 约 183 ms、heap 约 11 MB。
- 小文本（1 KB）native 仍有约 2x 优势，绝对耗时都在微秒级，不存在「小输入反而更慢」的交叉点。

---

## 3. token 基准（R2）

命令示例：

```powershell
node r3-10-token.cjs 64
node r3-10-token.cjs 256
node r3-10-token.cjs 1024
node r3-10-token-overhead.cjs
```

语料为多语言混合（英文、中文、日文、韩文、emoji（含 ZWJ 家庭与国旗）、代码片段、编号行），确定性生成。

### 3.1 countTokens 对比

| 语料 | UTF-8 规模 | 字符数 | gpt o200k | native o200k | 倍数 | gpt cl100k | native cl100k | 倍数 | 计数一致 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 混合 64 KB | 65,543 B | 43,083 | 3.12 ms | 2.07 ms | 1.51x | 2.23 ms | 1.72 ms | 1.30x | 是 |
| 混合 256 KB | 262,146 B | 171,698 | 12.79 ms | 8.43 ms | 1.52x | 9.50 ms | 6.95 ms | 1.37x | 是 |
| 混合 1 MB | 1,048,583 B | 691,451 | 61.44 ms | 32.30 ms | **1.90x** | 42.78 ms | 26.78 ms | **1.60x** | 是 |

计数一致性：1 MB 下 o200k 均为 291,509，cl100k 均为 374,444，逐字节完全一致；64 KB、256 KB 同样完全一致。

### 3.2 短文本 / 重复文本

| 场景 | 规模 | gpt-tokenizer | native | 倍数 | 计数一致 |
|---|---|---:|---:|---:|---|
| 短文本 20,000 次 | 195 字符/次 | 239.54 ms（11.98 µs/次） | 71.33 ms（3.57 µs/次） | **3.36x** | 是 |
| 重复长文本 | 550,000 字符 | 28.80 ms | 8.27 ms | **3.48x** | 是 |
| 唯一长文本 | 550,000 字符 | 32.51 ms | 8.08 ms | **4.02x** | 是 |

### 3.3 观察

- 计数结果在 o200k / cl100k 下与 gpt-tokenizer **完全一致**，这是替换成立的关键前提。
- 速度优势区间约 **1.3x ~ 4x**：混合长文本 1.5~1.9x，短文本高频调用 3.4x，重复/唯一 550 KB 文本 3.5~4x。
- gpt-tokenizer 的重复文本略快于唯一文本（合并缓存生效），但 native 仍领先；说明 native 优势不是靠缓存假设。
- native `countTokens` 返回纯数字，测量中 heap 增量约 0；gpt-tokenizer `countTokens` 内部仍构造 token 序列，256 KB 时 `encode` heap 增量约 7.94 MB。内存收益主要来自「不保留 token 数组」。
- 注意：`decode` / 按 token 截断仍需要 gpt-tokenizer，native 19.2.1 只有计数；Claude 系列是 ctok 重建而非官方分词器，不能以「完全精确」宣传。

---

## 4. grep 基准（R3）

命令示例：

```powershell
node r3-10-corpus.cjs
node r3-10-grep.cjs all TODO content
node r3-10-grep.cjs ts TODO content
node r3-10-grep.cjs all "TODO|FIXME" content
node r3-10-grep.cjs all "TODO|FIXME|lorem" content
node r3-10-grep.cjs all TODO count
node r3-10-grep.cjs all TODO filesWithMatches
```

旧实现按仓库现状模拟：递归 `readdirSync` + 硬跳过 `node_modules/.git` + 解析根 `.gitignore` + 逐行 `new RegExp(pattern,'g').test`；native 使用 `grep({ pattern, path, gitignore:true, hidden:true, mode })`。

语料：1261 文件 / 1.58 MB；实际搜索 1021 文件；被排除 200 个 `node_modules` 文件、30 个 `ignored/` 文件、10 个 `*.log`。

| 场景 | 模式 | 匹配数 | 旧 JS 中位数 | native 中位数 | 倍数 | 计数一致 |
|---|---|---:|---:|---:|---:|---|
| 全量 | `TODO` | 354 | 54.61 ms | 11.50 ms | **4.75x** | 是 |
| 仅 `*.ts` | `TODO` | 187 | 28.90 ms | 5.90 ms | **4.90x** | 是 |
| 全量 | `TODO\|FIXME` | 441 | 55.53 ms | 11.25 ms | **4.94x** | 是 |
| 全量 | `TODO\|FIXME\|lorem` | 24,441 | 55.37 ms | 30.51 ms | **1.81x** | 是 |
| count 模式 | `TODO` | 354 | 56.73 ms | 11.04 ms | **5.14x** | 是 |
| filesWithMatches | `TODO` | 354 | 52.45 ms | 10.69 ms | **4.91x** | 是 |

观察：

- 典型稀疏匹配场景 native 稳定 **4.8~5.1x**；`*.ts` 过滤后因搜索文件减半，双方耗时都下降，倍数保持约 5x。
- 当结果集极大（24,441 条匹配，几乎每行命中）时，native 优势降至 **1.81x**：耗时瓶颈从「扫描」转为「把 Match 对象经 N-API 编组到 JS」，native heap 增量升至约 4.26 MB。此时应使用 `count` / `filesWithMatches` 模式，或设置 `maxCount`/分页。
- count 与 filesWithMatches 模式不返回大对象，保持约 5x，且 `totalMatches` 与旧实现逐条一致。
- 旧实现 `maxFileSize` 默认 10 MB 直接跳过，native 对目录搜索是「>4 MiB 仅扫前 4 MiB 并标记」，语义有差异，替换时需确认超大树文件行为。

---

## 5. glob 基准（R4）

命令示例：

```powershell
node r3-10-glob.cjs ts
node r3-10-glob.cjs tsjs
```

globby 使用 `globby(pattern, { cwd, absolute:false, onlyFiles:true, dot:false, gitignore:true, followSymbolicLinks:false })`；native 使用 `glob({ pattern, path, recursive:true, hidden:false, gitignore:true, fileType:1, cache })`。路径统一转为 `/` 分隔并排序后比较。

| 场景 | globby 模式 | native 模式 | 结果数 | globby 中位数 | native 中位数 | 倍数 | native 缓存 | 缓存倍数 | 集合一致 |
|---|---|---|---:|---:|---:|---:|---:|---:|---|
| ts | `**/*.ts` | `*.ts` | 501 | 11.81 ms | 1.03 ms | **11.46x** | 0.686 ms | **17.23x** | 是 |
| ts+js | `**/*.{ts,js}` | `*.{ts,js}` | 668 | 16.94 ms | 1.86 ms | **9.13x** | 1.167 ms | **14.52x** | 是 |

观察：

- 无缓存时 native **9~11x**；开启 `cache:true` 后目录列举复用，达 **14~17x**。
- 两条模式的返回路径集合与 globby 完全一致（排序后逐项相等），`gitignore`、hidden 默认差异已按调用参数对齐（globby `dot:false` 对应 native `hidden:false`）。
- native glob 不提供 `exclude` / `maxDepth` / `absolute` / `nodir` / extglob；`totalMatches` 是「截断后」数量而非 globby 的全量候选数。依赖这些语义的调用点需要 JS 侧后处理或保留原实现。

---

## 6. 收益结论

| 能力 | 典型收益 | 峰值收益 | 关键前提 | 判定 |
|---|---|---|---|---|
| R1 diffLines | 1 MB 约 **3.2~3.6x** | 10 MB 约 **10x** | 输入为字符串；接受异步化（nodeServer）或主进程直接调用 | 强收益 |
| R1 diffWords | 1 MB 约 **5.1~5.5x** | — | 同上；语义与 jsdiff 完全等价 | 强收益 |
| R2 countTokens | 混合长文本 **1.5~1.9x** | 短文本/重复文本 **3.4~4x** | 仅需计数；encoding 在 19.2.1 支持范围内；decode/截断仍需 JS | 中等收益、正确性完美 |
| R3 grep | 稀疏匹配 **4.8~5.1x** | count/filesWithMatches 约 **5x** | 结果集不宜过大；正则特性需在 Rust regex/PCRE2 覆盖内 | 强收益（需控结果规模） |
| R4 glob | **9~11x** | 缓存后 **14~17x** | 模式简单、无需 exclude/maxDepth/extglob 全量语义 | 强收益 |

综合：R1/R3/R4 是「数量级或接近数量级」的收益，R2 是「稳定但不夸张」的收益。四者的**正确性一致性**在本轮语料上均通过：diff 全签名一致、token 计数逐字节一致、grep 计数一致、glob 路径集合一致。

对压缩/上下文场景的直接含义：

- 大文件 diff 从「同步阻塞渲染」变为「主进程 183 ms 级」具备可行性；10 MB 时 jsdiff 的 1.8 s / 76 MB 是当前需要规避的主要卡顿源。
- token 计数替换后可在不保留 token 数组的前提下计数，适合高频状态栏/预算估算；但相对收益只有 1.5~4x，不能期望数量级下降。
- grep/glob 替换后主进程工具调用的扫描成本显著下降；glob 的 10x 级收益对代理的工具循环最明显。

---

## 7. 回退场景

### 7.1 R1 diff

- addon 不可用 / 版本缺 diff 导出 → 回退 jsdiff；需保留 `YUNA_NATIVE_DIFF` 灰度开关。
- 渲染进程 `useMemo` 同步路径无法直接改异步时，性能收益会被「异步化改造」抵消；建议 #8/#9 在主进程同步调用，UI 展示类走异步 + loading。
- #4 `parsePatch/reversePatch/applyPatch` 无 native 对应 API，必须保留 jsdiff；这部分不在收益范围内。
- 超大文本（>10 MB 且改动密集）仍需 `diffLineRunsWithin` 的 `maxEdits` 上限，超出返回 `null` 时应回退或提示。

### 7.2 R2 tokenizer

- 19.2.1 缺失 Qwen2 / MiniMax / Llama4 / Gemma3 / Gemma4 / Gemini4 六种 encoding → 这些模型继续走原有 HF/近似路径，不能强行映射。
- `decode`、按 token 截断、`encodeChat` 等能力 native 不提供 → 必须保留 gpt-tokenizer；替换范围仅限 `countTokens` 入口。
- Claude 系列为 ctok 重建，与官方 `count_tokens` 可能存在差异；对精确计费/限额场景应以官方接口为准，native 作为快速近似。
- 极短文本的单次调用 native 仍有 3x，但绝对开销仅 3.6 µs/次；若调用频率极低、且引入 addon 成本高，收益可忽略（不是性能回退，而是收益不显著）。

### 7.3 R3 grep

- **大结果集**：content 模式返回数万条时收益降到约 1.8x，且 native 侧产生 4 MB 级对象；应优先 `count` / `filesWithMatches`，或 `maxCount` 分页。
- 正则特性：JS 支持而 Rust regex 不支持的 lookaround/backref 由 PCRE2 回退承接，但仍有语法差异；`invertMatch` 无 native 选项，需 JS 后过滤。
- 超大树文件：旧实现 >10 MB 跳过，native >4 MiB 只扫前 4 MiB；若业务依赖完整扫描超大文件，需要保留 JS 路径或单独处理。
- 取消：native `signal` 无法经 JSON/nodeServer 传递；若通过 nodeServer 调用只能靠 `timeoutMs`，无法即时取消。建议在主进程直接调用以保留 `AbortSignal`。
- `hidden` 默认值差异：旧 grep 包含点目录，native 默认 `hidden:true`，需显式对齐。

### 7.4 R4 glob

- native 无 `exclude` / `maxDepth` / `absolute` / `nodir` / extglob → 依赖这些能力的调用点需 JS 后处理或保留 globby。
- `totalMatches` 是 cap 后的数量，不等于 globby 的全量候选；依赖 `total` 做「是否还有更多」判断的逻辑需要改。
- 复杂 gitignore / 嵌套 ignore 文件语义可能与 globby 有细微差异；迁移前应对目标目录做路径集合比对。
- Windows 路径分隔符：native 返回 `/`，旧代码若直接拼 `path` 需统一 `path.resolve`。

### 7.5 进程边界

- grep/glob 位于主进程，nodeServer 只是可选通道；通过 nodeServer 会丢失 `AbortSignal` 并增加 HTTP 序列化成本。仅当渲染进程确实需要时才加 nodeServer 路由。
- diff/token 的 nodeServer 化会引入异步改造；对渲染路径的 `useMemo` 需要 `useEffect + loading`，否则会出现空白/闪烁。

---

## 8. 风险

| 风险 | 说明 | 缓解 |
|---|---|---|
| 测量环境单一 | 仅 Windows + Ryzen 9 7950X，文件已在 OS 缓存中；首次冷读、低配机器倍数会变化 | 以中位数与相对倍数判断，不把绝对值当 SLA；上线前在目标机型复测 |
| 首次加载成本 | addon 155 MB，首次 `createRequire` 有可感知加载时间，未计入基准 | 懒加载 + 单例缓存；启动关键路径不阻塞 |
| 版本漂移 | 19.2.1 缺 6 种 encoding 与部分导出；19.4.1 新增能力不能假设已存在 | 运行时 capability probe，缺失 fail-loud 并回退 |
| 结果集编组 | grep content 模式大结果集时 N-API 对象编组成为瓶颈（实测 1.8x） | 默认 `maxCount`/分页，优先 count/filesWithMatches |
| 内存误判 | token heap 增量在 GC 后可能为负；diff 输出对象大小随改动数变化 | 以多次中位数与 RSS 交叉观察，不单看一次 heap |
| 语义差异 | diff 尾部换行、grep 超大树、glob total/exclude 等边界与 jsdiff/globby 不完全相同 | 建立等价性测试集（ASCII/CRLF/中文/emoji/空文件/无尾换行） |
| 同步到异步 | UI 现有同步 `useMemo` 直接替换为 nodeServer 异步会引入 loading 与竞态 | 主进程直调优先；UI 改动单独评审 |
| 正则引擎差异 | Rust regex → PCRE2 回退仍有语法/性能差异 | 对现有工具正则做编译期/启动期探测，失败回退 JS |
| 数据脱敏 | 证据仅记录基准，不涉及业务数据 | 语料为临时生成，无内部路径/密钥 |

---

## 9. 附：原始结果要点

- diff 10 MB：jsdiff `runs=[1828.14, 1843.40, 1720.89] ms`，native `[183.04, 191.61, 175.40] ms`；jsdiff heap 75.63 MB vs native 10.83 MB。
- diffWords 中文 1 MB：jsdiff `316.54 ms` vs native `58.07 ms`（5.45x）。
- token 1 MB：gpt o200k `61.44 ms` vs native `32.30 ms`；计数 291,509 完全一致。
- token 短文本 20,000 次：gpt `239.54 ms` vs native `71.33 ms`（3.36x）。
- grep 稀疏：旧 `54.61 ms` vs native `11.50 ms`（4.75x）；大结果集：`55.37 ms` vs `30.51 ms`（1.81x）。
- glob `*.ts`：globby `11.81 ms` vs native `1.03 ms`（11.46x），缓存后 `0.686 ms`（17.23x）。

结论：**R1/R3/R4 值得推进，R2 建议作为「精确计数 + 零分配」的渐进替换**；四者均需保留 JS 回退路径与能力探测，且 grep content 大结果集、glob 语义缺口、token 缺失 encoding 是三条明确的回退边界。
