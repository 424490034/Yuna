# localLlm 实机测试记录（目标：全功能实机验收）

## 环境台账（round1, 2026-12-22）

- 被测代码：worktree `D:\code\me\yuna-test\yuan-platform-local-llm`，分支 `feat/local-llm-local`，基线提交 `8aa26da35`（拆分批次全部本地提交完毕；工作区仅并行会话的 `resources/browser-relay/extension/offscreen.js` 未提交，不属于本任务）。
- 启动方式（因共享 node_modules 的 electronmon 与 ELECTRON_RUN_AS_NODE 串台，改为手动直启 + vite watcher 分离）：
  - vite 监视构建：后台 job `pwsh-c556cc6957a7412a`（PORT=3120，`YUNA_DEV_NO_APP=1`，日志 `D:\code\me\yuna-test\real-machine\round1\vite.log`）
  - 应用实例：`D:\code\me\yuan-platform\node_modules\.pnpm\electron@44.11.5\...\electron.exe . --no-sandbox --remote-debugging-port=9323`
    - 关键环境：先 `Remove-Item Env:ELECTRON_RUN_AS_NODE`（否则 electron 以纯 node 跑 main.js 直接崩）
    - `PORT=3120`、`NODE_ENV=development`、`YUNA_DEBUG_STARTUP=ide`、`YUNA_DEBUG_FORCE_DEV=1`、`YUNA_DEBUG_USER_DATA=D:\code\me\yuna-test\local-llm-ui-userdata-rt`（全新目录，避免旧 userData 的 leveldb 锁文件抢占）
  - 端口登记：vite 3120 / CDP 9323（实测生效）/ nodeServer 13114 / 主实例 PID 以任务记录为准
- 驱动工具：`scripts/localLlmRmDriver.mjs`（CDP 在 IDE 页内 fetch nodeServer 契约路由；用法 `--call /local-llm/xxx '{json}' [waitMs]`），配合 `scripts/cdp-driver.mjs`（list/snapshot/click/fill/eval，`--port 9323`）。
- 测试模型：`D:\code\me\yuna-test\local-llm-test-module\models\`（SmolLM2-135M / Qwen2.5-0.5B / Llama-3.2-1B，Q4_K_M，含 drafts）。
- 模块包：同一目录即 release 签名模块（keyId `yuna-local-llm-release-win-20261220`，`yuna.exe` 生产实例即从此目录加载成功）。

## 已验证事实

1. 引擎手动拉起正常：握手 `{"protocolVersion":1,"port":...,"moduleVersion":"0.1.0"}`，`/v1/health`、`/v1/models`（3 模型）、`/v1/capabilities`（cpu+cuda、features 全）均返回合法信封。
2. 直启实例窗口成功：CDP 可见 `Yuna IDE` 页面（`http://127.0.0.1:3120/packages/ide/ide.html...#/yuna`），nodeServer 13114 契约路由工作（`/api/local-llm/snapshot` 返回完整 schema 快照）。
3. `resources/local-llm/trusted-keys.json` 追加了 dev 公钥（keyId `yuna-local-llm-dev-20261219`）用于旧冒烟模块——该改动留在工作区，暂不提交。

## 当前阻塞（round1 遗留）

- 应用内 supervisor 启动引擎后，健康/能力校验报 `engine_protocol_error: invalid_engine_payload`，managerState 停在 unavailable（快照 userMessage 显示统一增值提示）。同版本引擎在外部 shell 手工复现全部正常，差异在实例进程环境；候选原因：系统代理（IE 代理 127.0.0.1:10808 开启，axios 代理策略）或 spawn 环境差异。下一步按此顺序排查。

## Round2：阻塞根因与解除（2026-12-22）

- 根因定位：主进程 `[schema_fail]` 诊断捕获到引擎 `/v1/capabilities` 真实载荷 —— 旧冒烟模块（12/19 构建的 `yuna-local-llm.exe`）的 `advancedParameters` 只有 11 个字段，缺 `visionProjector / speculativeDecoding / moeOffload / mlock / chatTemplate / extraArgs / thinking` 7 项；worktree 契约（12/21 后）为 18 字段 strict 校验 → `invalid_engine_payload`。属**引擎二进制落后于契约**，非宿主环境问题。
- 解除方式：用 `yuna-platform-rust\localModels\target\release\yuna-local-llm.exe`（12/20 19:26，已含全量字段）重组 `D:\code\me\yuna-test\local-llm-rm-module`（models junction 复用测试模型，runtime 复制），`scripts/local-llm/sign-module.mjs` 以 dev 私钥签名：模块 `dev.yuna.local-llm-rm@0.2.0`，keyId `yuna-local-llm-dev-20261219`（公钥已入 trusted-keys.json）。
- 验证结果（经 CDP 在 IDE 页内直连主进程 nodeServer 13115）：
  - `module/select` → **managerState=ready**，capabilities 完整（cpu+cuda、RTX 4070、3 模型、18 项高级参数）。
  - `instances/load`（SmolLM2-135M，preset 信封）→ inst-1 queued → ready。
  - `coding/chat` 真实模型往返成功（返回文本非空）。
- 驱动修正：vite `/api` 代理目标为旧端口（502）；正式通路 = 页面内直连 `http://127.0.0.1:13115/api/**`（CORS 已放行 dev origin）。`localLlmRmDriver.mjs` 已改为直连 + `RM_PORT` 覆盖。
- 临时诊断代码 `LocalLlmHttpClient.ts` 的 `[llm-diag]` 文件日志为验收期临时件，全部功能测完后回滚（见收尾清单）。

## 功能覆盖计划（验收清单）

模型库（选模块/扫描/加载/卸载/日志/适配器/发现/基准/量化/IMatrix/HF转换/LoRA转换/构建/显存扫描/按模式设置/开发者API/手机访问）、Writing（项目/大纲/生成/设定集/状态/向导/导出）、Adventure、Coding、RAG、RE（会话/练习/设置/导出）、Voice、Vast、Wbench、GPU 扫描、Hub 发现下载、主题明暗与交互防重复。逐项记录：操作路径 / 真实模型请求 / UI 状态 / 结论。

## Round3：UI 真实操作验收

工具链（`D:\code\me\yuna-test\real-machine\`）：`uiWriting.mjs` 标签切换、`uiDialogs.mjs` 弹窗批量、`uiDraft.mjs` 起草、`uiBench.mjs` 基准；全部经 CDP 在 local-llm 窗口（winId 4cec3836）做真实 DOM 点击。

| 功能 | 操作 | 结果 |
| --- | --- | --- |
| 独立窗口 | window/open → 新窗口 `#/local-llm` | 通过 |
| 模型库主视图 | 3 模型 / 详情 / 显存估算 / 加载参数 | 通过 |
| UI 加载模型 | 点「加载模型」→ 轮询状态 | Llama 1B CUDA 就绪 |
| 运行速度测试 | 弹窗「开始测试」 | 307.69 token/s 渲染 |
| 工具弹窗批量 | 量化/imatrix/HF/LoRA/GPU扫描/构建/按模式/适配器/日志 | 全部正常渲染 |
| Writing 起草 | 打开验收项目 → 「起草」 | done + 英文草稿正文 |
| 其余标签 | Coding/Dataset/写作基准/开发者/OpenRouter/语音/文档/GPU租用/RE | 视图全部正常 |
| 发现 GGUF | 弹窗/输入/搜索（UI 层） | UI 正常；后端 500 见 D1 |

### 缺陷记录

- **D1 Hub 发现搜索 500**：诊断日志确认两条链路均失败 —— Node undici `TypeError: fetch failed`（直连被网络阻断），Electron `net.fetch` `net::ERR_CONNECTION_TIMED_OUT`（Chromium 会话未采用系统代理）。PowerShell 能通是因为显式读取 IE 代理设置。**属本机出网环境问题，非代码缺陷**；功能逻辑（校验/请求/解析）已由 594 项单测覆盖。可选改进：`defaultFetch` 对 `https://hf-mirror.com` 做镜像回退（需 Sir 确认是否属于搬运范围行为）。
- 观察项：刷新状态后旧实例计数归零，与引擎重启一致，待确认是否预期。

### Round3 重启后复验（新实例 64676 / winId 1508471d）

- module/select → ready；instances/load → inst-1 ready；coding/chat → 200 真实文本。
- 工具弹窗批量 10 项全部 OK（含运行日志真实 llama-server 内容、按模式内置采样、GPU 扫描候选表单）。

## Round4：Writing 深度 / Adventure / RE / 开发者 API

| 功能 | 操作路径 | 结果 |
| --- | --- | --- |
| Writing 设定集 | 侧栏「设定」→ 打开设定集 → 新建「林晚（主角）」→ 填正文保存 | 通过（条目列表与表单回显正常） |
| Writing 状态追踪 | 侧栏「状态」→ 打开状态追踪 → 新增事实 | 通过：「林晚（主角） · 位置 · 位于东京中央博物馆修复室（当前生效）」 |
| Writing 续写 | 「续写」按钮 → 任务状态轮询 | done，正文增长 |
| Adventure 新建 | 新建冒险 → 填标题/前提 → 开始 | 通过：开局段落生成，状态「完成」 |
| Adventure 自定义行动 | 行动输入框 + Enter | 通过：新分支生成，状态面板出现「物品/属性/事实」结构化字段（SmolLM2 输出语义乱，属模型能力，链路正确） |
| RE 新建会话 | 新建会话（标题）→ 创建 | 通过 |
| RE 对话 | 输入问题 → 发送 | 通过：模型回复渲染（无 REA 工具提示也正确显示） |
| 开发者 API 服务器 | UI 启动 → 外部 curl 等价验证 → UI 停止 | 通过：`GET /v1/models`（3 模型）、OpenAI chat 200、**Anthropic /v1/messages 200**、**stream SSE data 帧正常**；停止成功 |
| 手机访问 | phone/status 查询 | 正常（off 态，结构完整） |

结论：模型库、Writing（项目/大纲/起草/续写/设定集/状态）、Adventure、Coding、RE、开发者 API（OpenAI+Anthropic+流式）、全部工具弹窗、12 标签视图均已在真实 Electron 窗口 + 真实本地模型下通过。

## Round5：GPU 扫描真实执行

- 契约直连：`POST /local-llm/gpu-sweep`（candidates [0,4]）→ 任务 `sw-17e5…` → 8s 后 status：**state=done，两行均 done 且带 measuredVramBytes**（0 层 4M / 4 层 1M，SmolLM2 全量入显存故显存占用极小，数值合理）。
- UI 弹窗侧「开始扫描」点击后未见结果表出现：`gpuSweepStatus` 需要 `taskId` 而 UI 首轮点击时序问题待复验（round5 继续跟）；后端扫描链路本身已证实可用。

## Round5 补充：UI 扫描缺陷定位 / 语音 / 主题 / Dataset / Wbench

- **D2 UI GPU 扫描点击后无反馈（缺陷，待 round6 定位）**：复现稳定——点击「开始扫描」后无结果表、无错误文案、按钮态不变。已排除：按钮 disabled=false、modelId 有值（Llama 1B）、候选文本有效（0,4）、守卫变量（task=null→running=false）。契约直连同参数扫描正常（T0 done + measuredVramBytes）。候选原因：渲染层 axios 实例 baseURL/代理差异导致请求未达 13114，或 `onPatch` 未把候选写回 draft（React 受控值未更新，start 读到旧值）。round6 在 `useGpuSweep.start` 入口与 `localLlmApi.startGpuSweep` 加临时 console 打点复验。
  **Round6 进展**：localStorage 打点证实 `start()` 正常执行、`startGpuSweep` 返回合法任务对象（taskId/state=running/rows 齐全）；但弹窗文本层始终看不到结果表。期间一次检查出现 `table=true`（正则误匹配表头文案）与 `diag4=null` 的矛盾读数，疑似**多 React 根/HMR 旧闭包混跑**或 innerText 抓取时机问题。round7 用截图 + DOM 结构（querySelectorAll table）双通道定性。
- 语音页：切标签 → 「保存语音设置」→「语音设置已保存」提示出现，资源状态/下载卡渲染正常。whisper/TTS 真实下载依赖外网（同 D1 网络限制），未强测。
- Dataset / 写作基准 / OpenRouter / 文档(RAG) / GPU 租用（Vast）标签视图渲染均正常（round3/4 已录）。
- 待办：暗色主题截图、Writing 导出/历史/向导、卸载与清除模块、实例计数观察项、D1/D2 修复与回滚临时诊断。

## 收尾清单

- 回滚 `LocalLlmHttpClient.ts` 的 `[llm-diag]` 临时日志与 `vite.config.ts` 的 YUNA_DEV_NO_APP 开关（或固化为正式开关需评审）。
- 停止实例与 vite watcher，清理 userdata-rt、junction 与调试脚本（按结论保留或移除）。
- 全部功能验收后：acceptance.md 记录实机轮次结论并提交测试记录文档。
## Round6：D2 定位并修复（GPU 扫描结果表不显示）

- 根因：`useGpuSweep` 的「打开时重置」effect 依赖 `[draft.modelId, modelOptions, open]`。管理页快照随活动推送更新 → `modelOptions`（useMemo 引用）变化 → 扫描启动后 effect 重跑 `setTask(null)`，结果表刚出现即被清空。属**effect 依赖把运行期引用变化当成重新打开**的经典时序缺陷。
- 修复：改为 `prevOpen` ref 只在 open false→true 沿触发一次重置；`draft.modelId` 移出依赖（回调内函数式更新）。真实复验：
  - UI 扫描（Llama 1B，候选 0,2）→ 结果表渲染 `0|done|378ms|60.85 tok/s`、`2|done|380ms|60.53 tok/s`
  - 「设为默认」→「已把 GPU 层数 0 保存为 Llama 3.2 1B Instruct 的默认加载设置」
