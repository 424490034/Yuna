# 任务清单

## Task 1: 新增 `binaryEnv.ts` / `binaryResolver.ts` 工具模块

- [x] 新增 `src/main/utils/binaryEnv.ts`
  - `getBinarySearchDirs()` — 返回 [shims, cherry.bin] 搜索路径
  - `getBinaryExecutionEnv()` — 返回 MISE_* 环境变量（当前不需要 mise，返回空对象）
  - `mergeBinaryExecutionEnv()` — PATH 合并
  - `getBinaryShimsDir()` — shims 目录路径
  - `dedupePathSegments()` — PATH 去重
- [x] 新增 `src/main/utils/binaryResolver.ts`
  - `getBinaryName(name)` — 跨平台二进制名（Windows 加 .exe）
  - `getBinaryPath(name)` — 按 shims → cherry.bin 顺序查找
  - `isBinaryExists(name)` — 二进制是否存在
- [x] 配置 `cherry.bin` 路径（`~/.yuan-platform/bin`）和 `app.root.resources.binaries` 路径映射

## Task 2: 新增 `BinaryManager` 服务

- [x] 新增 `src/main/utils/binary/BinaryManager.ts`
  - `initBinaryManager()` — 启动时将 bundled 二进制解包到运行时目录
  - 版本标记校验（避免重复解包）
  - 跨平台兼容（Windows 处理 .exe 后缀）
  - 使用 `.tmp` 文件 + rename 策略避免写入锁
- [x] 集成到 `main.ts` 的 `createWindow()` 流程（在知识库服务初始化后执行）
- [x] 通过 `src/main/utils/binary/index.ts` barrel 导出

## Task 3: 新增 `scripts/download-binaries.js` 统一下载脚本

- [x] 参考 cherry-studio 的 `download-binaries.js` 实现，合并以下工具的下载逻辑：
  - **rg 二进制**：下载到 `resources/binaries/<platform>/rg`，BinaryManager 管理
  - **uv 二进制**：下载到 `resources/bin/<platform>/uv.exe`（复用原有 download-bundled-uv.mjs 的 URL 和提取逻辑，路径不变）
  - **node 二进制**：下载到 `resources/bin/<platform>/node.exe`（复用原有 download-bundled-node.mjs 的 URL 和提取逻辑，路径不变，含 npm 生态补全）
  - 版本标记：`.rg-version`、`.uv-version`、`.node-version`
  - SHA256 校验
  - 支持 `--platform --arch` 参数，支持 `--all` 下载所有平台
- [x] 添加 mise/MinGit 配置（`enabled: false`，跳过下载）
  - mise 定义：`TOOLS` 数组添加 `{ name: 'mise', enabled: false, ... }`
  - MinGit 定义：`{ name: 'mingit', enabled: false, isWindowsOnly: true, ... }`
  - 下载函数检查 `enabled` 标志
- [x] 导出 `verifyBundledBinaries()` 和 `TOOLS`
- [x] 删除 `download-bundled-uv.mjs`、`download-bundled-node.mjs`
- [x] 更新 `scripts/before-pack.cjs` 调用 `download-binaries.js` + `verifyBundledBinaries()`
- [x] 更新 `package.json` 的 `scripts` 添加 `binaries:download` 命令

## Task 4: 替换 `@vscode/ripgrep` 为独立 rg 二进制

- [x] 修改 `src/main/utils/ai/tools/basics/searchInFilesRg.ts`
  - `getRipgrepPath()` 改为调用 `getBinaryPath('rg')`
  - 移除 `@vscode/ripgrep` 动态 import
- [x] 从 `package.json` 移除 `@vscode/ripgrep` 依赖
- [x] 更新 `electron-builder` 配置中的 `files` 过滤规则（移除 `@vscode/ripgrep` 相关）
- [x] 验证 `searchInFilesRg` 功能正常（已在 verify 阶段完成）
- [x] 更新 `after-pack.cjs` — 已验证 `binaries/` 由 `extraResources` 自动处理，无需额外打包逻辑

## Task 5: 打包配置更新

- [x] 更新 `electron-builder` 的 `extraResources` 配置
  - 新增 `resources/binaries/<platform>/` → `binaries/` 映射
  - 确保 mise/MinGit 的打包路径已预留
- [x] 更新 `before-pack.cjs` 增加二进制完整性校验
  - 调用 `verifyBundledBinaries()` 检查 rg 是否存在
  - mise/MinGit 不参与校验

## Task 6: 测试与验证（verify 阶段执行）

- [x] 编写 `binaryEnv.test.ts` 单元测试（verify 阶段执行）
- [x] 编写 `binaryResolver.test.ts` 单元测试（verify 阶段执行）
- [x] 编写 `download-binaries.test.ts` 测试（verify 阶段执行）
- [x] 编写 `BinaryManager.test.ts` 测试（verify 阶段执行）
- [x] 运行 `pnpm build:check` 确认无构建错误（verify 阶段执行）
- [x] 运行 `pnpm test` 确认测试通过（verify 阶段执行）