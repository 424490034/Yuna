# Changelog

本项目所有重要变更将记录在此文件中。

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本管理遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### Added

- 开源就绪：项目首次面向开源社区发布。

### Changed

- 统一 License 为 MIT（根 LICENSE、安装器协议、package.json 声明三者一致）。
- 清理上游 Electron React Boilerplate 模板残留（README badges、CHANGELOG、CODE_OF_CONDUCT 联系方式）。

### Removed

- 移除闭源商业 EULA，统一采用 MIT 开源协议。
- 移除私有 AI 网关硬编码地址，默认指向 DeepSeek 官方端点。
- 移除个人 AI 人格档案目录（assets/kkSkills）的版本跟踪。
- 移除 Spotify 品牌字体，改用系统字体栈。

## 历史

本项目派生自 [Electron React Boilerplate](https://github.com/electron-react-boilerplate/electron-react-boilerplate)，
桌面模拟部分参考了 [win11React](https://github.com/blueedgetechno/win11React)。
