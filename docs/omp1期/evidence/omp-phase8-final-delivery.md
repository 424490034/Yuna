# 第八期全功能测试与交付报告

> 日期：2026-11-23
> 范围：第八期 P8、P1~P4 收口改动，重点覆盖浏览器控制、浏览器扩展、电脑控制、IDE 内核、设置页与打包产物。
> 结论：**Windows x64 主链路可交付；打包应用、扩展、worker、设置页均已实机验证通过。**

---

## 1. 验证环境

| 项 | 值 |
|---|---|
| 系统 | Windows 11 x64 |
| Node | v24.15.0 |
| pnpm | 10.28.2 |
| Electron | 42.11.3 |
| Bun（内核） | 1.4.2 |
| IDE worker | OMP 18.20.2 |
| 浏览器 | Chrome Stable、Edge、Chrome for Testing |
| 打包产物 | `release/build/win-unpacked`、`release/build/Yuna_Setup_0.0.3.exe` |

---

## 2. 功能覆盖矩阵

| 功能域 | 验证方式 | 结果 |
|---|---|---|
| IDE worker 内核 | 真实 Bun worker 冒烟、握手、RPC、崩溃重启 | PASS |
| browser_control 原生浏览器 | Electron + 真实浏览器 E2E（导航、输入、截图、标签） | 4/4 PASS |
| Browser Relay v2 | 真实 Chromium/Edge 扩展 E2E、side panel、native host | 7 PASS / 5 SKIP |
| 下载扩展 | Chrome/Edge/Firefox 打包、Playwright 加载、popup 渲染 | PASS |
| 电脑控制 | Windows 真实桌面、Notepad、输入注入、显示保持 | PASS |
| CDP IDE 会话 | CDP 启动、设置页、会话、上下文、导出、语音命令 | 全部波次 PASS |
| 设置页 | 16 个导航面板，明暗双主题关键面板 | PASS |
| 打包应用 | 安装包、win-unpacked、worker、扩展、设置页、native host | PASS |
| 安装包配置 | `verify:desktop-package` 全部检查 | PASS |
| 静态质量 | typecheck、lint、rules、package resources、diff check | PASS |

---

## 3. 测试结果

### 3.1 第八期专项与相关 Jest

| 套件 | 结果 |
|---|---|
| 内核/浏览器/电脑/daemon/eval/exec | 224 suites / 1552 tests PASS |
| 会话、聊天、统计、MCP、LSP、语音、工作树、设置页等 | 1199 suites / 11345 tests，2 个失败已修复并复跑 PASS |
| UI、脚本、扩展、下载桥、主进程 | 633 suites / 4607 tests PASS |
| 设置页最终回归 | 106 suites / 563 tests PASS |
| 性能冒烟 | 5 suites / 17 tests PASS |

说明：全量 30278 用例分片未在本轮完整重跑；本轮覆盖第八期相关目录、关键全量目录与全部实机链路。

### 3.2 UI 与真实 E2E

| 套件 | 结果 | 证据 |
|---|---|---|
| UI 冒烟（明暗双主题） | 8/8 PASS | `node_modules/.cache/yuna-debug/ui-smoke/report.json` |
| 原生浏览器 E2E | 4/4 PASS | `node_modules/.cache/yuna-e2e/2026-11-22T16-14-32/report.md` |
| 扩展 E2E（Edge + Chromium native host） | 7 PASS / 5 SKIP | `node_modules/.cache/yuna-e2e/extension-2026-11-22T16-23-09/report.md` |
| 打包扩展 E2E | Edge 6/6 PASS，Chromium 5 SKIP | `node_modules/.cache/yuna-e2e/extension-2026-11-22T16-23-09/report.md` |
| CLI E2E | 1/1 PASS | `node_modules/.cache/yuna-e2e-cli/2026-11-22T16-33-38/report.md` |
| 媒体 E2E | 8/8 PASS | `pnpm run test:e2e:media` 输出 |
| CDP IDE E2E | 5 波次 PASS | `node_modules/.cache/yuna-debug/cdp-e2e/run-1795367445935.json` |
| 浏览器能力实机 | 8/8 PASS | `ideToolBrowserAccept.real.test.ts` |
| 浏览器 CDP 接入实机 | 4/4 PASS | `ideToolBrowserCdpAccept.real.test.ts` |
| worker 真实冒烟 | 15/15 PASS | `ideToolSmoke.real.test.ts` |
| 电脑控制实机 | computerUse 1/1、displayKeeper 1/1、ideToolComputerAccept 1/1、inputWorker 1/1（单独运行） | 见各 real 测试输出 |