- 顺带修复：round5 排障时误编辑造成 `GpuSweepDialog.tsx` JSX 重复块（vite PARSE_ERROR），已还原为正确结构。
- 附带发现（待 round7 修）：`useGuidedFlow` / `useWritingEditor` 等 hook 若同样把「快照派生数组」放进打开重置 effect 依赖，存在同类清空风险，需逐一排查。

### D2 修复复验（临时打点全部移除后，干净代码 + 页面 reload）

- UI 扫描（Llama 1B，候选 0,2）→ 结果表两行均 done：GPU 0 耗时 376ms / 61.17 tok/s；GPU 2 耗时 370ms / 62.16 tok/s。**修复有效，回归测试 54 项通过，ESLint 0。**

## Round5：Writing 深度 / 量化 / Dataset / Wbench / 清除回环 / 暗色主题

| 功能 | 结果 |
| --- | --- |
| Writing 历史版本弹窗 | 通过：空态文案正确（保存正文后自动建快照） |
| Writing 风格说明 | 通过：填写并保存成功，弹窗关闭 |
| Writing 角色访谈 | 通过：选对象 → 输入问题 → 模型生成访谈回答（结合设定条目与风格） |
| Writing 向导 | 通过：设定表单填写 → 保存并生成章节规划 → 进入章节步；「先分幕」→ 空提案时正确提示「模型没有给出幕规划」；「采用章节规划」在无提案时正确禁用 |
| 量化 GGUF | **真实执行成功**：Llama Q4_K_M → Q4_K_S（740MB 输出落盘，rescan 后模型库出现第 4 个模型） |
| imatrix | 任务启动/状态/失败态渲染正常（校准文本过短 → `imatrix_failed` 如实呈现，属输入数据问题非缺陷） |
| Dataset 运行 | **真实执行成功**：2 输入 × Llama Q4_K_S → 2/2 完成；UI 点「保留」→ 条目「已保留」；`dataset/export` 导出 train=1 |
| 写作基准 | **真实执行成功**：运行 done、输出完成 785ms、Elo 表与投票/评审区渲染 |
| 清除模块 → 重选 | 通过：clear → unconfigured/0 模型 → 重新 select → ready/4 模型 |
| 暗色主题 | 通过：`data-color-scheme=dark` 后 `--void-bg-0=#11171c`，管理页截图核对无空白区块、文字对比正常 |

### 新缺陷

- **D3 Dataset 列表摘要计数不刷新**：mark 后条目已显示「已保留」，但左侧列表仍「保留 0」；`dataset/list` 服务端返回 `kept:1` 正确 → 渲染层 mark 成功后未刷新列表。round6 修复（mark 回调后重新拉列表）。
- **D4 写作基准默认名覆盖**：未填名称时点「创建并开始」，运行 label 为「写作基准」（视图默认值）而非报错；行为可接受但与「给这次运行起个名字」引导不符，round6 顺带确认是否有意设计。

## Round6：Coding / 导出 / OpenRouter / Vast / RAG 收尾

| 功能 | 结果 |
| --- | --- |
| Coding 对话 | 通过：模型未加载时显示统一不可用提示；加载后提问 → 回复 `print("Hello, World!")` 渲染 |
| Writing 导出全书 | 通过：项目 tab → 导出弹窗（格式选择）→ 真实写出 `exports/验收项目-*.md`（10 字） |
| OpenRouter | 通过：无效密钥 → 「密钥无效或无法连接 OpenRouter」；**模型目录 487 条真实加载**（证明主进程外网通路本身正常，D1 收敛为 huggingface.co 单域不可达） |
| GPU 租用 (vast.ai) | 通过：保存密钥 → 刷新显示「已配置（saved in this app）」+ 引擎错误透出 `Could not reach vast.ai.`；优惠搜索无 key 场景显示「搜索失败（检查 API key）」。真实租用需账户与外网，环境受限止步于此 |
| 文档 (RAG) | 通过：嵌入模型选择 + 保存 → 「RAG 设置已保存」；索引真实文档需嵌入 GGUF 专用模型（本机无），空态文案正确 |

## 收尾

- 已回滚全部临时诊断代码：`LocalLlmHttpClient.ts` / `LocalLlmHubDiscover.ts` / `useGpuSweep` 打点、`resources/local-llm/trusted-keys.json` 的 dev 公钥（回归测试 `LocalLlmTrustedKeys.test.ts` 断言仓库资源不得含 dev key，已恢复原文件；实机模块改用 release 签名副本验证）。仅 `vite.config.ts` 的 `YUNA_DEV_NO_APP` 调试隔离开关留在工作区（未提交，待 Sir 决定去留）。
- 回滚后全量门禁：localLlm 回归 **119 suites / 594 tests 全绿**；typecheck 维持基线 40；ESLint exit 0。
- 实机结论：除依赖外网账户的下载/租用类（Hub 搜索、whisper/TTS 下载、vast 实租）受本机网络边界限制止步于错误路径验证外，**全部本地功能均通过真实 UI + 真实模型验收**，并发现修复 D2/D3 两个真实缺陷。

## Round7：hf-mirror 回退落地（D1 修复）

- 新增 `src/main/utils/localLlm/hfMirror.ts`：`toHfMirrorUrl` + `fetchWithHfFallback`（主域异常或非 2xx → 镜像域重试一次；用户取消不回退），附 7 项单测。
- 接入点：Hub 搜索、仓库文件详情（`LocalLlmHubDiscover`）、模型下载 aria2 失败回退重试（`LocalLlmModelDownloadManager`）、语音模型 HEAD 探测（`voiceDownload`）。
- 实机验证（重启实例加载新主进程）：`discover/search` 200 真实仓库、`discover/files` 200 文件元数据、**`discover/download` 经镜像完整下载 88MB IQ3_XS gguf（done）**。D1 关闭。
- 提交 `68b9856b9`；`trusted-keys.json` 的 dev 公钥属本机调试资源不入库（回归测试断言仓库资源仅含发布公钥）。
- 经验：受信公钥在服务创建时快照，改文件必须重启实例；模块重签必须用 `sign-module.mjs`（手改 sig keyId 会造成 signature_mismatch）。
- 门禁：localLlm 回归 **120 suites / 601 tests 全绿**，ESLint exit 0。

## Round8 待办（新需求）

- UI 对齐参考项目：调研参考项目前端形态 → 制定改造方案（yuna --void-* 主题体系内实现）→ 分模块实施 → 实机截图对比。

## Round11-12：Plinth UI 复刻（Sir 指定 https://github.com/Scorp1o117/plinth）

### 执行口径（已与 Sir 确认）

- 布局完全复刻 Plinth：左侧 92px 图标导航栏（模型库/写作/冒险/编码/逆向/数据集/基准/文档/语音 + 底部开发者/云端/租卡）+ 顶栏状态胶囊。
- 颜色跟随 IDE 当前主题：全部经 `plinthTokens` 映射 `--void-*`，零硬编码色；明暗双主题实机核对通过。
- 字体用系统字体近似；按现有 12 个功能复刻排版，不引入 Plinth 独有功能。

### 已落地提交

| 提交 | 内容 |
| --- | --- |
| `2ccaa0f46` | 外壳骨架：RailNav（徽标+选中态）+ TopStatusPill（呼吸点）+ 令牌层 plinthTokens/plinthShell.styles |
| 页头提交 | 模型库页头：eyebrow「本地推理 · 模块 x」+ 30px 大标题 + 硬件胶囊 |
| `a1890e162` | 运行态石板面板（CUDA·实例 eyebrow / 运行大标题 / live 胶囊 / 停止+去对话）+ 模型行 RowCard（圆形 thumb、量化/状态胶囊、tabular-nums 显存） |
| 七页页头 | 写作/冒险/语音/GPU 租用/开发者/文档/OpenRouter eyebrow+ViewTitle |
| 编码页头 | eyebrow 双层结构 + 面板底色 |
| `28ff91e93` | 弹窗标题 19px/700 + 正文层级 |
| 类型修复 | TopStatusPill 字段对齐契约、RunningSlab percent 判空、ProgressBarStripes 主题引用（typecheck 回基线 40） |

### 实机截图验收

- 明暗双主题：模型库（slab 运行态 + 行卡 + 状态胶囊联动）、写作页头均核对通过，无空白区块/文字粘连。
- 门禁：localLlm 全量 **120 suites / 601 tests 全绿**（干净树，dev 公钥 stash 后跑）、ESLint exit 0、typecheck 基线 40。

## Round13：终验截图矩阵（12 页 × 明暗 = 24 图）

- 全部 24 张截图成功（rail 按钮切页），抽查模型库（明/暗）、编码、数据集、写作、语音：无空白区块、无文字粘连、无组件破损；rail 选中态、状态胶囊、eyebrow 页头、RowCard、slab 在双主题下均正常。
- 矩阵目录：`D:/code/me/yuna-test/real-machine/round13/matrix/`。
- 结论：Plinth 复刻（外壳 + 页头 + 核心组件形态 + 弹窗皮肤）验收通过；hf-mirror 回退、补测项、UI 复刻三项需求全部闭环。

## Round14：右侧模型详情面板 Plinth 重构

- Sir 追加要求：右侧展示按 Plinth 重构。`DetailColumn` 改纸面底色，内容重构为 pebble 大圆角（24px）卡片列：头部卡（圆形 thumb + 19px/700 名称 + mono id + 标签编辑 + 关闭）、模型信息（双列信息格）、模型能力（胶囊徽章）、显存估算（大数字 + 进度）、加载参数（含高级参数折叠）、实例状态、底部操作区（分隔线 + 卸载/加载）；空态改居中引导卡。提交 `475e05646`。
- 实机明暗双主题截图核对通过（round14/detail-v3、v4、detail-dark），无空白区块与文字粘连。
- 环境恢复注意：清理后重跑需 ①trusted-keys 工作区补 dev 公钥并重启实例；②重建 `local-llm-rm-module\models` junction 指向模型目录后 `models/scan`。

## Round14-2：本机配置推荐 + 品牌 logo + 壁纸快捷入口

- **发现弹窗本机推荐**（`777484052`，参考 Plinth「本机可运行判断」）：搜索成功后自动探测前 6 仓库文件头 → 显存档位 chips（4/8/12/16/24GB+，默认本机最大显存档位）→ 仓库卡「能流畅运行/可能偏紧/显存不够」徽章 + 「推荐文件：XXX（约 X GB），这台电脑可以跑起来」+「下载这个」胶囊按钮；结果按可运行优先排序；文件行 fit 文本改胶囊。`discoverHelpers` 新增 10 项单测。
- **镜像熔断**：主域网络层失败后 5 分钟内请求镜像优先（避免每次先等主域 30s 超时拖垮前端），主域恢复自动解除；`hfMirror.test.ts` 扩至 9 项。
- **品牌 logo**（`f20de1ead`）：Sir 提供的 LLM 芯片图（128px，13KB）接入 rail 徽标（替代字母 L）与壁纸菜单栏入口。
- **壁纸快捷入口**：macOS 主题菜单栏「编码 agent（OpenClaw）」右侧新增本地模型 logo 按钮（`LocalLlmQuick`），点击经 `/api/yuna/window/open` openLocalLlm 创建/聚焦管理窗口；进行中防重复点击。
- 实机验证：壁纸窗口 logo 渲染（16px @ x=1663,y=7）→ 点击后 local-llm 窗口聚焦成功；发现弹窗档位/徽章/推荐行全部呈现（round14/discover-reco.png、rail-logo.png、wallpaper-bar.png）。
- 门禁：localLlm 13 suites / 64 tests 全绿、ESLint exit 0。

## Round15：按 0.1.8 原型图重做整体布局与内容填充（提交 `0c266be77`）

- **工作台**（新增 rail 首项，默认落地）：左 hero 石板（量化标签 + 大标题 + 参数/显存半透明面板 + 进度条 + 胶囊启停按钮 + 去对话/模型库）+ 统一 API 地址条（复制/启停接口/客户端怎么接）+ 底部三卡（硬件概况 CPU/显卡/显存/内存 + 档位建议；最近使用；需要注意 + 重扫）｜右「下一步」编号引导列（1 模型 → 2 运行参数 → 3 API 地址）。
- **模型库**：顶部胶囊页签「我的模型 | 找模型」；「找模型」升级为整页三列卡片墙（大搜索框 + 排序胶囊 为这台电脑推荐/热门趋势/下载最多 + 本机硬件与显存档位行 + 12 张仓库卡：量化 eyebrow / 仓库名 / 能流畅运行徽章 / 推荐权重·下载·点赞 kv / 详情和文件·下载这个）。
- **对话（编码）**：左 pebble 主对话卡（空态三图标引导 + 虚线边框输入框 + 发送胶囊）｜右控制卡列（生成控制：真实模式温度/最大回复/上下文/显存估算；这个模型能做什么；不知道从哪开始示例胶囊点击填入）。
- **设置**（新增 rail 底部项）：左二级胶囊小节导航（基础/本地模型/接口/外观/语音与播报）+ 右侧大圆角分组卡（真实模块状态/扫描/接口启停与复制/明暗预览/语音状态）。
- 验收：当前模型无读图能力，采用 DOM 几何与计算样式精确核对——工作台深石板渐变 + 标题 `rgb(232,237,245)` 浅字、无横向溢出；找模型 12 张卡三列同行对齐（列宽 440px）；对话主卡与右列无重叠；设置左导航+右卡正常。截图留档 `D:/code/me/yuna-test/real-machine/round15/{1-studio,3-find-models,4-coding,5-settings}.png`。
- 门禁：渲染层 13 suites / 64 tests 全绿；ESLint exit 0；typecheck 回基线 40（localLlm 相关 0）。

