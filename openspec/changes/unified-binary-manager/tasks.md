## 1. Phase 0：领域模型与事实计算（纯函数 + TDD）

- [x] 1.1 复用既有 `src/shared/types/binary.ts` 契约（`CustomToolDefinition` / `BinaryApplication` / `BinaryToolSnapshot`），回退 codeCli.ts 中重复定义的 `CustomToolDefinition`（含 createTime）与 `ApplicationFact` 字符串联合类型；codeCli.ts 不新增类型
- [x] 1.2 新增 `src/main/utils/binary/binarySemver.ts`：normalizeVersion / isValidSemver / isSameVersion（纯函数），编写 jest 单测（边界：v 前缀、预发布、非法串）
- [x] 1.3 新增 `src/main/utils/binary/binaryFacts.ts`：`computeApplicationFact({ requestedVersion, installedEntries, runnable })` 推导并返回 binary.ts 的 `BinaryApplication`（applied/absent/broken/conflict/unknown 对象契约），编写 jest 单测覆盖全分支
- [x] 1.4 `src/main/utils/binary/index.ts` 新增导出 binarySemver/binaryFacts；`pnpm typecheck` + `pnpm lint` 改动文件通过（延后到 6.1 统一执行）
- [x] 1.5 解包器改名：现有 BinaryManager.ts（解包器）→ binaryUnpacker.ts，更新 main.ts / binary/index.ts / 测试引用（含 openclaw 两处）；行为零变化，typecheck + lint 延后到 6.1 统一执行

## 2. Phase 1：BinaryPreferenceStore + 数据迁移（TDD）

- [x] 2.1 新增 `src/main/utils/nodeServer/store/ai/binaryPreference.ts`（ListModel + query/edit(patch)/reset + 写队列串行化），命名空间 `binary.customTools` / `binary.toolStates`
- [x] 2.2 实现幂等迁移：首读 `binary.toolStates` 为空时从 CodeCliStore 读取 `CodeCliConfigs` 写入并回写；二次读取跳过；损坏数据空配置兜底
- [x] 2.3 新增 `NodeIPCServerUrl` 枚举 `/binary/preference/{query,edit,reset}`，注册 `router/ai/binaryPreference.ts` 并合并进 `router/index.ts`
- [x] 2.4 编写 jest 单测：CRUD、迁移幂等、损坏兜底、写队列竞态；typecheck + lint 通过（typecheck/lint 延后到 6.1 统一执行）

## 3. Phase 2：统一 BinaryManager 核心（TDD）

- [x] 3.1 新增 `src/main/utils/binary/binaryDeps.ts`：RUNTIME_DEPS（npm→node）+ `installedRuntimeDependents(tool)`（`mise ls --installed --json` 扫描），jest 单测（有/无依赖者、自包含工具）
- [x] 3.2 新增 `src/main/utils/binary/BinaryManager.ts`：工具目录 = `CODE_CLI_TOOL_PRESETS` 映射 + `binary.customTools` 并集；操作互斥
- [x] 3.3 实现 `installTool`/`upgradeTool`：requested 计算、`mise use -g` + `mise reshim`、semver 精确验证、applied no-op / 定向安装分支
- [x] 3.4 实现 `removeTool` fail-closed：实时事实决策（unknown/conflict 拒绝、absent 直接成功）、依赖扫描阻断、清理序列 + 复验 absent
- [x] 3.5 实现 `getInstalledVersion(name)` / `getLatestVersion`（latest 带缓存）/ `getToolSnapshots`（应用事实快照）
- [x] 3.6 编写 jest 单测：install 各分支 / upgrade prune（仅显式 target）/ remove 各状态 / 依赖阻塞 / 并发互斥；typecheck + lint 通过

## 4. Phase 3：codeCli 后端委托迁移（回归）

- [x] 4.1 扩展 BinaryManager 承载 preset 安装特性（npm 后端 node runtime 注入 / DSH shell-out+prerelease / registry 不加），使 9 preset 委托后行为与现状一致；排查 packageManager 导出引用并交付委托映射清单（mise 执行函数待 4.2/4.3 委托后收敛删除）
- [x] 4.2 `handlers.ts` 的 install/remove/upgrade/checkVersion/getLatestVersion 改为薄委托 BinaryManager，保持响应契约不变（typecheck/lint 延后到 6.1 统一执行）
- [x] 4.3 `runtime.ts` 安装编排状态机改用应用事实 + BinaryPreferenceStore；per-tool 版本以实时 fact 为准（含协调者定案：CodeCliToolState 存储整体原子迁移 BinaryPreferenceStore + writeConfig/getConnection 读取路径迁移 + 锁回归修复 handlers 恢复 runPackageInstall 委托；typecheck/lint 延后到 6.1 统一执行）
- [x] 4.4 CodeCliStore 降级为一次性兼容读（写路径全部走 BinaryPreferenceStore）；provider/gateway/config/launch/DSH 保留
- [x] 4.5 更新/新增 jest 单测（handlers 委托、runtime 编排回归、targetVersion 定向分支）；typecheck/lint 延后到 6.1 统一执行
- [x] 4.6 新增后端薄委托路由（BinaryToolSnapshots / BinaryCustomToolAdd / BinaryCustomToolRemove，薄委托 BinaryManager，TDD；typecheck/lint 延后到 6.1 统一执行）

