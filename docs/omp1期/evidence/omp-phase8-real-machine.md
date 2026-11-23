# 第八期实机回归记录

- 基线：`2c78e7de7`（第八期累计 141 提交合并后的 `vite`）
- 环境：Windows 11 / Node v24.13.0 / pnpm 10.28.2 / Electron 调试实例
- 工作区：`omp-p4-integration`（与 `vite` 同基线；主工作区 `node_modules` 缺失，测试在集成工作区执行）

## 1. 结果汇总

| 套件                  | 结果            | 说明                                                                 |
| --------------------- | --------------- | -------------------------------------------------------------------- |
| UI 冒烟（明暗双主题） | 8/8 PASS        | provider、归档搜索、observability、spotlight 等关键面板              |
| 扩展 E2E（Edge）      | 6/6 PASS        | 配对下载、标签生命周期、重启重连、撤销修复、双 profile、native host  |
| 扩展 E2E（Chromium）  | 1 PASS / 5 SKIP | Chrome Stable 157+ 移除 `--load-extension`；native host 结构断言通过 |
| CLI E2E               | 1/1 PASS        | Claude Code 配置写入、连接对账、真实终端拉起、OS 进程存在            |
| 媒体 E2E              | 8/8 PASS        | HLS 清单/传输/暂停恢复/解密顺序、DASH Range、取消清理                |
| 原生浏览器 E2E        | 4/4 PASS        | `browser_control` 导航读页、输入提交、截图落盘、标签状态             |
| 全量 Jest 分片        | 30200/30278     | 4 失败中 2 项单跑通过（并行偶发），残留 2 项 panelEntry 架构守卫       |
| 性能冒烟              | 17/17 PASS      | 会话索引、账本、浏览器 Relay、内建派发预算                           |
| 生产构建              | PASS            | `pnpm run build` 全部 target 构建成功                                |

## 2. 本轮修复

- **扩展 CDP Origin**：`remote-allow-origins` 放行 `chrome-extension://`，扩展可连接本地 CDP。
- **本机下载直连**：系统代理导入默认追加 `localhost/127.0.0.1/::1` bypass，避免 aria2 走代理抓本机 fixture。
- **原生浏览器 E2E**：测试驱动从已移除的 DOM `<webview>` 迁移到原生 WebContentsView；以标签栏 `data-tab-*` 判定加载态并读取 `tabId`。
- **browser_control 调用链**：discoverable 工具改走 `write xd://browser_control`，与真实 xd 设备调用一致。
- **CLI 进程断言**：同时覆盖 npm 全局安装（`@anthropic-ai/claude-code`）与 mise 托管安装（`npm-anthropic-ai-claude-code`）两种进程命令行。
- **全量测试转译**：修复 `openclawPaths` / `wechat-login` 中 `const require` 与 CJS 参数冲突；Jest 转译白名单补充 `@scure/base`、`otplib`。
- **测试依赖图**：`openProjectTerminal`、`takeScreenshot`、`McpToolAdapter` 改为按需加载引用主入口/工具注册表的模块，避免单测经工具链加载 `main.ts`。
- **IDE 循环初始化**：`chatRpc` 的 sink 注册延迟到首次 RPC；线程模型读取器声明前移，消除 TDZ。
- **测试夹具**：补全 Electron mock（app/ipcMain/crashReporter 等）、插件 Runtime、模型工厂与 chatRpc mock。
- **原生 ABI**：全量 Jest 前将 better-sqlite3 重编译为 Node ABI，完成后恢复 Electron ABI，再跑 UI/浏览器实机。

## 3. 仍未覆盖

- 全量分片已执行 30278 用例，30200 通过；残留 2 项 `panelEntry.sideEffects` 架构守卫失败：面板依赖链经共享 `usePhase7Settings → useRequest → src/renderer/setupAxios` 引入宿主 axios 单例，需后续将 phase7 hook 解耦为包内请求实现。
- Chromium 浏览器场景需通过 `YUNA_E2E_CHROMIUM_EXECUTABLE` 指向 Edge / Chrome for Testing。
- Firefox 标签页生命周期仍显式 SKIP。
- 真实 Kiro/Devin OAuth、Modal/Bifrost 凭据、Ghidra/IDA/Binja、macOS/Linux 电脑控制未实测。
- DASH 的 aria2 Range 诊断仍显示标准 206 下任务状态异常；当前 DASH 路径由 HTTP Range 引擎完成，不影响已覆盖用例。
- `pnpm run test:cdp:e2e` 的 IDE 进程提前退出（`code=undefined`），未产出业务用例结果；需单独排查该脚本的启动/就绪探测。
- `cdp-stress` 全波次、真实 OAuth/凭据、跨平台电脑控制仍受外部环境限制。

## 4. 报告位置

- 扩展：`node_modules/.cache/yuna-e2e/extension-2026-11-22T10-02-27/report.md`
- CLI：`node_modules/.cache/yuna-e2e-cli/2026-11-22T10-09-29/report.md`
- 原生浏览器：`node_modules/.cache/yuna-e2e/2026-11-22T11-53-28/report.md`
- UI 冒烟：`node_modules/.cache/yuna-debug/ui-smoke/report.json`
- 全量分片：`node_modules/.cache/omp-test-shards-real-2/report.md`
- 性能冒烟：`pnpm run test:perf:smoke` 输出
- JS 渲染隔离：`node scripts/e2e-js-render/run.mjs` PASS
