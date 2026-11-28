# P9-13 L2 主进程引入 natives 可行性设计

> 范围：只读可行性设计与验证方案，不改源码、不改 `build/**`、不改根 `pnpm-lock.yaml`。
> 分支：`p12gap/08-p913-design`；工作区：`08-p913-design`。
> 上游调研基线：`0ba99d7b35`（本机上游工作副本实测 HEAD `50cf48c63c`，`@oh-my-pi/pi-natives@19.2.1`）。
> 关联：`64-第十期续探项与媒体展示并行计划.md` §3.8/§4、`60-第十期OMP同步清单.md` P10-05、`omp-phase10-second-ten-track-deep-dive.md` §6。

---

## 1. 结论摘要

**结论：技术可行，但不能立即实施。**

| 维度 | 结论 |
|---|---|
| 能力可行性 | 上游 `VcsGitRepo.commitReconciled` 可覆盖本仓「锁下对账 + HEAD CAS + 共享索引安装」全部语义，N-API 10 与 Electron 42（Node 24.19）ABI 兼容 |
| 依赖放置 | 推荐**零根锁变更**：复用 IDE worker 已随包的 `pi-natives`（`resources/ide/node_modules/@oh-my-pi/*`），主进程按绝对路径动态导入 |
| 主进程加载 | 可行：ESM 动态 `import(fileURL)` + 上游 loader；禁止使用 `/vcs` 子路径（该文件首行静态导入 `bun` 模块） |
| L2 根修范围 | `commitSelection` 私有索引构建保留，hooks/write-tree/commit-tree/update-ref/共享索引同步整段替换为一次 `commitReconciled` 调用，并整体删除 TS 对账 |
| 硬阻塞 | ① W1（worker 19.2.1）未落地；② win32-arm64 的 19.2.0 回退包会被 loader 版本戳校验拒绝；③ macOS `.node` 签名策略待定 |
| 需 Sir 决策 | 锁文件策略、原生二进制分发、整体文件对账方式、失败降级策略等 8 项（见 §7） |

推荐落地波次：**W1 完成并稳定后进入 W3**，与 `60` 号清单「P9-13③ 硬依赖 W1」一致。

---

## 2. 事实基线

### 2.1 上游 API 与实现语义

| 项 | 事实 |
|---|---|
| API | `commitReconciled(message, options, selection, signal): Promise<{ sha, indexNotes }>`；`selection` 为统一补丁文本；`options.indexPath` 必填且 `options.files` 必须为空 |
| 私有索引 | 调用方负责构建；native 只读取 `indexPath`，hooks 通过 `GIT_INDEX_FILE` 看到该索引 |
| 锁序 | pre-commit 前 `write_index_tree` 记录 `selectedTree`；hooks 后计算 `hook_patch`；随后**持共享 `index.lock` 预对账**（selection + hook_patch 逐补丁应用，失败尝试 reverse，仍失败则保留并记 note） |
| 发布 | HEAD 引用事务 `MustExistAndMatch(expectedHead)`；CAS 失败返回 `HeadMoved` 并自动放锁，原索引不变；CAS 成功后才 `lock.commit()` 安装预对账索引；安装失败仅追加 note，不回滚提交 |
| 错误 | `VcsError`（`name` 恒为 `VcsError`，非 `instanceof`），含 `HeadMoved`/`PatchFailed`/`Conflict`/`Cli`/`Io`/`NotARepository` 等 `code` |
| 其它可用面 | `operationKind()`（merge/rebase/am/unmerged-index）、`readTreeKeepingSparse()`、`diffBlobs()`、`applyPatch()`、`canApplyPatch()` |
| 版本 | `commitReconciled` 在 19.2.0 引入（`packages/natives/CHANGELOG.md` 19.2.0 Added）；19.2.1 继续保留 |

### 2.2 原生产物与加载机制