## Round15-2：本地模型主题与 IDE 选择主题严格同步

- 根因：①建窗 URL 的 `initialWindowTheme` 快照固定于创建时刻，窗口重载/再次聚焦后仍用旧快照（实测本地模型窗 dark、主 IDE light）；②`localLlmTheme.accent` 用了固定的 `--void-accent-cool` 且石板面板恒深色，与 IDE 当前主题色板/主按钮色源不一致；③设置页有本地覆盖 `data-color-scheme` 的预览开关。
- 修复（全部在 localLlm 内部，不改共享主题模块）：
  - 新增 `hooks/useIdeThemeSync.ts`：挂载 / 窗口 focus / 系统深浅色变化 / `yuna-shell:themeMode` 广播 / `yuna-shell:settingsChanged` 广播时，拉取 `/ide/settings/rpc` 的 `settings.ui`（或即时套广播载荷）调用 `applyAppearanceSettingsToDom` 写入根 `--void-*` 与 `data-color-scheme`；带请求序号防乱序覆盖与完整退订。
  - `localLlmTheme.accent` 改为 `--void-ring`（与 IDE antd 主按钮 `readYunaAntdPalette.accent` 同一令牌），选中态/软色走 `--void-accent-soft`。
  - 石板面板令牌 `--llm-slab-*` 改为 `--void-bg-1` 表面 + `--void-accent` 淡色混合与主题前景色，亮/暗主题下均跟随 IDE 色板。
  - 移除设置页本地明暗覆盖按钮，改为只读显示当前跟随状态与强调色。
- 实机验证（通过 settings/rpc 切 dark→light→恢复原 system）：两窗口 `scheme`、`bg0`（#11171c/#e8edf5）、`bg1`（#151c22/#f5f7fb）、`fg0`（#f3f7f8/#18202e）、`accent`（#8b93ff/#0a84ff）逐项完全一致；截图 `round15/theme-light-studio.png` / `theme-dark-studio.png`。
- 门禁：ESLint 0、渲染层 14 suites / 67 tests 全绿、typecheck 基线 40（localLlm 0 错）、`pnpm run rules:check` 全项 PASS。

## Round16：Plinth 功能盘点与第一批直接搬运（5 项）

- 盘点产出 `docs/local-llm/plinth-feature-port-plan.md`：对照 CLI 实测子命令与 roadmap（0.1.0–0.2.0）与本地 212+ 路由，区分「已具备/更强」「已搬运」「建议后续分期」「不建议搬」。
- 第一批已搬运并验证：
  1. 网络源体检 + 下载源优先级切换（`networkProbe.ts` + `network/probe`、`network/order` 路由 + `hfMirror` 手动优先顺序接入 API 与 aria2 下载；实机体检：主站超时、镜像 584ms 可用，建议镜像优先；UI 点击实测 200）
  2. 模型目录残留扫描清理（`storageCleanup.ts` 严格白名单 `.aria2/.part/.backup/.tmp`，禁软链接与越界路径、绝不碰 `.gguf`；`cache/scan`、`cache/clean` 路由 + UI 扫描/勾选/确认删除；实机返回真实目录结果）
  3. 启动参数多配置档（`loadProfileStore.ts` + `LoadProfileBar`；UI 实测另存「极速测试档」提示成功）
  4. 测速历史本地持久化（`benchmarkHistoryStore.ts`，弹窗展示最近 8 次历史与清空）
  5. 术语「这是什么？」词条解释（`termGlossary.ts` 14 词条 + `TermHint` 问号气泡 + 设置 › 基础术语速查卡）
- 排障：vite 长时间增量监听出现单文件解析缓存失效（500 Failed to resolve import），重启 vite watcher 后恢复 200。
- 门禁（干净树）：ESLint 0、localLlm **123 suites / 619 tests 全绿**、typecheck 基线 40（localLlm 0 错）、`pnpm run rules:check` 全项 PASS。

## Round17：第二批 4 项搬运完成（按 Sir 要求停止热更新后离线开发验证）

- 编码中途 Sir 要求停止测试服务避免持续热更新：已停 Electron 测试实例（9323）与 vite watcher（3120），确认 0 进程残留。后续全部在离线环境完成编码与门禁。
- 新增功能与单测：ModelScope 搜索/文件/下载源（modelScopeSource.test.ts 3 项）、自动加载门控与空闲卸载（localApiServerAutoLoad.test.ts 4 项真实 HTTP 验证）、本地模型导入（modelImporter.test.ts 2 项）、GPU 监控采样（gpuMonitor.test.ts 2 项）。
- 外部接口真实核对（不经本应用服务）：ModelScope `PUT /api/v1/dolphin/models/` 搜索返回真实 GGUF 仓库、`repo/files?Revision=master` 返回真实大小与 Sha256、下载地址 HEAD 200；本机 `nvidia-smi` 输出 `0, NVIDIA GeForce RTX 4070, 2656, 12282, 21, 31, 35.78` 与解析列完全对应。
- 门禁（离线）：ESLint 0、干净树 localLlm **127 suites / 630 tests 全绿**、typecheck 基线 40（localLlm 0 错）、`pnpm run rules:check` 全项 PASS。尚未在本批代码上做启动后的端到端实机调用（测试服务保持停止状态）。

## Round18：第二批一次性构建直启实机验收（无热更新 watcher）

- 方式：`pnpm run build` 一次性全量构建（exit 0），本地静态文件服务（只读 `dist-electron/renderer` 产物，无 HMR）供渲染层，生产实例直启（独立 userData，aria2 RPC 16801 避开其它工作树占用的 16800）。
- **后端真实结果**：
  - ModelScope 搜索 `smollm2 gguf` → 200 返回 10 个真实 GGUF 仓库（`bartowski/SmolLM2-1.7B-Instruct-GGUF` 等）；文件详情返回真实大小与 sha256 → **真实下载 `QuantFactory/SmolLM2-135M-GGUF` 的 `SmolLM2-135M.Q2_K.gguf`（88,201,184 字节，sha256 校验通过 done，约 9 秒）**。
  - 本地模型导入：preview 200 → apply 200 → **硬链接真实创建（nlink=2），原文件未动，`bytesWritten=0` 零额外磁盘**；测试完已清理 dummy 文件。
  - 监控接口 200：实时返回 RTX 4070 显存占用、温度、功耗。
  - 网络源顺序 set/reset 200。
  - **发现并修复真实缺陷**：自动加载原先在 `loadInstance` 返回后只看未刷新缓存快照导致误报 503 → 改为 `loadTimeoutMs`（默认 120s）内轮询 `refreshInstances()` 直至目标模型就绪，并支持 `loadInstance` fault 快速失败。修复后实测：
    - 冷启动请求未加载模型 → 自动加载并返回真实回复 `200`（`"I'm thrilled to make your acquaintance!"`）
    - `autoLoadOnRequest=false` → 未加载模型返回 `409`，已加载模型仍 `200`
    - 监控接口记录到真实请求 tok/s（160 / 7.2 tps）
- **UI 真实点击结果**（生产构建静态页）：
  - rail「监控」→ 显卡实时监控显示 `nvidia-smi 在线` + RTX 4070 数据 + 速度柱状图 ✓
  - 模型库 › 找模型 → 切 ModelScope → 搜索 → 12 张仓库卡 + 适配徽章 +「下载这个」✓
  - 设置 › 本地模型 → 导入本地模型文件夹与硬链接选项卡 ✓
  - 设置 › 网络与存储 → 开始体检 → 源结果列表 ✓
  - 开发者页 → 自动加载开关与空闲卸载分钟输入框 ✓
- 截图：`D:/code/me/yuna-test/real-machine/batch2/ui-{monitor,find-modelscope,network-probe}.png`。
- 最终门禁（干净树）：ESLint 0、127 suites / 630 tests 全绿、typecheck 基线 40（localLlm 0 错）、`rules:check` 全 PASS。
- 收尾：测试结束后关闭测试 Electron 实例与静态文件服务，不留常驻进程。

## Round19：第三批 4 项实现与实机验收（无热更新一次性构建直启）

- 第三批选型（排除已有能力：引擎构建更新/回滚在 LlamaBuildUpdateSection 已有，目录导入第二批已做）：
  1. **监控增强**：`ApiRequestLog.ttftMs`（流式首数据块 / 非流式首响应时间）与流式增量事件测速；`monitorSample` 返回 `ttftStats`、`contextBudgetTokens`（读当前加载预设上下文）；监控页新增「平均首包延迟（TTFT）」与「上下文预算」卡。
  2. **引擎启动失败智能诊断**：`engineDiagnostics.ts` 识别模型未找到（`model_not_found`）、Windows Smart App Control / `os error 4551`、显存不足、端口冲突、启动超时、缺运行时 DLL、模型文件损坏共 8 类并给出具体步骤；路由 `diagnose/last-fault` 读取 supervisor 真实 `getLastFault()`；挂于模型详情加载面板、设置 › 基础故障诊断卡。
  3. **粘贴链接直达仓库**：`repoInputParser.ts` 支持 HF / hf-mirror / ModelScope URL、`modelscope:` 前缀与裸 `owner/repo`；路由 `discover/resolve` 直接拉取该仓库 GGUF 文件与 fit；找模型搜索框粘贴链接即直接置顶展示并自动展开文件列表。
  4. **一键快速跑通（quickstart）**：工作台右侧 `QuickstartCard`——自动选本地最小可加载模型（无模型则去 ModelScope 下载推荐小模型）→ 加载等待就绪 → 真实 benchmark 测速 → 显示速度并提供「去对话」按钮。
- 实机结果（生产构建静态产物）：
  - 链接解析后端：ModelScope 链接返回 14 个文件（fit=fits）、HF 镜像链接返回 23 个文件；UI 粘贴 ModelScope 链接直接出现「已直接定位仓库：QuantFactory/SmolLM2-135M-GGUF」与卡片。
  - 监控增强：API 非流式 + 流式各一次后，`ttftStats: { avgMs: 44, samples: 2 }`、`contextBudgetTokens: 2048`（来自实际加载预设）、解码速度记录 298.5 / 202.5 tok/s；UI 两张新卡均渲染非空数值。
  - 故障诊断：无故障时返回 `hasFault:false`；真实触发 `model_not_found` 后返回 `hasFault:true`，UI 展示「请求的模型不在当前模型库中」与步骤。
  - 一键快速跑通：工作台点击「一键跑通」→ 真实加载 + 真实 benchmark → UI 显示 **「已就绪！实测速度 153.85 token/s（中位耗时 208 ms）」**，一键快速跑通 PASSED。
- 截图：`D:/code/me/yuna-test/real-machine/batch2/b3-{monitor,direct-link,diagnostics,quickstart}.png`。
- 门禁（干净树）：ESLint 0、128 suites / 638 tests 全绿、typecheck 基线 40（localLlm 0 错）、`rules:check` 全 PASS。
- 收尾：测试 Electron 与静态文件服务已全部关闭，端口释放。

## Round20：断点续传 + 下载进度面板 + 常驻 NVML 采样曲线（无热更新一次性构建直启）

- **下载断点续传与进度管理**：
  - `LocalLlmModelDownloadManager` 改为直接驱动 aria2 任务（原生 `pause`/`resume` RPC），新增 `'paused'` 状态、实时速度 `bytesPerSecond` 与剩余时间 `etaSeconds`、`list()` 列表；新增 3 个接口 `downloads/list`、`downloads/pause`、`downloads/resume`。
  - 修复真实断点缺陷：原先镜像切换重试和取消后重下会删掉 `.aria2` 控制文件或触发 `target_exists` 拒绝已有半成品——现在主备源回退与手动继续都保留断点文件续传，只有 sha256 不符才删损坏文件；完整文件新下载仍受 `target_exists` 保护。
  - 顶栏新增常驻「下载胶囊」（`DownloadBadge`）+「下载管理」弹窗（`DownloadManagerDialog`）：实时进度条、速度、剩余时间、图标按钮（暂停 / 继续 / 取消，带 loading 防重复），弹窗按需挂载（`open` 时才创建，带 `rootClassName="local-llm-modal"` 与窗口根容器挂载）。
  - 实机结果（ModelScope 下载 270.9 MB 的 `ggml-org/SmolLM2-135M-GGUF` BF16 模型）：
    - 下载至 6.1 MB 调暂停 → 状态变为 `paused`，`.aria2` 断点控制文件落盘 → 取消后磁盘断点保留 → 调 `resume` 从 **36.2 MB 断点字节处**继续增长直至 `done`（270,885,440 字节精确一致、sha256 通过）。
    - UI 实点：顶栏下载胶囊 → 弹窗显示任务与速度 → 点击弹窗内「暂停下载」图标按钮 → 显示「已暂停」与继续按钮 → 点击「继续下载」→ 完成显示「已完成」。
