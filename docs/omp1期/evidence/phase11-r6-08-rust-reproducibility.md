# R6-08：Rust 构建可复现性、工具链固定、供应链与 CI 缓存

> 角色：第十一轮 OMP 同步 R6 探索代理（R6-08）
> 上游只读：`D:\code\oh-my-pi`；任务口径 v19.2.1 → v19.4.0（19.4.1 未发版）
> 下游只读：`D:\code\me\yuan-platform`（分支 `vite`，仅写本文档）
> 约束：未运行长时间 cargo build、未安装依赖、未修改任何业务代码或上游仓库；仅做文件读取、`git show/diff/log`、`rustup run ... --version`、`node scripts/natives-matrix.mjs` 等只读操作。
>
> **版本口径说明（重要）**：当前上游工作区 HEAD 为 `2c974c4c29`，`git describe` 为 `v19.4.1-636-g2c974c4c29`；本地存在 `v19.4.1` 标签（2026-12-01），但按任务口径视为未发版。本文以 v19.4.0（2026-11-30）为升级目标，引用当前工作区文件行号；涉及 19.4.1 的差异会单独标注。若最终锁定 19.4.1，第 6 节的产物文件命名需按 19.4.1 处理。

## 1. 结论摘要

- **工具链必须使用 nightly，stable 1.100.1 不能构建本工作区。** 上游 `rust-toolchain.toml:2` 固定 `nightly-2026-11-08`；工作区 `rust-version = "1.101"`（`Cargo.toml:32`）。本机 stable 为 `rustc 1.100.1`，低于 1.101；本机已安装的 `nightly-2026-11-08` 实为 `rustc 1.102.0-nightly (f5cedb83a 2026-11-07)` / `cargo 1.102.0-nightly`，与固定通道完全匹配。
- **edition 2024 + resolver 3**（`Cargo.toml:27,31`），并依赖 nightly 的 `-Ztune-cpu`、Cargo `[unstable] embed-metadata`/`checksum-freshness`，因此不能降级到 stable 1.101 规避。
- **依赖锁完整性良好。** v19.4.0 的 `Cargo.lock` 共 953 个 package，其中 934 个 crates.io registry 条目、0 个 git 源、19 个本地 path 包；934 个 registry 条目全部带 checksum。当前 HEAD 为 954/935/0/19，935 个全部带 checksum。`deny.toml:49-52` 明确 `unknown-registry = "deny"`、`unknown-git = "deny"`、`allow-git = []`。
- **可复现构建的核心手段已到位**：`.cargo/config.toml` 的 `fingerprint = "content"`、`checksum-freshness = true`、`trim-paths = "all"`（dev/release），以及 Bazel 侧的固定 toolchain、目标三元组、`x86-64-v2` ISA 下限、harness/strip/LTO 固定。但 Cargo 本机构建仍受 build.rs 的 mtime 与宿主工具（cmake/ninja/xcrun）影响，**只有 Bazel 路径是发布级可复现路径**。
- **CI 缓存**：GitHub Actions 用 `natives-linux-x64-v2-<hashFiles(...)>` 缓存 linux-x64 原生产物（`ci.yml:310-313`）；Bazel 使用 vmon 节点 HTTP 远端缓存与仓库缓存（`.bazelrc:102-113`、`.github/actions/bazel-cache/action.yml`）；**未使用 sccache**，本地推荐 `kache` 作为 `rustc-wrapper`（`docs/natives-build-release-debugging.md:131`）。
- **识别 5 项供应链风险**（中 3、低 2）：advisories/bans 未进 CI 门禁；win32 交叉 CRT/SDK 非仓库缓存背书；6 个 vendored path crate 无 registry checksum；许可证门禁对版本漂移敏感；NOTICE/SBOM 生成未完全工具链固定。详见第 8 节。
- **下游落点**：当前 `build/ide/vendor/@oh-my-pi/pi-natives` 与 win32-x64 leaf 均为 `19.2.1`，leaf `main` 指向 `pi_natives.win32-x64-baseline.node`（155,072,512 字节）。v19.4.0 仍使用 `-baseline` 文件名，升级到 v19.4.0 可沿用文件名；若升级到 v19.4.1+，文件名改为 `pi_natives.win32-x64.node`，必须同步改 leaf `main` 与所有引用。

## 2. 工具链与 edition

### 2.1 上游固定值

| 项目 | 值 | 证据 |
| --- | --- | --- |
| 通道 | `nightly-2026-11-08` | `rust-toolchain.toml:2` |
| 组件 | `rustfmt`、`clippy`、`rust-analyzer` | `rust-toolchain.toml:3` |
| rustup 目标 | `x86_64-unknown-linux-gnu`、`x86_64-pc-windows-msvc`、`aarch64-pc-windows-msvc` | `rust-toolchain.toml:4` |
| edition | `2024` | `Cargo.toml:31` |
| MSRV | `rust-version = "1.101"` | `Cargo.toml:32` |
| resolver | `3` | `Cargo.toml:27` |
| 工作区版本 | `19.4.1`（v19.4.0 标签为 `19.4.0`） | `Cargo.toml:30`；`git show v19.4.0:Cargo.toml` |