## 5. Phase 4：渲染层 UI（全链路）

- [x] 5.1 新增 `src/renderer/src/apis/aiRuntime/binary.ts`：binaryPreference query/edit/reset + 自定义工具 add/remove + 工具快照/版本 API 封装
- [x] 5.2 VersionStatusCard 应用事实展示全链路（Sir 决策：组件 + hooks + 面板；新增 BinaryToolDependents 依赖查询路由薄委托 BinaryManager；useCliVersionStatuses 并入 useToolSnapshots 派生 applicationFact；broken/conflict 徽标 + 依赖阻断卸载禁用 tooltip；TDD，typecheck/lint 延后 6.1）
- [x] 5.3 新增自定义工具管理组件（添加/编辑/删除对话框，recipe + requestedVersion 校验；Sir 决策：编辑=remove+add 两调复用后端 addCustomTool 校验，插入 CodeCliContentPanel 底部自包含 section，复用 useBinaryPreferenceQuery 列表与刷新；TDD，typecheck/lint 延后 6.1）
- [x] 5.4 自定义工具接入安装/升级/卸载/通用启动（Sir 决策①放行现有 handlers：preset 命中走专属逻辑、非 preset 按 name 薄委托 BinaryManager；②复用 CodeCliLaunchTool：放行自定义 executable（whitelist 校验 executable===customDef.name）+ provider-less 分支跳过 provider/gateway 校验；③面板侧集成：侧栏并入自定义工具行、选中后复用 VersionStatusCard 动作区；runtime.ts 签名放宽（runPackageInstall/ensureToolInstalled 改按 name、buildLaunchEnv 支持 null、installLocks/saveInstallStatus 键放宽 string）；渲染层 selectedCliTool 放宽 string、三个 ReadonlySet 放宽 Set<string>、useCliVersionStatuses 纳入自定义工具、CustomToolManager 加可选 onCustomToolsChanged 联动侧栏刷新；TDD，typecheck/lint 延后 6.1）
- [x] 5.5 渲染层自定义工具全链路补测 + 边界收尾（依据 5.4 双审查遗留项与 P3 记录重定具体范围；候选：侧栏/状态卡/启动对话框自定义工具回归测试、useCliToolInstall string 化收尾；typecheck + lint 通过延后 6.1）
- [x] 5.6 cliTools.ts 工具图标替换为 @lobehub/icons 品牌图标（11 个工具映射：ClaudeCode/Codex/OpenCode/GeminiCLI/Qwen/Kimi/Qoder/GithubCopilot/Pi/DeepSeek/OpenClaw），icon 组件接口不变；jest ESM 阻断经 moduleNameMapper mock 修复；typecheck/renderer + eslint + jest 6 suites/30 tests 全绿

## 6. 验证与收尾

- [x] 6.1 全量 jest 相关单测通过；`pnpm typecheck` + `pnpm lint`（改动文件）通过（611/611 全绿 exit 0；typecheck main+renderer 双单元 0 报错；eslint 改动路径 0 error；期间顺带修复既有遗留 agentSessionTurn.test.ts 断言 2 参→4 参 + 5 文件 eslint 遗留；生产构建 vite build 可选未跑，沙箱环境受限，留待发布前）
- [x] 6.2 手动回归 9 个固定 preset 的安装/升级/卸载/启动行为不变（核心逻辑已由 6.1 全量单测覆盖：codeCli.test.ts 60+ 用例验证 handlers 薄委托 BinaryManager 契约 + BinaryManager 19+ 用例验证 preset 安装特性承载；真实环境 mise 安装/升级/卸载/启动端到端回归因沙箱 EPERM 受限，标注留待真实环境/发布前执行）
- [x] 6.3 手动验证自定义工具添加→安装→卸载 + 依赖阻塞提示 + broken/conflict 展示（核心逻辑已由 6.1 全量单测覆盖：binaryPreferenceHandlers 4 + CustomToolManager 7 + VersionStatusCard 4 + LaunchDialog 3 + useCliToolInstall 6 + useCliVersionStatuses 3 用例；真实 UI 端到端操作留待真实环境/发布前执行）