### 3.3 打包产物

| 检查 | 结果 |
|---|---|
| `pnpm run build` | PASS |
| `pnpm run package:win` | PASS |
| NSIS 安装包 | `release/build/Yuna_Setup_0.0.3.exe`，约 1.05 GB |
| 打包 IDE 页面 | `window.yunaShell.invoke` 可用，主界面渲染完成 |
| 打包设置页 | 16 个导航全部有内容，桌宠面板完整渲染 |
| 打包 worker | ping/pong PASS，Bun 1.4.2 |
| 打包扩展 | service worker、popup、native host 均可用，无 console/page error |
| 打包 native host | `nativeStatus=可用`，本地桥运行于 17832 |
| 下载扩展压缩包 | Chrome/Edge 117163/117159 B，Firefox 117093 B |

---

## 4. 本轮修复

### 4.1 面板副作用架构守卫

- 将七期设置、七期运行时、可观测性请求从宿主 hook 解耦为包内实现：
  - `src/renderer/packages/ide/src/features/yuna/hooks/usePhase7Settings.ts`
  - `src/renderer/packages/ide/src/features/yuna/hooks/usePhase7Runtime.ts`
  - `src/renderer/packages/ide/src/features/yuna/hooks/useObservabilityRpc.ts`
  - `src/renderer/packages/ide/src/features/yuna/utils/phase7RuntimeService.ts`
  - `src/renderer/packages/ide/src/features/yuna/utils/observabilityService.ts`
- 移除面板闭包对宿主 `setupAxios`、`backendReady`、宿主 `useRequest` 的加载期副作用。
- `panelEntry.sideEffects` 6/6 PASS。

### 4.2 内核与 CLI

- `src/main/utils/aiRuntime/codeCli/packageManager.ts`：npm 原生二进制补装后，将原生 `claude.exe` 以硬链接方式覆盖 mise shim，修复 mise 把 `.exe` 当 Node 脚本执行导致的 `ERR_UNKNOWN_FILE_EXTENSION`。
- 实测 `claude --version` 返回 `2.1.330 (Claude Code)`，CLI E2E 1/1 PASS。

### 4.3 PDF 与 FTS 测试环境

- `src/main/utils/pdf/pdfjsLoader.ts`：增加原生 `require` / 原生 `import` 回退，兼容 Jest CJS 运行时。
- `readMediaIntegration.test.ts`：真实 PDF 文本抽取在 `--experimental-vm-modules` 下执行，默认 Jest 跳过 ESM 受限项。
- `sessionTranscriptIndexFts.test.ts`：改为删除 FTS 虚拟表模拟损坏，兼容当前 SQLite 不允许删除 FTS 影子表的限制。

### 4.4 CDP E2E 与实机夹具

- `scripts/cdp-e2e/run.mjs`：修正 `launchIde()` 未 `await` 导致误判“进程提前退出”。
- 启动就绪条件改为 `#root` 已渲染，避免文案变化导致误超时。
- 接入 fixture mock 模型，CDP 波次不再依赖外部真实模型与凭据。
- `scripts/e2e-browser/harness/fixtureServer.ts`：测试 fixture 增加 `unref`，避免测试进程退出被挂住。
- 浏览器实机隔离断言适配当前错误文案；worker 大结果预算断言改为按实际输出预算验证。

### 4.5 设置页

- `GeneralPetSection.tsx`：桌宠设置加载中显示明确状态，加载失败显示既有失败提示，避免空白面板。
- 打包应用 16 个设置导航实机巡检全部有内容；桌宠面板最终完整渲染。

### 4.6 平台测试边界

- Linux 桌面集成安装/卸载在 Windows 上跳过；该用例依赖 POSIX 根路径与 Linux 原生主机注册，不能伪造实机通过。
- 输入注入实机用例与其它桌面用例串行运行时存在窗口焦点竞争；单独运行 1/1 PASS，已记录为测试夹具限制。

---

## 5. 明确未实测 / 风险

