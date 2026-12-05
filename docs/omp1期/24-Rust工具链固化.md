# 24 — Rust 工具链固化（W0-2）

> 目标：把 Rust 构建所需的 rustup 通道、最低版本、Visual Studio cmake/ninja 路径固定下来，供 W2 Rust 落地与 CI 复用。
> 上游依据：`phase11-r6-08-rust-reproducibility.md`、`phase11-11-rust-integration.md`。

## 1. 固定版本

| 项 | 固定值 | 说明 |
|---|---|---|
| rustup 通道 | `nightly-2026-11-08` | 与上游 `rust-toolchain.toml` 一致 |
| rustc | `1.102.0-nightly` | 该通道实测值，满足 MSRV 1.101 |
| 最低版本 | `1.101` | 低于此版本不得构建 |
| edition | 2024 | 上游 Cargo 配置 |
| cmake/ninja | Visual Studio 2022 BuildTools 自带 | 不在 PATH，需显式注入 |

## 2. 安装与校验

```powershell
rustup toolchain install nightly-2026-11-08 --profile minimal --component rustfmt,clippy
pnpm rust:check
```

`pnpm rust:check` 会校验：

1. `rustup` 是否可用（含 `~/.cargo/bin` 回退）。
2. `nightly-2026-11-08` 是否已安装。
3. `rustc --version` 是否 >= 1.101。
4. `cmake` / `ninja` 是否可定位（PATH 或 Visual Studio 安装目录）。
5. 输出 `--json` 报告或 PowerShell PATH 注入命令。

## 3. PATH 注入

```powershell
node scripts/rust-toolchain-env.mjs
```

脚本输出可直接执行的 PowerShell：

```powershell
$env:PATH = "<cargo-bin>;<cmake-bin>;<ninja-bin>;$env:PATH"
rustup run nightly-2026-11-08 rustc --version
```

CI 中优先使用 `pnpm rust:check` 做门禁；构建步骤再按输出注入 PATH。非 Windows 平台只校验 PATH 中的 cmake/ninja。

## 4. 构建门禁

| 门禁 | 命令 | 通过标准 |
|---|---|---|
| 工具链 | `pnpm rust:check` | exit 0 |
| 依赖锁 | `cargo fetch --locked` | 无锁变更 |
| 许可证/来源 | `cargo deny --locked --offline check licenses sources` | 无拒绝项 |
| 单元测试 | `cargo test -p omp-diff` | 12 passed |
| 原生矩阵 | `node scripts/natives-matrix.mjs --check` | 六平台 leaf 通过 |

> 发布构建仍以 Bazel 路径为准；Cargo 本机构建用于 W2 轻量 crate 验证，不作为发布可复现路径。

## 5. W0 验收证据

- 工具链：`pnpm rust:check` 输出 `nightly-2026-11-08` / `rustc 1.102.0` / cmake / ninja。
- 全平台 matrix：`node scripts/natives-matrix.mjs --root build/ide-tool-poc --check --json`，六平台均 `19.4.0`。
- worker staging：`pnpm verify:worker-staging -- --version 19.4.0`，含 `18.20.2` 回退通过。
- 冒烟：`node scripts/smoke-13/run.mjs`，`fail=0`；LSP/relay/审批按环境跳过并保留手工步骤。
- SBOM：`pnpm sbom` 覆盖主仓 + worker/native（`@oh-my-pi/*`、`puppeteer-core`）。
