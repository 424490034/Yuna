# CUA Windows 速度优化与实机验收

日期：2026-12-29

## 结论

本轮先对社区 CUA 加速插件做源码对照，再在 Yuna 自带 Windows CUA helper 上落低风险优化。未安装第三方 provider：`dsh-cua-plus` 仅支持 DSH 0.3.1 以下，`dsh-win-computer-use` 是独立 `computer_*` provider 且默认零审批，不适合直接替换当前生产链路。

## 社区参考

- `Mengzeovo/dsh-cua-plus`：去掉 `Process.GetProcessById` / `Process.SessionId` 的全机快照、Windows `showDiff` 空通知快路径、UIA 预取与 COM 生命周期治理。
- `Elgwia-dsh/dsh-cua-suite`：`cua_flow` 单次调用内多步 UI 自动化、提示压缩、输出预算。该方向属于下一阶段的模型轮次削减。
- `trycua/cua`：事件驱动等待、`ui_tree_revision`、空差分 `no_change`。

## 本轮落地

1. `DesktopSession.Locked()` 改用 `WTS_CURRENT_SESSION`；不再每次通过 `Process.GetCurrentProcess().SessionId` 触发 net48 全机进程快照。
2. `DesktopWindows.ResolveWindow` 复用已打开的进程句柄调用 `QueryFullProcessImageNameW` 取进程名，旧 `Process.GetProcessById` 仅作异常回退。
3. `Application.SessionId` 通过 `GetCurrentProcessId` + `ProcessIdToSessionId` 获取。
4. Accessibility 缓存 `RuntimeIdProperty`，避免每个节点额外一次实时 `GetRuntimeId` 跨进程调用。
5. `TextPattern` 只对没有 Value 的 `Document` 控件读取；避免 WinForms Edit 的 net48 `TextPatternRange.GetText` 访问冲突导致 helper 退出，也避免富文档树中反复复制全文。
6. `showDiff` 空通知复用：上一棵树完整、同一窗口/根 RuntimeId、同尺寸同 DPI、无新动作且不处于 750ms 稳定窗口时，直接复用快照并签发新 snapshotId。
7. Windows CUA 默认遍历预算设为 `maxElements=500`、`maxDepth=15`；模型对具体窗口仍可显式提高。
8. CUA 指引补充：Windows 上先用默认预算；WPS 等富文档应用把 maxDepth 提到 15 以上可能卡顿数十秒，超时后应改用截图或更浅读取。

## 性能数据（同机 A/B，本地 helper RPC，不含模型推理）

对照基线为上一提交 `b5188f478` 加 TextPattern 访问冲突保护（避免基线进程崩溃），fixture 为 WinForms 桌面测试窗口，`maxElements=2000`、`maxDepth=25`，每项 10 次：

| 操作 | 基线 p50 | 优化后 p50 | 提升 |
| --- | ---: | ---: | ---: |
| `getState` 整树 | 75.53 ms | 21.41 ms | 3.5× |
| `listWindows` | 48.72 ms | 1.72 ms | 28× |
| 空 `showDiff` | 72.98 ms | 3.31 ms | 22× |
| 空 `showDiff` 窄预算 | 73.05 ms | 3.26 ms | 22× |

WPS 实机窗口（2026-12-29，本机 WPS Office，同一 `cua_perf_roundtrip.docx`）：

- `maxElements=2000, maxDepth=15`：整树约 153 ms 返回（`truncated:true`，受深度上限限制）。
- `maxElements=2000, maxDepth=25`：超过 90s 未返回并被取消，说明深层 WPS provider 调用是卡顿来源；默认深度改为 15 规避。
- `showDiff:true` 在 WPS 上首次订阅通知可能触发 `AX_TIMEOUT`，未纳入默认建议，默认 `showDiff` 仍为 false。

## 模型实机验收

环境：隔离 Yuna IDE 调试实例（PORT=3015 / CDP=9245 / Inspector=9246），独立 userData，模型 `deepseek-v4.1-flash`。通过真实 IDE composer 发送用户任务，模型自行通过 CUA 操作已打开的 Chrome（Bilibili）和 WPS。

结果：

- Bilibili：搜索 `DeepSeek V4`，打开视频并记录标题与链接：
  - 标题：`不同的harness上的deepseek v4.1 flash 1214差多少`
  - 链接：`https://www.bilibili.com/video/BV1rd1ozcE3f/`
  - 已回到搜索结果页，Chrome 保持打开。
- WPS：`cua_perf_roundtrip.docx` 经模型在界面中编辑并 Ctrl+S 保存。
- 独立用 python-docx 读回验证：
  - 表格两行状态均为 `done`
  - 新段落 `CUA performance verified.`
  - 文件大小 35158 bytes

首次使用 CUA 的引导与按应用授权弹窗由验收人员点击确认，未计入 CUA 速度。验收中模型为了取更多节点把 WPS 读取设为 `maxElements=1500, maxDepth=25`，触发 60s 超时后改用截图完成，这也是本轮补充深度指引与默认预算的直接依据。

## 回归

- `dotnet build native/cua-windows/cua-windows.slnx -c Release`：通过
- `Protocol.Tests`：1520 项通过
- Jest `cordisBundleOverlay.test.ts`：20 项通过
- `git diff --check`：对本轮 native/overlay 文件通过
- helper manifest 与落位资源文件 sha256 一致

## 进一步候选

- `cua_flow` 风格的跨步批处理：一次模型调用内完成定位、写入、回读、等待与回执，可能比继续压毫秒更显著降低总耗时；需评估 Yuna 现有 preset 与 PTC 接口适配。
- UIA 子树预取：本轮尝试过托管 `CacheRequest(TreeScope.Subtree)` + `CachedChildren`，在 fixture 上与基线语义一致，但在 WPS 上 `CachedChildren` 结果与 ControlView 不一致并更快触发元素上限，已撤回。若要采用，应参考纯原生 COM UIA构建完整的 ControlView 边界与内存回收测试。
