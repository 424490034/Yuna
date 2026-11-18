# WS-CU 统一入口与审计缺口补齐

> 日期：2026-11-18
> 分支：`port/omp-fix-cu`，基线 `0feffc90e`
> 环境：Windows 11 交互式桌面，单显示器 2560x1080，缩放 100%

## 审计缺口与修复

| 缺口 | 修复 |
|---|---|
| 本地 `ide/computer` 不可达，线上 `computer` 走 vendor worker | `buildIdeToolSet` 的 `computer` 工具改为直接调用本地 `executeComputerToolAction`；控制/读取/截图/剪贴板/关闭全部经本地后端分派，不再落到 worker |
| CU2/3/4/6/8/9 仅 core + 单测 | 新增本地方法链分派：`capabilities`、`call`、`close`；`call` 支持 `window/display/ref` 句柄与截图、AX、应用、剪贴板、点击/输入等动作 |
| CU4 缺剪贴板 | 新增 `computer/clipboard.ts`：Windows PowerShell 读写，读取限 64K 字符；写入只回字符数，不回显原文 |
| CU5 安全门只作用于孤儿 `desktopControl` | 线上 `computer` 控制动作统一默认 `always-ask`；只读模式、无交互 UI、无头上下文、锁屏/安全桌面一律拒绝；`ToolPolicySnapshot` 增加 `computer -> computer.control` 别名；`channelHeadlessGateCore` 纳入 `computer`（无头仅放行 `capabilities/close`） |
| CU7 线上 `computer` 不触发 display hold | 线上 `computer` 除能力探测与关闭外的动作执行前后调用 `noteComputerActivity`；`close` 结束轮次显示持有 |
| 证据测孤儿 core | 删除 `src/main/utils/ai/tools/computer/*` 孤儿工具与其测试；端到端验收改从 `buildIdeToolSet` 驱动 |

## 可达链路

```
buildIdeToolSet
  -> set['computer'].execute
  -> executeComputerToolAction
  -> runComputerInvocation
  -> runRootMethod / runHandleMethod
  -> createDesktopBackend / getDesktopInputController / createDesktopClipboard
```

`computer` 不再调用 `IdeToolWorkerClient().call({ tool: 'computer' })`。

## CU1~CU9 落点

| 任务 | 统一入口动作 | 结果 |
|---|---|---|
| CU1 能力探测 | `action=capabilities` | 本地能力、权限、锁屏/安全桌面状态 |
| CU2 截图/窗口/应用 | `call` → `displays/windows/apps.list/screenshot/zoom`，`window.screenshot/zoom` | Windows 真机通过 |
| CU3 AX/ref | `call` → `window.ax/find/ref`，`ref.value/bounds/attributes/children` | 共享后端保留 ref 注册表 |
| CU4 输入/剪贴板 | `call` → `click/doubleClick/move/drag/scroll/type/press`，`clipboard.read/write` | 输入经本地控制器；文本只回字符数 |
| CU5 安全门 | 线上 `computer` 控制前审批 + 本地安全门 | 默认 always-ask；只读/无 UI/无头/锁屏拒绝 |
| CU6 worker 监督 | 本地 `DesktopInputSupervisor` | Escape 停止后需审批恢复；崩溃重启；关闭停止 worker |
| CU7 显示生命周期 | `noteComputerActivity` + `endComputerDisplayTurn` | 执行前后持有，close 释放 |
| CU8 跨平台 | 本地 `createDesktopBackend` | macOS/Linux 只读后端保留，输入仅 Windows；不支持能力明确拒绝 |
| CU9 全链路 | `apps.open → windows → window.ax → window.click → type → screenshot → clipboard → close` | 自动化端到端通过；真机只读链路通过 |

## 验证命令与结果

| 命令 | 结果 |
|---|---|
| `pnpm run typecheck` | PASS |
| `pnpm exec eslint <改动/新增 TS 文件>` | PASS |
| `pnpm exec jest src/main/utils/aiRuntime/ide/computer/__tests__ src/main/utils/aiRuntime/ide/chat/__tests__/ideCapabilityToolGating.test.ts src/main/utils/aiRuntime/ide/chat/__tests__/ideComputerToolE2E.test.ts ... --runInBand` | PASS：25 套件 / 208 用例，3 个真实用例默认跳过 |
| `pnpm run rules:check` | PASS |
| `YUAN_OMP_COMPUTER_TOOL_REAL_ACCEPT=1 pnpm exec jest src/main/utils/aiRuntime/ide/chat/__tests__/ideComputerTool.real.test.ts --runInBand` | PASS（Windows 真机只读：能力/显示器/窗口/应用） |
| `YUAN_OMP_COMPUTER_REAL_ACCEPT=1 pnpm exec jest src/main/utils/aiRuntime/ide/computer/__tests__/computerUse.real.test.ts --runInBand` | PASS（打开记事本→窗口→截图→AX→关闭） |

## 真机输出（本次运行）

```json
{
  "platform": "win32",
  "backend": "windows",
  "capturePermission": "granted",
  "axPermission": "granted",
  "displayCount": 1,
  "display": { "x": 0, "y": 0, "width": 2560, "height": 1080 },
  "opened": { "command": "Start-Process", "processId": 104872 },
  "window": {
    "id": "32508762",
    "title": "pnpm.ps1 - Notepad",
    "processName": "Notepad",
    "bounds": { "x": 161, "y": 156, "width": 1198, "height": 744 }
  },
  "capture": {
    "width": 1198,
    "height": 744,
    "coordinateWidth": 2560,
    "coordinateHeight": 1080
  },
  "ax": { "nodeCount": 27, "error": null },
  "closed": true
}
```

## 未实测项

| 项目 | 原因 |
|---|---|
| `action=run` 任意脚本 | 本地后端明确拒绝并提示改用 `call` 方法链；CU1~CU9 不依赖脚本 |
| macOS/Linux 真机桌面 | 当前仅 Windows 主机；只读后端与跨平台解析仍由既有单测覆盖 |
| macOS/Linux 剪贴板 | 明确返回 `UNSUPPORTED_PLATFORM`，不伪造成功 |
| 真实锁屏/UAC 安全桌面 | 安全门由单测与能力状态覆盖，未在真实锁屏桌面操作 |
| 真实鼠标键盘注入（本批） | 沿用第二批 CU4 的显式开关真机用例记录；本批端到端使用可观测假后端验证接线，不替代真机注入 |

无阻塞项；所有未实测路径均在能力结果或错误信息中显式声明。
