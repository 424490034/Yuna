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

---

## 6. 执行记录（2026-11-27）

- 基线：`a1b2867cb9000c14f21063010b6798c9ac1431d2`；计划提交 `d618835f8`；集成分支 `dev/p13-gap`。
- 合并：`01-p913-l2` → `b8c602dd4`；`02-natives-matrix` → `4295c12ea`（均无冲突）。
- L2 实现：
  - 新增 `piNativesVcs.ts`：根解析四段、能力探测、`vcsJoinPatches`、错误映射；**改为运行时副本加载**——复制 `@oh-my-pi/pi-natives` JS 到 userData（`YUNA_PI_NATIVES_RUNTIME` 可覆盖），把 `import.meta.dir` 改写为 `import.meta.dirname`，平台 leaf 用目录联接复用；不再依赖 `module.registerHooks`（Node 24 下 ESM 异步钩子不可靠，且 Node 无 `import.meta.dir`）。
  - `selectiveCommitCore`：`operationKind` 守卫、`readTreeKeepingSparse`、原生 `applyPatch` + `commitReconciled`、`vcsJoinPatches` 拼包（二进制边界）、`index.lock` 硬失败；L2-full 整体文件/二进制走 `diffBlobs(..., true)`；删除 TS 对账与 `selectiveSharedIndexCore`。
- 矩阵脚本：`scripts/natives-matrix.mjs` + bundle 接入 + `package.json` script；对 19.2.1 poc 与 18.20.2 vendor 实跑均通过（`--json` 退出码 0）。
- 主控修复的阻塞项：
  - 原生包加载：registerHooks 在 Jest/Node 下无法可靠改写 `import.meta.dir`，改为运行时副本；测试替身 `diffBlobs` 通过 `core.attributesFile=* binary` 强制二进制补丁。
  - `piNativesVcs` 测试类型/未用符号清理；真实原生套件默认 `skip`（`YUNA_PI_NATIVES_E2E=1` 才启用，Jest ESM VM 无法加载原生插件）。
  - `gitOpsSelective*` 测试注入原生替身，避免本地无 `build/ide` 产物时误失败。
- 门禁结果：全量 `typecheck`、`lint`（0 error / 14 既有 hooks 警告）、`rules:check`、`docs:lint`、`check:wiring`、`build` 全部通过。
- Jest：本轮改动 9 套件 / 44 用例通过（5 skip）；受影响目录 194 套件 / 1859 用例通过，仅 `feishuRpc`（基线已知）与 `yunaImageAttachmentCache`（单跑通过）失败。
- 真实原生验证：
  - 运行时副本探针在纯 Node 下成功加载 19.2.1：`vcsGitDiscover`、`commitReconciled`、`diffBlobs`、`operationKind` 均为函数；
  - Jest ESM VM 无法加载原生 `.node`，`selectiveCommitNative` 默认 skip；建议在 Electron 开发态执行：`YUNA_PI_NATIVES_E2E=1` + 有效 vendor/poc 根。
- 未验证（skipped）：Windows arm64 19.2.1（上游缺 leaf，19.2.0 会被版本戳拒绝）、macOS hardened runtime 签名/公证（D7）、CI 六平台实跑（D8）、真实 Electron 下 L2 提交端到端。
- 残余风险：
  - 运行时副本每次进程首载会复制 JS 包并重建目录联接；产物缺失时报错并提示 bundle。
  - 平台 leaf 联接依赖 Windows junction 权限；失败时硬失败并提示。
  - D4 整体文件补丁依赖 native `diffBlobs`；旧 worker（<19.2.1）能力缺失会硬失败（符合 D3）。
  - 矩阵脚本只校验存在性/版本，不校验 ABI/哈希/签名。

### 6.1 实机验证（2026-11-28）

- 本地环境：Bun 1.4.5、un install 与 undle-ide-tool 成功生成 19.2.1 uild/ide/dist + vendor，握手自检与矩阵校验通过；.bun-version 同步 1.4.5。
- 真实 L2：commitSelection 在临时仓库通过真实原生后端提交成功（sha 5187cbc923、内容正确、indexNotes=0）。
- 13 步冒烟：
ode scripts/smoke-13/run.mjs 结果 pass=10 / fail=0 / skip=3（LSP 未安装、relay 扩展未安装、写工具被自动放行无审批卡），退出清理正常。
- 回滚演练：
ode scripts/rollback-drill.mjs dry-run 6 步计划输出正常（未落盘）。
- 冒烟脚本修复：窗口 yunaWinId 注入、终端 sessionCreate 走窗口默认 cwd、写工具按实际工具名/参数选择、流式观察阈值适配无持久化增量场景。
- 仍 skipped：Windows arm64 natives、macOS 签名/公证、CI 六平台、真实 relay 扩展与 LSP 安装态。

