# Changelog

本文件记录 `yuna-download` CLI 的变更。格式基于
[Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本管理遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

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
