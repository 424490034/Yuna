<div align="center">

<br>

## 功能演示

### 软件主界面

Windows 11 风格的桌面 Shell：任务栏、开始菜单、侧边面板、小组件与多窗口管理器构成完整的桌面环境。窗口采用无框窗体 + 自绘装饰实现拖动、缩放与贴靠布局，桌面图标与文件系统双向联动（拖拽、右键菜单、重命名）。

![软件主界面](docs/assets/软件主界面演示图.png)

### AI Agent 智能体

自研 Agent 运行时：以 Vercel AI SDK 为模型调用层、Mastra 为 Agent 编排层，实现多步推理、工具调用（Tool Use）、子 Agent 派生与长期记忆。会话流式渲染，工具执行过程可视化，支持 Anthropic Cache 策略优化多轮对话成本，内置 API Key 轮换与退避重试保障长会话稳定性。

![自研运行时 AI](docs/assets/自研运行时ai演示图.png)

### OpenClaw 网关

内嵌的 AI 网关服务，统一收口 Provider / Channel / Agent 三层资源的管理与调度。网关以状态机管理生命周期（stopped → running），通过 Socket.IO 向所有窗口广播状态与运行指标（uptime、连接状态）；对外提供 Discord、QQ、企业微信、飞书、钉钉、WhatsApp 等渠道接入，将 IM 消息路由至对应的 Agent。

![内置 OpenClaw 操作界面](docs/assets/内置openclaw操作界面演示图.png)

### yuna 自研 ai agent IDE

