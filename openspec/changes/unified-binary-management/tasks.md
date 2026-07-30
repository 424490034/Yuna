# 任务清单

## Task 1: 新增 `binaryEnv.ts` / `binaryResolver.ts` 工具模块

- [ ] 新增 `src/main/utils/binaryEnv.ts`
  - `getBinarySearchDirs()` — 返回 [shims, cherry.bin] 搜索路径
  - `getBinaryExecutionEnv()` — 返回 MISE_* 环境变量（当前不需要 mise，返回空对象）
  - `mergeBinaryExecutionEnv()` — PATH 合并
  - `getBinaryShimsDir()` — shims 目录路径
  - `dedupePathSegments()` — PATH 去重
- [ ] 新增 `src/main/utils/binaryResolver.ts`
  - `getBinaryName(name)` — 跨平台二进制名（Windows 加 .exe）
  - `getBinaryPath(name)` — 按 shims → cherry.bin 顺序查找
  - `isBinaryExists(name)` — 二进制是否存在
- [ ] 配置 `cherry.bin` 路径（`~/.yuanstudio/bin`）和 `app.root.resources.binaries` 路径映射

## Task 2: 新增 `BinaryManager` 服务

- [ ] 新增 `BinaryManager` 服务（继承 `BaseService`）
  - `extractBundledBinaries()` — 从 `resources/binaries/<platform>/` 解包到 `cherry.bin`
  - 版本标记文件读取/写入（`.rg-version` 等）
  - `findBin()` — 发现二进制路径
  - 单工具失败不阻塞整体启动
- [ ] 注册到 `serviceRegistry`（Background 阶段）
- [ ] 注册 `cherry.bin` 路径到路径映射

## Task 3: 新增 `scripts/download-binaries.js` 统一下载脚本

- [ ] 参考 cherry-studio 的 `download-binaries.js` 实现，合并以下工具的下载逻辑：
  - **rg 二进制**：下载到 `resources/binaries/<platform>/rg`，BinaryManager 管理
  - **uv 二进制**：下载到 `resources/bin/<platform>/uv.exe`（复用原有 download-bundled-uv.mjs 的 URL 和提取逻辑，路径不变）
  - **node 二进制**：下载到 `resources/bin/<platform>/node.exe`（复用原有 download-bundled-node.mjs 的 URL 和提取逻辑，路径不变，含 npm 生态补全）
  - 版本标记：`.rg-version`、`.uv-version`、`.node-version`
  - SHA256 校验
  - 支持 `--platform --arch` 参数，支持 `--all` 下载所有平台
- [ ] 添加 mise/MinGit 配置（`enabled: false`，跳过下载）
  - mise 定义：`TOOLS` 数组添加 `{ name: 'mise', enabled: false, ... }`
  - MinGit 定义：`{ name: 'mingit', enabled: false, isWindowsOnly: true, ... }`
  - 下载函数检查 `enabled` 标志
- [ ] 导出 `verifyBundledBinaries()` 和 `TOOLS`
- [ ] 删除 `download-bundled-uv.mjs`、`download-bundled-node.mjs`
- [ ] 更新 `scripts/before-pack.cjs` 调用 `download-binaries.js` + `verifyBundledBinaries()`
- [ ] 更新 `package.json` 的 `scripts` 添加 `binaries:download` 命令

## Task 4: 替换 `@vscode/ripgrep` 为独立 rg 二进制

- [ ] 修改 `src/main/utils/ai/tools/basics/searchInFilesRg.ts`
  - `getRipgrepPath()` 改为调用 `getBinaryPath('rg')`
  - 移除 `@vscode/ripgrep` 动态 import
- [ ] 从 `package.json` 移除 `@vscode/ripgrep` 依赖
- [ ] 更新 `electron-builder` 配置中的 `files` 过滤规则（移除 `@vscode/ripgrep` 相关）
- [ ] 验证 `searchInFilesRg` 功能正常

## Task 5: 打包配置更新

- [ ] 更新 `electron-builder` 的 `extraResources` 配置
  - 新增 `resources/binaries/<platform>/` → `binaries/` 映射
  - 确保 mise/MinGit 的打包路径已预留
- [ ] 更新 `before-pack.cjs` 增加二进制完整性校验
  - 调用 `verifyBundledBinaries()` 检查 rg 是否存在
  - mise/MinGit 不参与校验
- [ ] 更新 `after-pack.cjs` 确保 `binaries/` 目录正确打包

## Task 6: 测试与验证

- [ ] 编写 `binaryEnv.test.ts` 单元测试
- [ ] 编写 `binaryResolver.test.ts` 单元测试
- [ ] 编写 `download-binaries.test.ts` 测试（SHA256 校验、verifyBundledBinaries）
- [ ] 编写 `BinaryManager.test.ts` 测试（extractBundledBinaries 逻辑）
- [ ] 运行 `pnpm build:check` 确认无构建错误
- [ ] 运行 `pnpm test` 确认测试通过