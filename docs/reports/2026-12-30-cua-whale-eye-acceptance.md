# 在 Yuna IDE 中安装并试用 dsh-whale-eye

- 日期：2026-12-30
- 插件：`dsh-whale-eye@0.7.2-OB`（来源：npm `dsh-whale-eye`；仓库 `GuyeQiuchen/dsh-whale-eye`）
- 安装位置：隔离 Yuna IDE 的 `userData/yuna-plugins/dsh-whale-eye`，通过 IDE 自己的 `plugins:startInstall` / `plugins:installJob` 管线以 `scope=user` 安装；插件状态 `enabled: true`
- 最终有效产物：[2026-12-30-yuna-cua-whale-eye-multimodal-repeat.pptx](./artifacts/2026-12-30-yuna-cua-whale-eye-multimodal-repeat.pptx)
- 大小：79,593 bytes；SHA-256：`bdbd7cac2099fc477e2607453422eda8a73fc89b4fe7ac315985b76603401890`
- 结论：**whale 已真实安装并加载到 Yuna IDE，并在真正启用多模态的重复试验中完成 8 页 PPT。** 有效视觉轮 **85 次 `whale` 调用、11.1 分钟**；相对第 6 轮 93 次/12.6 分钟、第 7 轮 97 次/13.4 分钟，首次在调用数和耗时上同时下降。仍只有一轮有效视觉 whale 结果，不能视为稳定通过。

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

## 多模态必须按“本轮实际请求”验真

- 第一次 whale 轮（20:32:40 → 20:43:53）结束时，配置文件多模态为 true、界面也不显示“不支持图片输入”，看起来应处于视觉模式。但在后续重启/新会话的复验中发现 `doStream` 请求 **`images=0`**，模型在推理里也抱怨只拿到了截图路径。因此 **20:32 的 102 次/11.2 分钟 whale 数据只能视为文本模式（或非视觉模式），不能用于“多模态 + whale”效果对照**。
- 重启后的行为观测：设置文件 `multimodalByModelId[entryId]=true` 且 UI 提示消失，并不保证当前新会话的运行时模型 capability 为 true；第一次有效请求仍是 `images=0`。在**当前要运行的页面/线程**把该模型的“多模态模型”开关重新关→开，随后新建会话，第一条含 `whale.observe` 的请求才出现 `images=1`。
- 另一个复验细节：重新切换后如果不再换线程，图片会生效；在“模型已切换、随后停止→新会话”的路径上又回退为 `images=0`。因此验收必须在本轮真正发出的请求日志里看到 `images>0`，不能只看设置文件、模型名称或 UI 勾选。
- 有效视觉轮（21:05:19 → 21:16:27）的模型请求：总 `doStream` 84 条，**83 条带图**，最后一条 `images=2`。唯一不带图的第 1 条是首次 `whale.observe` 之前（本来没有截图可带），证明后续视觉输入确实生效。

## 有效视觉轮轨迹

- 21:05:19 → 21:16:27，约 **11.1 分钟**；1 条用户消息、1 条 assistant 最终记录、未人工停止或改内容。
- 用户提示明确要求使用刚安装的 `dsh-whale-eye` 插件（专项试用，不是无偏好的自然任务）；没有给底层方法名、参数、截图坐标或调用顺序。
- **85 次工具调用全部为 `whale`**，没有 `cua` 或其它工具：
  - help 4、observe 14、click 27、type 24、key 15、app 1。
- 1 次结果级失败（工具外壳仍返回 success）：`click` 滚动查找 3 次仍未找到目标“新建幻灯片”，模型随后自行恢复。最终记录的 `success===false` 次数为 0。
- 已有 WPS 进程在试验前残留多个旧标签页/未保存文稿；最终使用通过真实 Ctrl+N 建出的空白“演示文稿4”（已截图核对是 1/1 页空白封面）。这比第 6 轮的干净标签环境更嘈杂，但本次仍然完成。
- 模型用 whale 录入 8 页并另存为 `Yuna-CUA-演讲.pptx`；之后关闭并从完整路径重新打开，最终回复逐页报告 8 页内容。
- 独立只读校验：ZIP 完整、8 张幻灯片、每页 2 个 shape；8 页标题与正文均符合要求，未调整默认版式。

## 与之前轮次对照

