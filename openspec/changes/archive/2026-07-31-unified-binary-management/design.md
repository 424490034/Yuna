---
archived-with: 2026-07-31-unified-binary-management
status: final
---
## Context

当前项目二进制管理分散：`rg` 通过 `@vscode/ripgrep` npm 包（1.17.0）引入，`uv`/`node`/`ffmpeg` 各自独立脚本下载到 `resources/bin/<platform>/`，没有统一的运行时管理和自动解包机制。参考 Cherry Studio 的 BinaryManager 架构，本设计引入统一二进制管理体系。

### 现状

| 工具 | 当前方式 | 路径 |
|------|---------|------|
| rg | `@vscode/ripgrep` npm 包 | 无独立二进制 |
| uv | `download-bundled-uv.mjs` | `resources/bin/<platform>/uv.exe` |
| node | `download-bundled-node.mjs` | `resources/bin/<platform>/node.exe` |
| mise | ❌ 不存在 | - |
| MinGit | ❌ 不存在 | - |

**目标**: 将 `download-bundled-uv.mjs`、`download-bundled-node.mjs` 的功能合并到 `scripts/download-binaries.js` 同一入口，删除独立脚本，同时保持 uv/node 下载路径不变。

### Cherry Studio 参考架构

```
resources/binaries/<platform>/     ← 构建时下载到此
         ↓ (extractBundledBinaries @ boot)
cherry.bin/                         ← 运行时二进制目录
         ↓
binaryEnv.ts + binaryResolver.ts   ← 路径解析
BinaryManager.ts                    ← 生命周期管理
```

## Goals / Non-Goals

**Goals:**
- 新增 `scripts/download-binaries.js` 统一管理所有 bundled 二进制下载
  - rg → `resources/binaries/<platform>/rg`（BinaryManager 解包路径）
  - uv → `resources/bin/<platform>/uv.exe`（保持现有路径不变）
  - node → `resources/bin/<platform>/node.exe`（保持现有路径不变）
  - 预留 mise/MinGit 配置（默认关闭下载，打包逻辑就绪）
- 删除现有 `download-bundled-uv.mjs`、`download-bundled-node.mjs` 独立脚本
- 新增 `binaryEnv.ts` / `binaryResolver.ts` 工具层，统一路径解析
- 新增 `BinaryManager` 服务，启动时自动解包二进制到运行时目录
- 替换 `@vscode/ripgrep` npm 依赖为独立 rg 二进制
- electron-builder 打包 `before-pack.cjs` 增加 `verifyBundledBinaries()` 校验
- `resources/bin/` 现有路径和行为不变

**Non-Goals:**
- 不涉及 `download-bundled-ffmpeg.mjs` 等其他独立下载脚本的迁移
- 不涉及 `@vscode/ripgrep` 之外的其他 npm 包替换
- 不涉及 `BinaryManager` 的 mise 运行时安装功能（仅解包和路径解析）
- mise/MinGit 下载默认关闭，仅保留打包逻辑

## Decisions

### D1: 下载脚本采用 `download-binaries.js` 统一入口，合并现有独立脚本

**方案**: 新建 `scripts/download-binaries.js`，统一管理所有 bundled 工具下载。现有 `download-bundled-uv.mjs` 和 `download-bundled-node.mjs` 的功能合并到该文件后删除。

**下载路径映射**:
| 工具 | 目标路径 | 说明 |
|------|---------|------|
| rg | `resources/binaries/<platform>/rg` | BinaryManager 管理，运行时解包 |
| uv | `resources/bin/<platform>/uv.exe` | 保持现有路径不变 |
| node | `resources/bin/<platform>/node.exe` | 保持现有路径不变 |
| mise | `resources/binaries/<platform>/mise` | 预留，enabled: false |
| MinGit | `resources/binaries/<platform>/git/` | 预留，enabled: false |

**理由**: 
- 单入口管理所有工具版本/URL/SHA256，易于维护
- uv/node 下载路径不变，不影响现有使用方
- mise/MinGit 配置预置但通过 `enabled: false` 标记跳过下载
- 支持 `verifyBundledBinaries()` 在打包时校验完整性

**mise/MinGit 处理方式**:
- 在 `TOOLS` 数组中添加定义，但使用 `enabled: false` 标记
- 下载函数检查 `enabled` 标志，为 `false` 时跳过下载
- 版本标记文件（`.mise-version`、`.mingit-version`）可手动创建以通过打包校验
- 用户后续只需将 `enabled` 改为 `true` 并填入正确的 SHA256 即可启用

### D2: 运行时目录采用 `cherry.bin` 模式

**方案**: 新增 `cherry.bin` 路径映射（`~/.yuanstudio/bin`），`BinaryManager` 启动时自动从 `resources/binaries/<platform>/` 解包到 `cherry.bin`。

**理由**:
- 与 Cherry Studio 一致，`resources/binaries/` 是构建时打包的静态资源
- `cherry.bin` 是运行时目录，可读写，支持版本标记文件
- `resources/bin/` 现有路径不变，避免影响现有 uv/node 使用

### D3: rg 路径解析走 `binaryResolver` 而非 `@vscode/ripgrep`

**方案**: `searchInFilesRg.ts` 中的 `getRipgrepPath()` 改为调用 `getBinaryPath('rg')`，移除 `@vscode/ripgrep` 动态 import。

**理由**:
- 统一二进制路径解析入口
- 移除 npm 包依赖，减少安装体积
- 与 `binaryEnv.ts` 的 PATH 注入机制一致

### D4: BinaryManager 仅实现 `extractBundledBinaries` 核心功能

**方案**: 不引入 mise 运行时管理，仅实现 `extractBundledBinaries()` 解包 + `findBin()` 发现 + 版本标记校验。

**理由**:
- 当前场景不需要 mise 管理运行时安装
- 最小化变更范围，降低风险
- 后续 mise 启用后可扩展 `BinaryManager`

## Risks / Trade-offs

| 风险 | 缓解措施 |
|------|---------|
| rg 二进制版本与 `@vscode/ripgrep` 不一致 | 选用相同版本（14.1.1）的独立 rg 二进制 |
| 打包后二进制体积增加 | rg 二进制 ~5MB，可接受 |
| `resources/bin/` 与 `resources/binaries/` 路径共存易混淆 | 明确命名：`binaries/` 是 BinaryManager 管理路径，`bin/` 是现有 uv/node 路径 |
| 交叉编译时 `download-binaries.js` 需要跨平台下载 | 参考 cherry-studio 实现，支持 `--platform --arch` 参数 |
| 替换 `@vscode/ripgrep` 后 `searchInFilesRg` 功能回归 | 修改后需要验证 rg 搜索功能正常 |
| 合并 uv/node 下载逻辑后路径行为不一致 | 保持 `resources/bin/<platform>/` 路径不变，download-binaries.js 中复用现有的下载 URL 和提取逻辑 |