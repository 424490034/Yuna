# 参考项目功能搬运清单（本地 LLM 功能）

对比基准：参考项目 `apps/rulz-llm-suite/src`（main / shared / renderer）。
范围：除 Chat 以外的全部功能。

状态说明：✅ 已搬运 / ◐ 部分搬运 / ✗ 未搬运 / — 不适用（Chat 或宿主已有等价能力）。

## 参考 main 模块与状态

| 参考模块 | 行数 | 状态 | 我们的对应物 / 缺口 |
| --- | ---: | --- | --- |
| adventure | 980 | ✅ | `adventureStore.ts` / `adventureRuns.ts` / `shared/adventure*.ts` / Adventure 工作区 |
| bench（wbench 写作基准） | 1064 | ✅ | `writingBench.ts` 纯逻辑 + `writingBenchService.ts`（运行 / 提示词存储、后台生成、自动配对）+ 8 条路由 / API + 写作基准页面（运行列表 / 新建 / 输出 / 投票 / Elo） |
| chat | — | — | 排除（Chat 不搬） |
| cloud（OpenRouter） | 2207 | ◐ | `cloud.ts` + `openRouterService.ts`（chat 网关：花费扣减 / 每日限额 / 退避重试 / `chatStream` 流式）+ 9 条路由 / API + OpenRouter 页面 + `openrouter/<slug>` 接入 Coding / Writing / Adventure / RE + API 服务器云模型直通（列表 / 非流 / SSE 流式）已搬；缺 /props 等扩展端点 |
| compare（对话对比） | 81 | — | 属于 Chat，排除 |
| dataset（数据集批量生成 / 评审） | 390 | ✅ | 纯逻辑 + 运行服务 + 路由 / API + Dataset 页面（列表 / 新建 / 运行详情 / 评审 / 重试 / 导出 / 文件导入 / 删除运行） |
| discover（HF 发现 / 下载） | 1811 | ✅ | `LocalLlmHubDiscover.ts` / `LocalLlmModelDownloadManager.ts` / `DiscoverDialog` |
| engine（llama.cpp 进程管理） | 4902 | ✅ | `LocalLlmSupervisor.ts` / `LocalLlmService.ts` / `LocalLlmProcessTree.ts` 等 |
| files（文件工具） | 753 | ✅ | 等价工具已内置于各 store（adventureJsonFile 等） |
| guided（guided 写作完整流程） | 9159 | ◐ | `writingGuided.ts` + `WritingGuidedDialog`（设定 → 章节 → 场景 → 写作，含长度 / 规模 / canon / 书元信息 / 规划模型 planModelId）+ `writingAssist.ts`（描述备选 / 建议条目）+ 场景循环（`scene` 任务先计划后成稿）+ 台账建议逐条 / 全部应用回写；缺 act 级两阶段规划 |
| judge（评审） | 179 | ✅ | `shared/localLlm/judge.ts` + `judgeService.ts` + 4 条路由 / API + 写作基准页评审区（选评审模型 / 标准 / 正反两次、进度、停止、裁决与理由、评审 Elo 列） |
| mcp（参考的 MCP 页） | 713 | — | 宿主已有 MCP 管理；REA 工具经宿主 MCP 调用 |
| models（模型管理） | 3111 | ✅ | `LocalLlmService` / 模型库 / 量化 / imatrix / LoRA / HF 转换 / GPU 扫描 |
| novel（写作存储） | 3653 | ✅ | `writingStore.ts` / `writingRuns.ts` / `writingHistory.ts` + `writingRecords.ts`（含请求级 journal，成败均记）+ 场景保存 baseHash 冲突检测 + 外部改动检测（get 时对比 mtime 基线，编辑器提示条）；长尾随宿主架构不再单列 |
| pdf（PDF 抽取） | 1396 | ◐ | `pdf.ts` + `pdfText.ts` + `pdfExtract.ts` + `pdfService.ts`（read_pdf / 附件 / RAG 页读取）+ `/local-llm/pdf/read` + `zipLite.ts` / `officeText.ts`（docx / pptx / xlsx，自带 zip 解析无新依赖）+ `/local-llm/office/read` 已搬；缺图片页与 UI 入口 |
| phone（手机访问） | 784 | ✅ | 契约 + `phoneServer.ts`（配对 / 锁定 / 心跳 / 事件）+ `phoneSettingsStore.ts` + `phoneNetwork.ts` + 5 条路由 / API + 开发者页手机访问区 + 事件推送（writing:job / adventure:job / dataset:item）+ 写通道（writing:save-scene / prompts:save / prompts:delete）已搬 |
| prompts（提示词库） | 105 | ✅ | 纯逻辑 + 存储 + 6 条路由 / API + 提示词库窗口（编辑 / 删除 / 导入导出）+ Coding 输入框 “/” 命令匹配与字段填充 |
| python（Python 沙箱工具） | 124 | ✅ | `shared/localLlm/python.ts` + `pythonSandbox.ts`（权限模型 + Pyodide 子进程、超时击杀）+ `runner.cjs` 资源 + `pythonSettingsStore.ts` + 3 条路由 / API + 接入 RE 工具循环（run_python）+ RE 设置开关 / 超时 |
| rag（文档 RAG） | 661 | ✅ | `rag.ts` + `ragChunk.ts` + `ragEmbedder.ts` + `ragService.ts` + `ragSettingsStore.ts` + 7 条路由 / API + 文档页签（文件夹 / 索引状态 / 设置 / 搜索测试）+ Coding 对话注入（附加文件夹 → `ragBlock` 前置 + 来源回显） |
| re（逆向） | 3424 | ✅ | 会话 / REA 工具循环 / 练习 / 批量（多车道 1–8、停止、池模型按车道轮换并在结果标注）/ 轨迹导出 / 设置 + skills + clone + overview 已搬 |
| remote（vast.ai 租用） | 6102 | ◐ | `remote.ts` 类型 + `vastApi.ts` 客户端 + `remoteSecrets.ts` + `vastMachines.ts` + `vastService.ts` + `remoteSsh.ts`（ssh 通道，含流式 stdin）+ `remoteProbe.ts`（探测）+ `remoteScripts.ts`（安装 / 启停 / hf 下载 / 文件列表脚本）+ `remoteUpload.ts`（本地上传，≤32GB，原子改名）+ `remoteTunnels.ts`（ssh -L 隧道）+ `remoteRuntime.ts`（`vast/` 并入 Coding / Writing / Adventure / RE 模型池与各选择器）+ API 服务器直通 + 20 条路由 / API + 页签全套操作已搬；长尾为引擎快照级显示 |
| server（本地 API 服务器） | 2672 | ◐ | `apiServer.ts` + `apiServerSettings.ts` + `localApiServer.ts`（/v1/models 别名与单查、/v1/chat/completions 含流式、/v1/completions 含流式、/v1/tokenize 透传、/health、Anthropic /v1/messages 含流式与 count_tokens、鉴权、CORS、日志、autoStart、云/租用直通）+ 6 条路由 / API + 开发者页签已搬；缺文档注入等长尾 |
| settings | 500 | ◐ | 本地 LLM 相关设置已有；参考 App 的其他设置未搬 |
| util | 122 | ✅ | 等价工具已内置于各模块 |
| voice（语音） | 428 | ✅ | `voice.ts` + `voiceSettingsStore.ts` + `voiceDownload.ts` + `voiceService.ts` + 8 条路由 / API + 语音页签（状态 / 下载 / 设置 / 朗读 / 麦克风录音转写）+ `useVoiceAutoRead` 接入 Coding / RE 自动朗读 |
| wbench | 50 | ✅ | 共享逻辑 + 主进程服务 + 页面已搬（模式页签“写作基准”） |
| web（网页抓取 / 搜索工具） | 295 | ✅ | `web.ts` + `webHtml.ts` + `webTools.ts` + `webSettingsStore.ts`；设置路由 / API；接入 RE 工具循环（RE 设置窗口可开关、选提供方、SearXNG 地址、允许本机） |
| writing（写作任务） | 981 | ✅ | `writingRuns.ts` / `writingPrompts.ts` / `WritingEditor` |

