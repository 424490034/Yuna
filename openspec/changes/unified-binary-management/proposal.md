## Why

当前项目内二进制文件管理分散、缺乏统一体系：`rg` 通过 `@vscode/ripgrep` npm 包引入（无独立二进制管理），`uv`/`node`/`ffmpeg` 各自独立脚本下载到 `resources/bin/`，没有统一的服务层管理生命周期。参考 Cherry Studio 的 BinaryManager 架构，引入统一的二进制管理方案，为后续内置 mise 运行时管理、MinGit 等工具奠定基础。

## What Changes

- **新增 `scripts/download-binaries.js`** — 统一管理所有 bundled 二进制下载
  - rg → `resources/binaries/<platform>/rg`（BinaryManager 解包路径）
  - uv → `resources/bin/<platform>/uv.exe`（保持现有路径不变）
  - node → `resources/bin/<platform>/node.exe`（保持现有路径不变）
  - 预留 mise/MinGit 配置（默认关闭下载，打包逻辑就绪）
- **移除现有独立下载脚本** — `download-bundled-uv.mjs`、`download-bundled-node.mjs` 功能合并到 `download-binaries.js` 后删除
- **新增 `binaryEnv.ts`** — 二进制路径解析、PATH 合并环境变量工具
- **新增 `binaryResolver.ts`** — 按 `shims → cherry.bin` 顺序解析二进制路径
- **新增 `BinaryManager` 服务** — 启动时 `extractBundledBinaries()` 自动解包到运行时目录，版本标记校验
- **替换 `@vscode/ripgrep`** — 移除 npm 依赖，改为下载独立 rg 二进制，修改 `searchInFilesRg.ts` 使用新的二进制路径解析
- **新增 `pathRegistry` 路径** — `cherry.bin`（运行时二进制目录）、`app.root.resources.binaries`（构建时打包目录）

## Capabilities

### New Capabilities

- `binary-management`: 统一二进制管理能力，包含下载脚本、运行时解包、路径解析、环境变量注入

### Modified Capabilities

无。此为全新能力，未修改现有 spec 级行为。

## Impact

- **新增脚本**: `scripts/download-binaries.js`（统一管理所有 bundled 二进制下载）
- **移除脚本**: `scripts/download-bundled-uv.mjs`、`scripts/download-bundled-node.mjs`（功能合并后删除）
- **新增模块**: `src/main/utils/binaryEnv.ts`、`src/main/utils/binaryResolver.ts`、`BinaryManager` 服务
- **修改文件**: `src/main/utils/ai/tools/basics/searchInFilesRg.ts`（rg 路径获取方式）
- **移除依赖**: `@vscode/ripgrep` npm 包
- **打包配置**: `scripts/before-pack.cjs` 增加 `verifyBundledBinaries()` 校验
- **路径注册**: `cherry.bin` 运行时目录，`resources/binaries/<platform>/` 构建时 rg 打包目录
- **新增二进制**: `resources/binaries/<platform>/rg`，`resources/binaries/<platform>/.mingit-version` 和 `.mise-version`（仅标记，二进制下载关闭）
