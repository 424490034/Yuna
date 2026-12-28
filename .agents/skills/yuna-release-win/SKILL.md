---
name: yuna-release-win
description: Use when the user asks to release Yuna's Windows installer, bump the app version for release, or publish/push the exe to GitHub Releases in this repository (发版、发布 exe、推送 exe 到 release、release:win、Windows 安装包、版本更新).
---

# Yuna Windows 发版

把本仓库的 Windows 发版固定为两步：先 `install:all` 准备依赖，再 `release:win` 一条命令完成版本升级、发版文档生成、打包、增值模块构建与 GitHub Release 上传。

## 发版目标

- 目标仓库固定为 `https://github.com/424490034/Yuna`（`424490034/Yuna`）。
- 发版 tag 与 GitHub Release 资产（安装包、更新元数据、增值模块）都推送到该仓库，不得使用原 `yuan-platform` 仓库。

## 适用与前置

- 在仓库根目录执行；主仓后续开发与发版默认在 `main` 分支操作，`vite` 分支与 `main` 保持同一提交；非 `main` 分支先向用户确认。
- 仅支持 Windows；需要环境变量 `GH_TOKEN` 或 `GITHUB_TOKEN`（目标仓库 Contents 写权限）。
- 发版前确认 `package.json` 的 `repository.url` 指向 `https://github.com/424490034/Yuna.git`，且 `build.publish` 的 `owner`/`repo` 为 `424490034`/`Yuna`。
- 确认至少一个 git remote 的 push 地址指向 `https://github.com/424490034/Yuna.git`；脚本默认按 `package.json` 自动选择匹配的远端。只有确认 `--remote` 指定远端的 push 地址也指向该仓库时，才能手动传 `--remote`。
- 增值模块（默认构建并上传）：需要 `YUNA_SUPER_AGENT_KEY`（Super Agent 签名私钥 PEM 路径）与 `YUNA_LOCAL_LLM_KEY`（本地 LLM 签名私钥 PEM 路径）两个环境变量；Rust 仓库默认取主仓库同级 `yuna-platform-rust`，可用 `YUNA_RUST_REPO` 覆盖。任一变量缺失时脚本报错，确认后可加 `--skip-rust` 跳过增值包。
- 工作区必须干净；有未提交改动时先停下，让用户提交或清理（仅暂存不够）。
- 不打印、不写入任何 token，不把 token 放进命令参数。

## 执行步骤

1. 预检
   - `git status --short --branch`：确认工作区干净、分支正确。
   - `git remote -v`：确认存在 push 地址指向 `https://github.com/424490034/Yuna.git` 的远端；没有则停止并向用户说明，不要改用指向其他仓库的远端。
   - 检查 token 是否存在（只判断有无，不输出值）：PowerShell 用 `[bool]($env:GH_TOKEN -or $env:GITHUB_TOKEN)`。
   - 读取 `package.json` 的 `version`。用户未指定版本时，明确告知将按默认 patch 升级（如 `0.0.5 → 0.0.6`，release tag 为 `v0.0.6`）。
   - 确认本地存在上一版本 tag（如当前最新为 `v0.0.7`，发布 `v0.0.8` 时上一版本为 `v0.0.7`），用于生成发版文档。
2. 安装依赖（必须执行）
   ```powershell
   pnpm run install:all
   ```
   等到退出码为 0 才能继续；失败直接报告，不进入发版。
3. 打包并发布（一条命令）
   ```powershell
   pnpm run release:win
   # 指定新版本（必须高于当前版本）
   pnpm run release:win -- --version 0.1.0
   # 升 minor / major
   pnpm run release:win -- --bump minor
   ```
  该命令内部依次完成：升级 `package.json` 版本 → 提交 `chore(release): 发布 vX.Y.Z` 并创建本地 tag → 汇总上一版本 tag（不含）到本版本 tag（不含本次版本发布提交）的全部改动生成发版文档 → 调用 Windows x64 打包 → 校验并上传 exe、`latest.yml`、`.blockmap` → 推送 tag → 创建或复用 release 并将发版文档写入 release 页面正文。
   默认还会：在 Rust 仓库执行 cargo 构建并用受控私钥签名 superAgent（osa-server + open-agent-docs）与 local-llm（yuna-local-llm）模块 → 校验模块文件哈希与签名清单一致 → 按模块清单版本打包 zip（如 `yuna-super-agent-module-19.4.1-win32-x64.zip`）→ 一并上传到同一 release。zip 内容范围与签名清单完全一致，不包含 models/logs 等运行期数据。