> 注：`rust-toolchain.toml` 在 v19.2.1、v19.4.0、v19.4.1 三个标签内容一致（`git diff v19.2.1..v19.4.0 -- rust-toolchain.toml` 无输出）。也就是说工具链固定在本次升级区间内没有变化。

### 2.2 本机匹配结论

实测命令与输出：

```text
rustup run stable rustc --version
  rustc 1.100.1 (20ddd0171 2026-11-25)
rustup run stable cargo --version
  cargo 1.100.1 (3acc79c0c 2026-11-05)
rustup run nightly-2026-11-08 rustc --version
  rustc 1.102.0-nightly (f5cedb83a 2026-11-07)
rustup run nightly-2026-11-08 cargo --version
  cargo 1.102.0-nightly (c07ac2c4d 2026-11-06)
rustup toolchain list
  stable-x86_64-pc-windows-msvc (active, default)
  nightly-2026-11-08-x86_64-pc-windows-msvc
```

结论：

1. **stable 1.100.1 不满足 `rust-version = "1.101"`**，在仓库根目录直接 `cargo build/check` 会被 Cargo MSRV 拒绝（或先被 `rust-toolchain.toml` 自动切换到 nightly）。因此 `phase11-deep-11-rust-validation.md:17` 记录的“stable 1.100.1 不满足 1.101”结论仍然成立。
2. **本机 nightly 1.102 与固定通道匹配**：`nightly-2026-11-08` 对应 `rustc 1.102.0-nightly (f5cedb83a 2026-11-07)`，满足 edition 2024 与 MSRV 1.101。该结论与 `phase11-11-rust-integration.md:30`、`phase11-deep-11-rust-validation.md:18` 一致。
3. **即使安装 stable 1.101 也不够**：`.cargo/config.toml:14-20` 使用 nightly 的 `embed-metadata` 与 `checksum-freshness`，`crates/natives/BUILD.bazel:14-17` 与 `packages/natives/scripts/build-bindings.ts` 使用 `-Ztune-cpu=generic`；`-Z` 参数在 stable rustc 上是硬错误。发布与 CI 必须走 pinned nightly。
4. **rustup 目标只覆盖 3 个三元组**，不包含 darwin 与 musl；Cargo 本机构建被设计为 host-only（`packages/natives/scripts/build-bindings.ts` 文件头明确 “Host target only — no cross-compilation”）。darwin/musl 交叉构建由 Bazel 的 8 三元组 toolchain 完成（`MODULE.bazel:58-67`）。

### 2.3 与 Bazel toolchain 的一致性

- Bazel 侧同样固定 `nightly/2026-11-08`：`MODULE.bazel:110-111` 设置 `rustfmt_version = "nightly/2026-11-08"`、`versions = ["nightly/2026-11-08"]`；`MODULE.bazel:156-159` 的 host tools 也用同一版本；`.bazelrc:33` 指定 `--@rules_rust//rust/toolchain/channel=nightly`。
- 8 个目标三元组在 `MODULE.bazel:58-67` 全部列出：linux gnu/musl x64+arm64、darwin x64+arm64、win32 msvc x64+arm64。
- **风险点**：rustup 的 3 个 target 与 Bazel 的 8 个 triple 并不等价；若有人误用 Cargo 交叉构建 darwin/musl，会先遇到 target 未安装，属于“保护性失败”，不是可复现路径。

## 3. 依赖与供应链

### 3.1 Cargo.lock 完整性

只读静态统计（v19.4.0 标签，`git show v19.4.0:Cargo.lock`）：

```text
package entries : 953
registry sources: 934（全部含 checksum）
git sources     : 0
path/workspace  : 19
checksum lines  : 934
```

当前 HEAD 的 `Cargo.lock`：954 个 package、935 个 registry source、935 个 checksum、0 个 git source、19 个本地包。19 个本地包与 `Cargo.toml:6-26` 的 19 个 workspace member 完全对应（13 个业务 crate + 6 个 vendor crate）。

结论：

- **没有 git 依赖**，不存在“分支漂移”型供应链风险；所有第三方 crate 来自 crates.io 并带 checksum。
- `Cargo.lock` 版本为 `version = 4`（`Cargo.lock:3`），与 pinned nightly 的 Cargo 1.102 兼容。
- CI 明确用锁文件：`cargo fetch --locked` 与 `cargo deny --locked --offline`（`.github/workflows/ci.yml:200-201`）；Bazel 的 `crate.from_cargo` 也以 `cargo_lockfile = "//:Cargo.lock"` 为输入（`MODULE.bazel:170-179`）。

### 3.2 workspace 依赖与 vendor 策略

- `resolver = "3"`、显式成员列表（`Cargo.toml:6-27`）。注释明确不用 `crates/*` glob，避免“目录存在但缺 Cargo.toml”导致整个 workspace 硬失败。
- 6 个 vendored crate 通过 `[patch.crates-io]` 覆盖为 path（`Cargo.toml:38-55`），实际版本：

| crate | 本地版本 | 覆盖的上游版本/用途 |
| --- | --- | --- |
| `grep-searcher` | 0.1.18 | 增加 chunk-fed `Searcher::search_push` |
| `jaq-core` | 3.1.2 | jq 内置取消轮询与 jq 1.8 语义 |
| `jaq-json` | 2.0.3 | 同上 |
| `jaq-std` | 3.0.4 | 同上 |
| `napi` | 3.16.3 | 修复 `bun test --isolate` 环境 teardown |
| `tree-sitter-go` | 0.25.0 | Go 1.26 `new(expr)` 语法修复 |