| 项 | 事实 | 影响 |
|---|---|---|
| 包形态 | `@oh-my-pi/pi-natives` 为 `type: module`，入口 `native/index.js`；平台二进制拆为 `@oh-my-pi/pi-natives-<platform>` optionalDependencies | 需可解析 sibling leaf |
| 构建 | napi-rs，`napi10` 特性（工作区 `crates/vendor/napi`），产物 `pi_natives.<platform>-<arch>[-modern|-baseline].node` | N-API 跨 Node/Electron ABI 稳定，无需 electron-rebuild |
| 加载 | `loader-state.js`：平台/变体探测、AVX2、`process.dlopen`、版本戳校验、Windows 安装目录 staging | 不依赖 `require` 的 asar 行为 |
| 缓存目录 | 默认 `~/.omp/natives`，可由 `PI_NATIVES_DIR` 覆盖 | 必须改为应用 userData，避免污染用户主目录 |
| 子路径风险 | `native/vcs.js:1` 有 `import { $ } from "bun"`（当前未使用） | **Electron 下不可导入 `pi-natives/vcs`**；改用根入口 `vcsGitDiscover` |
| 版本校验 | `validateLoadedBindings` 要求 addon 版本戳等于 JS 包版本 | JS 19.2.1 + 二进制 19.2.0 会被拒绝（arm64 回退阻断点） |

### 2.3 本仓运行环境

| 项 | 事实 | 影响 |
|---|---|---|
| Electron | `electron ^42.11.3`；42.11.3 官方依赖 Node **24.19.0**、Chromium 148、N-API 10 | JSON import attributes、ESM 动态导入、`process.dlopen` 均支持 |
| 主进程构建 | `vite.config.ts:237-247` 将所有裸 npm 包外部化；输出 CJS（`:345-352`） | 原生包不能静态 import，需运行时动态导入 |
| 现有原生先例 | `better-sqlite3` 走 `electron-rebuild` + `copy-native-binding.cjs`；`asarUnpack` 含 `**/*.{node,dll}`（`package.json:744-753`） | 说明主进程可加载 .node，但本项目更倾向预编译 N-API |
| worker 载体 | `scripts/bundle-ide-tool.mjs:264-283` 把 `pi-natives` 与平台 leaf 复制到 `build/ide/vendor` 并映射 `dist/node_modules`；`package.json:965-971` 以 extraResources 发布到 `resources/ide/node_modules` | **已存在可复用原生包，无需新增根依赖** |
| 版本 pin | `build/ide-tool-poc/package.json` 为 `@oh-my-pi/pi-coding-agent@19.2.1`；worker staging 回退版 18.20.2 | L2 必须等 W1 升级完成 |

### 2.4 本仓 selective commit 现状

| 环节 | 位置 | 现状 |
|---|---|---|
| 提交主流程 | `selectiveCommitCore.ts:138-228` | 私有索引 `read-tree` → `git apply --cached` → `stageWholeChanges` → hooks → `write-tree` → `commit-tree` → `update-ref` CAS，最多 3 次 |
| hooks | `selectiveCommitCore.ts:191-194` | pre-commit 传 `GIT_INDEX_FILE`；commit-msg 不传 |
| 共享索引同步 | `selectiveCommitCore.ts:234` → `selectiveCommitPatchCore.ts:219-237` | **CAS 之后**单独执行，存在 HEAD 已发布但索引未安装的窗口 |
| TS 对账 | `selectiveSharedIndexCore.ts:11-50`、`selectiveCommitPatchCore.ts:160-217` | 逐路径 `git apply --cached`，失败 reverse-check + note；index.lock 竞争 5 次退避 |
| 整体文件 | `selectiveCommitPatchCore.ts:99-114` | 冻结 blob 通过 `update-index --cacheinfo` 写入私有索引；`renderWholePatch` 对二进制/超限只输出标记文本，**不生成可应用的二进制补丁** |
| L1 封顶 | `selectiveBlobCore.ts:14,147-160`、`selectiveRepoCore.ts:125-128` | 已完成：HEAD blob 先 `cat-file -s`，超 `MAX_TEXT_BYTES+1` 不读入内存 |

**关键差异**：当前共享索引同步使用「提交全量 delta」；native 对账使用「selection + hook_patch」。若 L2 只把文本补丁作为 `selection`，整体文件/二进制改动将不会进入共享索引，提交后会出现反向暂存残留。因此 L2 必须同步解决整体文件补丁生成（见 §5.3 / D4）。

---

## 3. 依赖放置评估

### 3.1 候选方案