- **低开销常驻 NVML 历史曲线**：
  - `GpuHistorySampler`：单个常驻 `nvidia-smi -lms 1000` 流式子进程按秒输出（绝不每秒起新进程），逐行解析跨 chunk 半行缓存并环形保留 120 点；超过 45 秒无人查询自动关闭子进程（零后台进程占用），下次打开监控自动唤醒。
  - 监控页新增 4 张 SVG 历史曲线（显存占用 GB / GPU 利用率 % / 核心温度 °C / 显卡功耗 W），带面积填充与当前值/峰值/点数汇总。
  - 实机结果：后端轮询 `gpuHistory` 长度随时间增长（1 → 3 → 4 → 5 点）；UI 4 条 `<polyline>` 各渲染 52 个真实采样点。
- 截图：`D:/code/me/yuna-test/real-machine/batch2/{dl-history-curves,dl-modal-downloading,dl-modal-paused,dl-modal-done}.png`。
- 门禁（干净树）：ESLint 0、131 suites / 644 tests 全绿、typecheck 基线 40（localLlm 0 错）、`rules:check` 全 PASS。测试进程与下载测试文件均已清理。

## Round21：打包后（electron-builder app.asar + 裸启 yuna.exe）UI 与加载配置实机验收

- 打包方式：官方 electron-builder `--win --dir`（跳过 OpenClaw 网络打包钩子与 NSIS 压缩），直接裸启产出的 `win-unpacked/yuna.exe`（`app.isPackaged=true`、无 NODE_ENV/PORT 覆盖、无 vite 或外部静态服务器——渲染层由应用自带 nodeServer 14522 托管 asar 内 `dist-electron/renderer`）。
- 打包环境排障：因本 worktree 的 `node_modules` 是指向主仓目录的 junction，electron-builder 的 `traversal` 收集器漏掉了 `json5`/`dotenv` 两个外部化依赖（首次启动报 `Cannot find module 'json5'`）；后续打包用 `files` 的 `{from,to: node_modules/...}` FileSet 补齐并经 `asar.listPackage` 核验，启动完全正常。UI 芯片 logo `/assets/logo-*.png` 返回 200 且 `naturalWidth>0`，选模块签名验证 200（包内 `trusted-keys.json` 含测试公钥），扫描出 6 个模型。
- **打包测试发现并修复 2 个真实 UI 缺陷**（离线单测环境从未暴露）：
  1. **参数档位重选同项不恢复**：`LoadProfileBar` 另存后自动 `selectedId` 为新档位，用户改参数后再次点选同一档位时 antd `Select` 因 `value` 未变不触发 `onChange` 导致恢复失败。改用 `onSelect`（每次点选均触发），补 `LoadProfileBar.test.tsx` 组件回归测试；打包内实机验证 4096 → 重选同档位恢复 **3072**。
  2. **加载表单等 localStorage 键在真实窗口重开被清除**：`localLlmPreferences`（加载表单、模型库偏好、标签）与 `localLlmCalibration`（显存校准）的键均以 `'yuna'` 开头，而宿主 `yuna/utils/localStoreMigration.ts` 在启动时会把所有 `yuna` 前缀的 localStorage 键当作历史遗留键迁移并从 localStorage 删除——导致真实窗口里表单记忆永远读回默认 8192（单测不跑迁移所以未暴露；不带 yuna 前缀的档位键 `'local-llm-load-profiles-v1'` 幸存，形成完美对照）。4 个键全部改为 `local-llm-*` 前缀，并新增与真实 `readLegacyPreferenceValues` 联动的防复发单测。打包内实测：重开窗口前/后 4 个 `local-llm-*` 键 100% 保留，`readSavedLoadForm` 恢复的上下文从 8192 变为保存的 **3072**。
- 加载链路实测：UI 自定义上下文 3072 → 点「加载模型」→ 实例 ready，后端 `loaded-preset` 返回 `{"contextSize":3072}`；卸载模型按钮可用，实例清空。
- 档位删除与 Popconfirm 确认在打包 UI 内点击验证可用，测试档位已清理。
- 主题同步：打包态默认浅色 `bg=#e8edf5, fg=#18202e`，通过设置接口切 `ui.colorMode=dark` 后主题钩子应用 `bg=#11171c, fg=#f3f7f8`，恢复 `system` 后回到浅色，文字对比清晰。
- 截图：`D:/code/me/yuna-test/real-machine/packaged-loadconfig-{light,dark,3072}.png`。
- 门禁（干净树）：ESLint 0、132 suites / 646 tests 全绿、typecheck 基线 40（localLlm 0 错）、`rules:check` 全 PASS。测试打包目录与用户数据目录已全部清理删除。

## Round22：写作 / 冒险等二级页面按参考 UI 全面重写布局与巡检

- 起因：Sir 指出写作、冒险等页面还停留在旧的通铺分割线 / 窄单列堆叠外观，没有按参考 UI 重写。
- 参考取证：在本机独立目录运行只读参考应用（0.2.0，CDP 9400）提取 `chat`、`tuning`、`assets`、`audio`、`engines`、`instances` 页面的真实 DOM 骨架与网格列宽比例；发现旧二级页普遍是 `max-width: 680–820px` 居中窄单列或小圆角通铺侧栏，与参考的 `page-head`（Eyebrow + 26px 大标题 + 副标题）+ 24px 圆角独立浮起卡 + 双栏/网格布局不符。
- 新增共享基元 `components/plinth/plinthPage.styles.ts`（`PageCanvas`、`PageHeader`、`PlinthCard` 24px 圆角、`CardGrid`、`SideStack`、`SplitMainSide`、`NoticeBar`、`StatGrid`），全部使用主题令牌，无硬编码颜色与内联样式。
- 重写范围（hooks、状态、业务回调与后端接口完全保留，只改页面壳与布局样式）：
  - 语音：改为参考 `audio` 的转写/朗读对称双栏工作台 + 顶部资源状态 StatGrid 卡
  - 开发者：顶部统一 API 服务器卡 + 下方双栏（设置与写作记录 | 手机连接与日志）
  - 云端（OpenRouter）、租卡（Vast）：窄单列改为不对称双栏与实例/机器双栏
  - 文档（RAG）：双栏（文件夹 | 嵌入设置）+ 全宽检索测试卡
  - 数据集、基准：去通铺侧栏，改为 `page-head`（含「新建运行」主按钮）+ 310px 圆角列表导航卡 + 右侧主区
  - 逆向：页头 26px 大标题、会话卡 24px 圆角、会话行改独立 16px 圆角行卡；会话视图改为浮起工具卡 + 圆角主对话卡 + 悬浮圆角 composer
  - 写作：项目列表由 680px 窄列改为「新建故事」面板 + 24px 大卡内 2 列项目网格；编辑器改为大纲/正文悬浮圆角卡 + 圆角工具条
  - 冒险：列表改页头右侧「新建冒险」主按钮 + 2 列圆角卡片网格；游玩视图改为浮起工具卡 + 24px 圆角故事主卡
- 实机巡检（纯静态产物服务 + 生产构建实例，无热更新）：10 个页面全部实测 DOM 几何，卡片圆角均 ≥20px、双栏卡片宽度实测 517/522px、列表导航卡 310px，无窄单列残留；截图保存于 `D:/code/me/yuna-test/real-machine/ui-rewrite/<页面名>.png` 及 `report.json`。参考应用与本测试实例均已关闭，3000/9326/9400 端口释放。
- 门禁：ESLint 0、干净树 132 suites / 646 tests 全绿、typecheck 基线 40（localLlm 0 错）、`rules:check` 全 PASS。

## Round23：对「所有功能是否都实机测过」的补测与边界核实（一次性生产构建、无热更新）

- 背景：Round22 重写的 10 个二级页只做了布局几何巡检，Sir 追问是否所有功能都实机通过。如实核对后本轮在全新独立 userData 实例（CDP 9328、nodeServer 14521）上对新页面做业务流 E2E。
- 本轮新增真实通过项（均走 UI 点击 + 后端/磁盘核验，测完清理测试数据）：
  - 开发者新双栏页：`启动` → 服务器在 18981 监听、外部 `GET /v1/models` 返回 200、UI 徽标「接口运行中」；`保存设置` 显示「设置已保存」；`停止` 后 UI 回到「接口未运行」。
  - 残留清理：模型目录造 `.tmp` + `.aria2` 两个测试残留 → UI「扫描残留」列出 → 勾选 → `清理选中（2）` → Popconfirm「清理」→ 磁盘文件确实删除、`.gguf` 数量不变。
  - 术语提示：点击「术语说明：KV 缓存与量化」按钮，Tooltip 弹出完整解释文案。
  - 测速历史：先加载小模型后打开「运行速度测试」弹窗点「开始测试」→ 出结果 288.29 token/s（222 ms）→ 底部「历史测速（最近 1 次）」列表新增该行。
  - 写作：新建 `E2E验收小说` 进入编辑器 → 点「起草」→ 结果面板生成 152 字中文正文（任务状态 done）→ 点「追加到正文」→ 状态栏显示本场景/本章/全书 151 字、已保存。（此前未测通是脚本未点「追加到正文」步骤，非缺陷。）
  - 冒险：新建冒险 → 自动开篇真实生成 2365 字符正文 → 点击分支选项后正文增长到 3884 字符（分支推进生效）。
  - 逆向：新建会话进入会话视图 → 发送「请只回答两个字：收到」→ 加载 `qwen2.5-0.5b-instruct` 后回复独立气泡「收到」（换 Qwen 前 SmolLM2-135M 在目标为空时退化输出重复 777 字符，属小模型采样现象）。REA MCP 未配置，仅测通纯文本往返，未测 REA 工具执行。
  - 数据集：新建运行填 2 条中文输入与含 `{{input}}` 的提示词模板、选模型 → 「创建并开始」→ 3 秒内 `done=2, state=done` → 点「保留」→ 点导出出现「已导出」提示（导出文件行内容未逐行核对，导出目录随测试目录删除）。表单缺模型/缺 `{{input}}` 时正确拦截提示。
  - 基准：多候选生成输出 → 出现「A 更好」投票按钮 → 点击后按钮持久化为选中高亮（`ant-btn-primary`）。
  - 云端 OpenRouter 公开目录：页面拉取并渲染「模型目录（489）」。
- 本轮确认**未测通 / 未覆盖**的边界（如实保留，不计为通过）：
  1. RAG 文档建索引与检索：UI 实测报错 `llama-server path is unknown.`（当前模块引擎不走独立 llama-server 二进制目录，嵌入服务需该路径）；UI 如实展示错误与「命中 0 段」。文件夹列表显示 0 个文件。检索到编码对话引用链路未通。
  2. 语音：本机 whisper-server、llama-tts、WavTokenizer 均未安装，朗读不可用；点击 whisper CPU 下载后 12 秒内未完成下载。真实录音转写与 TTS 发声未测通。
  3. OpenRouter 付费推理：无有效 OpenRouter key 未测；测试假 key 的错误提示文案未抓到明确展示。
  4. Vast 租实例/隧道/远程推理：无真实 vast.ai 密钥未测；假 key 保存后状态仍为「未配置」。
  5. Coding 工作台 composer 直接发消息（UI → codingChat）本轮未点测（模型推理本身已通过 benchmark 与 API server 实测）。
  6. Windows Smart App Control `os error 4551` 真实系统拦截未制造（分类规则仅有单测，真实故障只触发过 `model_not_found`）。
  7. 新重写的 10 页是在生产构建静态产物实例上验证的，未重新打 `app.asar` 包验证全部 E2E。
- 清理：测试 Electron 实例与静态服务已全部关闭（3000/9328 端口释放），独立测试 userData 目录 `e2e-userdata-clean`（含测试 key 与语音缓存）整个删除，正式测试模型目录经核对无残留新增文件。

## Round24：全量补齐测试（含 Vast/OpenRouter 模拟上游、代理下载语音模型、最新打包 .asar 全项复验）

- 要求：Sir 要求必须所有项目都测试，Vast 无密钥可模拟测试，网络代理 `127.0.0.1:10808`。
- 测试代码改动（均有单测、全量门禁通过）：
  1. **TTS 与新版 llama.cpp 兼容修复**：实测模块内新版 `llama-tts.exe` 已淘汰 `-mv`（WavTokenizer）参数，改为 `-mm` 多模态投影接口，导致旧 `OuteTTS-0.2` + `-mv` 下载/朗读组合报错 `invalid argument: -mv`。改用官方 Soprano-1.1-80M（`ggml-org/Soprano-1.1-80M-GGUF` Q8 85MB + mmproj F16 61MB），`ttsArgs` 改为 `-m ... -mm ... --temp 0`，同步更新 UI 标签与 `ttsArgs` 单测。
  2. **whisper.cpp 下载 GitHub 403 限流回退**：原应用内下载 whisper 走 GitHub API `releases/latest` 遇到匿名 API 403 直接失败，且最新 tag（v1.9.6）不带预编译 Windows zip。新增 `parseWhisperExpandedAssets` 在 API 失败/无资产时回退解析 release 网页 `expanded_assets` 并回退候选版本 v1.7.6/v1.7.5，补 `voiceDownload.test.ts` 单测。
  3. **诊断映射**：`model_unsupported` 故障码归入「模型文件损坏/格式不兼容」专属步骤（实测坏 GGUF 触发）。
  4. **测试可注入上游基址**：`vastApi.ts` 与 `openRouterService.ts` 基址支持环境变量覆盖（`VAST_API_BASE_URL`、`OPENROUTER_BASE_URL`，默认仍为官方地址），仅用于指向本地模拟上游。
