# Q1/Q2 · H1/H2 · AP1/AP2/AP7 补齐验收证据

> 分支：`port/omp-fix-qha`
> 基线：`0feffc90e`
> 环境：Windows 11 / Node `v24.13.0` / pnpm `10.28.2`
> 日期：2026-11-18

## 1. 交付一览

| 缺口 | 结果 | 关键落点 |
|---|---|---|
| Q1 会话包导出/导入无用户入口 | 已补 | yuna 设置页新增「会话传输」，导出/导入均走 `IdeSessionPackRpc` |
| Q2 外部会话列表/导入无入口 | 已补 | 同一面板内 Claude/Codex 只读列表 + 单条导入 |
| H1 duck 是停段回队首 | 已修 | CoreAudio 进程增益避让 + 队列只调增益，不重播；新增 duck/unduck RPC 与避让音量设置 |
| H2 Kokoro 分片 WAV 独立进程 | 已改 | 合成仍分片，播放改为 SSE + AudioContext 连续 24kHz PCM；无订阅者回落 WAV |
| AP1 `session/new` 固定空 MCP 列表 | 已修 | 平台启用中的 MCP server 随 `session/new|load|fork` 下发，启动窗口按声明集合收敛 |
| AP2 非表单 elicitation 直接取消 | 已修 | 不可投影请求转文本回退表单，保留完整文案与链接 |
| AP7 未用真实外部宿主验收 | 已补 | 真实 `opencode acp` 完成 initialize/session/new/prompt/close |

## 2. Q1/Q2 会话包与外部会话入口

- 设置页新增一级导航 `sessionTransfer`（「会话传输」），挂载 `SettingsSessionTransferPanel`。
- 导出：线程 id / 工作区键 / 标题默认取当前会话，可选 tar 或 `.ypack`，按钮请求期间 loading，成功显示文件路径，失败显示可读原因。
- 导入：文件名输入 + 工作区键随请求下发；`.tar` 解包到本地会话，`.ypack` 解包后把载荷 entries 真正写入本地会话存储，成功后回显本地线程 id。
- 外部会话：来源选择、刷新列表、逐条导入；workspace key 缺失时给出可操作提示。
- 渲染层请求统一走 `useRequest`（`features/yuna/apis/sessionPack.ts`）。

测试：

```bash
pnpm exec jest \
  src/renderer/packages/ide/src/features/yuna/components/settings/sessionTransfer/__tests__/SettingsSessionTransferPanel.test.tsx \
  src/renderer/packages/ide/src/features/yuna/types/__tests__/settingsNavRedirect.test.ts \
  src/main/utils/aiRuntime/ide/session/__tests__/sessionPackRpc.test.ts \
  src/main/utils/aiRuntime/ide/session/__tests__/sessionPackStorage.test.ts \
  src/main/utils/aiRuntime/ide/session/__tests__/q7SessionTransferAcceptance.test.ts \
  --runInBand
```

结果：全部通过；面板 7 个用例覆盖默认值回填、导出 RPC、失败提示、外部列表刷新与导入、缺文件名/缺工作区键拦截、`.ypack` 还原成功回显；RPC 9 个用例覆盖 `.ypack` 还原落库、缺 workspaceKey 拒绝、tar 解包与附件/blob 恢复。

## 3. H1 真实音量避让与首包

- `streamingPlaybackQueue.duck()` 不再停止当前段并放回队首，改为调用宿主 `setGain()`；`unduck()` 恢复满增益，当前段不重播。
- Windows 下通过 CoreAudio 会话级音量调整目标播放进程增益（`audioSessionGain.ts`），系统朗读与 WAV 播放进程均被覆盖。
- 新增 `IdeVoiceDuck` / `IdeVoiceUnduck` RPC；设置页新增「避让音量」（0-100%，默认 25%）。
- 听写/插话入口已接线：`useVoiceConversation.start()` 先调用 `IdeVoiceDuck` 避让当前朗读，录音结束/取消/申请失败统一调用 `IdeVoiceUnduck` 恢复；ChatComposer 不再在开始听写时直接停止播放。
- 连续 PCM 链路通过 GainNode 实时调整；系统/流式链路通过进程/队列增益调整。