| 方案 | 依赖位置 | 根锁影响 | 打包方式 | 版本耦合 | 评价 |
|---|---|---|---|---|---|
| **A. 复用 worker 载体（推荐）** | 不新增根依赖；运行时读取 `resources/ide/node_modules/@oh-my-pi/pi-natives`（开发态 `build/ide/dist/node_modules`） | **无** | 沿用现有 `extraResources`，在 asar 外 | 与 worker pin 强一致（19.2.1） | 成本最低、无锁变更；开发/CI 需先构建 worker |
| B. 根 optionalDependencies | 根 `package.json` + `pnpm-lock.yaml` | **有**（必须改锁） | 需确认 electron-builder 对 production `node_modules` 的收录与 asar 解包；`files` 仅列 `dist/**` 时存在遗漏风险 | 可与 worker 解耦 | 违反本任务约束；全平台 leaf 下载体积大 |
| C. 独立 `resources/natives` | 不新增根依赖；由构建脚本下载/复制 | **无** | 新增 extraResources 目录，asar 外 | 可独立 pin | 与 worker 解耦，但新增一条原生分发管线与校验脚本 |
| D. sidecar 进程 | 由独立 Node/Bun 进程执行提交 | 无 | 已有 Bun 依赖 | 松耦合 | 增加进程生命周期、错误透传、并发控制，收益低，不建议 |

### 3.2 推荐：方案 A

理由：

1. `pi-natives` 已随 IDE worker 发布（`package.json:965-971`），生产包必然存在；不新增锁文件与下载链路。
2. 与 worker 共享同一份原生二进制，天然满足「pi-natives 二进制必须与 JS 同版本」的硬约束。
3. 位于 asar 外，`process.dlopen` 路径稳定，规避 asar 读取不确定性。

代价与约束：

- 开发/CI 必须先执行 `node scripts/bundle-ide-tool.mjs`（需 Bun 1.4.5）生成 `build/ide/dist/node_modules`；否则 selective commit 不可用。
- 与 worker 版本强绑定：W1 未升级到 19.2.1 时，`commitReconciled` 可能不存在，必须有明确门禁。
- 若 Sir 要求 selective commit 与 worker 解耦，则升级为方案 C。

### 3.3 不建议方案 B 的原因

- 本任务明令不改根锁；且 `check-dependency-placement.mjs` 会要求 `src/main` 中出现的裸包名进入 `dependencies`。
- electron-builder 的 `files` 仅含 `dist/**`/`dist-electron/**`，生产依赖收录与 asar 解包需额外验证，风险高于方案 A。
- pnpm `supportedArchitectures` 已覆盖全平台，安装会拉取 6 个 leaf，体积与安装时长不可忽视。

---

## 4. 主进程加载方式设计

### 4.1 适配层（新增，实施阶段）

建议新增：`src/main/utils/aiRuntime/ide/chat/commit/piNativesVcs.ts`。

职责：

1. 解析原生包根目录并缓存模块；
2. 动态导入根入口，做能力探测；
3. 暴露最小类型接口（本地声明，不静态 import 上游类型，避免类型依赖与裸包名）；
4. 统一错误映射与可用性错误文案。

本地类型（示意，禁止 `any`）：

```ts
interface NativeVcsCommitOptions {
  indexPath: string;
  expectedHead?: string;
  amend?: boolean;
  noVerify?: boolean;
}

interface NativeVcsReconciledCommit {
  sha: string;
  indexNotes: string[];
}

interface NativeVcsGitRepo {
  commitReconciled(
    message: string,
    options: NativeVcsCommitOptions,
    selection: string,
    signal?: AbortSignal,
  ): Promise<NativeVcsReconciledCommit>;
  diffBlobs(change: { path: string; oldId?: string; newId?: string; oldMode?: string; newMode?: string }, binary: boolean, signal?: AbortSignal): Promise<string>;
  operationKind(signal?: AbortSignal): Promise<string | null>;
  readTreeKeepingSparse(treeish: string, indexPath: string, signal?: AbortSignal): Promise<void>;
}

interface NativeVcsModule {
  vcsGitDiscover(dir: string): NativeVcsGitRepo | null;
  isVcsError(error: unknown): boolean;
}
```

### 4.2 路径解析顺序

| 顺序 | 根目录 | 场景 |
|---|---|---|
| 1 | `YUNA_PI_NATIVES_ROOT` | 仅开发/测试允许；生产忽略，避免任意代码加载 |
| 2 | `process.resourcesPath/ide/node_modules` | 打包态（方案 A） |
| 3 | `<cwd>/build/ide/dist/node_modules` | 开发态（worker 构建产物） |
| 4 | `<cwd>/build/ide/vendor` | 开发态备用（bundle 脚本 vendor 目录） |