## 参考页面与状态

| 页面 | 行数 | 状态 | 说明 |
| --- | ---: | --- | --- |
| WritingPage | 81 | ✅ | Writing 工作区（三栏写作台） |
| ReversePage | 802 | ✅ | Reverse engineering 工作区 |
| AdventurePage | 16 | ✅ | Adventure 工作区 |
| ModelsPage | 707 | ✅ | 模型库 |
| DiscoverPage | 177 | ✅ | `DiscoverDialog` |
| DatasetPage | 432 | ✅ | Dataset 工作区（左列表 / 新建表单 / 运行详情）已接入模式页签 |
| DeveloperPage | 355 | ◐ | 开发者页签（API 服务器设置 / 启停 / 日志） |
| OpenRouterPage | 38 | ◐ | OpenRouter 页面已接入模式页签（密钥、每日限额、模型目录与已添加模型） |
| VastPage | 115 | ✅ | “GPU 租用”页签（vast.ai 面板：密钥、余额、实例操作、优惠搜索、忽略 / 收藏机器） |
| SettingsPage | 334 | ◐ | 部分设置（按模式设置等）已有 |
| McpPage | 356 | — | 宿主 MCP 页等价 |
| ChatPage | 30 | — | 排除 |

## 后续搬运顺序（按可行性与用户可见度）

1. Dataset（批量生成 / 评审，依赖模型调用与模板）
2. prompts（提示词库）
3. python / web（工具沙箱）
4. judge
5. wbench（写作基准）
6. voice
7. rag / pdf
8. server（本地 API 服务器）
9. cloud（OpenRouter）
10. remote（vast.ai）
11. phone
12. guided 完整流程
13. re clone / skills

> 每次搬运完成后更新本表的状态，最终以本表的加权统计作为完成度审查依据。
