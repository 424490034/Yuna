# 在 Yuna IDE 中安装并试用 dsh-whale-eye

- 日期：2026-12-30
- 插件：`dsh-whale-eye@0.7.2-OB`（来源：npm `dsh-whale-eye`；仓库 `GuyeQiuchen/dsh-whale-eye`）
- 安装位置：隔离 Yuna IDE 的 `userData/yuna-plugins/dsh-whale-eye`，通过 IDE 自己的 `plugins:startInstall` / `plugins:installJob` 管线以 `scope=user` 安装；插件状态 `enabled: true`
- 验收产物：[2026-12-30-yuna-cua-whale-eye.pptx](./artifacts/2026-12-30-yuna-cua-whale-eye.pptx)
- 大小：79,593 bytes；SHA-256：`34e7cb8a24fb12497e18d85d2096bc40794a7fa8083c3856060c90fe65144e51`
- 结论：**whale 已真实安装并加载到 Yuna IDE，也完成 8 页 PPT 的桌面编辑、保存和重开**。本次为明确要求使用该插件的单轮验收：**102 次工具调用、11.2 分钟**；相比上一轮 97 次/13.4 分钟，耗时少 2.2 分钟但调用多 5 次。属于首次可用与轻微时间改善，尚不是受控稳定性结论。

## 安装与运行时接线

- 早先误装到当前 DSH 的 `desktop` profile，确认目标应为 Yuna IDE 后已用 `plugin_manager remove_bundle` 完全撤回。
- 重新在隔离 Yuna IDE（`YUNA_DEBUG_USER_DATA=...ide-whaleeye`）通过模型可用的 plugin manager API 安装。安装任务 `ca1d3d94-7865-459d-94ab-4eb2c0fc1ad8` 从 `queued → resolving → materializing → succeeded(done)`，未要求额外的源码构建许可。
- 实例日志：`cordis 接入完成 … dsh-whale-eye: ok=true active=true`；`plugins:getState` 的条目的 `enabled=true, version=0.7.2-OB`。
- 已安装并不等于模型可见。首次试验中 `official tools` 有 `whale`，但 `turn tools: cua`。原因有两层：
  1. 严格验收最终过滤只保留 `cua`；
  2. 即使把 `whale` 加进最终过滤，xdev 的 `topTools` 仍会在更早一步把它裁掉（`prefilter tools` 无 whale）。
- 经用户确认后，仅增加 `whale`，仍排除 `cua_run_code`、`cua_flow`、终端与文件工具：
  - `cuaAcceptanceToolFilterCore.ts` 白名单为 `{cua, whale}`；
  - `ideToolLoadModeCore.ts` 的 `ESSENTIAL_TOOL_NAMES` 加入 `whale`，避免被 xdev 设备发现门槛隐藏。
- 最终启动日志已确认：`official tools: ...whale...`，`prefilter tools: ...cua...whale...`，`turn tools: cua,whale`。两者缺一，模型都看不到插件。

## 本轮轨迹

- 20:32:40 → 20:43:53，约 **11.2 分钟**；1 条用户消息、1 条 assistant 最终记录、未人工停止或改内容。
- 模型被用户明确要求使用 `dsh-whale-eye` 插件（属于插件专项试用，不是无人为偏好的自然任务）。提示词没有给底层方法名、参数、截图坐标或调用顺序。
- 共 **102 次工具调用**：
  - `whale` 100 次：help 10、observe 10、click 30、type 24、key 13、app 11、advanced 2；
  - `cua.getCapabilities` 2 次（能力探测，不是桌面操作）。
- 102 条工具结果的 `success` 字段均为 true；按结果文本仍有 3 次结果级失败，模型都自行恢复：
  - 未找到目标“空白演示”；
  - 控件 `U39` 来自旧窗口（当前前台是“另存为”）；
  - 未找到目标“仅一次”。
- 已有 WPS 窗口在最终轮前因前几次尝试保留了多个旧标签和一个未保存的“演示文稿2*”；这是本轮的不利因素，增加了 tab/焦点与重新打开时的干扰。最终轮使用新空白“演示文稿3”。
- 模型用 whale 录入了 8 页并另存为 `Yuna-CUA-演讲.pptx`，之后关闭并从完整路径重新打开，最终回复逐页报告 8 页内容。
- 独立只读校验：ZIP 完整、8 张幻灯片、每页 2 个 shape；8 页标题与正文均符合要求，未调整默认版式。

## 与前两轮对照

| 轮次 | 可用桌面工具 | 用户消息→最终回复 | 总调用 | 实际桌面操作 |
|---|---|---:|---:|---|
| 第 6 轮 | `cua`（多模态未开启） | 12.6 分钟 | 93 | 93 次 `cua` |
| 第 7 轮 | `cua`（多模态已开启） | 13.4 分钟 | 97 | 97 次 `cua` |
| 第 8 轮 | `cua, whale`，要求使用 whale | **11.2 分钟** | **102** | 100 次 `whale`，2 次 `cua` 能力探测 |

- whale 首次尝试的特点是：动作粒度更大（`type` 可带坐标自动聚焦，`click` 可按文字/控件引用，动作会带画面回执），因此比上一轮 **少 2.2 分钟（约 16%）**，但 `help` 学习插件 API 及恢复失败点了 10 次，**总调用反而多 5 次**。
- 两组都只用自然语言任务，但提示内容、初始 WPS 标签状态和工具集不同；这是单次工程验收，不是控制变量实验，不能据此断言插件把所有任务都提速。下一步至少需要干净空白、重复 2–3 次并与同样提示的 cua 轮交错验证。
- 自然任务测试里（两工具都可见但不点名插件），模型前 11 次调用全部选了 `cua`；因此**插件安装成功不等于模型会自发选择它**。要让官方会话稳定用上，还需要在技能/tool 描述或路由偏好里让它更容易浮到模型前面。

## 给 Yuna 产品的启示

1. `dsh-whale-eye` 的真实价值已经被验证：它不是一个提示词，而是把截图投影、控件引用、文字/坐标点击、键入、快捷键、应用切换和动作回执做成一个高层 `whale` 工具。8 页任务里 100 次调用中有 30 次 click、24 次 type、13 次 key、10 次 observe。
2. 它的操作负担是“学 API + 高层调用”而不是“少调用”；首次使用 10 次 help 是显著成本。适合把 `whale-eye-fast` 技能/操作协议随工具一起暴露或在提示里提供最小入门示例。
3. Yuna 目前需要同时维护“最终工具白名单”和 xdev `ESSENTIAL_TOOL_NAMES` 两处显式放行。这是插件接入容易踩的坑；验收必须看 `turn tools` 日志，而不是插件安装状态。
4. 安装的 `dsh-whale-eye` 只保留在这个隔离 IDE 测试 profile；没有进入仓库源码/依赖，也没有残留到 DSH desktop profile。