入口固定为 `<root>/@oh-my-pi/pi-natives/native/index.js`，通过 `pathToFileURL(...).href` 动态导入。

**不得**使用裸包名 `import('@oh-my-pi/pi-natives')`：

- 主进程外部化后裸包名会按应用 `node_modules` 解析，而方案 A 的原生包不在该搜索路径；
- `check-dependency-placement.mjs` 会把裸包名视为运行时依赖并要求进入 `dependencies`；
- 绝对路径 + `fileURL` 同时规避 asar 与打包布局差异。

### 4.3 运行时准备

1. 首次导入前设置 `process.env.PI_NATIVES_DIR = <userData>/native-runtime/pi-natives`（仅在未设置时），避免写入 `~/.omp/natives`。
2. Electron 主进程启动时不加载；仅在第一次 selective commit 时惰性导入，`main.ts` 导入图不膨胀。
3. 能力探测：
   - `vcsGitDiscover` 必须是函数；
   - 对发现的 repo 检查 `commitReconciled` 与 `diffBlobs` 是否为函数；
   - 缺失时抛可用性错误，文案包含「需 worker 引擎 ≥ 19.2.0 / 执行 `node scripts/bundle-ide-tool.mjs`」。
4. 错误归一化：native 错误按 `name === 'VcsError'` + `code` 识别，转成内部 `SelectiveCommitError`（保留 `code`/`stdout`/`stderr`），禁止依赖 `instanceof`。

### 4.4 CJS/ESM 兼容性

- 主进程产物为 CJS，但 `import()` 可加载 ESM；Electron 42（Node 24.19）原生支持 JSON import attributes（`loader-state.js` 使用 `with { type: "json" }`）。
- 上游 `native/index.js` 无静态 `bun` 导入；`loader-state.js` 的 `Bun.*` 分支均有 `typeof Bun` 守卫，Node 路径完整。
- **禁止**导入 `@oh-my-pi/pi-natives/vcs`：`native/vcs.js:1` 静态 `import { $ } from "bun"`，在 Electron 下模块解析即失败；根入口已导出 `vcsGitDiscover`，能力等价。

### 4.5 asar 与签名

- 方案 A 的包位于 `resources/ide/node_modules`（extraResources），不在 `app.asar` 内；`process.dlopen` 无需 asar 解包。
- Windows：`.node` 位于安装目录 `resources`，无需额外签名。
- macOS：hardened runtime 下 `Resources` 内 `.node` 需与主程序同一签名；electron-builder 是否覆盖 extraResources 需实机验证（D7）。

---

## 5. L2 根修范围

### 5.1 改动清单

| 动作 | 文件 | 说明 |
|---|---|---|
| 新增 | `commit/piNativesVcs.ts` | 加载、能力探测、错误映射、类型（§4） |
| 重写 | `commit/selectiveCommitCore.ts:138-228` | 删除 hooks/write-tree/commit-tree/update-ref 循环体，改为一次 `commitReconciled`；保留 CAS 重试外壳 |
| 修改 | `commit/selectiveCommitCore.ts:234` | 删除 `syncSharedIndex` 调用，`indexNotes` 直接取 native 返回值 |
| 删除 | `commit/selectiveSharedIndexCore.ts` | 整文件删除 |
| 删除 | `commit/selectiveSharedIndexCore.test.ts` | 相关能力改由 native 对账用例覆盖 |
| 精简 | `commit/selectiveCommitPatchCore.ts:116-237` | 删除 `applyToSharedIndex` 导入、`syncSharedIndex`、`reconcileIndexFromTrees`、`writeIndexEntry`、`readIndexEntries`、`readTreeEntries`、`sameEntry`、`IndexEntry` |
| 修改 | `commit/selectiveCommitCore.ts:191-194,195-224` | 删除 `runHook` 与本仓 hook 处理；native 统一执行 pre-commit/commit-msg/post-commit |
| 可选 | `selectiveCommitCore.ts:140-168` | 私有索引 seed 改用 `readTreeKeepingSparse`；提交前用 `operationKind` 拒绝 merge/rebase/am/unmerged（D5） |

保留不变：`composeMessage`、`ownCommits` amend 守卫、`findConflictPaths`、`matchesFrozenEntry`、`stageWholeChanges`（若采用 D4 的 L2-full，可再评估删除）、`journal.recordCommit`、`createDraft` 剩余草稿。

