# Changelog

本文件记录 `yuna-download` CLI 的变更。格式基于
[Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本管理遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### Added

- `pair pending`、`pair approve`、`pair deny` 管理员配对管理命令。
- `install` 命令，探测 PowerShell/CMD/bash/zsh 并输出安全安装步骤，支持 `--apply`。
- 远程模式 `.torrent` 提交测试与真实 MDXP 接口覆盖。

### Fixed

- HTTP 错误响应支持 Headless 的 `error.code` / `error.message` 包裹结构。

## [1.0.0] - 未发布

### Added

- 首个可发布版本，支持本地 nodeServer 与远程 Headless MDXP 两种连接方式。
- 下载命令：`add`、`list`、`status`、`watch --stats`、`pause`、`resume`、`remove`。
- 设备码配对命令 `pair`，配对成功后写入本地用户配置。
- 远程模式默认 HTTPS，明文 HTTP 需显式使用 `--allow-insecure`。
- 统一的退出码与 NDJSON 统计流输出。

### Notes

- 当前版本尚未发布到任何包仓库，源码可通过 `npm pack` 生成 tarball 后安装。
- `package.json` 的 `version` 与 `src/constants.js` 的 `CLI_VERSION` 必须保持一致。
