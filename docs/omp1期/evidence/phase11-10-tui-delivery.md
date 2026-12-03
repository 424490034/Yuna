# Phase 11 · 轨道 10：packages/tui + docs + 根级交付/版本/CLI/headless（只读）

> 上游：`D:\code\oh-my-pi`，HEAD `2c974c4c29`（19.4.1），基线 `0ba99d7b35`（19.2.1），区间 3560 commits。
> 下游：`D:\code\me\yuan-platform`（yuna Electron IDE）。本报告只读，未运行 pnpm/build/test。

## 1. 范围与方法

- 覆盖：`packages/tui/**`、`docs/**`、根级交付（根 `package.json` 版本/依赖、Bazel 根、`.github` CI、`scripts/` 发布安装链）、`packages/coding-agent` 的 CLI/headless/daemon 入口与协议。
- 方法：`git diff --stat/--name-status` 列出改动面；`git show` 阅读关键提交；下游用文件检索核对是否消费。
- 判定口径：以“下游是否通过 SDK/打包链实际消费”为准；TUI/CLI 专属面对下游 Electron IDE 按历史策略永久排除，交付/版本/native 契约属实际可消费面。

## 2. 改动概览

| 面 | 规模 | 主要内容 |
|---|---|---|
| packages/tui | 162 files，+16406/-10410 | 渲染性能重构（POSIX 异步写+背压、尾随空格裁剪、区域滚动、Markdown/diff/transcript 布局缓存）；fullscreen transcript（滚动/搜索/选择/鼠标）；主题 key 与明暗调色板；`TerminalIdentity.glyphs` 迁至 `TerminalCapabilities.glyphs`（破坏性）；新增 bench/scenarios |
| docs/ | 87 files，+1256/-1172 | CLI/RPC/SDK/TUI 文档更新；env-vars（Kimi 拆分、Moonshot 不再接受 KIMI、新增 Verda、移除 Antigravity 变量与 prompt-perturbation）；新增 `token-counting-for-foreign-models.md`、`tools/gitlab.md`；删除 `gemini-manifest-extensions.md` |
| 根级交付 | 27 files，+1229/-723 | 版本 19.2.1→19.4.1；catalog 依赖升级；Bazel/native 交付重构；停止 git lfs；install.sh/ps1 增卸载/卸载清理；changelog 重写脚本 |
| CLI/headless/daemon | 12 core files | `cli/args.ts` 大重构；新增 `debug-cli`、`prepaint`、`shutdown-signal`；daemon `units.ts` 重构；RPC 新增 `clear_context`；print 模式默认等待后台任务 |

## 3. 三类清单

### 3.1 应搬运（下游直接受益）

1. **引擎升级的 native 交付契约（19.4.1）**：上游 `25a1c0e12e refactor(natives)!` 起，每个 x64 平台只发一个 x86-64-v2 addon，addon 文件名统一为 `pi_natives.<platform>-<arch>.node`（去 `-baseline`/`-modern`），删除 `//bazel/variants`，loader 移除 `PI_NATIVE_VARIANT`/AVX2 探测，standalone 只 embed 一个 addon。下游 `bundle-ide-tool.mjs` 原样拷贝 `@oh-my-pi` 目录、`natives-matrix.mjs` 只校验版本一致性，因此升级引擎时必须按新文件名/单 addon 实测（详见任务卡 1）。
2. **`docs/token-counting-for-foreign-models.md`（方法论）**：foreign-model 离线内容计数器的方法（以 usage 差分、NFC/NFKC 判别、预分词可加性验证）对下游 tokenizer/context 轨道有参考价值，可脱敏归档到 `docs/omp1期/` 参考。

> 说明：TUI/CLI 源码本身本轮无可直接搬运项，上述为交付与参考层面的 “应搬运”。

### 3.2 有条件搬运