| 轮次 | 可用桌面工具 | 是否收到截图 | 用户消息→最终回复 | 总调用 | 实际桌面操作 |
|---|---|---|---:|---:|---|
| 第 6 轮 | `cua`（whale 未安装） | 多模态未开启 | 12.6 分钟 | 93 | 93 次 `cua` |
| 第 7 轮 | `cua` | 开启；87/93 请求带图 | 13.4 分钟 | 97 | 97 次 `cua` |
| 第 8 轮（非视觉） | `cua, whale`，要求使用 whale | `images=0`，未生效 | 11.2 分钟 | 102 | 100 次 `whale` + 2 次 `cua.getCapabilities` |
| **第 9 轮（有效）** | `cua, whale`，要求使用 whale | **83/84 请求带图** | **11.1 分钟** | **85** | **85 次 `whale`** |

- 有效视觉轮相对第 6 轮：调用 93 → **85**（少 8 次，约 9%），耗时 12.6 → **11.1 分钟**（少 1.5 分钟，约 12%）。
- 相对第 7 轮：调用 97 → **85**（少 12 次，约 12%），耗时 13.4 → **11.1 分钟**（少 2.3 分钟，约 17%）。
- 第 8 轮文本模式 whale 的 102 次 / 11.2 分钟与有效轮相近但调用多 17 次；不能作为“多模态”数据。其 102 次分解：`whale` 100 次（help 10、observe 10、click 30、type 24、key 13、app 11、advanced 2）+ `cua.getCapabilities` 2 次；3 次结果级失败，10 次 help 学习插件 API。
- 工具动作粒度更大（`type` 可带坐标自动聚焦、`click` 可按文字/控件引用、动作会带画面回执）；有效视觉轮 help 从 10 降到 4，observe 从 10 到 14。
- 两组都仍是单次工程验收，提示不同（第 6/7 轮没有点名插件，且给了较多步法提示；第 9 轮明确要求插件并去掉具体步法），WPS 标签状态也不同，不是控制变量实验；要证明稳定提升还需要更多交替重复。
- 初版验收预设没有 `dsh-tool-skill`；模型只见到 cua/whale 的 schema，在自然任务里前 11 次调用全选了 `cua`。后续恢复 Skill 链路的试验见下节。

## 恢复 DSH Skill 目录后的自然选择试跑

- 给 `cua-acceptance` 加回 `@deepseek-ai/dsh-tool-skill`，最终允许名单扩为 `cua, whale, skill`，并把 `skill` 放入 `ESSENTIAL_TOOL_NAMES`；没有挂 `skill-filesystem`，不暴露本地文件 skills。
- 启动日志最终为 `turn tools: cua,skill,whale`。另用一条“只列可用 skill、不调用工具”的对话探测，模型复述目录里确有 `whale-eye-fast`（连同 `computer-use`、`diagnose-windows-sandbox-acl`）。
- 随后新会话发送完整 8 页自然任务，**不点名任何工具或插件，也去掉之前的操作提示**。模型先调用 `skill(name="computer-use")`，随后用 `cua.getApp/listWindows/getState/screenshot/click/paste` 开始编辑；它没有加载 `whale-eye-fast`。观察到已开始编辑封面后停止试验，未让它跑完，所以不给这轮计算耗时或最终产物统计。
- 这证明 Skill 目录恢复本身仍不足以让模型主动选择 whale：`computer-use` 是更广的通用电脑操作 Skill，内容明确要求 Use cua，模型先加载了它；`whale-eye-fast` 是另一个并行候选。DSH 没有自动优先级/router，工具说明与 Skill 目录不会自动消除这种语义重叠。
- 仍需要产品层二选一：把增强器做成唯一激活的 CUA provider，或加明确的跨工具偏好规则/用户选择；仅在安装后堆两个工具+两个技能不够。

## 给 Yuna 产品的启示

1. `dsh-whale-eye` 的高层动作已跑通并缩短有效任务：85 次调用中有 27 次 click、24 次 type、15 次 key、14 次 observe。首次使用仍有 4 次 help，恢复失败 1 次；建议把 `whale-eye-fast` 操作协议随工具一起暴露或提供最小入门示例。
2. Yuna 需要同时维护“最终工具白名单”和 xdev `ESSENTIAL_TOOL_NAMES` 两处显式放行；验收必须看 `turn tools` 日志，而不是插件安装状态。后续插件不能靠手工加名字扩展，至少应让已注册插件工具默认可见，并保留 `dsh-tool-skill` 发现链路。
3. **多模态配置存在“设置持久化但运行时未应用”的明显问题**：新开会话/重启后要重新切换才能生效。这应作为产品缺陷另开修复；严格验收必须记录本轮请求的真实 `images` 计数，不能把 `images=0` 的轮次当成多模态结果。
4. 安装的 `dsh-whale-eye` 只保留在这个隔离 IDE 测试 profile；没有进入仓库源码/依赖，也没有残留到 DSH desktop profile。