### 5.2 调用序列（目标态）

```text
composeMessage
读取 draft.selection / patches / wholeChanges
amend 时校验 ownCommits 包含当前 HEAD
循环（最多 HEAD_RACE_ATTEMPTS = 3）：
  head = rev-parse --verify HEAD
  if head !== draft.head: 校验整体文件冻结条目 / 补丁可应用性
  重建私有索引（read-tree head 或 readTreeKeepingSparse）
  git apply --cached joined（文本补丁）
  stageWholeChanges（当前实现）或整体文件二进制补丁并入 joined（D4）
  natives = loadPiNatives()
  repo = natives.vcsGitDiscover(repo.topLevel)
  result = repo.commitReconciled(message, {
    indexPath,
    expectedHead: head ?? undefined,
    amend,
    noVerify,
  }, selectionPatch, signal)
  sha = result.sha; indexNotes = result.indexNotes
  失败且 code === 'HeadMoved' 且未超次数：继续下一轮
  其它错误：抛出（保留 native code/stderr）
parent = amend ? rev-parse(head^) : head
journal.recordCommit
remainingDraft = createDraft
返回 { sha, subject, paths, parent, indexNotes, remainingDraft }
```

### 5.3 `selection` 补丁构成（关键）

native 对账只应用 `selection + hook_patch`，因此 `selection` 必须覆盖私有索引相对 HEAD 的全部改动：

| 改动类型 | 生成方式 | 是否进入 `selection` |
|---|---|---|
| 文本改动 | 现有 `formatTextPatch` | 是（现状 `joined`） |
| 整体文件（二进制/超限/symlink/mode） | native `diffBlobs({path, oldId, newId, oldMode, newMode}, true)` | **必须**（现状缺失，D4） |
| hook 改写 | native 内部 `diff(selectedTree, tree)` 生成 `hook_patch` | 自动 |

若维持 L2-core（仅文本 `joined`），整体文件提交后共享索引仍是旧内容，`git status` 会出现反向暂存；因此推荐 L2-full。

采用 L2-full 后，私有索引有两种构建方式：

- 保守：仍用 `stageWholeChanges`（冻结 blob 已在索引），`selection` 额外拼接 `diffBlobs` 结果；私有索引与 selection 分别构建，行为等价。
- 统一：把整体文件二进制补丁并入 `joined`，用 `git apply --cached --binary` 一次写入私有索引，随后删除 `stageWholeChanges`。与上游 `apply.ts` 完全一致，但改动面更大，建议作为 L2 的第二小步。

### 5.4 HEAD CAS 行为对照

| 场景 | 当前 TS | native `commitReconciled` | 影响 |
|---|---|---|---|
| HEAD 在提交前移动 | 每轮重新 `rev-parse`，`update-ref` 失败后重试（3 次） | `expectedHead` 不匹配返回 `HeadMoved`，放锁；外层重试 | 语义一致；错误类型需映射 |
| CAS 成功、共享索引更新失败 | 提交已发布，`syncSharedIndex` 逐路径 note | CAS 成功后安装预对账索引；安装失败追加 note，提交不回滚 | 一致，但 native 锁内完成，消除竞态窗口 |
| 共享索引有他人暂存 | reverse-check 后保留 + note | 锁内逐补丁 reverse 判定 + note | 文案不同，语义一致 |
| 共享索引 `index.lock` 被占 | 私有索引建成后才失败，逐路径重试 5 次 | 提交前 `lock_index` 失败直接返回，**不发布提交** | 行为增强：失败更早、无副作用；需在 UI 文案说明 |
| amend 首个提交 | `rev-parse head^` 失败并报错 | `cannot amend an unborn HEAD` | 文案映射 |
| hooks 失败 | 抛错，私有索引/HEAD 不变 | 抛错，HEAD 不变；共享索引未安装 | 一致 |
| merge/rebase 中提交 | 未显式拦截 | 可先用 `operationKind` 拦截（D5） | 建议补齐 |

### 5.5 删除范围与「禁双轨」

按 `60` 号清单决策，L2 落地后**不保留** TS 对账回退路径：

- 删除 `selectiveSharedIndexCore.ts` 及测试；
- 删除 `selectiveCommitPatchCore.ts` 内全部共享索引 helper；
- `commitSelection` 不再调用 `syncSharedIndex`；
- 原生不可用/版本过低时抛出可用性错误，不回退到旧逻辑。

