# 工作区枚举异步化 + gitignore 级联 设计（C 轮）

日期：2026-10-31
状态：待评审
范围：Electron 主进程 legacy 工作区枚举/搜索路径（IDE 模式 omp worker 链路不在本设计内）

## 1. 背景与问题

主进程 legacy 路径存在三处同步文件系统 IO，直接阻塞 Electron 事件循环：

1. `workspaceContextCore.ts:579` — `listWorkspaceRelativeFiles` 同步 DFS（`fs.readdirSync` 递归），服务 @ 引用展开、树摘要候选、多根 glob/grep 候选枚举；`maxFiles=Infinity` 时全量遍历整树；
2. `workspaceContextCore.ts:303` — 结构化引用目录枚举，同款 `readdirSync` 递归；
3. `workspaceContextCore.ts:188/:366` — @ 引用展开内的 `readFileSync`/`statSync` 读文件。

同时 legacy 枚举/搜索（`listWorkspaceRelativeFiles`、`openclawGrep`、`searchInFiles`、`openclawGlob`）均不遵守 `.gitignore`，仅有硬编码噪音目录集，`openclawGlob` 未给 globby 传 gitignore 选项。

仓内已有异步遍历体系：`workspaceWalkCore.walkWorkspace`（async BFS、波内 4 并发 readdir、有界 stat、`WalkIo` 可注入、`order=path` 确定性序），轮次上下文经 `workspaceFileIndexService`（30s TTL 文件索引）在用。本设计将 legacy 枚举统一迁移到该体系，并引入 gitignore 级联。

## 2. 已确认决策

| 决策点 | 结论 |
|---|---|
| walker 实现方案 | 复用 `walkWorkspace` 统一体系（消除重复 walker；并发 readdir 不卡 UI） |
| 同步 IO 范围 | 上述三处全部异步化 |
| gitignore | 本轮一并引入 |
| 解析依赖 | `ignore@^7.0.5`（git 语义完整、零依赖；globby 同版本线已在依赖树） |
| 匹配深度 | 仅嵌套 `.gitignore` 级联；不读父级 `.gitignore`、`.git/info/exclude`、全局 excludes |
| 应用工具 | walker 枚举（必选）+ `openclawGrep` + `openclawGlob` + `searchInFiles` |
| 树摘要/轮次上下文（30s 文件索引） | 不加 gitignore（保持既有行为，后续可另立轮次） |
| 缓存新鲜度 | `FsScanCache` 保留 1s TTL（工具侧实时枚举），不换 30s 文件索引 |

## 3. 组件设计

### 3.1 gitignore 级联模块（新增）

位置：`src/main/utils/gitignoreCascadeCore.ts`（utils 中立层，walker 域与 ai/tools 域共用）。

```
createGitignoreCascade(io: GitignoreIo) -> GitignoreCascade
GitignoreIo = { readFile(absPath): Promise<string | null> }   // null = 不存在/不可读
GitignoreCascade = {
  isIgnored(relPath: string, isDir: boolean): Promise<boolean>
}
```

行为：

- 按目录懒加载：判定某路径时，逐级确保路径经过的每个目录的 `.gitignore` 已加载（内容缓存于实例内，每目录一个 `ignore()` 实例）；
- 模式相对其所在目录解析（git 语义）：目录 D 的 matcher 测试 `entry 相对 D 的正斜杠路径`；
- 目录条目带尾 `/` 参与测试（匹配 `dir/` 形态模式）；
- **目录短路**：任一级判定该目录被忽略 → 整棵子树忽略（walker/grep/search 在目录入口即短路，不深入）；该短路天然满足 git「子级 `.gitignore` 不可反包含父级已排除目录」的限制；
- 否定 `!`、锚定 `/`、`**` 由 `ignore@7` 原生处理；
- **无条件应用**：工作区无 `.git` 目录时，存在的 `.gitignore` 依然生效（ripgrep 口径）；
- 不读取工作区根之上的父级 `.gitignore`。