| 项 | 原因 | 影响 |
|---|---|---|
| macOS/Linux 电脑控制真机 | 当前仅 Windows 主机 | 不阻塞 Windows 交付；跨平台需对应主机复验 |
| Firefox 标签页生命周期 | 当前环境未执行 Firefox 扩展 E2E | Edge/Chromium 已覆盖主链路 |
| Chrome Stable 157+ 扩展加载 | 上游移除 `--load-extension` | 使用 Edge / Chrome for Testing 实测通过 |
| 真实 OAuth / 第三方凭据 | 无可用凭据 | 凭据门控与失败路径已由 Jest 覆盖 |
| Ghidra / IDA / Binary Ninja | 无运行环境/许可 | 安装探测、降级、协议已覆盖 |
| CDP E2E mock 模型 | 无真实模型凭据 | 验证 UI/CDP/会话链路；真实模型调用需配置凭据后复验 |
| 全量 30278 用例完整重跑 | 时间与外部依赖限制 | 第八期相关目录与关键全量目录已覆盖 |

---

## 6. 交付物

- 安装包：`release/build/Yuna_Setup_0.0.3.exe`
- 免安装目录：`release/build/win-unpacked`
- 打包 worker：`release/build/win-unpacked/resources/ide/ide-tool-worker.js`
- 下载扩展：
  - `dist-download-extension/yuna-download-extension-chrome-0.0.3.zip`
  - `dist-download-extension/yuna-download-extension-edge-0.0.3.zip`
  - `dist-download-extension/yuna-download-extension-firefox-0.0.3.zip`
- 测试证据：
  - `docs/omp1期/evidence/omp-phase8-real-machine.md`
  - `docs/omp1期/evidence/omp-phase8-worker-upgrade.md`
  - `docs/omp1期/evidence/omp-phase8-p4-integration.md`
  - 本报告

---

## 7. 复现命令

```powershell
$env:Path = "D:\nvm\v24.15.0;$env:Path"

# worker 与静态检查
node scripts/bundle-ide-tool.mjs
pnpm run typecheck
pnpm run lint:changed
pnpm run rules:changed
pnpm run check:package-resources

# UI 与真实 E2E
pnpm run test:ui:smoke -- --theme=both
pnpm run test:e2e:browser
pnpm run test:e2e:extension
pnpm run test:e2e:extension:packaged
pnpm run test:e2e:cli
pnpm run test:e2e:media
pnpm run test:cdp:e2e
pnpm run test:perf:smoke

# 打包
pnpm run build
pnpm run package:win
```

---

## 8. 验收结论

第八期 Windows x64 主链路达到可交付状态：

- 浏览器控制、浏览器扩展、电脑控制、IDE worker、CDP 会话、设置页与打包产物均有实机证据。
- 打包应用可启动、worker 可握手、扩展可加载、native host 可用、设置页 16 个导航可渲染。
- 未实测项均为平台或外部凭据限制，已明确记录，不阻塞当前 Windows x64 交付。

---

## 9. 补充修复：扩展安装不再依赖 IDE worker

### 问题

IDE「设置 → 外部调用」与「下载中心 → 扩展集成」点击安装/更新扩展时，报错：

`IDE worker 未就绪，无法获取引擎版本`

### 根因

两个入口最终都调用 `/ide/browser-relay/rpc` 的 `install` 动作。旧实现只从 IDE worker 的 `ready` 握手帧读取引擎版本；worker 未启动、启动中或握手失败时，错误被吞掉并返回空版本，最后由 `installBrowserRelayExtension` 抛出误导性文案。扩展安装本身不需要 worker 运行。

### 修复

- 新增 `src/main/utils/ai/tools/ide/engineVersion.ts`：优先读取 worker 同目录的 `engine-version.json`。
- `scripts/bundle-ide-tool.mjs` 在打包 worker 时生成该清单，内容为 OMP 引擎版本 `18.20.2`。
- `/ide/browser-relay/rpc` 的 `readEngineVersion` 改为优先读随包清单，仅清单缺失时才回退 worker 握手版本。
- 新增 `engineVersion.test.ts` 与 `browserRelayRpc.test.ts`，覆盖安装/installV2 不启动 worker 的路径。

### 验证

- 单测：2 suites / 7 tests PASS。
- `typecheck:changed`、`lint:changed`、`rules:changed` PASS。
- 重新执行 `pnpm run package:win`，安装包更新为 `release/build/Yuna_Setup_0.0.3.exe`。
- 打包应用实测（worker 未启动）：
  - `status` 返回 `engine-version-unknown`；
  - `install` 返回 `ok: true`，扩展版本 `18.20.2`；
  - `installV2` 返回 `ok: true`，side panel 版本 `18.20.2`；
  - `installNativeHost` 返回 `ok: true`，native host 已注册。
