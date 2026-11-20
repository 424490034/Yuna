# WS-CU 第三批 CU7~CU9 验收记录

> 统一入口补齐见 [omp-ws-cu-unified-entry.md](./omp-ws-cu-unified-entry.md)；线上 `computer` 已改为本地后端，不再走 worker。

> 日期：2026-11-18
> 分支：`port/omp-w14-cu`，起点提交 `40a07ea41`
> 环境：Windows 11 交互式桌面，单显示器 2560x1080，缩放 100%，Node v24.13.0

## 范围

| 任务 | 落点 | 状态 |
|---|---|---|
| CU7 显示生命周期 | `computer/displayAwake`、`computer/displayKeeper`、`computer/displayLifecycle` | 完成 |
| CU8 跨平台后端 | `computer/backends/{windows,macos,linux,unsupported}`、`computer/commandRunner` | 完成 |
| CU9 全链路验收 | `computerUseE2E`、`ideComputerToolE2E`、`ideComputerTool.real`、`computerUse.real` 与本记录 | 完成 |

审计结论：CU1~CU6 已合并的能力（能力探测、截图/窗口/应用、AX/ref、输入动作、审批门、worker 监督）全部复用，本批只补显示生命周期、跨平台后端与端到端接线，未重复实现既有能力。

## 验证命令与结果

| 命令 | 结果 |
|---|---|
| `pnpm run typecheck` | PASS |
| `pnpm exec eslint <本批改动文件>` | PASS（`computer/scripts` 目录被仓库忽略规则排除） |
| `pnpm exec jest src/main/utils/aiRuntime/ide/computer/__tests__ src/main/utils/aiRuntime/ide/chat/__tests__/agentInteractionDisplay.test.ts --runInBand` | PASS：21 套件 / 146 用例，4 个真实用例默认跳过 |
| `pnpm run rules:check` | PASS |

## CU7 显示生命周期

实现语义：

- 轮次开始只“武装”轮次持有，首次电脑操作才真实取得显示常亮断言；轮次内活动持续持有，轮次结束立即释放。
- 轮次外活动按 5 分钟宽限期持有，到期自动释放，不误保持常亮。
- 审批对话框展示时暂停持有（允许多张审批卡串行），最后一张关闭后恢复；轮次结束后的迟到恢复不会重新持有。
- 多个会话共享同一断言，仍有活动轮次时不释放。
- 释放只停止显示断言进程，不销毁输入 worker 与控制器状态；下一次活动重建断言。

接线点：

- `runIdeChatTurn` 开始调用 `beginComputerDisplayTurn(threadId)`，`finally` 调用 `endComputerDisplayTurn(threadId)`。
- `waitToolApproval` 展示审批卡时暂停显示，回答/超时/中止后恢复。
- `computer` 工具除能力探测与关闭外的只读动作、输入与打开应用会登记显示活动。

真实实测（Windows）：

```
YUAN_OMP_DISPLAY_HOLD_ACCEPT=1 pnpm exec jest src/main/utils/aiRuntime/ide/computer/__tests__/displayKeeper.real.test.ts --runInBand
```

- 断言进程启动后 600ms 仍存活；调用释放后 5 秒内退出；无常亮残留进程。PASS。

## CU8 跨平台后端

| 平台 | 后端 | 真实入口 | 明确拒绝的能力 |
|---|---|---|---|
| Windows | `windows` | PowerShell 显示器/窗口/应用/截图/AX/Start-Process | 无 |
| macOS | `macos` | `osascript`（NSScreen、CGWindowList）、`screencapture`、`open` | 控件树（提示辅助功能授权路径） |
| Linux X11 | `linux` | `xrandr`、`wmctrl`、`import`/`scrot`、`xdg-open`/`gtk-launch` | 控件树（提示 AT-SPI 未接入） |
| Linux Wayland | `unsupported` | 无 | 全部读取与输入，说明 Wayland 限制 |
| 其他平台 | `unsupported` | 无 | 全部读取与输入，说明平台未接入 |

- 所有平台在能力结果中保留真实后端种类、平台与权限状态；输入注入仍仅 Windows 可用，其余平台 `controlPolicy.controlAllowed=false` 且给出只读原因。
- `computer` 工具新增 `apps.open`（需 `computer.control` 审批、只读与无 UI 拒绝）与 `close`（释放会话并结束显示持有）。
- 命令缺失（如未安装 `wmctrl`、`import`、`scrot`）返回带安装提示的错误，不回退为空结果。