| 项 | 条件 |
|---|---|
| `docs/cli-reference.md` 的 headless/print-mode 语义（后台任务默认保持 run 存活，`async.printWake` 改为默认开） | 仅当下游未来以 CLI print/headless 方式驱动引擎；当前 worker 走 SDK/RPC，不消费 |
| `docs/rpc.md` 的 `clear_context`、启动恢复 fail-closed、stdin 帧上限 | 仅当接入上游 RPC 协议；下游 `ide/services/daemon/**` 为自有协议，暂不消费 |
| `docs/sdk.md` 的 `allowRestrictedExtensionTools`（受限会话接纳绑定扩展工具） | 若下游 subagent/扩展轨道需要同名工具覆盖能力时随该轨道搬运 |
| `docs/tools/gitlab.md`（`gl` 工具） | 仅当 GitLab 工具轨道搬运 `tools/gl*` 时随附文档；下游当前无 gl/glab 工具 |
| `docs/environment-variables.md` 的 provider 凭证契约（Kimi/Moonshot 拆分、Verda、`PI_WALK_WORKERS` 改名、Antigravity 变量移除） | 由 provider/compat 轨道同步时作为契约参考，本轨道不单独搬 |
| `docs/settings.md` 的 `toolInterceptor`、`docs/theme.md`/`keybindings.md` | 仅作为行为参考，不进入下游文档体系 |

### 3.3 永久排除

- **packages/tui 全部**（162 files，含 fullscreen/主题/渲染/bench）及 `docs/tui*.md`、TUI 专属 `keybindings/theme` 内容：终端单元格渲染面，IDE 使用自研 renderer，无消费路径（下游仅 `lspCapability.ts:86` 注释提及 pi-tui theme）。
- **Bazel 根构建链**：`BUILD.bazel`、`MODULE.bazel`、`.bazelrc`、`bazel/**`、`nix/**`、`Cargo.toml/Lock`：上游 native 发布链；下游用 pnpm/electron-builder + 预构建 native leaf，不复刻。
- **上游分发/发布脚本**：`scripts/install.sh|ps1`、`release.ts`、`ci-release-*`、`ci-build-upload.ts`、`rewrite-changelog*`、`gen-prompts.ts`、`migrate-prompt.ts`、`gen-prompt-perturbation.ts`（已删）、`scripts/omp` launcher 相关：下游有等价 `scripts/` 体系。
- **依赖版本跟随**：Babel 8、OpenTelemetry 3.x、React 19.3.1、Vite 8.3.8、puppeteer-core 25.18.1、typescript ^7.0.2：下游独立栈，不写入下游 `package.json`；仅升级引擎时由 staging `bun install` 带入，不反向影响宿主。
- **CLI flag 面**：`--preset`、`--prepaint`、`--motion`、`--spinner-interval`、`--max-fps`、`--wait-async`、`--system-prompt-template`（Handlebars→Jinja）等；IDE 不调用 omp CLI。
- **上游 CHANGELOG 重写/包级 CHANGELOG**：下游无根级 CHANGELOG 消费。

## 4. 依赖与工具链

| 项 | 上游 19.4.1 | 下游现状 | 结论 |
|---|---|---|---|
| Bun | `packageManager: bun@>=1.4.4`，`@types/bun ^1.4.5` | `scripts/download-binaries.js` `BUN_VERSION='1.4.5'`（`resources/binaries/.bun-version`） | 已满足，无需升级 |
| Node | 仅要求 Bun，无 Node engines | `engines.node >=24.15.0`；`devEngines.runtime >=22.x`（内部不一致，非本轮范围） | 不跟随上游 |
| TypeScript | catalog `typescript ^7.0.2` | `typescript ^5.2.2` + `@typescript/native-preview 7.0.0-dev`（tsgo） | 独立栈，不影响 |
| puppeteer-core | 25.3.0→25.18.1（patch 更新） | 无 puppeteer，浏览器用 `playwright-core 1.62.1` | 不影响 |
| OpenTelemetry | sdk 2.9.0→3.1.1、exporter 0.220→0.301 | api ^1.9.0、sdk-trace 2.x | 独立栈，不影响 |
| React / Vite / Babel | 19.3.1 / 8.3.8 / 8.x | 19.2.8 / 8.3.0 / 自带 | 独立栈，不影响 |
| native 包 | 单一 x86-64-v2 addon，文件名去 `-baseline`，移除 `PI_NATIVE_VARIANT`/AVX2 检测，`embeddedAddon.file` 单文件 | `bundle-ide-tool.mjs` 按目录拷贝、`natives-matrix.mjs` 只校验 JS/leaf 版本一致；无 `PI_NATIVE_VARIANT` 引用 | **升级引擎时必须实测**（见风险 R1） |
| Git LFS | 停止使用（移除 `.wasm` filter 与 install 脚本 lfs pull） | `.gitattributes` 无 LFS filter | 不影响 |

## 5. 下游映射（检索现状）

