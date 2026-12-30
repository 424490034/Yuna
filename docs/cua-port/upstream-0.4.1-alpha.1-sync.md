# DSH 0.4.1-alpha.1 与 CUA 同步记录

- 日期：2026-12-30
- 上游：`deepseek-ai/deepseek-harness` `master @ c66d0951286d`，包版本 `0.4.1-alpha.1`
- 上一同步点：`e018ed8b99ec`（`0.4.0-alpha.1`）
- 状态：依赖、本地补丁、CUA 宿主接线与 Windows 原生 helper 已同步；下一步继续真实 CUA 任务验收

## 一、依赖

- 上游从 `e018ed8b99ec` 快进到 `c66d0951286d`，共 5,682 个文件变化；`@deepseek-ai/dsh@0.4.1-alpha.1` 为 npm `alpha` 线，npm `latest` 仍指向较早的 `0.4.0-rc.2`。
- 根依赖 348 个条目升级：341 个 DSH 包从 `0.4.0-alpha.1` 到 `0.4.1-alpha.1`，7 个 Cordis/工具链/Schemastery 包同步到同线版本；`@deepseek-ai/node-addon-system` 维持最新版 `0.1.2`。
- 新增 8 个根依赖：`dsh-client-commands`、`dsh-client-input-trigger`、`dsh-deepseek-account-notifications`、`dsh-session-search`、`dsh-session-search-sqlite`、`dsh-shell-local`、`dsh-tool-cua`、`dsh-util-text-detection`。
- `packages/dsh-bridge` 的 82 个依赖版本同步至新线，独立原生包 `@deepseek-ai/node-addon-landlock-run` 保持最新版 `0.1.1`。
- `scripts/dsh-host-runtime-packages.json` 已重生成（357 包），`scripts/sync-dsh-host-packages.mjs` 默认版本改为 `0.4.1-alpha.1`。
- `pnpm-lock.yaml` 中 `0.4.0-alpha.1`、`0.4.0-rc.2` 旧版本条目均为 0；`pnpm install --frozen-lockfile` 可复现。

## 二、本地补丁迁移

四个 DSH 补丁均针对 `0.4.1-alpha.1` 重新生成，旧版本补丁文件已删除，并在 `package.json` 与 `pnpm-workspace.yaml` 同时登记：

- `dsh-cua`：保留 WPS 深树与焦点/弹窗提示、原生错误上下文、CUA 授权锁的租约与心跳参数。
- `dsh-atomic-write`：保留 Windows 原子替换重试、PID/租约/心跳锁判定与接管逻辑。
- `dsh-sdk-client`：保留 `runtimeExecutable`/`runtimeArgs`，此次同时补齐 `src/launch.ts` 与 `src/types.ts` 两个源码面。
- `dsh-tool-registry-ptc`：保留工具取消前已捕获输出的回传。
- 取消旧 `dsh-sdk-client` 对嵌套 `dsh` 的解包，overrides 改到 `0.4.1-alpha.1`。

## 三、宿主与客户端适配

- 官方预设已自带 `dsh-tool-cua`，Yuna 读取的 `standard` 预设继续提供 `cua_run_code`。
- Yuna 自定义 `gui` 预设新增 `tool-cua` 子行并设置 `exposedTool: cua`；provider 的旧 `agentPreset: 'gui'` 改为 `ptc`，仅保留 program 运行时语义，避免新版迁移告警。
- 渲染层 Cordis 垫片新增 `ctx.use()`，并把第二个配置参数透传到函数插件、对象插件、class 插件及嵌套作用域；旧 `ctx.plugin()` 同步支持该参数。
- 新版 `dsh-client-ui-commands` 运行时真实继承 `@deepseek-ai/dsh-client-commands/client` 的 `CommandUi`，并从它读取命令注册表；Yuna 模块图不能再用空占位遮蔽该模块，已提供兼容基类并保留注册/注销语义。
- 同步更新了 Cordis 依赖版本断言、激活矩阵版本断言、CUA 原生源文件覆盖数量（Windows C# 60、macOS Swift 106），并新增 `tool-cua` 预设与 `ctx.use` 回归用例。

## 四、Windows 原生合并

- 上游新增的 `Input.cs`、`Win32.cs` 与 `WindowCapture.cs` 变化已进入本仓。
- `WindowCapture.cs` 与 Yuna 的两提交本地加固发生冲突，已人工三方合并：
  - 保留 Yuna 的 GDI/PrintWindow/screen/WGC 多后端、超时与空白检测、屏幕可见性采样。
  - 纳入上游 WGC 可见内容边界裁剪（`BitmapTransform.Bounds`）与正确的输出像素尺寸。
- 其余本地修复（分离 MTA、TextPattern 访问保护、锁租约、焦点确认等）原样保留。
- `prepare-cua-artifacts.mjs --arch x64` 通过并重建落位产物；C# 协议测试 1520 项通过。
- macOS 只同步源文件与文档变化，未在当前 Windows 机器编译、签名和实机验收；Windows helper 仍为未签名开发产物。

## 五、验证

- `pnpm run typecheck`：通过。
- `pnpm run lint:changed`：通过（仅有 `scripts/__tests__/cua-native-build-plan.test.js` 的既有忽略提示）。
- Cordis 主进程、agent-chat dshRuntime、IDE dshRuntime：115 个套件、1078 项测试全部通过。
- `cua-native-build-plan` 测试通过。
- 全量 Jest 本轮未作为通过门禁：仍有与本次升级无关的既有失败类型（`better-sqlite3` 为 Electron ABI 编译、`resources/vendor` 样例被扫到的 ESM 语法、`rg` 不在 PATH、本地技能文案与部分测试接线断言不一致等）；不把这些计入升级通过证据。

## 六、后续

依赖与原生链已完成升级，下一步回到严格 CUA 的 Yuna 演讲 PPT 验收：在新的隔离调试实例中以真实模型走官方 `cua_run_code`，观察 `tool-cua` 装载、执行链路、卡顿/失败和最终产物。