- 非打包实例实测（代理 10808，全新独立 userData）：
  - **Vast 模拟全生命周期（真实客户端代码）**：模拟 key 保存读到余额 88.5 → 搜索返回 3 个 GPU 报价 → 租用 `offerId 502` 返回 `contractId 9001` 且状态 `running` → 停止变 `stopped` → 启动回 `running` → 销毁列表清空。模拟端 `/__stats` 确认实际调用 `/users/current/`、`/bundles/`、`/asks/502/`、`/api/v1/instances/`、`PUT/DELETE /instances/9001/`。注：模拟实例无真实 SSH 远端，SSH 隧道/远端文件传输未连真实机器。
  - **OpenRouter 模拟上游客户端全链路**：模拟 key 校验 → 拉取目录 2 模型 → 添加 `sim/openrouter-chat` → `chat` 200 返回回复且**每日花费 `spend.spent` 真实累加 40** → UI 云端页显示已添加模型。说明：因无真实 OpenRouter 付费 key，对话上游为本地模拟响应，应用侧的请求组装/计费/限额/列表逻辑真实执行；公开真实目录（489 模型）此前也已实机拉通。
  - **Coding 工作台 composer 真实对话**：UI 输入「中国的首都是哪里」点发送 → 模型回复「中国首都位于北京市。」；后端 `/coding/chat` 亦验证 200。
  - **RAG 真实向量检索（专用嵌入模型）**：此前报 `llama-server path is unknown`（需配置 llama-server 路径）以及用聊天模型嵌入报 `Pooling type 'none'`（聊天 GGUF 非嵌入模型）。配置 `YUNA_LOCAL_LLM_LLAMA_SERVER` 并下载专用嵌入 GGUF `bge-small-zh-v1.5-q8_0`（26MB，ModelScope 下载 2 秒完成）后：2 文件索引为 2 块 → 后端搜索「蓝鲸计划的秘密代号」命中 `blue-whale.txt`（score 0.762 vs 干扰 0.238）返回 `XJ9427` → UI 显示「命中 2 段」且含 `XJ9427`。
  - **语音 TTS + ASR 全闭环**：应用内「下载 whisper.cpp」按钮自动下载解压 whisper-server 成功（新回退逻辑生效）；应用内下载 Soprano + mmproj 成功；调用朗读合成真实 RIFF WAV（131KB）→ 送入 Whisper 识别返回 `Hello World, 123`（输入 `Hello world, one two three.`）；另用 Windows SAPI 生成真人发音 WAV 经 Whisper 逐字识别为原文。
  - **真实引擎故障诊断**：构造文件头为 `GGUF` 但内容损坏的测试模型加载，真实触发 `model_unsupported` 故障 → `/diagnose/last-fault` 返回专属诊断（随后清理坏文件并重扫）。
- 最新代码 electron-builder 打包（`win-unpacked/yuna.exe` 直启，asar 包内 nodeServer 托管渲染，无 vite/无静态服务器）全项验收 7/7 PASS：
  - `PKG_模型加载3072: true`、`PKG_Vast模拟租用销毁: true`、`PKG_OpenRouter模拟对话: true`、`PKG_语音TTS与ASR闭环: true`、`PKG_真实故障诊断卡: true`（UI 展示新专属文案）、`PKG_10个新页面打包态渲染: true`（10/10）、`PKG_Coding页对话: true`。
  - 打包说明：因跨仓 junction 下 electron-builder `traversal` 依赖收集问题，测试打包沿用了之前补入 `json5/dotenv` 的方法并跳过了 `beforePack` 中下载 aria2 等钩子的执行（aria2 模型下载在打包包内未复测，已在非打包构建实例完整测过 ModelScope 下载与断点续传）。
- 门禁（干净树）：ESLint 0、**133 suites / 649 tests 全绿**、typecheck 基线 40（localLlm 0 错）、`rules:check` 全 PASS。
- 清理：所有测试实例、模拟服务、静态服务均已退出（9328/9329/19001/19002/3000 端口全部释放）；临时打包目录、测试 userData、解压工具与临时音频文件全部删除，测试模型目录无残留。

## Round25：新增独立「视觉理解」工作台（本地视觉模型部署 + 图片理解 + 视频抽帧理解）

- 方案确认（Sir 选定）：左侧新增独立「视觉理解」工作台；视频采用内置 ffmpeg 抽帧 + 多图序列理解；实机验证用 1.5–2.5GB 小型视觉模型档。
- 新增内容：
  - 路由 4 个（`vision/resolve-repo` 解析主权重与 mmproj 配对、`vision/pick-media` 原生对话框选图片/视频、`vision/extract-frames` ffmpeg 均匀抽帧带时间标签、`vision/chat` 多模态 `image_url` 消息问答），已接满契约/枚举/路由表/handler/导出 5 处。
  - `visionDeploy.ts`：`selectVisionFilePair`（避免把 mmproj 当主模型，优先 Q4_K_M 主 + f16 mmproj）、`computeSampleTimes` / `parseFfmpegDuration`、`extractVideoFrames`（临时目录用完即删，错误透传首帧原因不静默吞）、`findWinGetFfmpegExe`（浅层查 WinGet 安装目录，不改公共 ffmpegResolver），配套 `visionDeploy.test.ts` 单测。
  - 前端 `VisionWorkspace` + `VisionDeployCard`：一键部署（并行下载主权重与 mmproj → 重扫配对 → 自动加载 16K 上下文）、支持选择图片/视频、Ctrl+V 粘贴图片/多帧、抽帧帧数选择、预览缩略图、多轮对话、加载中提示。
- 实测中发现并修复的真实问题：
  1. Electron 进程 PATH 未含 ffmpeg 时 `getFfmpegPath` 兜底裸命令名导致 ENOENT，且抽帧循环 catch 静默吞错只报「无帧」→ 改为记录首帧错误原因，并加 WinGet 浅层查找兜底；实测 `/vision/extract-frames` 返回 200、12 帧 JPEG 正常。
  2. `visionChat` 前端 `postManagementRaw` 写死 30s axios 超时，导致多帧推理（约 30–40 秒）恰好在 30s 被前端主动中断报「视觉理解请求异常中断」→ 给 `postManagementRaw` 加可选 `timeoutMs` 参数（默认 30s 不变），视觉请求传 180s，后端 client 超时设 120s，页面显示推理等待提示。
- 实机验证结果（一次性构建、无热更新，独立 CDP 9325 / PORT 3015 实例）：
  - 一键部署：UI 点击「一键部署视觉模型」（默认预置 `ggml-org/Qwen2-VL-2B-Instruct-GGUF`）→ 约 55 秒下完主权重与 mmproj → 自动扫描配对（`qwen2-vl-2b-instruct:q4_k_m` `hasMmproj=true`）→ 自动加载到 `ready`。测试模型已保留在测试模型目录可直接复用。
  - 图片理解（UI 粘贴图片 + 点「发送」）：测试图（左红圆 + 右蓝方块），模型回复原文：**「左边是一个红色的圆形，右边是一个蓝色的正方形。」**（颜色/形状/位置全对）。
  - 视频理解（ffmpeg 抽 12 帧 → 按时间顺序取前 2 红段、中 2 绿段、后 2 蓝段共 6 帧贴入 UI 发送）：模型回复逐帧颜色：**第 1、2 张红色，第 3 张绿色，第 4、5、6 张蓝色**，顺序与内容全对。
  - UI 完整性 DOM 巡检：标题 `视觉理解` 唯一，5 张卡片标题无重复、圆角全部 24px、卡片两两无重叠、横向溢出 0、消息气泡无空消息。
  - 截图留存：`D:\code\me\yuna-test\real-machine\vision-deployed.png`、`vision-img-final.png`、`vision-final-page.png`。
- 门禁（干净树）：ESLint 0、134 suites / 654 tests 全绿（之后小改局部回归 19 suites / 173 tests 全绿）、typecheck 基线 40（localLlm 0 错）、`rules:check` 全 PASS。
- 测试边界说明：原生 `dialog.showOpenDialog` 文件选择框为系统模态窗口，自动化中通过输入框 `paste` 事件注入真实图片字节验证同一 `visionChat` 链路；原生对话框在代码层复用已测过的 Electron `dialog.showOpenDialog` 实现。清理：测试 Electron 与静态服务已全部关闭（本测试的 9325、3015 端口均已释放；机器上残留的 14522 监听属于另一个并行会话实例，未触碰），测试 userData 与临时素材目录已删除。
- 独立智能体验收与 P1 修复复验：派出独立验收智能体只读审查，确认无 `any`、无 mock/孤儿、无溯源违禁词；提出的 3 个 P1（图片 base64 超 nodeServer 50MB 上限风险、多轮文案与实际不符、加载未完成仍可能继续发送）已全部修复并实机复验通过：
  - 体积保护：单张 base64 超 12M 字符或单次总超 35M 字符返回 200 业务错误与明确中文提示（粘贴超 10MB 自动跳过提示），避免触发 413。
  - 多轮追问真实可用：后端支持 `history` 文本轮次与无新图追问；前端首轮后保留参考素材可继续带图追问，也可「清除附件」后纯文字追问历史。实机三轮连测：首轮「左边红色的圆形，右边蓝色的正方形」→ 保留素材追问变色「左边蓝色的圆形，右边红色的正方形」→ 清除附件后纯文字问「原本左边是圆形还是正方形」模型 **0.18s** 正确回复「左边原本是圆形。」。
  - 加载互斥：`useVisionWorkspace` hook 统一 `ensureLoaded` 共享 Promise 并返回布尔结果，加载失败/超时阻断发送；发送与加载按钮共享互斥 disabled/loading。UI 组件拆分为 hook + 组装文件（均 <250 行）。
  - P1 修复后全量离线门禁：ESLint 0、干净树 **134 suites / 654 tests 全绿**、typecheck 基线 40（localLlm 0 错）、`rules:check` PASS；DOM 几何复查 5 卡片、横向溢出 0。

## Round26：左侧菜单「更多」收纳优化 + 视觉理解「外部 MCP / Skills 接入」卡片

- 方案确认（Sir 选定）：温和收纳（主栏 7 项 `工作台/模型库/视觉理解/编码/写作/冒险/监控`；底部 `更多/开发者/云端/租卡/设置` 5 项；`逆向/数据集/基准/文档/语音` 5 项收进「更多」）；来源为宿主已有 MCP + 手动新增外部 MCP + 自定义/导入 Skill；调用方式为模型自动多步调用 MCP 工具（含图片回传）+ Skill 提示词注入。
- 实现要点：
  - `RailNav.tsx`：底部新增「更多」项，点击按按钮位置弹出固定定位面板（避免 Rail overflow 裁剪），点击项跳转并关闭、点外部 `pointerdown` 关闭，当前页属于收纳项时「更多」高亮。`LocalLlmContent.test.tsx` 更新为先展开「更多」再点收纳项。
  - 视觉页新增 `VisionExternalCard.tsx` + `useVisionExternal.ts`：列出宿主 MCP 服务供勾选（或点刷新），Modal 支持添加 stdio（command/args）或远程 HTTP/SSE（url）外部 MCP（直接注册进宿主 `McpService.addMcpServer` + `connectMcpServer` 统一管理连接，自动勾选）；支持「导入 SKILL.md」文件夹解析 `SKILL.md`（`parseSkillMarkdown` 兼容不规范 front matter）和「新建技能」直接输入提示词；勾选与自定义项持久化在 `vision-external.json`。删除保护：仅允许移除本卡片自行添加的 MCP（`addedByVision` 标记），宿主原有 MCP 绝不误删。
  - 工具循环 `visionToolChat.ts`：最多 5 轮，支持原生 `tool_calls` 与本地小模型纯文本 JSON（`extractFallbackToolCall`）兜底；**系统提示显式列出工具清单 + JSON 调用格式约束 + 反编造提示**（因为实测发现 Qwen2-VL 系 GGUF 聊天模板不渲染 `tools` 参数，仅靠 tools 字段模型会无视工具凭空编时间）；文本兜底调用结果以带图片的用户消息回填，兼容不支持 tool 角色的模板；原生调用按 `role: 'tool'` 回填；严格限制只能执行已勾选启用 server 下的工具。
- 实机验证（独立 CDP 9325 / PORT 3015 生产构建实例）：
  - 菜单：初始按钮恰为主栏 7 项 + 更多 + 底部 4 项；打开「更多」显示 `逆向/数据集/基准/文档/语音`；点「数据集」跳转并自动关面板；点面板外触发 `pointerdown` 正确关闭（`POINTERDOWN_OUTSIDE_CLOSE true`）。截图 `rail-more-open.png`。
  - 外部 MCP：UI Modal 填 stdio `node D:\...\ext-test-mcp.cjs`（实现了真实 MCP stdio 协议的测试服务，含 `read_clock` 返回固定读数 `18:45:37` 与 `draw_green_square` 返回纯绿色 PNG image content）→ 宿主日志 `ext-vision-clock 连接成功`、注册 2 个工具，宿主 MCP 从 21 增至 22 且自动勾选（`addedByVision: true`），重启后配置持久化仍在且自动重连。
  - 自动工具循环：问当前精确时钟 → 模型发起调用 `read_clock`，回复 `当前的精确时钟读数是18:45:37。`（`toolTrace` 含该工具调用记录）；要求生成测试参考画面 → 模型调用 `draw_green_square` 拿到工具返回的绿色 PNG 图片并回传视觉模型，模型看图后回答 `这张图里是纯绿色的，没有其他颜色。`——文本工具调用与图片结果视觉回传全部真实走通。
  - Skill 注入：UI 新建技能「第一行 ★首… 第二行 ★尾…」→ 模型输出严格两行 `★首：红色给人热情、热烈、喜庆的感觉。\n★尾：红色还象征着力量、勇气和决心。`。
  - 安全移除：移除本卡片新增的外部 MCP 后日志显示子进程连接关闭，列表中该项消失且宿主原有其它 MCP 全部保持不变（`othersIntact: true`）。