理由：双轨会导致同一仓库出现两套锁语义，且旧路径的竞态窗口正是 L2 要消除的问题。

---

## 6. 无阻塞前提下的实施顺序

1. 确认 W1 已完成：worker 引擎 19.2.1，`build/ide/dist/node_modules/@oh-my-pi/pi-natives` 存在。
2. 新增适配层 + 单元测试（路径解析、能力探测、错误映射、缺失模块文案）。
3. 改造 `commitSelection`：先替换调用，保留旧 helper 不删，跑通全部夹具。
4. 删除 TS 对账与共享索引同步 helper，删除对应测试。
5. 补齐整体文件 `diffBlobs` 对账（D4 决策后）。
6. 打包态验证 + mac/arm64 平台验证。

---

## 7. 阻塞点与必须由 Sir 决定的项

### 7.1 硬阻塞

| 编号 | 阻塞 | 证据 | 解除条件 |
|---|---|---|---|
| B1 | W1 未落地，worker 可能仍为 18.20.2 | `worker-staging-core.ts` 回退版 18.20.2；`commitReconciled` 19.2.0 才有 | 完成 W1 并确认 `resources/ide/node_modules/@oh-my-pi/pi-natives` 版本 ≥ 19.2.0 |
| B2 | win32-arm64 缺 19.2.1 leaf，回退 19.2.0 会被 loader 版本戳拒绝（19.2.x 均带 per-release sentinel） | `bundle-ide-tool.mjs` 的 `NATIVES_ARM64_FALLBACK_VERSION=19.2.0`；`loader-state.js#validateLoadedBindings` 要求版本一致 | 19.2.1 arm64 发布，或改为绕过 loader 的受控直载（不推荐） |
| B3 | macOS hardened runtime 下 `Resources/**/*.node` 的签名/公证覆盖待实机确认 | `package.json:773-780` 启用 hardenedRuntime；extraResources 位于 asar 外，不同 electron-builder 版本对嵌套二进制签名行为可能不同 | 实机签名/公证验证并补配置 |
| B4 | 开发/CI 无 `build/ide` 产物时 selective commit 不可用 | `build/ide` 未入库；bundle 脚本需 Bun 1.4.5 与网络 | CI 预构建或提供缓存产物 |

### 7.2 必须由 Sir 决定

| 编号 | 决策 | 选项 | 推荐 |
|---|---|---|---|
| D1 | 锁文件策略 | A 零锁（复用 worker 载体）/ B 根 optionalDependencies（改锁）/ C 独立 resources 下载 | **A**；若要求与 worker 解耦选 C |
| D2 | 原生二进制分发 | 复用 worker extraResources / 独立 `resources/natives` / 根 node_modules | **复用 worker**（单一版本源） |
| D3 | 原生不可用时的降级 | 硬失败 / 临时保留 TS 双轨 / 隐藏提交入口 | **硬失败 + 可操作文案**（遵循禁双轨） |
| D4 | 整体文件对账 | L2-full：`diffBlobs` 并入 `selection` / L2-core：仅文本 | **L2-full**；否则二进制提交后共享索引残留 |
| D5 | sparse 与操作态守卫 | 引入 `readTreeKeepingSparse` + `operationKind` / 保持现状 | **引入**（上游同款，改动小，消除 sparse 与 merge 态风险） |
| D6 | 共享索引锁失败语义 | 提前失败（native） / 保持提交后 note | **提前失败**，UI 提示「索引被占用，请重试」 |
| D7 | mac 签名与公证 | 主程序签名覆盖 extraResources / 单独签名 .node / 暂不支持 mac | 需 macOS 构建负责人确认 |
| D8 | 原生测试运行环境 | CI 构建 worker 后跑真实夹具 / 预置 vendor 缓存 / 仅 x64 本地验证 | 建议 CI 预构建并缓存，避免每次联网安装 |

---

## 8. 风险清单

