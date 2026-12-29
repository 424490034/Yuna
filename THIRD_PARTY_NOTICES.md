# 第三方资源声明 (Third-Party Notices)

本项目（Yuna）使用或分发了以下第三方资源。所有商标归其各自所有者所有，本项目仅出于功能性或描述性目的使用。

---

## 1. 基于的上游项目

### Electron React Boilerplate
- 来源: https://github.com/electron-react-boilerplate/electron-react-boilerplate
- 协议: MIT

### win11React (桌面模拟)
- 来源: https://github.com/blueedgetechno/win11React
- 协议: MIT (参考上游声明)
- 说明: 本项目的桌面模拟（src/renderer/src/components/containers/applications）派生自该项目，部分 UI 资源与数据结构沿用了上游实现。

---

## 2. 第三方可执行文件

### ltc.exe (LrcToCaptions)
- 来源: https://github.com/Hami-Lemon/LrcToSrt
- 用途: 将 LRC 歌词文件转换为 ASS / SRT 字幕文件（Go 编写）
- 协议: **原仓库未声明明确的开源 License**（截至打包时，仓库根目录无 LICENSE 文件）
- ⚠️ 风险提示: 该二进制由原作者源码编译，原仓库未附带 License。严格意义上，无 License 的代码默认保留全部版权。使用与再分发前，建议联系原作者 (Hami-Lemon) 确认许可，或改为从其 GitHub Releases 按需下载。
- 本地文档: `src/main/utils/ltc/readme.md`（原项目 README 副本）

### ffmpeg / ffprobe
- 来源: 应用内「设置 → 本地模型」按固定版本下载（Windows/Linux 为 BtbN 快照构建，macOS 为 Martin Riedl 构建）；也可用环境变量 `YUNA_FFMPEG_PATH`/`FFMPEG_PATH` 指定自备二进制，或复用系统 PATH 中已安装的 ffmpeg/ffprobe
- 用途: 音视频转码/探针（视频转码、壁纸截图、语音处理、媒体下载合并、内置「视频理解」MCP server 等）
- 协议: GPL（ffmpeg 本体）——以独立进程调用，不经本应用分发其代码

---

## 2.1 第三方源码 vendor（内置 MCP server）

### dsh-video-vision（视频理解）
- 来源: https://github.com/Destinhue/dsh-video-vision（v1.4.5 快照）
- 位置: `src/main/utils/aiRuntime/mcp/builtins/videoVision/vendor/`
- 用途: 视频理解工具核心——接触表网格、文字地图、讲座 OCR、B站链接直读
- 协议: MIT
- 修改: CJS 宿主兼容补丁（文件内标注 `YUNA-PATCH(cjs-compat)`：import.meta → __dirname、顶层 await → async IIFE）；OCR 批处理脚本内嵌并由 `DSH_OCR_SCRIPT` 注入（`YUNA-PATCH(ocr-script)`），不改变 vendor 逻辑语义

### dsh-feed-scroll（内容聚合）
- 来源: https://github.com/ChencLi819/dsh-feed-scroll（main 分支快照）
- 位置: `src/main/utils/aiRuntime/mcp/builtins/feedScroll/vendor/`
- 用途: 内容聚合工具核心——11 源拉取、正文/热评/字幕读取、图片转码落盘、浏览账本
- 协议: MIT
- 修改: vendor `lib/` 与上游保持一致；宿主耦合的 feed_share（原 QQ 发送白名单）与 feed_watch（原 QQ 会话保活/计划任务）由本仓库包装层按 yuna 渠道能力重新实现，工具面为完整 6 工具

---

## 3. 商标资源声明

以下资源仅用于桌面 UI 模拟与功能展示，相关名称与图标为各自公司的商标，本项目与这些公司无任何关联、赞助或背书关系：

| 资源 | 位置 | 商标所有者 | 用途 |
|------|------|-----------|------|
| netflix.png | public/img/store/apps/ | Netflix, Inc. | Store 推荐位占位图标 |
| office.png | public/img/store/apps/ | Microsoft Corporation | Store 推荐位占位图标 |
| Spotify 应用模拟 | src/renderer/.../applications/ | Spotify AB | 桌面应用模拟（已移除品牌字体，改用系统字体） |

> 如权利方认为上述资源的使用不当，请联系项目维护者移除。

---

## 4. 第三方内嵌脚本

---

### shell integration 脚本（7 个文件）