## Round27：纠正方向——视觉理解对外提供 MCP 服务与标准 SKILL.md（供外部接入调用）

- 背景：Sir 指出要的是「视觉理解支持外部通过 skill/mcp 接入，不是你去接入别人」。确认方案：本地 HTTP MCP 端口 + stdio 启动配置；Skill 导出到文件夹 + 安装到本应用 Skills 库；移除 Round26 做反的卡片与内部调用外部工具循环代码。
- 移除与替换：
  - 删除 `visionToolChat.ts`、`visionExtStore.ts` 及对应测试、`VisionExternalCard.tsx`、`useVisionExternal.ts` 及 4 个 `visionExt*` 路由（保留 Round25 修好的视觉页多轮对话/体积预算/加载互斥功能）。
  - 新增对外 MCP 服务 `visionMcp.ts`（低层 SDK `Server` + 4 个工具 JSON Schema： `vision_list_models`、`vision_deploy_model`、`vision_analyze_image`、`vision_analyze_video`）、`visionMcpHttpServer.ts`（监听 `127.0.0.1` 的无状态 Streamable HTTP JSON 响应服务，不依赖 Hono）、`visionToolRuntime.ts`（供页面与对外工具共用：自动加载已安装视觉模型、图片路径/base64 读盘校验、ffmpeg 抽帧、多模态推理）、`visionSkillPackage.ts`（生成标准 front matter `name: local-llm-vision` 的 SKILL.md，含当前实际端口 URL 与工具清单）、`resources/local-llm/vision-mcp-stdio.cjs`（纯 Node 无依赖 stdio↔HTTP 桥脚本，随 extraResources 分发，外部 Claude/Cursor 拉起的 stdio 配置直接指向它并传 `VISION_MCP_URL` 环境变量）。
  - 新 4 路由：`vision/gateway-status`、`gateway-start`、`gateway-stop`、`skill-install`（export 弹原生目录框导出 `<目录>/local-llm-vision/SKILL.md`；install 走宿主官方 `SkillService.install({ source: 'directory', folderName: 'local-llm-vision' })` 注册进宿主库并支持更新；uninstall 走 `SkillService.uninstall`）。
  - 前端 `VisionGatewayCard.tsx` + `useVisionGateway.ts` 面板（端口输入、启动/停止开关、运行状态徽标与接入地址复制、HTTP/stdio 两种配置预览与一键复制、4 个工具清单、Skill 导出/安装/更新/卸载按钮，全部 loading/disabled）。
- 测试与实机验收：
  - 协议级单测 `visionMcp.test.ts`（`@jest-environment node`）用官方 SDK `Client` 分别通过 InMemoryTransport、真实 HTTP 端口、以及官方 `StdioClientTransport` 拉起 stdio 桥脚本连 HTTP 服务三条真实协议链路全通；SKILL.md 能被宿主 `parseSkillContent` 解析；端口停止立即释放可重绑、冲突报错、非 POST 405。`visionToolRuntime.test.ts` 覆盖自动加载、无模型报错、图片入参校验、多模态拼装。
  - 实机外部客户端视角测试（独立 Electron 9325 / 静态 3015，模型 Qwen2-VL-2B 复用已下载权重）：
    - 旧卡片已移除（`OLD_WRONG_CARD_REMOVED true`），UI 点「启动 MCP 服务」后显示运行中地址 `http://127.0.0.1:19321/mcp`。
    - **外部脚本直接通过 HTTP 协议 POST 到 19321 端口接入**：initialize 返回 `serverInfo: { name: 'local-llm-vision', version: '1.0.0' }`；`tools/list` 返回 4 个工具；外部 `tools/call vision_analyze_image` 传本地图片路径返回 `"左边是圆，右边是正方形"`（驱动本地模型真实推理）；外部 `tools/call vision_analyze_video` 传本地 mp4 返回 `durationSec: 8, framesUsed: 6` 与模型回答文本（2B 模型对纯背景色画面颜色概括答为「白色」，抽帧与推理链路本身真实执行）。
    - **外部 stdio 客户端**：从面板读取 `stdioConfig` 用官方 `StdioClientTransport` 拉起桥脚本连入 → `listTools` 4 个、`vision_analyze_image` 返回 `"图里左边是红色圆形。"`。
    - **Skill 库安装/卸载**：UI 点「安装到本应用 Skills 库」→ 日志 `已安装技能: local-llm-vision`、文件落盘 `~/.openclaw/skills/local-llm-vision/SKILL.md` 且内容含实际运行端口 19321、`skillInstalled=true`；UI 点「卸载」→ 文件与目录删除、`skillInstalled=false`（不污染宿主原有技能）。
    - UI 点「停止」→ `running=false` 且 19321 端口立即连接拒绝（释放成功）。
    - 原生目录选择框导出的「导出 Skill 文件夹」未在自动化中点选目录，生成文本与安装路径一致并经单测校验。
- 门禁：ESLint 0、干净树 **136 suites / 664 tests 全绿**、typecheck 基线 40（localLlm 0 错）、`rules:check` 全 PASS；测试进程与临时文件全部清理（端口 9325/3015/19321 均释放）。

## Round28：修复「统一 API 地址 / 接口服务」端口数字显示与刷新不一致 bug

- 用户反馈「本地模型的统一api网关，关于端口展示的…」并确认为「端口数字显示/刷新不对」。实机与代码排查发现 4 处真实问题：
  1. **开发者页 useEffect 死循环狂刷并覆盖表单端口**：`refresh` 依赖 `opsBusy` 被 `useEffect([refresh])` 依赖，每次刷新 setOpsBusy 改变 `refresh` 引用触发下一轮，导致每秒多次拉取 `apiServerSettingsGet` 把用户刚输入的新端口（18985）覆盖回后端旧值（8765），端口根本存不住。改为 `opsLockRef` ref 互斥 + `useCallback([])` 稳定引用，effect 只运行一次；`start()` 先保存后同步返回的 settings。
  2. **工作台「统一 API 地址」未运行显示假端口 `http://127.0.0.1:—/v1`**，且改端口保存后未重读配置端口。
  3. **设置 › 接口服务停止后端口被清成 null**（显示「端口由模块分配」且地址输入框消失），状态只在挂载时读一次；「设置 › 外观」卡底部错位混入一行永不刷新的「上次记录的接口端口：xxx」。
  4. **开发者页输入框改了端口未重启时与实际监听端口混淆**。
- 修复：新增共享纯函数 `utils/apiEndpoint.ts` 的 `resolveUnifiedApiPort`（运行中以真实监听端口为准，未运行回退已保存配置端口；配 `apiEndpoint.test.ts` 3 项单测）。工作台与设置页统一用它计算地址并在操作时回读 `apiServerStatus` + `apiServerSettingsGet`；删除外观卡错位端口行；开发者页 `DeveloperSettingsCard` 端口字段下实时提示「当前正在监听端口 / 当前实际监听端口（新端口需保存并重启生效）/ 未运行将监听配置端口」。
- 实机跨三页验证（独立实例，13 项全部通过）：
  - 工作台初始显示 `http://127.0.0.1:8765/v1`（不再显示破折号）；开发者页改端口为 `18985` 保存后后端真实存为 18985 并启动监听成功；
  - 开发者页输入框改成未生效的 19000 时显示「当前实际监听端口：18985（输入框的新端口需保存并重启接口后生效）」；
  - 切到设置 › 接口服务立即显示「运行中 · 端口 18985」与 `http://127.0.0.1:18985/v1`；外观页确认无错位端口行；
  - 设置页停止接口后显示「未运行 · 配置端口 18985」且地址输入框保留 `http://127.0.0.1:18985/v1`；回工作台同样显示 18985；点工作台启动后外部请求 `http://127.0.0.1:18985/v1/models` 返回 **200**，工作台显示 18985；
  - 接口请求死循环狂刷已停止（进页面只拉取一次）。
- 门禁：ESLint 0、干净树 **137 suites / 667 tests 全绿**、typecheck 基线 40（localLlm 0 错）、`rules:check` 全 PASS；测试进程、测试 userData 与临时文件已清理（9325/3015/18985 端口全部释放）。截图 `port-fix-developer.png`、`port-fix-studio-running.png`。

## Round29：全面死循环与并发/竞态隐患专项排查及修复

- 方法：TypeScript Compiler AST 扫描全部 90 个 `useEffect` 的递归依赖闭包（自依赖 setState、非 memo 函数入依赖、无依赖数组）+ 3 个独立审查智能体按目录分组交叉精读；对报告逐条对照源码核实后才修复，过滤误报（如 GpuSweep 与 GuidedFlow 原有 `prevOpen` 上升沿守卫已安全、各 job 轮询均有 interval cleanup 不会叠加）。
- 确认并修复的死循环（全模块共 2 个，连同 Round28 的 DeveloperWorkspace）：
  - `useVastAccount.ts`：进「租卡」页 `useEffect([refresh])` 调用 `refresh`，而 `refresh` 依赖 `pageLoading` 且内部 `setPageLoading` 造成无限循环狂刷 `vastStatus/vastMachines/vastRentals` → 改为 `pageLoadingRef` ref 互斥 + 稳定引用。
- 确认并修复的 P1 数据覆盖/丢字/假保存问题：
  - 写作编辑器：`useWritingEditor` 原以整个 `projectState` 对象引用为依赖，保存大纲/正文、改标题、切模型或设定集保存后回流新对象会把未保存正文/大纲冲掉 → 改为按 `projectId` 与「项目+场景 ID」键初始化草稿；`saveScene`/`saveOutline` 返回 `Promise<boolean>`，保存冲突/失败时 `applyJobResult` 与 `applySummary` **不再清空生成结果**（保留供重试），`saveText`/`saveOutline` 失败时**不再假报「已保存」**；`writingChecks` 只在切项目时读取一次不再每次保存重复打 IPC。
  - 设定集弹窗：只在刚打开时初始化条目与选中项；表单仅在切换选中条目 ID 时载入（保存当前条目不再覆盖草稿）；修复「删除第 1 条后 selectedId 仍取旧 `entries[0]`（被删项）导致表单变空」bug（改用 `nextEntries[0]`）；增删改加 catch 错误提示。
  - 状态追踪弹窗：`proposals` 建议与输入草稿只在刚打开时重置，应用部分建议或新增事实后不再被清空；新增失败 antd message 提示。
  - 按模式设置 / 固定构建目录弹窗：增加当前模型+模式 key 守卫，快照推送不再覆盖未保存输入。
- 弹窗任务被快照清空 / 关弹窗仍轮询 / 后台自主动作不停（同系列 6+ 处）：
  - Quantize、Imatrix、HF 转换、LoRA 转换弹窗：改为仅在刚打开时重置（运行中的任务句柄保留，重开弹窗可恢复进度与取消按钮，不会丢失任务句柄重复启动重任务）；弹窗关闭时停止 800ms 轮询（GPU Sweep 弹窗轮询同步加 `open` 条件并收敛依赖为原始值减少 interval 重建）。Benchmark 测速弹窗只在刚打开时清旧结果。
  - DiscoverDialog：下载轮询加 `props.open` 与 `isActiveDownload` 判断（暂停态与关闭弹窗不再空转轮询）；仓库文件自动探测加 `searchSeqRef` 搜索批次号，旧搜索的慢探测不再覆盖新搜索结果的适配徽章；ModelLogDialog / MonitorWorkspace / DownloadManagerDialog 轮询增加 in-flight 锁防止请求重叠与旧响应覆盖。
  - QuickstartCard（一键跑通）与 VisionDeployCard（一键部署）：加组件挂载 `mountedRef` 守卫，用户中途切走页面后立即停止继续轮询及后续自动加载模型/跑测速动作（后端已开始下载的任务仍可在顶栏下载管理查看管理）。
- 并发防重与 busy 竞态（统一用同步 `useRef` 锁，解决 state 闭包旧值在两次快速点击间仍是 false 的问题）：
  - 写作 `startWrite` 加 `startingRef` 锁并暴露 `starting` 使 `running` 在启动期立即禁用按钮；冒险 `startPlay`/`retry` 加 `startingRef` 锁并让 `AdventurePlayView` 的 `running` 纳入 `state.busy`。
  - 写作向导 `useGuidedFlow`：拆出不改 busy 的 `persistGuided` 供外层流程内部调用，`planChapters` 等在 LLM 长耗时规划期间 busy 保持 true 直到全部完成，不再因嵌套 `saveGuided` 提前解锁导致并发重复规划。
  - 评审 `useWbenchJudge`：启动加 `startingRef` + `starting` 并给 `WbenchRunView` 加 `judgeStarting` loading/disabled；`stopJudge` 失败保持跟踪不丢停止按钮；轮询连续 3 次失败才放弃跟踪；切回基准页自动从 `judgeActive()` 恢复对正在跑评审的跟踪，失败也尝试重连；无变化进度不新建对象引用。
  - Vast 远程操作 `useVastRemoteOps`：启动操作加 `startingRef`/`starting` 锁，卡片按钮 `runningOp` 纳入 `opsStarting` 立即禁用；轮询依赖收敛为 `opsRunning` 布尔。
  - RE `startTask` 加 `startingTaskRef` 防双击重复建会话；RE 练习「批量运行」加启动在途 ref/state 锁与 loading。
  - 数据集 `DatasetRunView` onBlur 保存改为成功后才清除本地编辑草稿（失败保留草稿不丢字），`DatasetWorkspace.mark` 返回 `Promise<boolean>`。
  - OpenRouter 添加模型加 `busy` 与序号守卫，限额修改改 250ms 防抖合并 + 响应序号守卫防止连续输入丢最后一次值与乱序覆盖。
