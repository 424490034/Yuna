## ADDED Requirements

### Requirement: BinaryManager 启动时自动解包 bundled 二进制
系统 SHALL 在启动时自动将 `resources/binaries/<platform>/` 下的 bundled 二进制解包到 `cherry.bin` 运行时目录。

#### Scenario: 启动时解包 rg 二进制
- **WHEN** 应用启动，`BinaryManager.onInit()` 执行
- **THEN** `resources/binaries/<platform>/rg` 被复制到 `cherry.bin/rg`（Windows 为 `rg.exe`）
- **THEN** `cherry.bin/.rg-version` 版本标记文件被写入

#### Scenario: 版本一致时跳过解包
- **WHEN** `cherry.bin/.rg-version` 已存在且内容与 bundled 版本一致
- **THEN** `extractBundledBinaries` 跳过该工具的解包

#### Scenario: 二进制缺失时跳过并记录错误
- **WHEN** `resources/binaries/<platform>/rg` 不存在
- **THEN** `BinaryManager` 跳过该工具，记录 error 日志，不阻塞启动

### Requirement: download-binaries.js 统一下载入口
系统 SHALL 提供 `scripts/download-binaries.js` 作为 bundled 二进制的统一构建时下载入口。

#### Scenario: 下载 rg 二进制
- **WHEN** 运行 `node scripts/download-binaries.js <platform> <arch>`
- **THEN** 下载 rg 二进制到 `resources/binaries/<platform>/rg`
- **THEN** 写入 `resources/binaries/<platform>/.rg-version` 版本标记

#### Scenario: mise/MinGit 配置存在但默认跳过下载
- **WHEN** `TOOLS` 数组中 mise/MinGit 定义为 `enabled: false`
- **THEN** `downloadTool` 函数跳过下载，不报错
- **THEN** 不创建对应的二进制文件

#### Scenario: 打包时校验 bundled 二进制完整性
- **WHEN** `before-pack.cjs` 执行 `verifyBundledBinaries(platform, arch)`
- **THEN** 检查所有必需工具（rg）的二进制文件存在
- **THEN** mise/MinGit（enabled: false）不参与校验，不报错

### Requirement: rg 通过 binaryResolver 路径解析
系统 SHALL 使用 `binaryResolver.getBinaryPath('rg')` 解析 rg 二进制路径，不再依赖 `@vscode/ripgrep` npm 包。

#### Scenario: searchInFilesRg 使用独立 rg 二进制
- **WHEN** `searchInFilesRg.execute()` 被调用
- **THEN** `getRipgrepPath()` 返回 `getBinaryPath('rg')` 的结果
- **THEN** `spawn` 使用该路径启动 rg 进程

#### Scenario: 移除 @vscode/ripgrep 依赖
- **WHEN** 构建时
- **THEN** `package.json` 中不再包含 `@vscode/ripgrep` 依赖
- **THEN** `searchInFilesRg.ts` 不再 import `@vscode/ripgrep`

### Requirement: binaryEnv 提供路径解析和环境变量工具
系统 SHALL 提供 `binaryEnv.ts` 和 `binaryResolver.ts` 工具模块。

#### Scenario: binaryResolver 按 shims → cherry.bin 顺序查找
- **WHEN** `getBinaryPath('rg')` 被调用
- **THEN** 先查找 `shims` 目录，再查找 `cherry.bin` 目录
- **THEN** 返回第一个存在的二进制路径

#### Scenario: 跨平台二进制名正确处理
- **WHEN** `getBinaryName('rg')` 在 Windows 上被调用
- **THEN** 返回 `rg.exe`
- **WHEN** 在非 Windows 上被调用
- **THEN** 返回 `rg`