独立多入口渲染应用，将编辑器、Agent 面板与终端融合为 AI 原生开发环境（详见[架构与设计思路](#架构与设计思路)）：

| 欢迎界面                                         | 代码编辑器                                    |
| ------------------------------------------------ | --------------------------------------------- |
| ![IDE 欢迎界面](docs/assets/ide-欢迎界面.png)    | ![IDE 编辑器](docs/assets/ide-editor界面.png) |
| **AI Agent 面板**                          | **全能终端**                            |
| ![IDE Agent 面板](docs/assets/ide-agent界面.png) | ![IDE 全能终端](docs/assets/ide-全能终端.png) |

### 桌面壁纸系统

基于 C++ 原生模块实现的 WorkerW 层壁纸注入：视频壁纸挂载于桌面图标层之下，不干扰正常桌面交互。原生层持续监控壁纸窗口的健康状态（层存活检测、Z-Order 校验、显示器覆盖检查），异常时自动重建恢复；并支持游戏模式联动（检测到全屏游戏时自动暂停视频壁纸，退出后恢复）。

![桌面壁纸](docs/assets/桌面壁纸演示图.png)

### 终端集成

桌面级终端：xterm.js 渲染 + node-pty 真实 PTY 后端，支持多会话并行、会话持久化（UI 关闭后会话存活、重新附着后历史回放）与输出攒批广播优化（详见[终端会话管理](#终端会话管理持久化--高频输出优化)）。同一套会话管理同时支撑 IDE 内嵌终端与远程终端（Socket.IO 多客户端附着）。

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

### 集成 IDE

- **代码编辑器**：基于 Monaco Editor 的编辑器，支持语法高亮、智能补全
- **AI Agent 面板**：IDE 内直接调用 AI Agent，支持多 Agent 团队协作、斜杠命令、MCP 工具
- **文件变更视图**：Agent 修改文件的 Diff 预览与 Git 变更联动
- **全能终端**：IDE 内集成终端，开发命令一站式执行
- **明暗主题**：深色/浅色主题自适应切换

### 桌面环境

- Windows 11 风格桌面：任务栏、开始菜单、侧边面板、小组件
- 动态壁纸系统：支持视频壁纸，自动监测崩溃恢复
- 多窗口管理：窗口拖动、缩放、贴靠布局
- 桌面文件管理：桌面图标、文件拖拽、右键菜单

### 工具与应用

- **Edge 浏览器**：内置 WebView 浏览器，支持书签管理、历史记录、AI 侧边栏
- **终端集成**：基于 xterm.js + node-pty 的终端模拟器
- **文件管理**：资源管理器、文件分享、剪贴板管理
- **DLNA 投屏**：媒体流推送、设备发现、手机遥控器
- **下载管理**：基于 Aria2 的下载引擎，支持 BT/磁力链
- **屏幕截图/录屏**：截图和录屏工具
- **音视频转码**：基于 FFmpeg 的音视频格式转换
- **系统监控**：CPU、GPU、内存、网络实时监控

## 架构与设计思路

### 整体架构

```
yuan-platform/
├── src/
│   ├── main/          # Electron 主进程（nodeServer / 终端会话 / 原生能力桥接）
│   ├── renderer/      # 渲染进程（桌面 Shell + 集成 IDE 双入口）
│   ├── native/        # C++ 原生模块（N-API）
│   ├── shared/        # 主进程 / 渲染进程共享代码
│   └── skills/        # AI 技能定义
├── docs/              # 项目文档
├── scripts/           # 构建脚本
├── resources/         # 运行时资源
└── assets/            # 应用资源
```

### 为什么是 nodeServer 而不是纯 IPC？

渲染进程与主进程的通信没有全部走 Electron IPC，而是在主进程内嵌了一套 **Express + Socket.IO 服务**（`src/main/utils/nodeServer`），文件读写、配置查询、系统调用统一走 HTTP 路由：

- **接口化治理**：路由按业务域注册（`registerRouter`），比 IPC channel 更容易做中间件、鉴权与复用
- **安全边界**：内置内网访问检查中间件（仅放行 loopback / 私有网段 / 链路本地地址，外网请求一律 403），并支持 TOTP 网关做二次校验
- **跨窗口复用**：多窗口场景下共享同一服务实例，Socket.IO 负责服务端主动推送（任务进度、二进制变更广播等）

IPC 仅保留给低延迟、高频事件场景（如终端输出流），两种通道按特性分工。

### C++ 原生模块：补齐 Electron 的系统能力盲区

`src/native` 下 17 个 N-API 模块（node-gyp 编译），调用 Windows 系统级 API 实现 JavaScript 层无法触达的能力：

| 模块                                | 系统能力                                 |
| ----------------------------------- | ---------------------------------------- |
| taskbar / desktop / attach          | 任务栏按钮、桌面窗口关联、窗口附加       |
| system_monitor / system_performance | PDH 性能计数器采集 CPU / 内存 / 磁盘指标 |
| now_playing / speech                | 全局媒体会话、SAPI 语音合成              |
| wlan / network / bluetooth          | WLAN 枚举、网络栈、蓝牙                  |
| capture / microphone / power        | 屏幕采集、麦克风、电源状态               |

链接的系统库（`D3D11`、`wlanapi`、`Pdh`、`Sapi` 等）直接对应能力域，所有模块编译为单一 addon 供主进程统一加载。

### 终端会话管理：持久化 + 高频输出优化

基于 `node-pty` 的真实 PTY 会话（`src/main/utils/terminalSession`），而非模拟终端：

- **会话生命周期管理**：每会话独立 pid / cwd / 状态机，UI 退出后会话可存活，支持重新附着
- **输出缓冲**：会话输出环形缓存（200,000 字符上限），新窗口附着时全量回放，避免历史丢失
- **攒批广播**：高频小 chunk 合并（64KB 上限 + `setImmediate` 调度 flush），减少 IPC 碎片写入，多个窗口同时附着同一会话时只广播一次
- **进程兜底**：会话销毁通过 `tree-kill` 级联终止进程树，防止孤儿进程

### IDE 与 AI Agent 的融合

IDE（`src/renderer/packages/ide`）是独立的多入口渲染层应用，AI 能力直接内建于编辑器工作流：

- **Agent 面板**：会话流式渲染、子 Agent 投影（`subAgentChatProjection`）、上下文用量计量
- **文件变更联动**：Agent 修改的文件通过 Git 状态计算变更集（`agentFileChangesFromGit`），以 Monaco Inline Diff 呈现
- **多 Agent 团队协作**：预置团队目录 + 头像 + 工作流时间线，支持任务在多个角色 Agent 间流转
- **工具生态**：斜杠命令、技能调用、MCP 工具接入，模型目录覆盖主流 Provider

## 技术栈

| 领域       | 技术                             |
| ---------- | -------------------------------- |
| 桌面框架   | Electron 42                      |
| UI 框架    | React 19 + TypeScript            |
| 构建工具   | Vite 7                           |
| 样式方案   | styled-components + Tailwind CSS |
| UI 组件库  | Ant Design + @ant-design/x       |
| 状态管理   | Redux                            |
| 内嵌服务器 | Express + Socket.IO              |
| 数据库     | SQLite (better-sqlite3 + knex)   |
| AI SDK     | Vercel AI SDK + @mastra/core     |
| 原生模块   | Node.js C++ Addon (N-API)        |

## 快速开始

### 环境要求

- Node.js ^24.22.3 || >=26.13.1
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

## 项目文档

详细文档位于 `docs/` 目录，包含产品需求、架构设计、接口设计等。

下载中心（桌面端、Headless Docker、NAS、CLI、插件与扩展）文档入口：

- 安装、部署与运维手册：[`docs/download-center-operations.md`](docs/download-center-operations.md)
- 常见问题与故障排查：[`docs/download-center-faq.md`](docs/download-center-faq.md)
- Headless API、环境变量与安全模型：[`docs/headless-server.md`](docs/headless-server.md)
- 发布物料、SBOM（npm 与系统包）、校验和、签名与公证边界：[`docs/download-center-release.md`](docs/download-center-release.md)
- 安全边界与接受风险：[`docs/download-center-security.md`](docs/download-center-security.md)
- 依赖与许可证巡检：[`docs/dependency-license-audit.md`](docs/dependency-license-audit.md)
- 隐私说明与数据路径：[`docs/download-center-privacy.md`](docs/download-center-privacy.md)
- API 版本与兼容策略：[`docs/api-versioning.md`](docs/api-versioning.md)

## 许可

MIT © [xuli](https://github.com/424490034)

[license-image]: https://img.shields.io/github/license/424490034/yuan-platform
[license-url]: https://github.com/424490034/yuan-platform/blob/main/LICENSE