单元覆盖：平台选择、Wayland/未知平台拒绝、macOS 显示器/窗口/截图/打开、Linux xrandr/wmctrl 解析、import→scrot 回退、xdg-open、能力结果、PNG 尺寸解析。

## CU9 全链路验收

### 自动化端到端

- `computerUseE2E.test.ts`：真实控制器 + 安全门 + 监督器，替换平台只读后端与 worker 通道，覆盖
  打开应用→读窗口/应用→点击→输入（结果不含原文）→截图→只读 AX→停止→再次输入重建 worker。
- 覆盖拒绝与恢复路径：只读、无交互 UI、锁屏/安全桌面拒绝且不拉起 worker；Escape 停止后拒绝输入、确认恢复；worker 崩溃拒绝在途动作并重启。
- 覆盖显示释放：暂停/恢复/结束只影响断言进程，输入 worker 保持 `ready`，会话可继续使用。
- `ideComputerToolE2E.test.ts`：工具层只读动作、能力探测不持有显示、打开应用审批分类与只读/无 UI 拒绝、关闭会话停止 worker 并释放显示。

### 真实链路（不注入输入）

```
YUAN_OMP_COMPUTER_REAL_ACCEPT=1 pnpm exec jest src/main/utils/aiRuntime/ide/computer/__tests__/computerUse.real.test.ts --runInBand
```

实测输出（窗口标题与进程号随环境变化，下列为其中一次真实运行结果）：

```json
{
  "platform": "win32",
  "backend": "windows",
  "capturePermission": "granted",
  "axPermission": "granted",
  "displayCount": 1,
  "display": { "x": 0, "y": 0, "width": 2560, "height": 1080 },
  "opened": { "command": "Start-Process", "processId": 85216 },
  "window": {
    "id": "30935898",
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

结论：真实启动记事本、按窗口归属显示器截图（尺寸与窗口一致）、读取 27 个只读控件节点、关闭本次启动的进程；全程未注入任何输入。

新增 opt-in 真实剪贴板全链路（默认 skip，设置 `YUAN_OMP_COMPUTER_TOOL_IO_REAL_ACCEPT=1` 且处于 Windows 时执行）：

```
YUAN_OMP_COMPUTER_TOOL_IO_REAL_ACCEPT=1 pnpm exec jest src/main/utils/aiRuntime/ide/chat/__tests__/ideComputerTool.real.test.ts --runInBand
```

- 经 `buildIdeToolSet` 的 `computer` 工具执行 `clipboard.write → clipboard.read`，校验读回一致、写入不回显原文，结束后恢复原剪贴板文本。
- 真实输入注入仍沿用第二批 CU4 的 `inputWorker.real.test.ts` 显式开关用例（`YUAN_OMP_DESKTOP_INPUT_ACCEPT=1`）；本批未新增经产品审批链的全链路真实输入注入，该项明确降级为 worker 层真机覆盖。
- 2026-11-18 真机补充执行：`YUAN_OMP_COMPUTER_TOOL_IO_REAL_ACCEPT=1` 用例 1/2 通过（1 skip），经 `buildIdeToolSet` 完成剪贴板写入→读回→恢复原文，耗时 2319ms。

## 未实测项与阻塞

| 项目 | 原因 |
|---|---|
| macOS 后端真机 | 当前仅有 Windows 主机；JXA 显示器/窗口、`screencapture` 区域缩放、`open` 仅由假命令执行器覆盖 |
| Linux X11 后端真机 | 当前仅有 Windows 主机；xrandr/wmctrl 解析与截图表单由假命令执行器覆盖 |
| Wayland 会话拒绝 | 仅单元覆盖，无 Wayland 主机 |
| macOS/Linux 控件树 | 按设计明确拒绝并提示授权/未接入，未实现读取 |
| macOS/Linux 输入注入 | 未接入，能力结果与安全门明确拒绝 |
| Linux 显示常亮 | 未接入，提供者返回不可用原因，不伪造常亮 |
| 真实锁屏/安全桌面/权限撤销 | 单元覆盖状态拒绝；未在真实锁屏与 UAC 桌面实测 |
| macOS `caffeinate` 断言 | 仅单元覆盖命令与释放，无 Mac 主机实测 |

无阻塞项；上述未实测路径均在能力结果或错误信息中显式声明，不返回假成功。