| 编号 | 风险 | 等级 | 触发条件 | 缓解 |
|---|---|---|---|---|
| R1 | 原生包缺失导致 selective commit 全部不可用 | 高 | 开发/CI 未构建 worker；打包漏发 vendor | 启动自检 + 明确文案；打包清单校验 `resources/ide/node_modules/@oh-my-pi/pi-natives` |
| R2 | worker 版本漂移使 API 缺失 | 高 | W1 回退或 pin 被改 | 适配层能力探测；版本门禁；发布前校验 |
| R3 | 整体文件未进入共享索引 | 高 | 仅传文本 `joined` | D4 采用 L2-full |
| R4 | arm64 原生加载被版本戳拒绝 | 高 | win32-arm64 + 19.2.0 回退 | 等 19.2.1 leaf；发布脚本标注该平台不可用 |
| R5 | macOS 签名/公证失败 | 中 | hardened runtime | D7 实机验证 |
| R6 | ESM/loader 在 Electron 主进程异常 | 中 | JSON import attributes 或 dlopen 差异 | 启动蓝本冒烟；保留直接 `process.dlopen` 的受控回退设计（非双轨业务逻辑） |
| R7 | 测试环境无原生包导致夹具长期 skipped | 中 | CI 未预构建 | D8 |
| R8 | 锁失败提前返回改变用户预期 | 低 | 并发 git 操作 | UI 文案与重试指引 |
| R9 | `PI_NATIVES_DIR` 未设置污染用户主目录 | 低 | 首次提交 | 适配层强制设置到 userData |
| R10 | 错误文案从英文 TS 变为 native 英文 | 低 | 用户可见 | 适配层按 code 映射为产品文案 |

---

## 9. 验收用例

### 9.1 必测夹具（沿用/替换现有测试）

| 编号 | 场景 | 期望 | 现有映射 |
|---|---|---|---|
| A1 | 二进制文件（含 NUL）选择性提交 | 提交内容字节一致；共享索引无反向暂存 | `selectiveBlobFreeze.test.ts:42` |
| A2 | 非 UTF-8 文件 | 冻结 blob 原样提交；对账不损坏 | `selectiveBlobFreeze.test.ts:58`、`selectiveCommitFidelity.test.ts:70` |
| A3 | >4MB 与 8MiB 上限 | 读取封顶；超限要求重建草稿；内存不爆 | `selectiveBlobFreeze.test.ts:74,90,177` |
| A4 | clean filter / LFS 属性 | 提交的是 clean 后 blob；对账按 blob 应用 | `selectiveBlobFreeze.test.ts:106` |
| A5 | 草稿后继续改文件 | 提交草稿冻结内容；工作区后续修改保留 | `selectiveBlobFreeze.test.ts:127,141` |
| A6 | HEAD 前移冲突 | 返回 `HeadMoved` 或冲突路径；共享索引不变；超次数失败文案明确 | `selectiveBlobFreeze.test.ts:157`、`selectiveUnicodeFidelity.test.ts:89` |
| A7 | amend 本会话提交 / 外部提交 | 本会话可；外部拒绝 | `selectiveCommitOptions.test.ts` |
| A8 | hooks 改写索引 | 改写进入提交且回灌共享索引 | 新增（native `hook_patch`） |
| A9 | hooks 失败 | HEAD 不变、共享索引不变、错误透传 | `selectiveCommitOptions.test.ts:36` |
| A10 | 共享索引有他人暂存 | 保留他人暂存并产生 note | 替换 `selectiveSharedIndexCore.test.ts` |
| A11 | 共享索引 `index.lock` 被占 | 不发布提交，返回可读错误 | 新增 |
| A12 | 首次提交（unborn HEAD） | CAS 从无到有成功 | `selectiveCommitFidelity.test.ts:125` |
| A13 | symlink / mode 100755 / 子模块指针 | 模式与内容保真 | `selectiveCommitFidelity.test.ts:86,104`、`selectivePatchFidelity.test.ts` |
| A14 | Unicode 文件名与内容 | 字节保真 | `selectiveUnicodeFidelity.test.ts:36,61,113` |
| A15 | 重新打开草稿剩余内容 | 提交后剩余草稿正确 | `selectiveCommit.test.ts:37`、`selectiveCommitOptions.test.ts:69` |

### 9.2 原生加载专项

| 编号 | 场景 | 期望 |
|---|---|---|
| N1 | 打包态解析 `resources/ide/node_modules` | 成功导入并发现 `commitReconciled` |
| N2 | 开发态解析 `build/ide/dist/node_modules` | 同上 |
| N3 | 原生包缺失 | 抛可用性错误，文案含修复命令；不影响其它 git 功能 |
| N4 | 引擎 18.x（无 API） | 能力探测失败，明确提示升级 |
| N5 | 重复提交/并发调用 | 模块只导入一次；无重复 dlopen 初始化异常 |
| N6 | `PI_NATIVES_DIR` 指向 userData | 不在 `~/.omp` 创建文件 |