- **供应链含义**：这 6 个包在 `Cargo.lock` 中是 path 包、**没有 registry checksum**，`cargo deny` 看到的是本地源码而不是 crates.io 包。它们由本仓库源码控制，完整性依赖 Git 提交，不依赖 registry；但上游 CVE/advisory 不会被 `cargo deny` 自动关联到 crates.io 同名包。需要人工跟踪。
- 升级区间内 vendored/成员有变化：v19.2.1 → v19.4.0 移除了 `crates/vendor/cfg_aliases` 与 `portable-pty` 覆盖，新增 `crates/web`（`git diff v19.2.1..v19.4.0 -- Cargo.toml`）。

### 3.3 cargo-deny 策略与实际门禁

`deny.toml` 策略（当前 HEAD）：

- `[graph] targets = []`、`all-features = true`（`deny.toml:3-5`），评估所有 target 与可选边。
- `[advisories] yanked = "deny"`、`ignore = []`（`deny.toml:7-10`）。
- 许可证 allow list 13 项（`deny.toml:22-36`），`unused-allowed-license = "deny"`、`unused-license-exception = "deny"`（`deny.toml:16-17`）。
- 唯一的 copyleft 例外是包级范围 `uluru@3.1.0` 的 MPL-2.0（`deny.toml:41-46`）。
- 来源策略：`unknown-registry = "deny"`、`unknown-git = "deny"`、`allow-registry = ["https://github.com/rust-lang/crates.io-index"]`、`allow-git = []`（`deny.toml:48-52`）。

CI 实际执行：

```yaml
# .github/workflows/ci.yml:200-201
cargo fetch --locked
cargo deny --locked --offline check licenses sources
```

**关键缺口**：CI 只检查 `licenses` 与 `sources`，**没有检查 `advisories` 和 `bans`**。`deny.toml` 中的 `[advisories]` 配置目前不产生门禁效果。这是一个可直接补齐的供应链门禁缺口（见第 7 节 W2 命令）。

升级区间策略变化：

- v19.4.0 的 `deny.toml` 删除了 `Unicode-DFS-2016` allow 项（`git diff v19.2.1..v19.4.0 -- deny.toml`），提交 `87bfa9db81` 说明“no dependency carries it anymore”，同时 `about.toml` 也删除。该变化意味着许可证允许面**收窄**，若回退依赖图重新引入 `unicode_names2`，`unused-allowed-license = "deny"` 也会让门禁失败。
- `.cargo/config.toml` 新增 `[profile.dev]`/`[profile.release]` 的 `trim-paths = "all"`（提交 `b1c6011f83`，“Trimmed compiler paths in objects and crate metadata for cross-checkout cache reuse”）。

### 3.4 构建脚本与外网访问

上游共 4 个 `build.rs`：

- `crates/natives/build.rs`：调用 `napi_build::setup()`、生成 syntax set、编译 OAuth relay/Apple FM/macOS 原生 helper。使用宿主 `rustc`、`/bin/sh`、`xcrun`、clang（`crates/natives/build.rs:88-93,115-132,197-255`）。
- `crates/shell/build.rs`：遍历并排序 `src/minimizer/defs/*.toml` 生成 `builtin_filters.toml`（`crates/shell/build.rs:41-74`），排序保证输入顺序确定。
- `crates/vendor/napi/build.rs`：只打印 cfg/link 指令，不做网络访问。
- `crates/vendor/tree-sitter-go/bindings/rust/build.rs`：用 `cc` 编译 `parser.c`/`scanner.c`。

对 4 个 build.rs 做 `http|curl|wget|download|fetch|git` 关键字检索，**无匹配**；构建期不主动下载模型或 grammars（模型下载在 TS 侧，`Cargo.toml:510-513` 注释明确 “downloads stay in TypeScript”）。但构建期仍依赖宿主工具：`cmake`/`ninja`（opusic-sys、wasmtime）、`clang`/`xcrun`（macOS helper）、`rustc`（嵌入 helper）。这是 Cargo 本机构建不可完全复现的根因之一；Bazel 通过显式 `PATH` 注解和 hermetic cc toolchain 规避（`.bazelrc:11`、`docs/natives-build-release-debugging.md:238`）。

### 3.5 NOTICE / 许可证产物

- `about.toml` 策略：忽略 dev 依赖（`about.toml:4`），8 个发布 target（`about.toml:8-19`），permissive allow list（`about.toml:22-37`），`uluru` 包级 MPL-2.0（`about.toml:39-40`）。
- 发布物 `packages/natives/THIRD-PARTY-NOTICES.txt` 是**签入仓库的文件**；`gen-npm-packages.ts:61,157-162` 只负责把它复制到各 leaf 包。仓库内未找到 `cargo about generate` 的自动化脚本入口，`about.toml` 注释提到的 cargo-about 0.8.2 仅靠文档约定。这是低风险但需要人工守门的环节。

## 4. 可复现构建

### 4.1 确定性标志

Cargo profiles（`Cargo.toml`）：

