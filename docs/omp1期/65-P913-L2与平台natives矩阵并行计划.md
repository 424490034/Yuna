# 65 - P9-13 L2 与平台 natives 矩阵并行计划（2 路）

> 前置：[64-第十期续探项与媒体展示并行计划](./64-第十期续探项与媒体展示并行计划.md)、[omp-phase12-p913-l2-design.md](./evidence/omp-phase12-p913-l2-design.md)。
> 基线：`a1b2867cb9000c14f21063010b6798c9ac1431d2`（`vite`）。
> 上游：`D:\code\oh-my-pi`（`0ba99d7b35`；pi-natives 19.2.1 已在 worker 侧验证）。
> 工作区根：`D:\code\me\yuan-platform-wt10e`；集成分支 `dev/p13-gap`。
> 状态：**已启动**。按 OMP 设计推荐项执行：D1=A（复用 worker natives）、D2=复用 worker、D3=硬失败、D4=L2-full、D5=启用 sparse/操作态守卫、D6=锁失败硬错误。

---

## 1. 统筹模型

- 主控维护 `00-integration`（`dev/p13-gap`），顺序 `--no-ff` 合并、统一门禁。
- worker 只改本任务 owned files；不跑 pnpm/typecheck/lint/Jest。
- 禁止改根 `pnpm-lock.yaml`、`dist/**`、`build/**` 产物；`scripts/**` 允许按任务修改。

---

## 2. Worktree 布局

| 目录 | 分支 | 覆盖项 |
|---|---|---|
| 00-integration | `dev/p13-gap` | 集成、门禁、修复 |
| 01-p913-l2 | `p13gap/01-p913-l2` | 主进程 natives 加载 + `commitReconciled` 根修 |
| 02-natives-matrix | `p13gap/02-natives-matrix` | 平台原生包矩阵校验与打包脚本 |

---

## 3. 任务卡

### 3.1 01-p913-l2

- 目标：按设计文档 §4-§6 实施：
  - 新增 `commit/piNativesVcs.ts`：按 `YUNA_PI_NATIVES_ROOT` → `process.resourcesPath/ide/node_modules` → `<cwd>/build/ide/dist/node_modules` → `<cwd>/build/ide/vendor` 解析；动态 `import(pathToFileURL(<root>/@oh-my-pi/pi-natives/native/index.js))`；能力探测（`vcsGitDiscover`/`commitReconciled`/`diffBlobs`/`operationKind`/`readTreeKeepingSparse`）；类型与 VcsError 映射。
  - `selectiveCommitCore`：删除 TS 钩子/`write-tree`/`commit-tree`/`update-ref` 循环，改为一次 `commitReconciled`；保留私有索引构建、HEAD CAS 重试、amend `ownCommits` 校验、journal 记录与剩余草稿。
  - D4 L2-full：整体文件/二进制/模式/symlink 用 native `diffBlobs(..., true)` 生成补丁并拼入 `selection` 与私有索引，删除 `stageWholeChanges` 分支；删除 `selectiveSharedIndexCore.ts` 及其测试与同步 helper，禁止双轨。
  - D5：提交前 `operationKind` 拒绝 merge/rebase/am/unmerged-index；HEAD 存在时用 `readTreeKeepingSparse` 建私有索引。
  - D6：`index.lock` 占用时硬失败并给出可读中文提示，不重试、不绕过。
  - natives 缺失/版本不符：硬失败并给出「运行 node scripts/bundle-ide-tool.mjs / 检查 worker 19.2.1」提示。
- Owned：`commit/piNativesVcs.ts`（新增）、`commit/selectiveCommitCore.ts`、`commit/selectiveCommitPatchCore.ts`、`commit/selectiveSharedIndexCore.ts`（删除）、对应测试。
- 禁止改：根 lock、`build/**`、`dist/**`、`ideChatService.ts`。
- 验收：A1-A15 夹具按设计 §9；native 缺失/版本错配/锁占用/操作态/HEAD 冲突/amend/整体文件 7 类；真实 natives 集成用例在具备 vendor 时执行，否则标 skipped 并写命令。
- 测试策略：模块边界可用注入替身验证流程；生产路径必须是真实动态 import，不得 mock 成功冒充。

### 3.2 02-natives-matrix

- 目标：平台原生包矩阵校验与打包支持（不引入新依赖、不改根 lock）：
  - 新增 `scripts/natives-matrix.mjs`：校验目标矩阵 `win32-x64/win32-arm64/darwin-x64/darwin-arm64/linux-x64/linux-arm64` 下 `pi-natives` JS 与平台 leaf 是否存在、版本是否与 `pi-coding-agent` 严格一致；支持 `--root <dir>`、`--platform`、`--json`、`--check`（非 0 失败）。
  - 校验 `build/ide-tool-poc/package.json`、`build/ide/vendor`、`build/ide/dist/node_modules` 三类布局；win32-arm64 允许显式回退版本并输出告警（默认 19.2.0）。
  - 在 `scripts/bundle-ide-tool.mjs` 增加可选的矩阵校验调用（默认不改变现有行为，失败 fail-loud）。
  - 文档：`docs/omp1期/evidence/omp-phase13-natives-matrix.md`，含 CI 矩阵建议与本地命令。
- Owned：`scripts/natives-matrix.mjs`（新增）、`scripts/bundle-ide-tool.mjs` 的校验接入、`package.json` scripts 如需、evidence 文档。
- 禁止改：根 lock、`build/**` 产物、业务源码、`docs/omp1期/README.md`。
- 验收：矩阵缺失/版本不一致/arm64 回退/正常四类夹具；脚本可独立退出；不实际下载全平台包。

---

## 4. 合并顺序与门禁

顺序：`01-p913-l2` → `02-natives-matrix`。

每次合并后：全量 `typecheck`、受影响 Jest、`lint -- <改动文件>`、`rules:check`、`git diff --check`；最终 `docs:lint`、`check:wiring`、`build`。

真实 native 集成：主控在 00-integration 使用 `YUNA_PI_NATIVES_ROOT=D:/code/me/yuan-platform-wt10/11-worker-upgrade/build/ide-tool-poc/node_modules` 或 bundle 后 vendor 实跑 selective commit 夹具。

---

## 5. 本轮不纳入

| 项 | 原因 |
|---|---|
| macOS 签名/公证实机（D7） | 需 macOS 环境 |
| CI 多平台矩阵实际运行（D8） | 需 CI 环境；本轮只落脚本与配置建议 |
| win32-arm64 19.2.1 原生包 | 上游缺版，按回退告警 |
