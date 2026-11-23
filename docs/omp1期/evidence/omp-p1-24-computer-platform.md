# P1-24 Computer 平台后端（Wayland portal / macOS 真实读取）证据

> 分支：`port/omp-p1-24-computer-platform`
> 基线：`31865222e`
> 日期：2026-11-22
> 状态：**完成（Windows 主机无法实测 macOS/Linux，相关真实用例明确 skipped）**

---

## 1. 交付范围

| 能力 | 实现 | 结论 |
|---|---|---|
| Wayland 门户探测 | `backends/waylandProbe.ts`：`gdbus` 查询 ScreenCast/RemoteDesktop 版本，探测 `pw-cli`/`grim`/`wlr-randr` 与 `LIBEI_SOCKET` | 完成 |
| Wayland 能力降级 | `backends/waylandCapabilities.ts`：截图、窗口、AX、输入按真实探测结果声明；未接入能力写入 `skipped` | 完成 |
| Wayland 显示器 | `backends/waylandParsers.ts`：解析 `wlr-randr --json`，过滤禁用输出 | 完成 |
| Wayland 截图 | `backends/waylandCapture.ts`：`grim` 区域/输出截图并读取真实 PNG 尺寸 | 完成 |
| macOS 窗口读取 | `scripts/macos.ts`：CGWindowList 增加前置应用 PID，窗口标记 `active` | 完成 |
| macOS 输入权限读取 | `scripts/macos.ts` + `backends/macosCapture.ts`：读取 System Events `UI elements enabled`，不发送输入 | 完成 |
| 平台 E2E | `__tests__/platformReal.test.ts`：macOS/Linux 显式开启后访问真实后端，其余平台跳过 | 明确 skipped |

---

## 2. 显式 skipped（当前 Windows 环境）

- Wayland 门户 PipeWire 原生消费端未接入：`grim` 缺失时截图明确拒绝，不伪造图片。
- Wayland 窗口枚举、AT-SPI 控件树、输入注入（libei/RemoteDesktop）未接入，能力结果逐项 `skipped`。
- macOS AX 控件树仍明确拒绝；输入注入仅在 Windows 实现，macOS 输入权限可读但控制保持只读。
- macOS/Linux 真实 E2E 依据 `process.platform` 与 `YUAN_OMP_COMPUTER_PLATFORM_ACCEPT=1` 跳过/执行。

---

## 3. 验证步骤

### 3.1 单元与降级测试（任意平台）

```bash
pnpm exec jest src/main/utils/aiRuntime/ide/computer/__tests__ --runInBand --forceExit
```

覆盖 Wayland 门户探测、能力降级、`wlr-randr` 解析、`grim` 区域截图命令、macOS 活动窗口与输入权限读取。

### 3.2 平台真实探测脚本

```bash
node scripts/verify-computer-platform.mjs
```

- Windows：输出 `SKIP`。
- macOS：验证 System Events 输入权限、前置应用读取、`screencapture` 截图权限。
- Linux：验证 `grim`、`wlr-randr`、`pw-cli`、ScreenCast 门户。

### 3.3 平台真实 E2E（macOS/Linux）

```bash
YUAN_OMP_COMPUTER_PLATFORM_ACCEPT=1 pnpm exec jest \
  src/main/utils/aiRuntime/ide/computer/__tests__/platformReal.test.ts --runInBand
```

---

## 4. 静态检查

- `pnpm run typecheck:changed`：通过。
- `pnpm run lint:changed`：0 error（`computer/scripts` 命中仓库忽略规则）。
- `pnpm run rules:changed`：通过。

---

## 5. 风险

- Wayland 门户截图需要原生 PipeWire 消费端，当前仅 wlroots `grim` 路径可真实截图；GNOME/KDE 需后续原生接入。
- Wayland 窗口枚举依赖 AT-SPI，未接入前只能读取显示器与截图。
- macOS AX 控件树与输入注入仍未接入，保持只读；真实 E2E 需在 macOS 主机执行。