| profile | 关键设置 | 行号 |
| --- | --- | --- |
| `release` | `opt-level=3`、`lto="fat"`、`codegen-units=1`、`strip=true`、`panic="unwind"` | `Cargo.toml:57-74` |
| `ci`（继承 release） | `lto="thin"`、`codegen-units=16`、`debug=false`、`strip="symbols"`、`split-debuginfo="off"` | `Cargo.toml:81-93` |
| `local`（继承 release） | `lto=false`、`codegen-units=16`、`incremental=true`、`strip=false` | `Cargo.toml:95-106` |
| `profiling`（继承 release） | `lto="fat"`、`debug="line-tables-only"`、`split-debuginfo="unpacked"`、`strip=false` | `Cargo.toml:111-118` |
| `dev` | `opt-level=0`、`codegen-units=256`、`incremental=true`、`debug="line-tables-only"`、`split-debuginfo="unpacked"` | `Cargo.toml:120-132` |

Bazel 发布 transition（`bazel/defs.bzl:25-70`）固定：`compilation_mode=opt`、`lto=thin`、`-Ccodegen-units=16`、非 Darwin `-Cstrip=symbols`、Darwin `-Cstrip=none` + `-Wl,-x,-S`。因此裸 `bazel build //:natives-<t>` 也是发布级配置。

x64 ISA 与调优：`crates/natives/BUILD.bazel:14-17` 固定 `-Ctarget-cpu=x86-64-v2` + `-Ztune-cpu=generic`；注释说明通用的 tuning 可避免 x86-64-v2 模型把 256-bit 加载拆成两半。Cargo host 路径同样注入（`build-bindings.ts` 中 `RUSTFLAGS` 逻辑）。

### 4.2 路径、时间戳与 strip

- `trim-paths = "all"` 同时作用于 dev/release（`.cargo/config.toml:32-36`），把对象与 crate metadata 中的本地路径映射为稳定占位；`build.fingerprint = "content"` 与 `checksum-freshness = true` 避免 mtime/并发 checkout 造成无谓失效（`.cargo/config.toml:18-26`）。
- build.rs 对嵌入 helper 使用 `--remap-path-prefix <crate_dir>=.`、`-Cstrip=symbols`、`-Cpanic=abort`、`-Copt-level=z`、`-Ccodegen-units=1`（`crates/natives/build.rs:217-233`）；macOS 原生 helper 使用 `-fno-ident`、`-fdebug-compilation-dir=.`、`-Wl,-dead_strip`（`crates/natives/build.rs:313-321`）；Apple FM bridge 额外使用 `-file-prefix-map`/`-debug-prefix-map`（`crates/natives/build.rs:125-132`）；macOS install name 固定为 `@rpath/libpi_natives.dylib`（`crates/natives/build.rs:19-22`）。
- **嵌入产物无时间戳**：`embed-native.ts:13-17` 明确每个 addon 是独立 zstd frame、无 container header/timestamp；`:37` 说明输出是 addon 字节的纯函数；`:76-83` 只写入文件名、字节数、xxHash64 与 frame 路径。因此同一 addon 字节会得到同一嵌入帧。
- **未完全确定**：`build.rs` 生成的 `syntaxes.packdump` 与 `OUT_DIR` 内嵌 helper 是否 100% 无路径/时间依赖，未做二进制差分验证；`docs/natives-build-release-debugging.md:131` 也指出 build scripts 仍使用 mtime 做 `rerun-if-changed`，且 `*.trim-paths.json` 不应分发（`:133`）。这些列为未确认项。

### 4.3 目标三元组、strip、LTO 与交叉编译

- 发布 target 共 8 个（`BUILD.bazel` / `MODULE.bazel:58-67` / `bazel/platforms/BUILD.bazel:8-65`）：linux gnu x64/arm64、linux musl x64/arm64、darwin x64/arm64、win32 msvc x64/arm64。
- linux-gnu 使用 zig cc 固定 glibc 2.17 下限；linux-musl 使用 zig musl toolchain 且 `-Ctarget-feature=-crt-static`（`crates/natives/BUILD.bazel:195-227`）；win32 msvc 使用 clang-cl + xwin 并 `+crt-static` + `static_link_msvcrt`；darwin 使用 LLVM clang + ld64.lld + macOS SDK，部署目标 12.0（`.bazelrc:41-42`、`docs/natives-build-release-debugging.md:74-79`）。
- **跨平台交叉编译的唯一发布路径是 Bazel**：Cargo host 路径只能构建当前主机（`build-bindings.ts` 文件头），rustup 只安装 3 个 target。下游若需要 darwin/linux/musl 产物，应从上游 npm leaf 获取或使用上游 Bazel 产物，不应尝试在 Windows 上用 Cargo 交叉编译。

### 4.4 可复现性缺口

1. `-Ztune-cpu`、`[unstable] embed-metadata`、`checksum-freshness` 均与 nightly 版本耦合；升级 nightly 时 `embed-metadata` 的布尔拼写可能变化（`.cargo/config.toml:14-16` 注释明确“toolchain-coupled”）。没有自动 nightly 升级门禁。
2. Cargo 本机构建的 build.rs 仍受宿主 `cmake`/`ninja`/`xcrun`/`clang` 版本影响；发布级可复现依赖 Bazel hermetic toolchain。
3. macOS SDK 来自 Apple CDN（`docs/natives-build-release-debugging.md:247`），win32 xwin CRT/SDK 来自 Microsoft CDN 且非 repo-cache 背书（同文件 `:248`）；网络与上游 CDN 内容变化会影响冷构建。
4. 下游 SBOM 的 `documentNamespace` 带 `Date.now()`（`scripts/generate-sbom.mjs:186`），字节级不可复现；这是下游产物问题，不影响 Rust 二进制本身。