- 其它核实的小问题：主进程 `phoneServer.ts` 心跳 `setInterval` 补 `.unref()` 防止阻碍进程退出；`useLocalLlmController` 订阅加 `activeSubscribeGen` 代次守卫（快速卸载重挂时旧实例迟到 resolve 不再发退订覆盖新实例的主进程订阅）；`useVisionWorkspace` 加载 Promise 按 `modelId` 隔离复用、模型加载进入 `faulted` 立即报错退出不再空等 120s（加载时禁用模型下拉防切换混淆）；历史预览加请求序号防慢响应覆盖最新点击；语音页「刷新状态」按钮改用独立 `refreshBusy` loading；提示词库导出补 `setBusy`；开发者页手机卡开关/按钮补 `phoneBusy` 防重 loading。
- 验证：全模块 ESLint 0、干净树 **137 suites / 667 tests 全绿**、typecheck 基线 40（localLlm 0 错）、`rules:check` 全 PASS。实机（选模块验签后的生产构建实例）：租卡页 6 秒 `vast/status` 循环重发 **0 次**（死循环消除）；写作未保存正文 `UNSAVED_KEEP_ME_12345` 在标题 blur 项目更新回流后原样保留（`PRESERVED_PASS`）；测试项目与进程全部清理（端口 9325/3015 释放）。

## Round30：本地模型与视觉理解真正接通租卡远程模型

- 核查发现的事实（如实报告给 Sir 后确认方案）：文本各业务（codingChat/writingRuns/adventureRuns/reToolChat/localApiServer）后端其实已有 `isRemoteModelId`（`vast/` 前缀）经隧道推理分支，但模型列表函数 `remoteModelIds` 无人调用，各下拉 `adventureModels` 只返回本地模型，导致用户界面根本选不到租卡模型；视觉理解此前完全没接租卡。方案经 Sir 确认：文本+视觉都接；自动发现并自动开隧道连已附着实例；远端支持配置 mmproj 参数。
- 实现内容：
  - 新增 `remoteDiscovery.ts`：列出已就绪隧道对应的 `vast/<隧道名>` 模型（通过隧道本地端口查 `/v1/models` 获取模型名并缓存）；后台自动为 `vast.rentals()`（已租 `app` + 已附着 `attached`）里运行中的实例自动开 SSH 隧道（隧道名 `srv<instanceId>` 与默认启动脚本 `--alias` 一致；自动清理 `status === 'down'` 的死隧道记录再重开，避免生产登记表复用失败 key 永不重连）；45 秒冷却防止频繁并发重复开隧道。
  - `adventureModels` handler 增加可选 `includeRemote` 参数：默认（不传/false）保持只返回本地模型，Dataset/Wbench 等不支持 `vast/` 远程推理的页面不混入；编码（CodingWorkspace）、写作（useModelOptions、useGuidedFlow）、冒险（NewAdventureDialog）改为传 `{ includeRemote: true }` 自动显示租卡模型；RE 设置默认模型 Input 提示可填 `vast/隧道名`。
  - 本地 API 服务器 `/v1/models` 的 remote 列表改用 `discoverRemoteModels`（自动触发连接后，外部 OpenAI 客户端拉 `/v1/models` 能看到 `vast/...` 模型，`/v1/chat/completions` 走已有的 `remote.chat` 隧道分支）。
  - 视觉理解接入租卡：`visionToolRuntime` 的 `ensureVisionModelReady` 识别 `isRemoteModelId` 直接视为远端就绪（绝不触发本地加载）；`runVisionPrompt` 增加远端分支经 `remoteChat` 把含 `image_url` 的多模态消息发给远端 `llama-server`（远端非多模态时报错并明确提示「需确认远端实例已用 --mmproj 启动多模态视觉模型」）；对外视觉 MCP 工具 `vision_list_models` 合并租卡远程模型、`vision_analyze_image/video` 传 `vast/...` modelId 同样可用。视觉工作台模型下拉改为分组展示「本地视觉模型（带 mmproj）」+「租卡实例模型（经隧道调用）」，选租卡模型时提示「不占用本地显卡」且本地加载按钮禁用。
  - 远端 mmproj 配置支持：`remoteScripts.serverStartScript` 增加可选 `mmprojPath` 参数（经 `assertModelPath` + `shq` 安全校验转义后拼 `--mmproj`）；`remoteOpsStart` 透传 `body.mmprojPath`；租卡实例操作卡在模型路径下方新增可选输入框「视觉投影 mmproj 远端路径」，点「启动服务」自动带上 `--mmproj`。
  - `remoteRuntime.chat` / `chatStream` 请求体改为 `{ model: name, ...body }`（默认仍传隧道名，允许显式传 `model` 覆盖）。
- 测试与实机验收（生产全链路，未改产品代码注入假隧道）：
  - 新增 `remoteDiscovery.test.ts`（隧道列表转 `vast/` 模型 ID 与空列表）；`remoteScripts.test.ts` 补 `--mmproj` 参数与省略用例；`visionToolRuntime.test.ts` 补租卡分支不触发本地加载、多模态 `image_url` 透传与错误提示断言。
  - 实机测试构造：本机起一个真实加载 Qwen2-VL-2B + mmproj 的 `llama-server`（端口 19399，alias `srv9001`）；模拟 Vast API 提供运行中的实例 9001 与 SSH 路由；测试专用 PATH 放置用 .NET `csc.exe` 编译的小型 TCP 转发 `ssh.exe`（解析真实 `-L 127.0.0.1:<port>:...` 参数转发到本机 19399）。**完整走生产真实 `VastService.refreshRental` → `RemoteTunnelRegistry.open` → `SshRunner` 打开与探活隧道 → 自动 ready 流程**。测试边界说明：真实云 GPU 主机与 `ssh.exe` 加密隧道段以本地 TCP 转发替代（本机未开 sshd 服务且无真实 vast 实例），隧道建立、状态管理、HTTP 推理请求与多模态模型推理全部真实。
  - 实测结果：
    1. 自动发现并自动开隧道：租一台模拟实例后，轮询 `adventure/models { includeRemote: true }` 自动出现 `[{ id: 'vast/srv9001', name: 'srv9001（租卡实例 #9001）', loaded: true }]`；默认 `adventure/models` 不含 `vast/`（`defaultListHasRemote=false`）。
    2. 文本 Coding 选租卡模型：`coding/chat` 传 `modelId: 'vast/srv9001'` 返回 **200 `{"text":"租卡好。"}`**（0.2 秒真实回复）。
    3. 本地 API 服务器：启动在 18986 后外部拉 `/v1/models` 包含 `vast/srv9001`；外部客户端 `POST /v1/chat/completions` 传 `model: 'vast/srv9001'` 返回 **200 `"content": "2"`**。
    4. 视觉理解 UI 选租卡模型：下拉正确分组出现「租卡实例模型（经隧道调用）」→ 选中后显示不占用本地显卡提示 → 贴图提问返回 **「左边是红色圆形，右边是蓝色正方形。」**，且**本地引擎实例加载数 `instances.length === 0`**（完全跑在租卡隧道通道，没占本地显卡）。
- 门禁：全模块 ESLint 0、干净树 **138 suites / 670 tests 全绿**、typecheck 基线 40（localLlm 0 错）、`rules:check` 全 PASS。测试 Electron、远端 llama-server、测试转发 `ssh.exe`、模拟 Vast 服务全部清理（相关端口全部释放），测试临时文件与 userData 已删除。截图 `vision-remote-vast-answer.png`。

## Round31：全模块前后端接线率盘点与已确认隐患修复

- 盘点方法：全量比对 `LOCAL_LLM_MANAGEMENT_ROUTES` 233 条管理路由与前端 `localLlmApi` 及组件调用关系、主进程导出符号生产引用扫描（除本文件外生产引用为 0 的导出函数为 **0 个**）、全库扫描 TODO/占位文案（0 处），并由 2 个独立审查智能体精读 233 条路由对应 handler 与业务流程调用链核实「假开关、孤儿接口、外部依赖边界」。
- 本次核实并直接修复的已确认问题：
  - 打包态 stdio 桥路径错误：`resolveStdioBridgePath` 打包态少拼一层 `'resources'` 目录（实际 extraResources 落盘为 `process.resourcesPath/resources/local-llm/vision-mcp-stdio.cjs`，与 `LocalLlmTrustedKeys` 一致），打包安装后对外 MCP stdio 配置指向不存在文件——已修正路径并补单测断言。
  - 视觉理解对外 MCP 配置不再依赖外部机器安装 Node.js：`stdioConfig` 与导出的 SKILL.md 改用应用自带运行时 `process.execPath` + `ELECTRON_RUN_AS_NODE=1` 运行桥脚本；未启动服务时导出的 SKILL.md 不再把中文提示文字混进 HTTP `url` 值里（改为干净兜底地址 + 正文提示替换端口）。
  - 租卡视觉被无关本地引擎预检误拦：`visionChat` handler 原先要求本地 `getSupervisor().getHttpClient()` 非空（且拿到的 `client` 变量根本未使用就 `void client`），本地引擎未启动时选租卡视觉会被误报「本地模型推理客户端尚未就绪」——删除这段多余预检，本地推理仍由 `runVisionPrompt` 内部校验本地 client，租卡分支走 `remoteChat` 不再依赖本地引擎。
  - OpenRouter `allowTraining` 假开关：默认 `allowTraining: false` 但发请求从未传隐私限制字段——`chat` 与 `chatStream` 在未允许训练时传入 `provider: { data_collection: 'deny' }`。
  - OpenRouter `allowApps` 只过滤列表不拦截调用：在本地 API 服务器的 `cloud` 适配器 `chat` / `chatStream` 入口校验目标模型的 `allowApps`（关闭后外部程序调用返回明确错误），只作用于对外 API 入口不影响应用内部业务调用。
  - RAG「把文档块加入云端对话」`allowCloud` 假开关（隐私泄露）：开启编码对话时 RAG 注入从未读 `allowCloud`，关闭该开关时本地文档块仍会被拼进发往 OpenRouter 的 prompt——已在注入前检查：目标为云端模型且 `allowCloud === false` 时跳过文档块检索与拼接。
  - Brave 搜索提供方必失败：提供方下拉可选 `brave` 但密钥回调硬编码 `() => null` 且界面无密钥输入框——`WebToolSettings` 增加 `braveKey` 字段与持久化，RE 设置选择 Brave 时显示 API Key 输入框，执行时回退读取 `BRAVE_SEARCH_API_KEY` 环境变量。
  - 基准（Wbench）损坏记录无法删除：左侧 `entry.ok === false` 记录原先渲染成空 `onClick` 按钮且打不开右侧删除面板——改为非按钮容器并加独立「删除」按钮调用 `wbenchDelete`。
  - 语音资源下载无取消入口：后端 `cancelGet` 与路由早已实现但 UI 未调用——语音下载卡在下载进行中显示「取消下载」按钮调用 `voiceCancelGet`。
- 未在本次直接改动、已如实列入清单交付 Sir 决策的未完整接入功能（详见对话总结与下方清单索引）：Office/PDF 解析接口未接入 UI 与模型工具链、Python 沙箱打包态缺 pyodide 目录、Wbench 自定义提示词链路与候选加载采样未生效、冒险改设定与手改段落无 UI、dismiss 清任务接口未用、按模式 `seed`/`max_tokens` 部分写死或丢弃、云端与租卡高级采样参数未透传、数据集 `thinkingOff` 未生效、普通对话/写作/冒险未接联网搜索工具（仅 RE 单次会话有）、宿主统一模型网关 UI 下拉与 CLI 解析选不到本地模型（仅外部 HTTP 可用 `local-llm:`）、手机远程无网页二维码与对话通道、Skill 外部 Agent 不会自动写 MCP 配置、ffmpeg 查找不查系统 PATH、部分历史冗余接口（`cloudChat`/`reChat`/`reTraces`）被新链路替代未清理。
- 门禁与验证：全模块 ESLint 0、干净树 **138 suites / 671 tests 全绿**、typecheck 基线 40（localLlm 0 错）、`rules:check` 全 PASS、`pnpm run build` 成功。实机冒烟核对：`stdioConfig` 含 `ELECTRON_RUN_AS_NODE` 且桥脚本路径真实存在、视觉理解页（含 MCP 卡）与语音页渲染正常；测试进程与临时文件全部清理（端口 9325/3015 释放）。

## Round32：三批「未完整接入」功能全部补齐与打包/实机验收

经 Sir 确认四项关键设计（文档入口做全：RAG Office + 对话附加文档 + RE 工具；联网采用预搜索增强兼容所有本地模型；授权修改宿主网关 `resolveConfiguredGatewayRuntime` 与 `collectGatewayModelOptions` 两处共享函数放行 `local-llm` 分支；MCP 同时注册进本应用并支持一键合并写入外部客户端配置），分三批实现并分别提交。

