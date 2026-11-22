# P2-07 桌面能力深水：Wayland PipeWire / macOS AX 与输入

> 分支：`port/omp-p2-07-computer-deep`
> 基线：`a3f1935aa`
> 状态：**代码完成；Windows 无法实测 macOS/Wayland，真实平台执行明确 skipped。**

---

## 1. 交付范围

| 能力 | 实现 | 状态 |
|---|---|---|
| Wayland 门户 PipeWire 消费端接口 | `backends/waylandPipeWire.ts`：`WaylandPipeWireConsumer` 接口 + `GstPipeWireConsumer` 真实 gstreamer 单帧消费 | 完成 |
| 门户节点注入 | `YUNA_WAYLAND_PIPEWIRE_NODE` 或后端显式 `nodeId`，非法值不启用 | 完成 |
| Wayland 截图优先级 | 整屏优先 PipeWire，指定区域或消费端不可用时回退 grim | 完成 |
| Wayland 能力降级 | 缺少 gstreamer/pipewiresrc/节点时写入 hints 与 skipped，`capturePermission` 按真实工具计算 | 完成 |
| macOS 控件树读取 | `backends/macosAx.ts`：System Events 辅助功能树真实递归，支持快照/查询/ref 子节点/属性 | 完成 |
| macOS 输入注入路径 | `backends/macosInput.ts`：cliclick 真实注入移动/点击/输入/按键/快捷键/左键拖拽 | 完成 |
| macOS 会话状态 | `MAC_SESSION_JXA` + `readMacSessionState`，锁屏/非控制台状态未知时失败关闭 | 完成 |
| 输入控制器平台分派 | `DesktopInputController` 在 macOS 使用会话探测与 cliclick 注入器 | 完成 |
| 安全门 | 允许 `darwin` 输入；安全动作先放行；未知状态继续拒绝 | 完成 |
| 能力声明 | macOS 按 cliclick 与辅助功能真实状态声明输入是否接入 | 完成 |

---

## 2. 真实平台 skipped 说明

- 当前构建机为 Windows，无法执行 Wayland 门户与 macOS 系统接口。
- Wayland：未安装/未授权的 gstreamer 与 PipeWire 节点会如实标为不可用，绝不返回伪造截图。
- macOS：未安装 cliclick 或未授予辅助功能时，输入保持不可用；控件树读取失败返回 `PROBE_FAILED`/`AX_UNAVAILABLE`。
- macOS 滚动、中键点击与右键拖拽当前 cliclick 不支持，明确返回 `INPUT_FAILED`，不静默降级。
- 平台真实 E2E 由 `platformReal.test.ts` 按 `process.platform` 与 `YUAN_OMP_COMPUTER_PLATFORM_ACCEPT=1` 控制，Windows 下 skipped。

---

## 3. 可执行验证步骤

### 3.1 单元与降级测试（任意平台）

```bash
pnpm exec jest src/main/utils/aiRuntime/ide/computer/__tests__ --runInBand --forceExit
```

覆盖：PipeWire 工具/节点探测、gstreamer 参数与真实 PNG 尺寸、grim 回退、macOS 控件树解析/查询/ref、cliclick 参数与失败降级、会话解析、控制器分派、安全门。

### 3.2 平台真实探测脚本

```bash
node scripts/verify-computer-platform.mjs
```

- Windows：输出 `SKIP`。
- macOS：探测截图、System Events 辅助功能树、cliclick、前置应用。
- Linux：探测 grim、wlr-randr、pw-cli、gst-launch-1.0、pipewiresrc、ScreenCast 门户；设置 `YUNA_WAYLAND_PIPEWIRE_NODE=<节点id>` 后执行真实单帧截图并校验 PNG 签名。

Wayland 真实截图取值步骤：

1. 在交互式 Wayland 会话通过 xdg-desktop-portal 授权屏幕共享，取得 PipeWire 节点 id。
2. 导出 `YUNA_WAYLAND_PIPEWIRE_NODE=<节点id>`。
3. 运行 `node scripts/verify-computer-platform.mjs`，确认 `PipeWire 门户单帧截图` 为 `PASS`。

### 3.3 平台真实 E2E（macOS/Linux）

```bash
YUAN_OMP_COMPUTER_PLATFORM_ACCEPT=1 pnpm exec jest \
  src/main/utils/aiRuntime/ide/computer/__tests__/platformReal.test.ts --runInBand
```

---

## 4. 风险

- PipeWire 自动门户会话协商仍需外部门户客户端提供节点 id；本实现提供原生消费端接口与真实 gstreamer 消费，不伪造自动授权。
- 门户节点未携带显示器映射，显式指定 `displayId` 时仍走 grim，避免把其他输出误标为目标显示器。
- cliclick 不覆盖滚动、中键与右键拖拽，需要后续原生 CGEvent 后端补齐。
- macOS System Events 控件树深度与元素数量受辅助功能权限与进程 UI 结构影响，极端大型树依赖上限截断。
- 真实 macOS/Wayland 行为尚未在本机实测，需按第 3 节在目标平台复验。