## 5. 耗时与缓存

### 5.1 已有实测（引用既有证据，本轮未跑长构建）

来自下游既有 evidence：

| 操作 | 实测/记录 | 来源 |
| --- | --- | --- |
| `cargo metadata --no-deps` | 13.6s，识别 19 个 workspace 成员 | `phase11-11-rust-integration.md:74` |
| `cargo check -p omp-diff` | 10.1s | 同文件 `:75` |
| `cargo check -p omp-vfs` | 15.9s | 同文件 `:77` |
| `cargo check -p omp-ast`（PATH 含 VS cmake/ninja） | 24.0s | 同文件 `:81` |
| `cargo check -p omp-ast --no-default-features` | 12.6s | 同文件 `:80` |
| `cargo check -p omp-web` | 14.9s | 同文件 `:83` |
| `cargo test -p omp-xfs` | 约 30.7s（编译 23.36s + 测试 5.94s） | `phase11-deep-11-rust-validation.md:59` |
| `cargo test -p omp-diff` | 0.4s（热缓存）/ 2.9s | 同文件 `:60`；`phase11-11-rust-integration.md:76` |

来自上游构建系统的固定耗时/上限：

| 项目 | 数值 | 来源 |
| --- | --- | --- |
| `cargo-bazel splice`（MODULE.bazel.lock 过期时每个 CI job） | 约 240s | `scripts/gen-bazel-lock.ts:11`；`docs/natives-build-release-debugging.md:91` |
| `MODULE.bazel.lock --check` | 秒级（只比 hash） | `scripts/gen-bazel-lock.ts:14` |
| `@crates` 扩展冷缓存刷新 | 约 1–4 min | `scripts/gen-bazel-lock.ts:14` |
| rules_rust 每个 toolchain 解压 | 约 20s/个，约 5 个 | `MODULE.bazel:71-76` |
| cargo-deny 源码编译回退 | 约 135s | `ci.yml:167-191` |
| CI job 上限 | 15/20/25 min | `ci.yml:562,593,610,627,646,663,682` |
| 原生 addon 并发链接 | 会 OOM，必须一次一个 target | `ci.yml:371-380` |
| v19.4.0 linux-x64 leaf 发布 | 141MB packed，Bun 发布 OOM | `ci.yml:999` |

### 5.2 缓存键与策略

- **GitHub Actions 原生产物缓存**：`natives-linux-x64-v2-${hashFiles('Cargo.toml','Cargo.lock','MODULE.bazel','MODULE.bazel.lock','rust-toolchain.toml','rustfmt.toml','.bazelrc','.bazelignore','.bazelversion','bazel/**','crates/**','BUILD.bazel')}`（`ci.yml:310-313`）。注意 `docs/natives-build-release-debugging.md:163` 仍写 `v1-<hash>`，与代码 `v2` 不一致，属于文档陈旧。
- **Bazel 远端缓存**：vmon 节点 `--remote_cache=$VMON_CACHE_URL/bazel`，分支/标签 `cache-rw`、PR `cache-ro`，带 `--remote_retries=2`、`--remote_timeout=60s`、`--remote_local_fallback`（`.bazelrc:102-113`、`.github/actions/bazel-cache/action.yml`）。
- **仓库缓存**：`--repository_cache=/opt/bazel-repo-cache`、`OMP_XWIN_CACHE_DIR=/opt/bazel-repo-cache/xwin`（bazel-cache action），由 CI 模板预热。
- **bun store**：`bun-${{ runner.os }}-${{ hashFiles('**/bun.lock') }}`（`ci.yml:819,871,1009,1020,1213,1224`）。
- **无 sccache**：上游未使用 sccache；本地跨 checkout 复用建议 `kache` 作为 `rustc-wrapper`（`docs/natives-build-release-debugging.md:131`），远端共享走 Bazel cache，而不是共享 Cargo target dir（`.cargo/config.toml:28-31` 注释明确不要共享 build-dir）。

### 5.3 冷/热构建预估（推断，非实测）

以下为基于上述固定耗时的保守推断，**本轮没有运行完整构建**：

- **Bazel 热缓存单 target**：远端/本地缓存命中时以分析和链接为主，预计 **1–5 min** 量级；`cargo-bazel splice` 命中 `MODULE.bazel.lock` 时不执行。
- **Bazel 冷缓存单 target**：需拉取/解压 Rust + zig + LLVM/xwin/Swift/macOS SDK，叠加 ~240s splice 与编译链接，预计 **10–25 min**；CI 的 25 min job 上限与“一次一个 addon”策略即为此设定。
- **全 8 target 冷构建**：串行链接 + 多工具链冷下载，预计 **≥30 min**（未实测；CI 将 linux-x64 与 7 个 cross target 拆成两个 25 min job 并行）。
- **Cargo 本机 `cargo check` 单 crate**：已有实测 10–24s；全 workspace 冷构建预估 **5–15 min**（依赖 cmake/ninja/VS 工具链就绪）。
- **PR 复用 main 产物**：命中 actions/cache 时几乎不构建，只下载 + smoke load，**分钟级**。