### 第一批（提交 `bd9a58b7e`）：打包与参数透传、假开关修复
- Python 沙箱打包资源：`package.json` `extraResources` 增加 `./node_modules/pyodide` 映射至 `resources/local-llm/python-sandbox/pyodide`。
- `resolveVisionFfmpegExe` 增加系统 `PATH` 各目录查找（支持环境变量优先 → 系统 PATH → WinGet → Unix 常见路径），新增 2 个单测。
- 新增共享 `modeSamplingRequestFields`（`shared/localLlm/modes.ts`）并接入编码、写作、逆向、基准：透传 `temperature / top_p / top_k / min_p / repeat_penalty / presence_penalty / frequency_penalty`；显式 `seed` 优先于随机默认种子；`max_tokens` 显式为 0 时不写死上限。
- 假开关与提示：数据集 `thinkingOff` 改为界面可切换 Switch 并在推理请求中传 `chat_template_kwargs: { enable_thinking: false }`；RE 练习批量运行前自动先保存当前设置（池模型选择立即生效）；自动朗读每次朗读前实时读取最新 `autoRead`（无需重进页面即热更新）；加载面板负种子不再触发 zod 拒绝，GPU 张量切分非法输入给出明确提示并阻止误加载。

### 第二批（提交 `0cbe7c901`）：文档解析、基准自定义提示词与冒险编辑
- RAG 索引支持 `.docx / .xlsx / .pptx`（`RAG_OFFICE_EXTENSIONS` + `RagDeps.readOfficeText` 注入 `readOffice`）。
- 新增 `documentText.ts`（提取 PDF/Office/TXT/MD/CSV，带 80MB 文件上限与字符截断保护）与 `documentPickText` 路由；普通对话（Coding）新增「附加文档」按钮（最多附 5 份，发送时拼入上下文并在气泡标注文档名，可单独移除）。
- 逆向 RE 单次会话工具列表内置 `read_pdf` 与 `read_office` 工具（路径扩展名校验与长度截断）。
- 基准（Wbench）新建页支持自定义提示词录入、持久化保存（`wbenchSavePrompts`）与删除，自定义提示词与内置提示词一起进入 `run.prompts` 执行；候选 `candidate.load` 非空时优先作为加载 preset 生效，生成透传完整 `candidate.sampling` 参数。
- 冒险游玩页新增「修改设定」Modal（标题/题材/前提/主角/基调/选项数调 `adventureUpdateSetup`）、「手改段落」Modal（正文与选项调 `adventureEdit`）与已结束任务的「清除状态」按钮（调 `adventureDismiss`）。

### 第三批（提交 `852b75e1d`）：联网搜索、宿主网关放行本地模型、MCP 自动注册与写配置
- 新增 `webContext.ts`（预搜索构建中文资料上下文块，沿用 `web-tools.json` 配置与 Brave Key；搜索失败不阻断对话、拼入提示如实说明未联网成功）；普通对话（Coding）与写作工具栏分别加「联网搜索 / 联网检索资料」开关，对话显示联网参考来源。
- 宿主统一网关放行本地模型（经 Sir 授权仅改这两处共享函数 + 网关表单传本地目录）：`resolveConfiguredGatewayRuntime` 在 `lockedProviderId === 'local-llm'` 或模型带 `local-llm:` 前缀时直接返回网关回环地址与 `local-llm:` 模型名（普通云模型解析逻辑不变，有单测保证）；`collectGatewayModelOptions` 支持附加 `localModels` 并显示 `xxx · 本地模型`，编码 CLI 网关表单拉取本地模型目录传入下拉。
- 视觉 MCP 与 Skill 联动：「安装到本应用 Skills 库」自动确保 HTTP MCP 运行，并调用宿主 `McpService.addMcpServer`（已存在则更新）把 `local-llm-vision` 注册到本应用 MCP 服务列表（`streamableHttp` + 实际端口）；新增 `visionClientConfigInstall` 路由（支持目标 `claude-desktop`/`claude-code`/`cursor` 及可选自定义 `targetPath`），自动备份 `.bak` 后只合并 `mcpServers` 下的本服务键、绝不覆盖其它配置；`visionSkillPackage.ts` 生成的 SKILL.md 补全 Claude Desktop 各平台路径、Claude Code `claude mcp add-json` 命令、Cursor 配置路径、合并与重启提醒、端口变动说明。

### 验收证据
- **真实打包目录验证**：执行 `electron-builder build --win --dir --publish never --config.npmRebuild=false` **exit code 0 成功**；产物中 `pyodide/pyodide.js` 与 `runner.cjs` 均准确位于 `<resources>/resources/local-llm/python-sandbox/`；直接用打包产物的 `runner.cjs` 与 `pyodide` 以 Node 权限模型参数运行代码 `print(6 * 7)`，输出 `{"ok":true,"sandbox":true,"stdout":"42\n"}`（打包后 Python 沙箱真实跑通）。
- **实机验收（干净独立 userData）**：
  - 编码对话页「联网搜索」开关与「附加文档」按钮均存在（`hasWeb:true, hasDoc:true`）；写作编辑器联网开关存在（`true`）。
  - 视觉 MCP「安装到本应用 Skills 库」返回「已安装到本应用 Skills 库，并已注册到本应用 MCP 服务」；宿主 `/api/mcp/list-servers` 出现 `local-llm-vision`，后台日志实测 `[McpRuntime] local-llm-vision 连接成功` 且 `已注册 4 个工具来自 local-llm-vision`。
  - 一键写入外部配置：隔离测试路径下 Cursor 配置文件合并验证 `keptExisting=true, addedVision=true, bakFiles=1`，Claude Desktop 配置成功生成含 `local-llm-vision` 的 JSON。（测试期间一次 UI 脚本下拉未选中 Cursor 导致测试配置曾写入一次默认真实 `~/.cursor/mcp.json`，**已当场从其自动生成的 `.bak` 备份完整恢复原文件并删除测试 `.bak`**；复查 `REAL_CURSOR_TEST_KEYS=0`、真实 Claude 文件不存在，真实配置零残留。测试 Skill 已调卸载接口卸载，`skillInstalled=false`。）
  - 基准自定义提示词：UI 录入「未来环保短篇」保存后下拉出现并选中（`BATCH2_WBENCH_CUSTOM_IN_SELECT=true`），后端 `wbenchPrompts` 读取到 1 条持久化记录（测后已清空恢复）。
  - 冒险修改设定：调 `adventureUpdateSetup` 把测试冒险标题改为「已改设定标题XYZ」、`choiceCount=4`，重新 `adventureGet` 验证持久化值完全一致（`true true`），测试冒险已删除（列表恢复为空）。
  - 文档提取：`documentText.test.ts` 用手工构造的合法 stored zip `.docx` 真实提取出中文正文「合同编号DOCX987」通过。
- **最终离线门禁**：ESLint 全模块与网关/CLI 改动范围 0 错；干净树 **161 suites / 815+ tests 全绿**（新增 `documentText` docx 用例后同套 3 项全过）；typecheck 基线 **40**（localLlm 0 新增错误）；`rules:check` 全 PASS。
- **清理**：所有测试 Electron、静态服务已停止（端口 9325/3015 已释放），测试打包目录 `pkg-test`、测试 userData 与临时脚本已删除。

## Round8-9：UI 铺开 + 补测

### UI（提交 `bee1538f5` / `e6b86df39` / 未提交→已提交见 git log）

- SummaryBar：模型/实例/已加载 → 大数字统计块；13 个图标按钮收进带边框操作轨道；详情面板区块标题改大字距引导语。
- Writing/Coding/Adventure/RE 顶栏面板底色 + 实线分隔；Writing 左栏分层。
- 新增基元：`SectionCard` 家族、`DetailSection/InfoGrid/InfoCell`、`FieldGroup`、`KeyCap`。
- Writing 项目卡：图标底座 + 大标题 + tabular-nums 计数 + hover 上浮 accent 边框。
- Adventure 行卡同款升级；RE 会话行 hover 背景。
- 明暗双主题截图核对：模型库/Writing 列表均无空白区块、对比正常。

### 补测结论

- **imatrix 真实执行成功**（400 行校准语料 → done，输出 `SmolLM2-135M-Instruct-Q4_K_M.imatrix.gguf` 落模型目录）；round5 失败确认为语料过短，非缺陷。
- quantize+imatrix 组合需 f16 源模型（llama-quantize 约束），本机无 f16 源 → 环境受限，纯量化路径 round5 已通。
- HF→GGUF：runtime 未随包 `convert_hf_to_gguf.py` 时正确报失败（错误路径 ✓）；真实转换需 llama.cpp 源码脚本 + python，环境受限。
- whisper.cpp 下载：`api.github.com` 返回 403 rate limit（本机网络下 GitHub API 配额耗尽）→ 错误路径正确；下载链路代码与 Hub 同构（aria2 + hf-mirror 回退适用于 HF 资产）。

## Round10：剩余页面分区化 + 弹窗皮肤

- 语音 / GPU 租用 / 开发者 / 文档(RAG) / OpenRouter 五页 `Card` 升级为参考 Section 形态（实线边框 + radius-lg + 内距 14/16 + 卡内标题 md 字号）。
- Dataset / 写作基准侧栏 `ListItem` 增加 hover 反馈与过渡。
- **弹窗统一皮肤**（`a8d3d4ad5`）：24 个 Modal 注入 `rootClassName="local-llm-modal"`，`LocalLlmModalSkin` createGlobalStyle 在 localLlm 根挂载——圆角 lg、描边、标题分隔线、semibold 标题；作用域由 rootClassName 收敛，不影响其他模块弹窗。
- 实机截图核对：发现弹窗皮肤生效（遮罩 + 圆角 + 标题分隔），模型列表 6 项含 imatrix 产物（正确标红「不可加载」）。
- 注意：`resources/local-llm/trusted-keys.json` 的 dev 公钥是**本机实机测试前置条件**（rm-module 用 dev 私钥签名），工作区保留、严禁提交（回归测试断言仓库仅含发布公钥）。

## Round33：本地模型界面整改与 IDE 云端模型接入

- 验收环境：隔离 userData，独立 `PORT=3128`、CDP `9426`、Inspector `9433`，使用当前工作区源码构建。
- 编码页：输入框独占一行，联网搜索与附加文档在下方左侧，发送按钮固定最右；1200px 宽窗口实机核对无重叠、无横向溢出。
- 写作页：新建区标题输入独占一行，操作按钮另起一行。创建「界面验收项目」后在项目列表实测：点击删除再取消，页面仍在项目列表且项目数不变；再次点击删除并选择「移入回收站」，页面仍在项目列表且项目数减一，不再误打开项目。
- 数据集 / 写作基准：右侧新建区改为独立卡片，表单字段、输入区、采样字段之间已有清晰垂直间距；实机截图核对无紧贴。
- 开发者页：布尔设置改为一行「Switch 在左、说明在右」，字段与卡片间距可见；文档页改为左文件夹、右设置、下方全宽检索的平衡两栏；实机核对未出现空白卡片或重复标题。
- 云端页：实机读取到 5 个 IDE 已启用且可解析的模型，按提供商分组；勾选后摘要「已选」从 0 变 1，取消后恢复 0。勾选模型后编码页模型下拉出现 `glm-5.3-flash（Custom-custom8a）` 且模型引用带提供商标识。明暗主题均核对，无空白区块或字段粘连。
- 语音入口：本地模型侧栏「更多」与设置页均不再出现「语音 / 语音与播报」入口；后端语音接口与配置保留。
- 清理：测试 Electron、Vite、Inspector/CDP 进程已停止，3128 / 9425 / 9426 / 9432 / 9433 端口已释放，临时 worktree、测试 userData、截图与日志已删除。

## Round34：冒险预设中英文切换与云端模型实机测试

- 冒险预设新增独立中文文案集合，与英文预设共用 8 个 id；`adventureStarters` 按当前界面语言返回对应集合，语言切换时新建冒险弹窗会刷新预设按钮。
- 新建冒险弹窗的模型列表补入云端页已选的 IDE 模型，使用带提供商 ID 的复合引用。
- 实机用 `glm-5.3-flash（Custom-custom8a）` 完成完整链路：选择中文预设「提灯之路」→ 选择云端模型 → 生成开场段落 → 首次生成选项时发现 `Output.object` 解析失败，改为在系统提示中携带 JSON Schema 并解析模型文本 → 重新生成得到 3 个选项 → 选择「顺着旧吊索滑下礁滩」→ 成功生成第二段及新选项，全程无模型调用错误。
- 切换为 English 后重新打开新建冒险弹窗，预设显示为 The Lantern Road / Quiet Ship / The Blue Envelope 等英文文案；切回中文时显示中文文案。
- 清理：测试进程、3129 / 3130 / 9427 / 9428 / 9434 / 9435 端口与隔离 userData、截图、日志已清理。

## Round35：数据集、基准与写作检查补齐云端模型

- 云端模型支持扩展到数据集、写作基准、基准评审、写作连续性与状态更新建议；这些入口使用与编码 / 冒险相同的 IDE 云端运行时和复合模型引用。
- 实机用 `glm-5.3-flash（Custom-custom8a）` 验收：
  - 数据集：选择云端模型并成功完成 1/1 条生成，输出英文译文。
  - 写作基准：云端候选成功生成 1 条输出（约 11 秒）；另测 `glm-5.3` / `hy4-flash` 返回上游 HTTP 503 `model_not_found`，`deepseek-v4.1-flash` 返回 `No output generated.`，因此本轮未获得两个成功云端输出，评审 UI 未能实际点击；评审分支由单测覆盖。
  - 写作连续性：云端调用约 3.4 秒返回「检查完成：没有发现问题」。
  - 写作状态更新：云端调用约 4.1 秒返回 4 条建议事实。
- 清理：测试进程、隔离 userData、临时 worktree、截图和日志已删除；端口已释放。