4. 验证并汇报
   - 只有退出码为 0 且日志出现 `上传资产：` 与三个文件名、`发版文档：已写入 release 页面正文` 与各项改动数量、release URL 时才能报告成功。
   - 核对 release URL 属于目标仓库（`https://github.com/424490034/Yuna/releases/tag/vX.Y.Z`）。
   - 用 `git log -1 --oneline` 和 `git tag --points-at HEAD` 核对版本提交与 tag。
   - 核对 GitHub Release 页面正文（发版文档）非空，且完整覆盖 `git log --oneline v<上一版本>..v<新版本>` 中除本次版本发布提交外的所有改动，没有遗漏。
   - 向用户报告：新版本、release 链接、上传资产、发版文档（自上一版本以来的改动数量与查看位置）；说明分支没有自动 push、tag 已推送到 `https://github.com/424490034/Yuna`。

## 发版文档（强制）

- **每个版本都必须写发版文档**：更新版本并发版后，必须把上一版本的全部改动写入 GitHub Release 页面正文（release body），供用户打开 release 页面直接查看。
- **改动范围**：固定为上一版本 tag（不含）到本版本 tag（不含本次 `chore(release)` 发布提交）之间的全部提交；包括新功能、问题修复、性能、重构、样式、文档及其他改动，不得只挑部分改动或只写概括。
- **自动生成**：`release:win` 会按提交类型分组生成文档，逐条列出全部改动的提交标题与短哈希，并附上一版本到本版本的完整对比链接；文档正文同时作为创建 release 或 `--resume` 续跑时更新 release 的 `body` 写入。
- **验收标准**：release 页面正文不得为空，必须覆盖该版本区间的每一条改动提交，并与实际提交记录一致；若正文为空、写入失败或遗漏改动，不得宣告发版成功。
- **脱敏**：发版文档不得包含内部域名、内网 IP、账号密钥、私有接口地址或内部系统名称等敏感信息。

## 必须遵守

- **只打包一次**：不要先运行 `pnpm run package`、`pnpm run package:win*` 或 `pnpm run package:win:x64`；`release:win` 内已执行 Windows x64 打包，重复执行会多花约 40 分钟。
- **三件套同源（强制）**：exe、`latest.yml`、`.blockmap` 必须来自同一次构建；`release:win` 在上传前自动校验（sha512 与块总大小），不一致直接终止发版。禁止对 release 单独手工覆盖其中一份资产；曾单独重跑过打包的产物目录禁止再用 `--skip-build` 复用。
- **只升版本**：不要手改 `package.json`；不要回填低于当前版本的旧 tag（例如当前 `0.0.5` 时不要发 `v0.0.2`）。tag 始终由新版本推导为 `v<version>`。
- **发版文档随版本发布**：每次发版都必须生成并发布覆盖上一版本全部改动的发版文档，写入 GitHub Release 页面正文；不得只推安装包而不写发版文档。
- **推送目标固定为 Yuna**：`tag` 与 release 只允许发布到 `https://github.com/424490034/Yuna`。若 `package.json` 与 remote 指向的仓库不一致，先停止并修复；禁止用 `--remote` 指向旧仓库或直接向其他仓库推送。
- **不改写历史**：禁止 `--force`、`--force-with-lease`、强推；新建版本时远端已有同名 tag 或 release 就停止并选择更高版本，只有 `--resume` 续跑同一 tag 才复用既有 release。
- **不自动 push 分支**：`release:win` 只推 tag；分支由用户自行 push，除非用户明确要求。
- **失败不连点**：每步失败先读错误、说明原因；不要反复重试同一命令。

## 失败续跑

- 版本提交或 tag 已生成，但打包/上传失败：在同一个 HEAD 上执行 `pnpm run release:win -- --resume`；续跑会重新生成发版文档并更新到 release 正文。
- 同一版本已有构建产物时，可在 `--resume` 基础上加 `--skip-build` 复用 `release/build`（`--skip-build` 只能与 `--resume` 一起使用）。
- `--skip-build` 复用前脚本会先校验三件套同源；若因「latest.yml/blockmap 与 exe 来自不同构建」报错，去掉 `--skip-build` 重新完整打包，禁止只重传部分资产。
- release 上已有同名资产：先告知用户，经同意才加 `--overwrite` 覆盖，例如 `pnpm run release:win -- --resume --skip-build --overwrite`。
- Yuna 仓库已有同名 tag/release，或 `--resume` 时 HEAD 没有对应 tag：停止并说明，不要强推或移动 tag。

## 命令速查

```powershell
pnpm run install:all                             # 安装依赖（必须先做）
pnpm run release:win                            # 默认 patch 升级、生成发版文档、打包、发版
pnpm run release:win -- --version 0.1.0         # 指定更高版本
pnpm run release:win -- --bump minor            # 指定升级档位
pnpm run release:win -- --resume                # 续跑已提交的同版本发版
pnpm run release:win -- --skip-rust             # 跳过增值模块，仅发主程序
pnpm run release:win -- --help                  # 全部参数
```