首包实测（受控本地音频）：

```bash
pnpm exec jest src/main/utils/aiRuntime/ide/voice/__tests__/voiceFirstPacket.test.ts --runInBand --forceExit
```

- 测量方式：测试生成本地 24kHz 单声道 0.5s 静音 WAV，调用真实平台播放入口并打点；计时起点为播放调用发起，终点为播放进程启动/首包可下发，不包含扬声器物理起播与人耳感知延迟。
- 实测：本轮复测 **8.7ms**（此前同环境多次运行 7.2–8.4ms，均远低于 1.5s 预算）。
- 边界：未接入真实扬声器做人耳起播测量；非 Windows 平台只能使用渲染层 PCM GainNode 避让，系统 TTS 进程级增益返回未应用。

Windows CoreAudio 真机开关验证（opt-in）：

```bash
$env:YUNA_AUDIO_GAIN_E2E='1'
pnpm exec jest src/main/utils/aiRuntime/ide/voice/__tests__/audioSessionGainAcceptance.test.ts --runInBand --forceExit
```

- 方法：PowerShell 拉真实 `System.Media.SoundPlayer` 循环播放本地 WAV，轮询到该进程音频会话出现后，调用 `setProcessAudioGain(pid, 0.25)` 与 `setProcessAudioGain(pid, 1)`。
- 实测：两步均返回 `true`，用例通过（本机 Windows 11）；无真实播放进程或非 Windows 时用例显式 `skipped`。

## 4. H2 Kokoro 连续 24kHz PCM

- 新增 `pcmStreamHub`：主进程按 `start/chunk/end/stop/gain` 帧广播。
- 新增 `GET /ide/voice/pcm-stream`（SSE），渲染层 `usePcmVoiceStream` 全局订阅。
- 渲染层 `PcmStreamPlayer` 使用 `AudioContext` + `GainNode`，分片按时间线连续排程；重复 `start` 保留既有时间线，不切断上一片。
- Kokoro 保留分句合成：有订阅者时把 Float32 PCM 直接推送，不再写临时 WAV/起独立播放进程；无订阅者或推送失败时回退既有 WAV 分片。
- 停止/新一段朗读会清空渲染层 PCM 队列，避免跨段残留。

测试：

```bash
pnpm exec jest \
  src/main/utils/aiRuntime/ide/voice/__tests__/pcmStreamHub.test.ts \
  src/main/utils/aiRuntime/ide/voice/ttsEngines/__tests__/kokoroTtsEngine.test.ts \
  src/renderer/packages/ide/src/features/yuna/utils/__tests__/pcmStreamPlayer.test.ts \
  src/renderer/packages/ide/src/features/yuna/hooks/__tests__/usePcmVoiceStream.test.tsx \
  --runInBand --forceExit
```

结果：18 个用例通过；覆盖连续时间线、增益、停止、PCM 订阅、Kokoro 推送与 WAV 回退。

真实 Kokoro 模型：本机 `userData/local-models/tts` 未安装 Kokoro-82M，**真实推理 skipped**；本轮以注入 pipeline 验证分片合成到连续 PCM 的完整链路，未宣称真实模型已运行。

## 5. AP1 ACP MCP 声明与启动窗口

- `buildAcpMcpServers` 把平台启用中的 stdio/sse/streamableHttp server 投影为 ACP 声明，跳过内置 inMemory 与非法配置。
- `session/new`、`session/load`、`session/fork` 均携带该声明列表。
- `startAcpMcpStartup` 支持声明 server id 集合，启动窗口只等待同批 server；窗口到期转后台，会话关闭仍会关闭迟到连接。
- 声明集合与启动窗口共用单一筛选规则 `isAcpMcpServerExposed`（`isActive !== false`、非 `isBuiltin`、非 `inMemory`），避免两套规则漂移。
- 测试覆盖：声明投影、`session/new`、`session/load`、meta 恢复、窗口只等待声明项、单一筛选规则边界。

