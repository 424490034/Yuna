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

## 2. 本轮修复

- **扩展 CDP Origin**：`remote-allow-origins` 放行 `chrome-extension://`，扩展可连接本地 CDP。
- **本机下载直连**：系统代理导入默认追加 `localhost/127.0.0.1/::1` bypass，避免 aria2 走代理抓本机 fixture。
- **原生浏览器 E2E**：测试驱动从已移除的 DOM `<webview>` 迁移到原生 WebContentsView；以标签栏 `data-tab-*` 判定加载态并读取 `tabId`。
- **browser_control 调用链**：discoverable 工具改走 `write xd://browser_control`，与真实 xd 设备调用一致。
- **CLI 进程断言**：同时覆盖 npm 全局安装（`@anthropic-ai/claude-code`）与 mise 托管安装（`npm-anthropic-ai-claude-code`）两种进程命令行。

## 3. 仍未覆盖

- 全量 29492 用例未完整执行；主工作区 `node_modules` 与 better-sqlite3 ABI 仍需修复后才能在主目录直跑。
- Chromium 浏览器场景需通过 `YUNA_E2E_CHROMIUM_EXECUTABLE` 指向 Edge / Chrome for Testing。
- Firefox 标签页生命周期仍显式 SKIP。
- 真实 Kiro/Devin OAuth、Modal/Bifrost 凭据、Ghidra/IDA/Binja、macOS/Linux 电脑控制未实测。
- DASH 的 aria2 Range 诊断仍显示标准 206 下任务状态异常；当前 DASH 路径由 HTTP Range 引擎完成，不影响已覆盖用例。

## 4. 报告位置

- 扩展：`node_modules/.cache/yuna-e2e/extension-2026-11-22T10-02-27/report.md`
- CLI：`node_modules/.cache/yuna-e2e-cli/2026-11-22T10-09-29/report.md`
- 原生浏览器：`node_modules/.cache/yuna-e2e/2026-11-22T10-22-13/report.md`
- UI 冒烟：`node_modules/.cache/yuna-debug/ui-smoke/report.json`
