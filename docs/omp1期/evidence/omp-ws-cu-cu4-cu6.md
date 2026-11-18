# WS-CU 第二批 CU4~CU6 验收记录

> 统一入口补齐见 [omp-ws-cu-unified-entry.md](./omp-ws-cu-unified-entry.md)；历史孤儿桌面工具已移除，现统一使用 `computer` 工具入口。

> 日期：2026-11-18
> 范围：桌面输入动作、安全门、输入 worker 监督
> 环境：Windows 11 交互式桌面，单显示器 2560x1080，缩放 100%

## 验证命令

| 命令 | 结果 |
|---|---|
| `pnpm run typecheck` | PASS |
| `pnpm exec eslint <改动文件>` | PASS |
| `pnpm exec jest src/main/utils/aiRuntime/ide/computer/__tests__ --runInBand` | PASS（真实用例默认跳过） |
| 全部相关套件（computer + 审批 + 工具） | PASS（16 套件 / 100 用例，1 个真实用例默认跳过） |
| `pnpm exec jest src/main/utils/aiRuntime/core/tools/__tests__/ToolPolicySnapshot.computerControl.test.ts` | PASS |
| `pnpm exec jest src/main/utils/aiRuntime/ide/computer/__tests__/clipboard.test.ts --runInBand` | PASS（新增剪贴板独立用例，真机开关默认跳过） |
| `pnpm run rules:check` | PASS |

## 真实桌面实测

`YUAN_OMP_DESKTOP_INPUT_ACCEPT=1 pnpm exec jest src/main/utils/aiRuntime/ide/computer/__tests__/inputWorker.real.test.ts --runInBand`

- 创建真实 WinForms 顶层窗体与文本框，读取文本框物理像素矩形。
- 通过输入 worker 在矩形中心执行真实点击，文本框获得焦点。
- 通过输入 worker 注入 Unicode 文本 `OMPINPUT7412`，窗体回写内容与注入文本一致。
- 关闭控制器后 worker 进程退出，无残留后台进程。
- 结论：点击坐标与窗口/截图物理像素坐标系一致；Unicode 文本注入真实可用。

## 真实覆盖与未覆盖

| 路径 | 状态 |
|---|---|
| 点击 | 真实实测 PASS |
| 移动 | 点击路径内真实移动 PASS（指针落入目标控件） |
| Unicode 文本输入 | 真实实测 PASS |
| 快捷键/单键注入 | 单元测试覆盖展开顺序；未在真实桌面按键实测 |
| 拖拽 | 单元测试覆盖动作归一与 wire 展开；未在真实桌面拖拽实测 |
| 滚动 | 单元测试覆盖动作归一；未在真实桌面滚动实测 |
| 用户物理 Escape 停止 | 单元测试覆盖停止与拒绝链；未通过物理按键实测（避免自动注入 Escape 干扰宿主） |
| 锁屏 / 安全桌面 / 无人值守 | 单元测试覆盖拒绝与提示；未在真实锁屏/UAC 桌面实测 |
| 多显示器坐标换算 | 单元测试覆盖相对显示器换算；实机仅有单显示器 |
| 输入到提权窗口 | 依赖 Windows UIPI，失败会返回明确错误；未实测 |

## 安全约束落实

- 输入注入统一经 `computer.control` 安全门，默认逐次审批。
- 只读模式、无交互 UI、锁屏、安全桌面、无人值守、桌面状态未知均拒绝输入并给出原因与操作提示。
- 文本输入结果只返回字符数，不记录原文。
- Escape 停止后由监督器拒绝后续输入，`resume` 本身也进入审批链，必须经用户确认后恢复。

## 剪贴板真机补充（2026-11-18）

- `YUAN_OMP_CLIPBOARD_REAL_ACCEPT=1 pnpm exec jest src/main/utils/aiRuntime/ide/computer/__tests__/clipboard.test.ts --runInBand`：6/6 通过，真机写入后读回一致并恢复原文，耗时 949ms。
- 覆盖读取超限 64K 截断、写入只返回字符数、写入失败不回显原文、非 Windows 明确拒绝。
- 停止/取消/强制终止均等待进程退出；超时使用进程树强制终止，避免孤儿 worker。