### 3.2 walkWorkspace 扩展（共用核心，向后兼容）

- `WalkRunOptions` 新增**可选**字段 `gitignore?: GitignoreCascade`：缺省 `undefined` 时行为与现状完全一致（轮次 30s 文件索引、既有全部调用方不受影响）；
- `.gitignore` 读取 IO 归级联实例自身（`createGitignoreCascade(root, io)` 内建 `GitignoreIo`，`walkWorkspace`/`countFilesUnderDir` 构造级联时注入默认 fs IO、测试注入内存 IO）——`WalkIo` 保持不变（避免双 IO 面；可注入性由 `GitignoreIo` 承担）；
- 判定时机：目录入队前（`isIgnored(rel, true)`）、文件 push 前（`isIgnored(rel, false)`）；
- `defaultWalkIo`（位于 `workspaceFileIndexService`）不改动；`workspaceContextCore` 自建最小 local `WalkIo`（`fs.promises.readdir/stat/readFile` + `path.join`），避免核心层反向依赖服务层。

### 3.3 三处同步 IO 异步化

| 现状 | 改后 |
|---|---|
| `:579` 同步 DFS + `readdirSync` | `async function listWorkspaceRelativeFiles(...)`：`runCachedScanAsync`（`fsScanCacheCore` 新增 async producer 变体，复用同一 `FsScanCache` 实例与 1s TTL/16 条/64MiB 策略）+ `walkWorkspace`（`order: 'path'`、`detail: 'minimal'`、gitignore 开、local IO） |
| `:303` 结构化目录枚举递归 | 改走同一 `walkWorkspace` 路径（选项：`includeDotDirs: false`、忽略集沿用 `STRUCTURED_SKIP_DIRS`、计数 file 条目（与旧行为一致）），自动获得 gitignore |
| `:188/:366` `readFileSync`/`statSync` | `fs.promises.readFile` / `stat` |

`FsScanCache` 缓存键（`FsWalkOptions`）新增 `respectGitignore: boolean` 参与分区（布尔级；内容变更靠 1s TTL 与写后前缀失效 `invalidateWorkspaceScanCache` 兜底）。

### 3.4 调用链异步化

- `expandUserTextWithWorkspaceFiles` → async（自枚举 `await`、文件读取 `await`）；
- `expandStructuredUserRefsWithWorkspaceFiles` / `buildStructuredWorkspaceFolders` → async（结构化目录枚举 `await`）；
- `cloneMessagesWithExpandedLastUser` → async；
- 生产调用点均在 async 函数内：`runIdeChatTurn`（`ideChatService.ts:15914`）、`buildIdeToolSet` 内工具执行体（`:6034`）→ 加 `await`；
- `collectMultiRootCandidateGroups` → async → 调用点 `await`；
- 测试调用方（5 个文件）同步改为 `await`：
  - `ide/__tests__/workspaceToolsCore.test.ts`
  - `ide/__tests__/workspaceTodoPeerSkills.test.ts`
  - `ide/chat/__tests__/workspaceContextCore.test.ts`
  - `ide/chat/__tests__/workspaceStructuredRefsCore.test.ts`
  - `ide/chat/__tests__/terminalSnapshotInjection.test.ts`

签名同步改 async 后，TypeScript 编译器强制所有调用点补 `await`（返回 `Promise` 而未消费即类型报错），无静默遗漏路径。

### 3.5 四工具接 gitignore

| 工具 | 改法 |
|---|---|
| walker 枚举（`listWorkspaceRelativeFiles` + 结构化枚举） | 3.2/3.3 自动覆盖 |
| `openclawGrep`（`collectFiles` 手写递归） | 递归内逐级 `ensure` 级联：进目录时加载该层 `.gitignore`，目录/文件 entry 过 `isIgnored` 判定（本函数已 async）；级联实例每次调用新建（无进程级缓存，YAGNI——上层已有搜索本身 IO 摊薄） |
| `openclawGlob` | globby 选项加 `gitignore: true`（其内置实现基于 `ignore` 包级联，与 3.1 同源） |
| `searchInFiles`（`searchInDirectory` 递归） | 递归逐层级联判定（本函数已 async） |