```bash
pnpm exec jest \
  src/main/utils/codeCliAcp/__tests__/acpMcpServers.test.ts \
  src/main/utils/aiRuntime/mcp/__tests__/acpMcpStartup.test.ts \
  src/main/utils/codeCliAcp/__tests__/connection.test.ts \
  --runInBand --forceExit
```

## 6. AP2 elicitation 文本回退

- 非 form 模式（url 等）或表单无法投影时，不再直接 `cancel`。
- 只要存在文案或链接，就生成文本回退表单：`message` 保留完整原文/链接，字段 `response` 允许用户补充说明并回传。
- 完全无文案与地址时才取消；协议级测试同时覆盖 url 回退与用户提交。

```bash
pnpm exec jest \
  src/main/utils/codeCliAcp/__tests__/acpElicitationCore.test.ts \
  src/main/utils/codeCliAcp/__tests__/connection.test.ts \
  src/main/utils/codeCliAcp/__tests__/service-elicitation.test.ts \
  --runInBand --forceExit
```

## 7. AP7 真实外部宿主

- 新增 `acpRealCliE2E.test.ts`：不使用注入 IO，直接 spawn 本机真实 CLI。
- 本机可用 `opencode 1.19.4`（ACP 入口 `opencode acp`）。
- 实测结果：
  - `initialize` 返回 `protocolVersion=1`，声明 `loadSession=true`、`sessionCapabilities.close/fork/list/resume`。
  - `session/new` 返回真实 `sessionId`。
  - 设置 `YUNA_ACP_REAL_PROMPT=1` 时执行真实 prompt，返回 `stopReason=end_turn`，收到真实 update 事件。
  - `session/close` 正常完成，进程被回收。
- 测试默认执行 initialize/session/new/close；真实 prompt 需显式环境变量，避免无意产生模型调用。

```bash
YUNA_ACP_REAL_PROMPT=1 pnpm exec jest \
  src/main/utils/codeCliAcp/__tests__/acpRealCliE2E.test.ts \
  --runInBand --forceExit
```

结果：真实链路 18.3s 通过（含 prompt）。

Headless 真实宿主：本机 `127.0.0.1:6800` 无 aria2 RPC，无法启动真实下载引擎，**真实 Headless 宿主 skipped**；MDXP 语义仍由既有真实 HTTP/SSE 测试覆盖，未以注入桩宣称真实 aria2 宿主。

## 8. 门禁

```bash
pnpm run typecheck
pnpm run rules:check
pnpm exec eslint <本次改动文件>
pnpm exec jest <本次相关测试> --runInBand --forceExit
```

结果：
- 全量类型检查通过。
- `rules:check` 通过（规范源、依赖放置、注释脱敏）。
- `docs:lint` 通过。
- 本轮相关 28 个测试套件 / 178 个用例通过，1 个 advisor 真实模型用例因无本机模型显式跳过；另有 Windows CoreAudio 真机用例在 `YUNA_AUDIO_GAIN_E2E=1` 下 1 套 / 1 条通过。
- 改动文件 ESLint 无告警。

## 9. 提交

| 提交 | 内容 |
|---|---|
| `92d61533c` | Q1/Q2 会话包与外部会话设置入口 |
| `91c2640c1` | H1 真实音量避让与首包测量 |
| `dba3ed178` | H2 Kokoro 连续 PCM 流播放 |
| `f0418b307` | AP1 平台 MCP server 注入会话创建 |
| `d38e2af6f` | AP2 不可投影 elicitation 文本保留 |
| `5d6b2c5d9` | AP7 真实外部 CLI 宿主验收 |
| `1c9bc39cd` | H2 连续分片时间线修正 |
| `b8e32600f` | 设置导航白名单数量断言同步 |
| `0d6cfe058` | 复审残余：`.ypack` 还原、duck 接线、AP1 规则收敛、M5 稳定键、L4/P10/M8/E12 证据 |
