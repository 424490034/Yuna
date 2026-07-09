<div align="center">

# 猿平台 (Yuan Platform)

一个融合 Windows 11 风格桌面体验与 AI Agent 智能体平台的跨平台桌面应用。

</div>

<br>

<div align="center">

[![license][license-image]][license-url]

</div>

## 简介

猿平台基于 **Electron + React + TypeScript** 构建，将现代化桌面环境与强大的 AI Agent 平台深度融合。它集 AI 对话与内容生成、文件管理、DLNA 投屏、下载管理、项目管理等功能于一体，是一个综合生产力工具。

## 功能演示

### 软件主界面

![软件主界面](docs/assets/软件主界面演示图.png)

### AI Agent 智能体

![自研运行时 AI](docs/assets/自研运行时ai演示图.png)

### OpenClaw 网关

![内置 OpenClaw 操作界面](docs/assets/内置openclaw操作界面演示图.png)

### 桌面壁纸系统

![桌面壁纸](docs/assets/桌面壁纸演示图.png)

### 终端集成

![集成终端](docs/assets/集成终端演示图.png)

## 主要功能

### AI Agent 智能体
- **多模型支持**：集成 OpenAI、Anthropic、Google Gemini、Qwen、智谱等 15+ AI 模型提供商
- **AI Agent**：AI 对话、工具调用、知识库
- **企业级 Agent 框架**：多 Agent 协作、子 Agent 系统、长期记忆、技能系统、定时任务
- **AI 内容生成**：图像生成 (Flux/DALL-E/Midjourney)、视频生成 (Sora/Kling)、音乐生成 (Suno)
- **AI 语音**：TTS 文本转语音、STT 语音转文字
- **OpenClaw Gateway**：AI 网关，统一管理 Provider、Channel、Agent
- **渠道集成**：支持 Discord、QQ、企业微信、飞书、钉钉、WhatsApp 等平台接入

### 桌面环境
- Windows 11 风格桌面：任务栏、开始菜单、侧边面板、小组件
- 动态壁纸系统：支持视频壁纸，自动监测崩溃恢复
- 多窗口管理：窗口拖动、缩放、贴靠布局
- 桌面文件管理：桌面图标、文件拖拽、右键菜单

### 工具与应用
- **Edge 浏览器**：内置 WebView 浏览器，支持书签管理、历史记录、AI 侧边栏
- **DLNA 投屏**：媒体流推送、设备发现、手机遥控器
- **文件管理**：资源管理器、文件分享、剪贴板管理
- **终端集成**：基于 xterm.js 的终端模拟器
- **下载管理**：基于 Aria2 的下载引擎，支持 BT/磁力链
- **屏幕截图/录屏**：截图和录屏工具
- **音视频转码**：基于 FFmpeg 的音视频格式转换
- **系统监控**：CPU、GPU、内存、网络实时监控
- **记事本**：支持 Markdown 和纯文本编辑
- **系统性能监控**：实时性能数据采集与展示

## 技术栈

| 领域 | 技术 |
|------|------|
| 桌面框架 | Electron 41 |
| UI 框架 | React 18 + TypeScript |
| 构建工具 | Vite 7 |
| 样式方案 | styled-components + Tailwind CSS |
| UI 组件库 | Ant Design + @ant-design/x |
| 状态管理 | Redux |
| 内嵌服务器 | Express + Socket.IO |
| 数据库 | SQLite (better-sqlite3 + knex) |
| AI SDK | Vercel AI SDK + @mastra/core |
| 原生模块 | Node.js C++ Addon (N-API) |

## 快速开始

### 环境要求

- Node.js >= 24.13.0
- pnpm >= 10.28.2

### 安装与运行

```bash
# 一键初始化
pnpm run setup

# 或手动
pnpm run install:all   # 安装全部依赖
pnpm run start         # 启动开发服务器
pnpm run package       # 生产打包
```

## 项目结构

```
yuan-platform/
├── src/
│   ├── main/          # Electron 主进程
│   ├── renderer/      # 渲染进程 (React UI)
│   ├── native/        # C++ 原生模块
│   ├── shared/        # 共享代码
│   └── skills/        # AI 技能定义
├── docs/              # 项目文档
├── scripts/           # 构建脚本
├── resources/         # 运行时资源
└── assets/            # 应用资源
```

## 项目文档

详细文档位于 `docs/` 目录，包含产品需求、架构设计、接口设计等。

## 许可

MIT © [xuli](https://github.com/424490034)

[license-image]: https://img.shields.io/github/license/424490034/yuan-platform
[license-url]: https://github.com/424490034/yuan-platform/blob/main/LICENSE