### 3.6 依赖落库

`package.json` `dependencies` 增加 `"ignore": "^7.0.5"`，经 `pnpm add ignore@^7.0.5` 执行（用户已确认允许 pnpm 自动更新 `pnpm-lock.yaml`；禁止手工编辑 lock）。

## 4. 行为变化（唯二）

1. **枚举顺序 DFS → BFS**（`order: 'path'` 层内字典序，确定性保持）：生产调用全为 `maxFiles=Infinity`，全量集合不变，仅元素顺序变化；顺序消费方（@ 匹配 Trie/Set、目录前缀计数、多根候选后续 mtime 排序/窗口过滤）均集合化或再排序，无语义影响；有界截断（`maxFiles<∞`）时截断集合可能与旧 DFS 不同（更均衡的浅层优先），现存 1 个顺序断言测试按 BFS 语义更新。
2. **被 `.gitignore` 忽略的文件从 legacy 枚举/搜索结果消失**（本设计目的）；IDE 模式（omp 原生 grep/glob）本就带 gitignore，两模式语义对齐。

## 5. 测试计划

- `gitignoreCascadeCore` 单测：嵌套级联、否定 `!` 恢复、目录尾 `/` 模式、锚定模式、目录短路、`.gitignore` 缺失/不可读降级（等同无忽略）、无 `.git` 无条件生效；
- walker 集成测：tmp 树构建嵌套 `.gitignore`（含 `!`），`listWorkspaceRelativeFiles` 结果不含被忽略文件、含恢复文件；异步返回且缓存命中（producer 只跑一次）；
- `runCachedScanAsync`：并入 `fsScanCacheCore.test.ts`（缓存命中/TTL/键分区含 `respectGitignore`）；
- `openclawGrep`：被忽略文件不命中、`!` 恢复命中、级联作用于子目录层；
- `openclawGlob`：断言 globby 收到 `gitignore: true`（globby 自身行为不重复测；现有测试已 mock globby）；
- `searchInFiles`：忽略命中验证；
- 既有测试更新：顺序断言 BFS 化、5 个文件 async 调用补 `await`；
- 门禁：jest 全量相关域 + `typecheck:changed` + ESLint（改动文件）+ `rules:check` + 智能体验收。

## 6. 非目标（Out of Scope）

- 树摘要/轮次上下文 30s 文件索引（`workspaceFileIndexService`）接入 gitignore；
- `.git/info/exclude`、全局 `core.excludesFile`、`.ignore`/`.rgignore`；
- 工作区根之上的父级 `.gitignore`；
- `.gitignore` 内容的进程级缓存（mtime 协商）；
- IDE 模式（omp worker）链路的任何改动。

## 7. 风险与回退

| 风险 | 缓解 |
|---|---|
| `walkWorkspace` 为共用核心（有独立测试），扩展引入回归 | 新字段全可选、缺省行为逐字节不变；既有 `workspaceWalkCore.test.ts` / `workspaceFileIndexService.test.ts` 必须全绿 |
| BFS 顺序变化影响未知消费方 | 生产全 `Infinity` 全量集合不变；grep 全仓核查顺序消费方（已核：集合化/再排序） |
| 发送链路（`runIdeChatTurn`）await 化引入时序差异 | `cloneMessagesWithExpandedLastUser` 仅构造发往模型的副本，内部 IO 本就同步执行、总耗时等价，仅从阻塞转为让出；无共享可变状态 |
| `ignore` 语义与 git 细微出入 | 采用 git 官方常用解析库，测试覆盖核心规则；残余差异记技术债 |
