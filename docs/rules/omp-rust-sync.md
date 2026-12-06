# Rust 内置同步规则

> 本规则约束 `rust/ide` 内置原生模块（Cargo / Bazel / N-API）从上游 oh-my-pi 仓库同步时的范围、命名、脱敏、构建与验收流程。`rust/ide` 为上游源码镜像目录，不参与前端 ESLint 与注释溯源检查，其脱敏由专用的 `pnpm run rust:sanitize` 门禁负责。

## 一、版本固定

1. 同步前必须固定上游参考仓库的版本号与提交号，并在同步记录中登记该提交号；后续增量同步一律基于同一基线，禁止使用浮动分支或 `latest`。
2. 上游基线变更（升版本、换提交）视为一次独立同步，需重新执行本规则全部校验，不得与普通业务改动混在同一变更中。

## 二、复制范围

3. 复制范围仅限：Cargo / Bazel 构建文件、`crates/`、`packages/natives/`，以及与这些 Rust 源码直接相关的构建脚本。
4. 不复制：`packages/tui`、coding-agent、catalog、应用层 TypeScript、上游文档与示例站点。

## 三、命名映射

5. 搬运时按下表完成标识符重命名，禁止保留上游品牌名（映射为机械替换，逐项核对）：

   | 顺序 | 上游标识 | 本仓库标识 |
   | ---- | -------- | ---------- |
   | 1 | `@oh-my-pi/pi-natives-<platform>` | `@yuna-platform/ide-natives-<platform>` |
   | 2 | `@oh-my-pi/pi-natives` | `@yuna-platform/ide-natives` |
   | 3 | `PI_NATIVES_VERSION_STAMP` | `YUNA_NATIVES_VERSION_STAMP` |
   | 4 | `__piNativesBuildVersion` | `__yunaNativesBuildVersion` |
   | 5 | `PI_NATIVES_*` | `YUNA_IDE_NATIVES_*` |
   | 6 | `PiNatives` | `IdeNatives` |
   | 7 | `piNatives` | `ideNatives` |
   | 8 | `pi_natives` | `yuna_natives` |
   | 9 | `pi-natives-*` | `ide-natives-*` |
   | 10 | `pi-natives` | `ide-natives` |
   | 11 | `omp-natives` | `yuna-ide-natives` |
   | 12 | `omp-*` | `yuna-*` |
   | 13 | `omp_*` | `yuna_*` |
   | 14 | `__omp` | `__yuna` |
   | 15 | 项目 `OMP_*`（标准 OpenMP 名除外） | `YUNA_*` |
   | 16 | `.omp` | `.yuna` |
   | 17 | `PI_COMPILED` | `YUNA_COMPILED` |
   | 18 | `PI_CODING_AGENT_DIR` | `YUNA_CODING_AGENT_DIR` |
   | 19 | `pi-utils` | `yuna-utils` |
   | 20 | 整词 `omp` | `yuna` |
   | 21 | 整词 `OMP` | `YUNA` |

   > **执行顺序**：必须按上表从上到下（最长 / 最具体优先）依次替换。`omp-*`、`omp_*`、`OMP_`、`__omp`、`.omp` 等带前后缀标识必须先于整词 `omp` / `OMP`；整词规则只匹配独立出现的标识，不会吞掉 `omp-` / `omp_` / `OMP_`。

6. 重命名需覆盖 crate 名、Cargo 依赖别名、N-API `binaryName`、包名、`BUILD.bazel` 目标名、环境变量、导出的版本标识与源码内引用。
7. worker 兼容别名 `@oh-my-pi/pi-natives` 只在构建产物中生成，禁止写入或出现在 `rust/ide` 源码中；源码内的兼容适配只能在调用侧做显式改写。

## 四、脱敏与许可证

8. 许可证与第三方声明文件（`LICENSE*`、`NOTICE*`、`AUTHORS*`、`COPYING*`、`PATENTS*`、`THIRD_PARTY_NOTICES*` / `THIRD-PARTY-NOTICES*`）原样保留，不参与脱敏，其版权信息不得改写。
9. 其余文本文件必须通过 `pnpm run rust:sanitize`：禁止出现 `@oh-my-pi/`、`pi_natives`、`pi-natives`、`Stencil Labs`、`omp.sh`、`__omp`、`.omp`、`PI_COMPILED`、`PI_CODING_AGENT_DIR`、整词 `omp` / `OMP`，以及项目自有 `OMP_*`（如 `OMP_NATIVE_CARGO_PROFILE`）；命中即失败，需按命名映射改写为中立表达。标准 OpenMP 环境变量名（`OMP_NUM_THREADS`、`OMP_THREAD_LIMIT`、`OMP_TARGET_*`、`OMP_TOOL_*` 等）属于外部契约，保留原名；`OMP_` 规则需锚定以避免误伤 `COMP_` / `SECCOMP_` 等词中片段。

   > 已搬运源码可直接执行一次性 `pnpm run rust:resanitize` 原地套用最新映射（不从上游客源重新拷贝，保留既有构建修复）；Git 忽略的生成词表 `crates/natives/tools/cache/*.tokenizer.json` 与许可证 / notices 不参与改写。

## 五、构建与平台

10. Windows 仅使用 Cargo / N-API 构建链路；Bazel 仅在 Linux / macOS 使用，禁止在 Windows 引入 Bazel 依赖。
11. 修改 `Cargo.lock`、`MODULE.bazel.lock`、`BUILD.bazel` 等锁定或构建定义后，必须重新构建并校验产物，禁止手工改锁文件绕过校验。

## 六、验收命令

12. 同步完成的强制门禁（串行执行，前序通过后再执行后序）：

    ```bash
    pnpm run rust:sanitize
    pnpm run rust:build
    pnpm run rust:verify
    pnpm test
    pnpm run rules:check
    pnpm run build
    ```

13. 任一命令失败即视为同步未完成，禁止跳过或降级门禁；`rust:sanitize` 与 `rules:check` 不得以注释豁免方式规避。

## 七、禁止事项

14. 禁止修改上游参考仓库及其配置、依赖；上游问题优先到上游 issues / 源码溯源后再在本仓库处理。
15. 禁止跳过 vendor 补丁（`crates/vendor/*` 的定制修复必须随源码一并同步并核对）。
16. 禁止把 worker 兼容别名（如上游旧名）写入 `rust/ide` 源码，兼容层只能在调用侧做显式适配。