---

## 10. 验证命令（实施阶段执行；本任务未运行）

> 本任务仅产出设计，未执行 pnpm/typecheck/lint/Jest。

### 10.1 静态与门禁

```powershell
node scripts/bundle-ide-tool.mjs
pnpm run typecheck
pnpm run lint -- src/main/utils/aiRuntime/ide/chat/commit/piNativesVcs.ts src/main/utils/aiRuntime/ide/chat/commit/selectiveCommitCore.ts src/main/utils/aiRuntime/ide/chat/commit/selectiveCommitPatchCore.ts
pnpm run rules:check
git diff --check
```

### 10.2 selective commit 专项

```powershell
pnpm exec jest src/main/utils/aiRuntime/ide/chat/commit/__tests__ --runInBand
```

原生夹具需在 `build/ide/dist/node_modules` 存在时运行；缺失时应显式 skip 并写明原因，禁止 mock 冒充通过。

### 10.3 主进程加载冒烟

```powershell
pnpm start:debug:ide
# 在 Inspector 中执行：
# const { pathToFileURL } = require('node:url');
# const path = require('node:path');
# const entry = path.join(process.cwd(), 'build', 'ide', 'dist', 'node_modules', '@oh-my-pi', 'pi-natives', 'native', 'index.js');
# const mod = await import(pathToFileURL(entry).href);
# const repo = mod.vcsGitDiscover(process.cwd());
# typeof repo?.commitReconciled
```

期望：输出 `function`；`PI_NATIVES_DIR` 指向 userData；无 `bun` 模块解析错误。

### 10.4 打包态校验

```powershell
node scripts/check-package-resources.cjs
pnpm run package:win:x64
# 检查 release/build/win-unpacked/resources/ide/node_modules/@oh-my-pi/pi-natives*/
# 以及 @oh-my-pi/pi-natives-win32-x64/*.node
```

期望：主包、平台 leaf、`.node` 均在 asar 外；启动后首次 selective commit 成功。

### 10.5 回滚演练

```powershell
# 代码级回滚（整段 revert，不在现场改回 TS 逻辑）
git revert <L2 merge commit>
pnpm run typecheck
pnpm exec jest src/main/utils/aiRuntime/ide/chat/commit/__tests__ --runInBand
```

---

## 11. 回滚方案

| 层级 | 动作 | 说明 |
|---|---|---|
| 代码 | revert L2 合并提交 | TS 对账与 `selectiveSharedIndexCore.ts` 一并恢复；无锁/无二进制需要回退 |
| 运行时 | 删除 `<userData>/native-runtime/pi-natives` 缓存 | 仅在缓存损坏时；仓库 `.git/index` 由 native 在失败时保持原样 |
| 版本 | 同步回退 W1 与 L2 | 若 worker 降回 18.x，适配层会拒绝；必须同时 revert L2 |
| 发版 | 功能级不可用 | 不提供环境变量双轨；紧急回滚走版本回退 |

**保证**：L2 失败路径不修改 HEAD、不安装共享索引；最坏情况是 selective commit 不可用，普通 git 操作不受影响。

---

## 12. 工作量与波次

| 工作项 | 估算 |
|---|---|
| 适配层 + 单元测试 | 1.0 - 1.5 人日 |
| `commitSelection` 替换 + 删除 TS 对账 | 1.0 人日 |
| 整体文件 `diffBlobs` 对账（D4） | 0.5 - 1.0 人日 |
| 夹具补齐与真实原生测试 | 1.5 - 2.0 人日 |
| 打包/mac/arm64 验证 | 0.5 - 1.0 人日 |
| **合计** | **4.5 - 6.5 人日** |

前置：W1 完成（worker 19.2.1）。建议作为 W3 独立 PR，合并顺序保持在 `07-provider-roster` 之后。

---

## 13. 本任务边界

- 本文件是唯一交付物；未修改源码、`build/**`、根 `pnpm-lock.yaml`、`docs/omp1期/README.md`。
- 未执行 pnpm、typecheck、lint、Jest。
- 文中上游路径仅用于调研定位，不进入代码注释；实施时注释只描述本仓行为。
