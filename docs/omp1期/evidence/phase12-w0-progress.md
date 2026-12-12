# 第十二期 W0 进度与阻塞（worker 19.4.0 → 19.5.1）

> 工作区：`D:\code\me\yuan-platform-wt12\00-upgrade`（分支 `p15/00-upgrade`，基于 `vite`）。
> 目标：19.5.1。执行时间：2026-12-12。全程在独立 worktree，未改主仓业务代码。

## 1. 已完成（已验证）

| 步骤 | 结果 |
|---|---|
| 版本门禁 | `@oh-my-pi/pi-coding-agent@19.5.1` 已发布（latest=19.5.1）；`pi-natives@19.5.1` 与六平台 leaf（win32-x64/arm64、darwin-x64/arm64、linux-x64/arm64）**全部存在** |
| 版本源 | `build/ide-tool-poc/package.json` 19.4.0 → **19.5.1**（唯一源） |
| 派生版本 | `scripts/gen-engine-version.mjs` → `engineVersion.generated.ts` = 19.5.1 |
| 安装 | `bun install`（bun 1.4.5）成功：61 包，`@oh-my-pi/pi-coding-agent@19.5.1` |
| catalog 重生成 | `bun dump-tools.ts` → 16 工具；**bash 无 `cwd`、含 `notify`、无 `async`**；`failed=2`（hub/github，预期）；已覆盖 `ide-tool-catalog.json` |
| rust/ide 重导入 | `import-upstream.ts D:/code/oh-my-pi` → `rust/ide` 版本 **19.5.1**；252 文件变更（+19815/−13223）；新增 `chromium.rs`/`nonce.rs`/`vendor/candle-metal-kernels` 等（符合 P0-13） |
| 导入工具修复 | `scripts/ide-rust/import-upstream.ts` 增补根脚本搬运：`scripts/host-detect.ts`、`scripts/stamp-native-version.ts`、`scripts/bazel-natives.ts`（19.5.1 的 `build-bindings.ts` 新依赖；经 `rename-map` 脱敏，无 omp/pi_natives 残留） |
| 工具链 | `pnpm rust:check` 通过：nightly-2026-11-08 / rustc 1.102.0；cmake/ninja 已定位（VS2022 BuildTools） |

## 2. 当前阻塞：内部 `yuna_natives@19.5.1` 未构建

`@yuna-platform/ide-natives` 未发布 npm（E404），必须源码构建。`bundle-ide-tool.mjs` 因 `build/ide/vendor/@yuna-platform/ide-natives` 缺失而失败。

构建链有两条路径，均遇环境依赖：

1. **bun 路径**（`bun build-bindings.ts`）：失败于 `Cannot find module '@napi-rs/cli/package.json'`。根因：`rust/ide/packages/natives/package.json` 用 bun 工作区 `catalog:`（`@napi-rs/cli`/`@types/bun`），下游 rust/ide 无 workspace catalog；上游 omp 根 `package.json` catalog 定义 `@napi-rs/cli=3.11.1`。
2. **cargo 兜底路径**（`runCargoBuild`，隐藏 bun.exe 触发）：编译推进 ~178s 后失败于 `wasmtime-c-api-impl v36.0.23` 的 build script：**`failed to spawn cmake: program not found`**。根因：`runCargoBuild` 仅注入 `~/.cargo/bin` 到子进程 PATH，未注入 cmake/ninja（`rust:check` 能定位但未透传），且 wasmtime C API 的 cmake 需要 MSVC `cl.exe` 及 VS 环境（INCLUDE/LIB）。

## 3. 下一步（W0 收尾，按 OMP 设计）

1. **修 `runCargoBuild` PATH**：把 `rust:check` 已定位的 cmake/ninja 目录（及 MSVC `cl.exe` 所在 `VC\Tools\MSVC\<ver>\bin\Hostx64\x64`）注入子进程 PATH；wasmtime 的 cmake 需 VS 开发者环境（INCLUDE/LIB），建议在 VS Developer PowerShell（`vcvars64.bat`）下执行，或由脚本调用 vcvars。
2. 或 **补齐 rust/ide bun workspace catalog**：在 `rust/ide` 增加 bun workspace 根 + `catalog`（`@napi-rs/cli 3.11.1`、`@types/bun` 取 omp catalog 值），`bun install` 后走 bun build-bindings 路径。
3. 构建出 `yuna_natives.win32-x64.node@19.5.1` → `publishArtifact` → `build/ide/vendor/@yuna-platform/ide-natives`。
4. 继续：`node scripts/bundle-ide-tool.mjs`（应过双变体一致性）→ `natives-matrix --check` → `pnpm verify:worker-staging --version 19.5.1` → `smoke-13` → `typecheck/lint/jest/rules:check`。

## 4. 说明

- 上述均为 worktree 内 WIP；`build/ide/**`、`rust/ide/target/**` 为 gitignore，源码级 W0 变更（版本源、catalog、rust/ide 19.5.1、导入工具修复）已就位，尚未提交。
- wasmtime/cmake 属环境 bootstrap，非代码回归；需在具备完整 VS 构建环境的会话中完成。

## 5. 更新（2026-12-12）：W0 核心已打通

在上述阻塞基础上完成三处环境/工具修复并构建成功：

1. **导入工具补根脚本**：`import-upstream.ts` 增补 `scripts/{host-detect,stamp-native-version,bazel-natives}.ts`。
2. **magic 长度归一化**：`import-upstream.ts` 新增 `fixVersionStampMagicLen`，将 `VERSION_STAMP_MAGIC_LEN` 校正为 `YUNA_NATIVES_VERSION_STAMP:` 的实际长度（27），修复 rename 后长度失配（对后续重导入稳定）。
3. **VS 开发者环境构建**：在 `vcvars64.bat` 环境 + 注入 cmake/ninja 目录下、隐藏 `bun.exe` 触发 `runCargoBuild`（cargo 直编，绕过 `@napi-rs/cli`/catalog），cargo 增量构建成功。

结果（已验证）：

| 项 | 结果 |
|---|---|
| 内部 addon | `yuna_natives.win32-x64.node` **19.5.1**，152.7 MB，发布到 `build/ide/vendor/@yuna-platform/ide-natives` |
| worker 打包 | `bundle-ide-tool.mjs` EXIT=0：`ide-tool-worker.js` 35.3 MB（4639 模块） |
| 握手 | `worker ready (omp 19.5.1, tools: …)`；`兼容别名加载自检通过（导出 + 版本一致）`；`握手自检通过` |
| 双包版本 | `@yuna-platform/ide-natives` 与 `@oh-my-pi/pi-natives` 均 **19.5.1** |

**结论**：W0 核心（worker 19.5.1 + 内部 natives 19.5.1 + 别名一致性 + 握手）已达成，可支撑 W1/W2 的工具/native 类搬运。

**剩余验证门禁（建议专门会话执行）**：
- `natives-matrix --root build/ide/vendor --check`：该命令校验 **npm leaf 打包态**（`ide-natives-<平台>` 独立 leaf），dev vendor 为单包（主仓亦然），非 dev 运行门禁；如需六平台 npm 打包校验，需 `gen:npm` 生成 leaf 后运行。
- `pnpm verify:worker-staging --version 19.5.1`（隔离临时目录 install/build/handshake/native-call/daemon-entry；需同样 VS 环境）。
- `smoke-13`、`pnpm typecheck`、`pnpm lint`、`jest`、`pnpm rules:check`。