| 项 | 说明 |
| --- | --- |
| 位置 | resources/shell-integration/（shellIntegration.ps1、shellIntegration-bash.sh、shellIntegration.fish、shellIntegration-rc.zsh、shellIntegration-profile.zsh、shellIntegration-env.zsh、shellIntegration-login.zsh） |
| 来源 | VS Code 上游开源脚本（快照版本 1.136.0，src/vs/workbench/contrib/terminal/common/scripts/） |
| 版权 | Copyright (c) Microsoft Corporation. All rights reserved. |
| 许可 | MIT License |
| 修改 | 字节级原样搬运，未做内容修改（文件头保留原始许可声明） |
| 许可清单 | cgmanifest.json（登记 posh-git；Copyright (c) 2010-2018 Keith Dahlby, Keith Hill, and contributors；MIT License） |
| 裁剪 | 未随包分发 psreadline/ 二进制目录（本项目不启用终端无障碍模式，脚本内对应分支条件不成立） |

## 5. 扩展宿主（Node 进程）内嵌的 VS Code 源码

IDE 的扩展宿主运行位置支持搬运到独立 Node 进程；该宿主的运行时代码由 VS Code 上游开源源码在**构建期**编译产出。

| 项 | 说明 |
| --- | --- |
| 来源 | VS Code 上游源码，commit `7debcd0e2acdea1c52de81bf9ee1620444407dda`（版本 1.138.0），入口 `src/vs/workbench/api/node/extensionHostProcess.ts` |
| 获取方式 | 构建脚本按需从上游源码归档下载（`scripts/ext-host-node/build.mjs`），源码归档与产物均**不入库** |
| 构建产物 | `dist-electron/ext-host-node/extHostNodeMain.mjs`（esbuild 单文件 bundle，构建产物，不入库） |
| 版权 | Copyright (c) Microsoft Corporation. All rights reserved. |
| 许可 | MIT License |
| 修改 | 未修改上游源码；构建期仅做打包（部分可选原生依赖保持 external，缺失时由上游自身的 try/catch 兜底） |

随该 bundle 一起在构建期安装到隔离目录 `vendor/ext-host-node/`（该目录不入库）的依赖：

| 包 | 版本 | 许可 |
| --- | --- | --- |
| vscode-regexpp | 3.1.0 | MIT |
| @vscode/proxy-agent | 0.45.0 | MIT |

---

## 6. 内置扩展（typescript-language-features）

IDE 的 TypeScript 语言特性由内置扩展提供（与 VS Code 桌面版同语义：`main` 入口为 Node 版，
运行于 Node 扩展宿主，tsserver 以 Node 方式加载 TS 插件）。该扩展同样由 VS Code 上游开源源码
在**构建期**编译产出。

| 项 | 说明 |
| --- | --- |
| 来源 | VS Code 上游源码，commit `7debcd0e2acdea1c52de81bf9ee1620444407dda`（版本 1.138.0），扩展目录 `extensions/typescript-language-features/` |
| 获取方式 | 构建脚本按需从上游源码归档下载（`scripts/ext-host-node/build-tslf.mjs`），源码归档与产物均**不入库** |
| 构建产物 | `dist-electron/ext-host-node/builtin-extensions/typescript-language-features/`（esbuild 单文件 bundle，构建产物，不入库） |
| 版权 | Copyright (c) Microsoft Corporation. All rights reserved. |
| 许可 | MIT License |
| 修改 | 未修改上游源码；构建期仅做打包（`vscode` 模块保持 external，由扩展宿主注入） |

随该扩展一起在构建期安装到隔离目录 `vendor/ext-host-node/tslf-build/`（该目录不入库）的依赖，
以及内置扩展目录下并列产出的 tsserver 宿主：

| 包 | 版本 | 许可 |
| --- | --- | --- |
| @vscode/extension-telemetry | 0.9.8 | MIT |
| @vscode/sync-api-client | 0.7.2 | MIT |
| @vscode/sync-api-common | 0.7.2 | MIT |
| @vscode/sync-api-service | 0.7.3 | MIT |
| @vscode/ts-package-manager | 0.0.2 | MIT |
| @microsoft/applicationinsights-common | 3.x | MIT |
| jsonc-parser | 3.x | MIT |
| semver | 7.5.2 | ISC |
| vscode-tas-client | 0.1.84 | MIT |
| vscode-uri | 3.x | MIT |
| typescript | 5.9.3 | Apache-2.0 |

---

## 7. 其他开源依赖

本项目通过 npm/pnpm 引入的所有依赖包的版权与许可信息，以各包自身声明的 LICENSE 为准。

---

## 8. CUA 批量执行程序

`src/main/utils/aiRuntime/ide/plugins/cordis/cuaFlow/` 中的内嵌批量 UI 自动化程序
基于 `dsh-cua-suite` 的 `cua_flow` 执行程序改写，已移除本地 OCR 与磁盘状态读写。

- 来源：https://github.com/Elgwia-dsh/dsh-cua-suite
- 版权：Copyright (c) 2026 Elgwia-dsh
- 许可：MIT License
- 修改：改写成内嵌字符串执行形式，移除 OCR 与跨会话状态持久化，增加本项目的参数收窄与工具接入

```text
MIT License

Copyright (c) 2026 Elgwia-dsh

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
