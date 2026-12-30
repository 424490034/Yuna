# CUA 严格验收专用预设

日期：2026-12-30

## 目的与边界

仅用于隔离的 Strict CUA 验收会话：模型只拿到官方原始结构化 `cua` 工具，以及在已安装时放行的真实 CUA 增强插件 `dsh-whale-eye` 的 `whale` 工具，另保留只读的 `skill` 加载器用于 DSH 标准的插件 Skill 目录。不能调用 `cua_run_code`、终端、文件写入或其它助手工具。普通实例不加载、不注册、不切换这个预设，主会话默认仍是 `standard`。

## 启用方式

只在隔离验收实例中设置环境变量：

```powershell
$env:YUNA_CUA_ACCEPTANCE_PRESET = '1'
```

然后用独立 `PORT`、CDP/Inspector 端口、独立 userData 和测试工作区启动该实例。未设置该变量的正常实例：

- `preset-cua-acceptance` 不进入组合行；
- `agent-preset-registry` 仍为 `default: standard`；
- 原有会话、工具面与 CUA 配置不变。

设置后才会：

1. 在 overlay 追加隐藏预设 `cua-acceptance`，只含基础提示/压缩插件、`tool-cua(exposedTool: cua)` 与 `@deepseek-ai/dsh-tool-skill`。不挂 `skill-filesystem`，只让已安装插件通过 `ctx.skills.register` 贡献的运行时 Skill 进入目录。
2. 主会话第一次构建工具集时显式挂载 `cua-acceptance`，此后该线程的 `composedPreset` 为 `cua-acceptance`。
3. 最终模型工具集只保留 `cua`、已注册的 `whale` 与只读 `skill`（`dsh-whale-eye` 未安装时没有 `whale`）；官方注册面里同时出现的 `job_output`、`job_list`、`job_kill`、`cua_flow`、`cua_run_code` 均被移除。`dsh-whale-eye` 必须在隔离 IDE 自己的插件管理器里安装并确认 active，才可能注册 `whale` 与 `whale-eye-fast` skill。
4. `skill` 只能加载说明文本，不提供文件/终端/代码执行能力；它的作用是把 DSH 标准的 `<available_skills>` 目录和插件提供的使用协议还给模型，避免只凭一句工具 schema 就断言“模型不选新插件”。

这是**验收隔离开关**，不是普通用户的可视模式；不要在未隔离的实例中设置。

## 与已有功能的关系

- 不改 CUA provider、应用授权、截图、窗口/输入 API。
- 不改 `standard` 默认预设、默认模型、普通会话或设置页。
- `cua`、`whale`、`skill` 补入 `ESSENTIAL_TOOL_NAMES`：只在某个作用域真的注册了对应工具时保留其顶层位置；`standard` 仍暴露 `cua_run_code`，没有新增模型可见工具。
- `cua_run_code` 在普通会话中的行为不变；它仍可执行 Node 程序，因此本预设不是产品级安全边界，只是严格验收会话的工具面收缩。

## 实机验证结果

- 验收实例启动后日志：`official tools: job_output,job_list,job_kill,cua_flow,cua_run_code,cua`，随后 `turn tools: cua`；证明最终模型只拿到原始工具。
- 模型实际调用 `cua` 的 `getCapabilities/listApps/getApp/listWindows/getState/screenshot/click/performAction/pressKey` 等方法；验收轨迹没有出现过 `cua_run_code`。
- 首次运行曾因 WPS 首页后台点击误开“新建表格”、遇到 `FOREGROUND_DENIED` 而失败。随后预开 WPS Office 窗口、模型先 `activate` 再用 Ctrl+N 新建演示文稿后，最终在严格预设中完成 8 页并保存重开核对；详见 [严格 CUA 首次完整产物报告](../reports/2026-12-30-cua-strict-acceptance-result.md)。
- 第 4 轮成功只代表**功能闭环通过**：真实模型共发出 165 次 `cua` 调用、3 次工具失败，中途经人工两次停止纠偏，耗时约 20.6 分钟。还不能称为“流畅完成”，效率仍需优化。
- 第 6 轮在测试夹具预先打开空白演示文稿的前提下，用单条用户消息、无人工停止或续发，一次助手记录完成 8 页并重新打开核对：**93 次 `cua` 调用、12.6 分钟、3 次可恢复工具失败**。详见 [最终验收记录](../reports/2026-12-30-cua-strict-acceptance-result.md#第-6-轮最终验收单次连续完成)。
- 第 7 轮先核实并开启 `deepseek-v4.1-flash` 的多模态后再测：**97 次 `cua` 调用、13.4 分钟**，调用数/耗时没有改善，且出现最终回复已写入但前端继续显示“生成中”的收尾异常。详见 [多模态开启后的严格 CUA 复测](../reports/2026-12-30-cua-strict-multimodal-retest.md)。
- 隔离 Yuna IDE 的插件管理器已安装 `dsh-whale-eye@0.7.2-OB`，经用户确认把最终白名单和 xdev essential 都加入 `whale`。第 9 轮在**本轮线程实际重新切换多模态并看到 `images>0`** 后，用“使用刚安装的插件”的提示得到有效结果：**85 次调用全部为 `whale`、11.1 分钟、83/84 条模型请求带图**，生成/重开 8 页有效 PPTX。第 8 轮的第一次 whale 结果 102 次/11.2 分钟因 `images=0` 不计为多模态。详见 [dsh-whale-eye 验收报告](../reports/2026-12-30-cua-whale-eye-acceptance.md)。
- 第 10 次自然选择试验：把 `dsh-tool-skill`、`skill` 工具和目录补回本预设后，日志为 `turn tools: cua,skill,whale`，模型能复述 `whale-eye-fast` 在目录中；但无工具名的自然任务先加载 `computer-use` 并开始用 `cua`，未加载 `whale-eye-fast`。因此 Skill 发现链路是必需条件但不保证主动选 whale，仍需单一 provider 或跨工具偏好规则。该折线试跑未完成全部 8 页，因此未计入耗时对照。