## 6. 下游落点与校验

### 6.1 当前下游状态（实测）

- `build/ide/vendor/@oh-my-pi/pi-natives/package.json:2-3`：`name=@oh-my-pi/pi-natives`，`version=19.2.1`。
- `build/ide/vendor/@oh-my-pi/pi-natives-win32-x64/package.json:2-3`：leaf 版本 `19.2.1`；`:11` `main=./pi_natives.win32-x64-baseline.node`。
- 实际二进制：`build/ide/vendor/@oh-my-pi/pi-natives-win32-x64/pi_natives.win32-x64-baseline.node`，**155,072,512 字节**。
- 版本期望源：`build/ide/package.json:6` 与 `build/ide-tool-poc/package.json:6` 均把 `@oh-my-pi/pi-coding-agent` 固定为 `19.2.1`。
- 矩阵校验现状：
  - `node scripts/natives-matrix.mjs --root build/ide/vendor --platform win32-x64 --check --json` → `ok: true`，`jsVersion=19.2.1`，`leafVersion=19.2.1`。
  - `node scripts/natives-matrix.mjs --root build/ide/vendor --check --json` → `ok: false`，仅 `win32-x64` 通过，其余 5 个 leaf 缺失。说明 `--check` 全平台模式只适用于“六平台产物齐全”的发布布局；当前 vendor 只承载当前平台。

### 6.2 升级到 v19.4.0 的落点

1. **主包与 leaf 版本同步**：`build/ide/vendor/@oh-my-pi/pi-natives` 与 `pi-natives-win32-x64` 的 `version` 都改为 `19.4.0`；`build/ide/package.json` 与 `build/ide-tool-poc/package.json` 的 `@oh-my-pi/pi-coding-agent` 同步改为 `19.4.0`。
2. **文件名**：v19.4.0 仍使用 `-baseline` 后缀（`git show v19.4.0:BUILD.bazel` 的 `_ADDONS` 中 `pi_natives.win32-x64-baseline.node`；`git show v19.4.0:packages/natives/scripts/gen-npm-packages.ts` 也优先 baseline）。因此升级到 v19.4.0 **不需要改 leaf `main` 的文件名**。
3. **若升级到 v19.4.1+**：提交 `25a1c0e12e` 删除 baseline/modern 变体，所有产物统一为 `pi_natives.<platform>-<arch>.node`。此时 leaf `main` 必须改为 `./pi_natives.win32-x64.node`，实际文件名也要改；这是破坏性命名变更，需与下载/校验脚本同步。
4. **矩阵脚本的 arm64 回退**：`scripts/natives-matrix.mjs:26-28` 把 arm64 回退版本固定为 `19.2.0` / JS `19.2.1`。升级到 19.4.x 后该回退不再成立，应删除或改为 19.4.x 对应值，否则 arm64 leaf 缺失时会被错误“放行”或产生误导性告警。
5. **THIRD-PARTY notices**：`packages/natives/THIRD-PARTY-NOTICES.txt` 随版本变化；下游 vendor 内两份 notices 均为 700,168 字节（主包与 leaf），升级时必须替换，并重新生成下游 `build/legal/`。
6. **打包映射**：`package.json:958` 把 `build/ide/dist/` 映射到 `ide/`，`:962` 把 `build/ide/vendor/` 映射到 `ide/node_modules/`；`:745` 的 `asarUnpack` 包含 `**/*.{node,dll}`。`scripts/package-resources-manifest.cjs:57-63` 也登记了 `ide.vendor`。升级后必须跑资源清单校验。
7. **sha256 校验**：下游 `scripts/download-binaries.js:286-291` 对下载的外部二进制做 SHA-256 校验，但**未发现对 `build/ide/vendor/**/*.node` 的 sha256 清单校验**。建议新增 vendor 清单（文件名、大小、sha256、版本），在打包前校验。
8. **SBOM**：`scripts/generate-sbom.mjs:185-196` 输出 `build/legal/sbom.spdx.json` 与 `THIRD_PARTY_LICENSES.txt`；打包时 `package.json:924` 把 `build/legal/` 作为 extraResources。SBOM 来源是 pnpm 生产依赖/已安装依赖（`:62-66`），**未显式扫描 `build/ide/vendor`**；且 `documentNamespace` 含 `Date.now()`（`:186`），每次生成字节不同。这两点需在升级后核对是否覆盖原生 Rust 依赖与是否接受非确定性 SBOM。

### 6.3 下游校验建议矩阵

| 平台 | 命令 | 预期 |
| --- | --- | --- |
| win32-x64 | `node scripts/natives-matrix.mjs --root build/ide/vendor --platform win32-x64 --check --json` | exit 0 |
| win32-arm64 | 同上 `--platform win32-arm64` | 有 leaf 时 exit 0；无 leaf 时明确失败 |
| darwin-arm64 | 同上 `--platform darwin-arm64` | 有 leaf 时 exit 0 |
| linux-x64 | 同上 `--platform linux-x64` | 有 leaf 时 exit 0 |
| 全平台发布布局 | `node scripts/natives-matrix.mjs --root build/ide/vendor --check` | 仅当六平台 leaf 齐全时 exit 0 |