| 关注点 | 下游位置 | 现状 |
|---|---|---|
| TUI 依赖 | 全仓无 `@oh-my-pi/pi-tui` import | 缺失，且按策略不需要 |
| 引擎版本锚点 | `build/ide-tool-poc/package.json` → `@oh-my-pi/pi-coding-agent: 19.2.1`；`scripts/bundle-ide-tool.mjs:175/199` 读取并注入 manifest | 现为 19.2.1，需随升级调整 |
| 硬编码版本 | `scripts/bundle-ide-tool.mjs:65` `NATIVES_ARM64_FALLBACK_VERSION='19.2.0'`；`src/main/utils/aiRuntime/ide/chat/commit/piNativesVcs.ts:45` REPAIR_HINT 写死 19.2.1；多处测试断言 19.2.1 | 升级需多点同步 |
| 版本上报机制 | `ide/browser/v2/protocol.ts`（`ompVersion` 动态读 stamp/manifest）；`extensions/extEngineVersion.generated.ts` | 机制已有，无需改 |
| headless/daemon | `src/main/utils/aiRuntime/ide/services/daemon/**`（`protocolCore/Types`、自有 RPC） | 不消费上游 daemon protocol/units，上游重构无影响 |
| prompt 模板 | 下游自有 `resources/builtin-prompts` + `prompt/**`；`prompt/skillRender.ts` 自实现 Handlebars 子集 | 不调用上游 `systemPromptTemplate`，Jinja 迁移不直接影响 |
| GitLab | 无 `gl`/`glab` 工具 | 文档暂不消费 |
| 依赖锁 | 下游 `package.json` 无 `@oh-my-pi/*` 直接依赖 | 引擎仅经 `build/ide` staging 引入，升级不改宿主依赖图 |

## 6. 建议任务卡

**任务卡 1（高）：引擎 19.2.1→19.4.1 交付前置核对（只核对/验收，不写业务代码）**
- 范围：`build/ide-tool-poc/package.json`、`scripts/bundle-ide-tool.mjs`、`scripts/natives-matrix.mjs`、`scripts/run-*`/`magicEdit` 相关版本断言。
- 动作：确认新 addon 文件名 `pi_natives.win32-x64.node` 能被 `bundle-ide-tool` 识别；确认 arm64 fallback（`NATIVES_ARM64_FALLBACK_VERSION`）仍可用或被移除；确认 loader 不再需要 `PI_NATIVE_VARIANT`；在独立 worktree 实机加载 worker 验证原生工具。
- 退出：win32-x64 实机 + arm64 fallback 日志核对通过，形成升级前后对照。

**任务卡 2（中）：版本号单一来源治理**
- 将 `REPAIR_HINT`、测试断言、`NATIVES_ARM64_FALLBACK_VERSION` 等 19.2.1/19.2.0 硬编码收敛到 `build/ide-tool-poc/package.json` 派生常量，避免每轮升级多点漏改。

**任务卡 3（低）：参考文档脱敏归档**
- 将 `docs/token-counting-for-foreign-models.md` 方法部分脱敏改写后归档到 `docs/omp1期/`，供 tokenizer/context 轨道引用；遵守注释溯源禁令，不保留任何上游项目标识。

## 7. 未纳入与风险

- 未运行 build/test，未实机验证 19.4.1 worker；`packages/natives` 源码、`coding-agent` 非 CLI/headless 业务、docs 功能语义细节归其他轨道。
- **R1 native 交付破坏性变更**：addon 去 `-baseline`、单 addon、移除变体检测。若下游仍假设 `*-baseline.node` 或依赖 AVX2 变体，升级后可能原生工具不可用；任务卡 1 必须覆盖 win32-x64 与 arm64 fallback。
- **R2 print-mode 默认等待后台任务**：`async.printWake` 默认改为开，`--wait-async` 语义反转式调整（无人值守 run 退出时机变化）。当前下游走 SDK/RPC，暂无影响；若未来启用 CLI print，需复评。
- **R3 模板引擎由 Handlebars 换为 Jinja 风格**：任何向上游透传 Handlebars 模板的调用点会失效（下游自研渲染不受影响，但升级引擎时需全局确认无透传）。
- **R4 移除项契约**：`gemini-manifest-extensions` 文档/发现逻辑、prompt perturbation、Antigravity env 变量被删除；若 provider/compat 轨道仍依赖这些契约，需另行核对（不在本轨道结论内）。
- **R5 下游配置不一致**：`engines.node>=24.15.0` 与 `devEngines.runtime>=22.x` 并存，与本轮无关但建议在交付轨道顺手收敛。
