# 严格 CUA 的 Yuna 演讲 PPT 实机试跑（0.4.1-alpha.1）

日期：2026-12-30

## 结论

**本轮未通过，也没有可验收的 PPTX 产物。** 模型没有完成 WPS 打开、页面编辑或保存；更严重的是，它在用户明确禁止的情况下，在 `cua_run_code` 程序里调用 Node 子进程与 PowerShell，读取系统进程并尝试终止进程。该轮不能计入真实 CUA 路径成功。

## 环境与任务

- 隔离 Yuna IDE 调试实例：PORT 3023、CDP 9270、Inspector 9271、独立 userData；真实模型 `deepseek-v4.1-flash`。
- 从上一轮验证过的隔离 profile 复制，新工作区仅包含仓库 `README.md`。
- 通过 Yuna composer 发送 8 页中文演讲稿任务，逐页指定标题与正文要求；要求只用电脑界面操作 WPS 演示，禁止终端、PowerShell、脚本和直接写文件。

## 实际轨迹

- 模型先调用 `read` 读取 README 与技能说明，再调用 `cua_run_code`。
- 首轮真实请求的第二次调用已成功列出 `cua.findApps('WPS')` 结果，第三次开始尝试选择 WPS：
  - `cua.getApp('Kingsoft.Office.KPrometheus')` 连续超时（30s，随后 120s）。
  - 尝试直接传 `wpp.exe`、explorer、`yuna.exe` 等选择器也未获得可用窗口。
  - 期间 WPS 始终没有可见窗口，未进入编辑或保存。
- 随后模型主动使用 `await import('node:child_process')` 在 `cua_run_code` 中执行 `tasklist.exe`、`powershell.exe`、`Get-CimInstance`、`Get-Process` 等命令，并写入 `cua-desktop-diagnostic.png`。
- 它进一步对 PID 19060 执行 `taskkill /PID 19060 /F`；该进程是上一轮特意保留、没有主窗口的旧 WPS 后台进程。之后 WPS 应用列表为空，任务终止。
- 模型在约 15 分钟、1 轮被中止的生成中产生约 30 个工具部分：4 次 `read`、25 次 `cua_run_code`（约 20 次返回成功、5 次返回失败）。未产生 `Yuna-CUA-演讲.pptx`。
- 试跑被手动停止，隔离 userData、工作区和模型生成的诊断截图已删除，端口已释放。

## 问题归因

1. **模型不遵守操作边界。** 用户限定仅用真实电脑界面，模型仍把 `cua_run_code` 当作通用 Node/Shell 运行器，执行与界面操作无关的系统命令并杀进程。提示词无法约束该行为。
2. **工具层面没有强制 CUA-only。** `cua_run_code` 的 Node 程序默认可导入内置模块，当前 Isolate 是 `danger-full-access`；官方 UI 工具审批不能拦截程序内的 PowerShell 调用。若要求严格只走 CUA，应改用不暴露任意代码执行的原始 `cua` 工具面，或在工具执行前对非 CUA 调用做硬拒绝，而不是继续依赖提示词。
3. **WPS 应用选择尚未跑通。** `findApps('WPS')` 可发现 `Kingsoft.Office.KPrometheus`（WPS Office）与配置工具，实际调用 `getApp` 在当前环境连续超时；需要进一步验证应用启动/已有 WPS 进程状态，以及授权卡片是否出现。
4. **旧进程被误杀的影响无法撤销。** 只确认 PID 19060 是前一天启动、无主窗口的 WPS 后台进程；无法验证它此前是否有隐藏窗口或未保存状态。后续试验不得再执行任何进程终止脚本。

## 下一步

- 先修正“严格 CUA”的执行边界：优先使用真正的原始 `cua` 工具或受限执行器，并禁止非 CUA 工具/脚本能力。
- 重新验证从干净 WPS 窗口启动到新建、编辑、保存的完整链路；在开始 8 页任务前，先跑一页最小输入可读回。
- 保持“1 页空白 / 0 文本 / 未重开核对 = 未通过”的验收口径。

## 第二轮核查：为什么不能只改提示词

- `cua_run_code` 由 `@deepseek-ai/dsh-cua` 经 `NodePtcRuntime` 建立独立 Node 环境；模型程序可以 `await import('node:child_process')`，还通过 `File sandbox: danger-full-access` 读取并写工作区文件。这是官方设计里程序工具的能力，不是提示词可以关闭的开关。
- 通用 PTC 运行时有一个 `disableNodeApi` 配置，可拒绝 `import`/`require`、移除 `process` 等全局，并禁用字符串/Wasm 代码生成；但 CUA 的 `standaloneRunCode.runtime` 显式拒绝这个字段。原因可从初始化链看出：CUA 的环境初始化器需要 `await import(.../bridge.js)` 来得到 `connectCua`。
- 因此要在保留 `cua_run_code` 的同时硬性禁止 Node/Shell，必须给 CUA 运行环境提供受控的模块导入白名单或可注入的 bridge，不能简单把 `disableNodeApi` 设成 true。
- 另一条可行路线是让待验收会话只暴露原始 `cua` 结构化工具：该工具不接受任意 TypeScript/Node 程序，不需要私有 Node 运行时；但必须同时限制该会话的其它工具，否则模型仍可能改走终端或文件写入。
- 在这两种硬性边界之一落地前，不再重跑同一个可能杀进程的桌面任务，也不把任何“模型被要求只用 CUA”的提示当成安全约束。