## 7. 构建门禁命令

> 约定：**W0 = 只读/分析级门禁**（不产出二进制，秒级到分钟级）；**W2 = 产物构建门禁**（产出 addon/安装包，分钟级）。命令均可正常退出，失败以非 0 退出码拦截。

### 7.1 上游 W0（工具链、锁、许可证、Bazel 锁）

```powershell
# 1) 工具链存在且版本匹配（失败则 exit != 0）
rustup run nightly-2026-11-08 rustc --version   # 期望 rustc 1.102.0-nightly (f5cedb83a 2026-11-07)
rustup run nightly-2026-11-08 cargo --version   # 期望 cargo 1.102.0-nightly

# 2) 锁文件可解析且未漂移（--locked 不一致会失败）
rustup run nightly-2026-11-08 cargo metadata --locked --format-version 1 *> $null

# 3) 依赖抓取（CI 同款）
rustup run nightly-2026-11-08 cargo fetch --locked

# 4) 许可证 + 来源门禁（需 cargo-deny 0.20.2；离线需先 fetch）
cargo deny --locked --offline check licenses sources

# 5) Bazel crate_universe 锁新鲜度（stale 时 exit 1）
bun scripts/gen-bazel-lock.ts --check

# 6) Bazel 仅分析，不编译（跨 target 可解析性）
bazelisk build --nobuild //:natives-all
```

### 7.2 上游 W2（发布级构建与 rust 验证）

```powershell
# 1) 单 target 发布级构建（命中缓存可很快；冷构建可能 10-25 min）
bazelisk build //:natives-linux-x64
bazelisk build //:natives-win32-x64
bazelisk build //:natives-darwin-arm64
bazelisk build //:natives-linux-musl-x64

# 2) Rust 全量测试（CI 同款；非 PR 事件执行）
bazelisk test //crates/...

# 3) clippy / rustfmt（CI 同款）
bazelisk build --config=clippy-strict //crates/ast/... //crates/natives/... //crates/shell/...
bazelisk build --config=rustfmt //crates/...

# 4) 补齐当前 CI 缺失的 advisories/bans 门禁（需 advisory DB 网络）
cargo deny --locked check advisories bans licenses sources

# 5) 可选 host 校验（需 VS cmake/ninja 在 PATH）
rustup run nightly-2026-11-08 cargo check -p omp-diff -p omp-xfs -p omp-web --locked --profile ci
```

### 7.3 下游 W0（vendor 矩阵、SBOM、资源清单）

```powershell
cd D:\code\me\yuan-platform

# 1) 当前平台矩阵（只读；当前实测 exit 0）
node scripts/natives-matrix.mjs --root build/ide/vendor --platform win32-x64 --check --json

# 2) 六平台发布布局校验（只有 leaf 齐全时才应通过）
node scripts/natives-matrix.mjs --root build/ide/vendor --check --json

# 3) SBOM/许可证产物生成（写入 build/legal；注意非确定性 namespace）
node scripts/generate-sbom.mjs

# 4) 打包资源清单校验（只读）
node scripts/check-package-resources.cjs
```

### 7.4 下游 W2（staging/打包冒烟）

```powershell
cd D:\code\me\yuan-platform

# 1) worker staging 原生加载冒烟（会实际 dlopen pi-natives）
pnpm run verify:worker-staging

# 2) 打包 preflight（不产物或最小产物）
pnpm run package:preflight

# 3) Windows x64 完整打包（重；仅在发布/回归时执行）
pnpm run package:win:x64
```

## 8. 风险与待决

### 8.1 供应链风险（5 项，中 3 / 低 2）

| 编号 | 风险 | 等级 | 证据与影响 |
| --- | --- | --- | --- |
| SC-1 | CI 未检查 `advisories`/`bans` | 中 | `deny.toml:7-10` 配置了 advisories，但 `ci.yml:201` 只跑 `licenses sources`。CVE/yanked 之外的安全公告不会拦截合并。 |
| SC-2 | win32 交叉 CRT/SDK 非仓库缓存背书 | 中 | `docs/natives-build-release-debugging.md:248`：xwin splat 从 Microsoft CDN 拉取，~1GiB，非 repo-cache backed；LLVM 有 sha256 固定，xwin 未在文档中声明固定。冷 output base 会重新下载，CDN 内容变化会影响命中率/可复现性。 |
| SC-3 | 6 个 vendored path crate 无 registry checksum | 中 | `Cargo.toml:38-55`；`Cargo.lock` 中这些包无 `source`/`checksum`。完整性依赖 Git；上游同名 crate 的 advisory 不会自动映射。 |
| SC-4 | 许可证门禁对版本漂移敏感 | 低 | `deny.toml:16-17` 的 `unused-allowed-license`/`unused-license-exception = "deny"`；`uluru` 例外精确到 `3.1.0`（`deny.toml:45`）。依赖升级可能直接失败，需要同步维护策略。 |
| SC-5 | NOTICE/SBOM 生成工具未完全固定 | 低 | `about.toml:22-40` 提到 cargo-about 0.8.2，但仓库未找到自动化生成脚本；`THIRD-PARTY-NOTICES.txt` 为签入文件。下游 `generate-sbom.mjs:186` 用 `Date.now()`，不可字节复现。 |

### 8.2 可复现性风险（不计入供应链风险数）

| 编号 | 风险 | 证据 |
| --- | --- | --- |
| RP-1 | nightly 与 `[unstable]` 配置强耦合 | `.cargo/config.toml:14-20`；升级 nightly 可能改变 `embed-metadata` 拼写。 |
| RP-2 | Cargo 本机构建依赖宿主 cmake/ninja/xcrun/clang | `crates/natives/build.rs:88-93,115-132`；`docs/natives-build-release-debugging.md:131`。 |
| RP-3 | macOS SDK/Apple CDN、Microsoft CDN 网络依赖 | `docs/natives-build-release-debugging.md:247-248`。 |
| RP-4 | 嵌入式 helper/`OUT_DIR` 路径是否完全消除未验证 | `crates/natives/build.rs:197-255`；`docs/natives-build-release-debugging.md:131-133`。 |
| RP-5 | 下游 SBOM 非确定性且可能不含 vendor 原生依赖 | `scripts/generate-sbom.mjs:62-66,186`；`package.json:962`。 |
| RP-6 | 下游 vendor `.node` 无 sha256 清单 | 仅 `scripts/download-binaries.js:286-291` 有外部二进制校验；vendor 目录未发现校验。 |

### 8.3 待决项

1. **目标版本口径**：任务写 v19.4.0，但本地已有 `v19.4.1` 标签且 HEAD 为 `v19.4.1-636`。若最终采用 19.4.1，产物文件名从 `*-baseline.node` 改为无后缀，需同步下游 leaf `main`、矩阵脚本、下载/校验脚本。
2. **下游来源策略**：继续从上游 npm leaf 拷贝，还是在上游/独立流水线自建 addon？前者简单但受 npm 发布（v19.4.0 曾因 141MB leaf 触发 Bun OOM，`ci.yml:999`）影响；后者需要维护 Bazel 工具链与缓存。
3. **是否将 `cargo deny check advisories bans` 纳入 CI/W2 门禁**，并固定 advisory-db 版本或提交缓存。
4. **是否增加 vendor `.node` 的 sha256 清单**，以及是否把 Rust 原生依赖纳入下游 SBOM。
5. **是否移除/更新 `natives-matrix.mjs` 的 arm64 19.2.0 回退**；升级到 19.4.x 后该回退已过期。
6. **是否接受 nightly 升级的人工门禁**：当前没有自动化“nightly 升级后 `-Ztune-cpu`/`embed-metadata` 仍可用”的检查，建议在 W2 加一条最小 `cargo check` 或 Bazel `--nobuild`。

### 8.4 未确认项（单列）

- 未运行 `cargo deny`，因此“删除 `Unicode-DFS-2016` 后当前依赖图确实不再需要该许可证”仅依据上游提交说明 `87bfa9db81`，未独立复验。
- 未运行完整 `cargo build` / `bazel build`，冷/热构建耗时均为引用既有实测后的推断，不是本轮实测。
- 未验证 `syntaxes.packdump`、嵌入 helper、最终 `.node` 的字节级可复现性（无两次构建差分）。
- 未验证下游 `generate-sbom.mjs` 是否实际把 `build/ide/vendor` 中的 `@oh-my-pi/pi-natives` 纳入 SPDX 包清单（脚本来源为 pnpm 依赖扫描）。
- 未验证 win32 xwin CRT/SDK 是否在上游仓库规则中另有 sha256 固定；文档只明确 LLVM 固定、xwin 非 repo-cache 背书。

## 9. 结论

1. **工具链结论**：必须使用 `nightly-2026-11-08`（本机 `rustc 1.102.0-nightly` / `cargo 1.102.0-nightly`）。本机 stable 1.100.1 低于 `rust-version = "1.101"`，不能构建；即使升级到 stable 1.101，`-Ztune-cpu` 与 `[unstable]` 配置仍要求 nightly。工具链固定、edition 2024、resolver 3 在本轮升级区间内无变化。
2. **依赖与供应链**：`Cargo.lock` 完整（v19.4.0：953 包 / 934 registry / 0 git / 19 path；当前 HEAD 954/935/0/19），全部 registry 条目带 checksum；`unknown-registry`/`unknown-git` 均为 deny。主要风险集中在“advisories 未进门禁”“xwin 非 hermetic”“6 个 vendored path crate 无 checksum”三处，共识别 5 项供应链风险（中 3 / 低 2）。
3. **可复现构建**：Bazel 路径具备发布级可复现性（固定 toolchain/triple/ISA/LTO/strip/trim-paths）；Cargo 本机路径受宿主工具与 mtime 影响，不作为发布路径。跨平台交叉编译只能走 Bazel 的 8 三元组。
4. **下游落点**：升级到 v19.4.0 可保留 `pi_natives.win32-x64-baseline.node` 命名，需同步主包/leaf/引擎版本、THIRD-PARTY notices、矩阵脚本与 SBOM；升级到 v19.4.1+ 则必须处理 `-baseline` 后缀移除。建议补 vendor `.node` sha256 清单，并把 `cargo deny check advisories bans` 加入 W2 门禁。
