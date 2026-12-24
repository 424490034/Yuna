# Plinth 功能盘点与搬运清单

> 2026-12-23。来源：本机安装运行的 Plinth v0.2.0（CLI `plinth.exe --help` 全子命令实测）+ 上游 `docs/roadmap.md`（0.1.0–0.2.0）。对照本项目 `src/shared/localLlm/contracts.ts`（已有 216 条管理路由）与实际运行能力逐项核对。

## 一、已具备、无需搬运（或本项目更强的能力）

| 领域 | 说明 |
| --- | --- |
| 本机可运行判断（显存档位/估算） | 模型列表显存估算、动态 `estimateMemory`、自动 GPU 层数查找（`auto-gpu-layers`）、GPU 层数扫描（`gpu-sweep`）；找模型页已支持档位推荐 |
| GGUF 下载与 sha256 校验 | aria2 多线程下载 + sha256 校验（不符即删并标失败）；已加 hf-mirror 回退与熔断 |
| 本地 OpenAI/Anthropic 兼容网关 | 自有 API 服务器（OpenAI /v1/models、/v1/chat/completions + Anthropic /v1/messages，支持流式） |
| LAN 绑定 / API 密钥 / CORS | `ApiServerSettings` 已支持 `bind: localhost/lan`、`apiKey`、`cors`、`autoStart` |
| 请求历史与用量日志 | `ApiRequestLog`（含 requestedModel、耗时、prompt/completion tokens、token/s）与 `gatewayRequestLog` 已具备 |
| 基准测速 | `benchmark` 接口（多次中位速度）+ GPU 层数速度扫描 |
| 上下文/采样参数按模式配置 | `mode-defaults`（加载与采样按模式覆盖）与完整 `loadPreset` 高级参数面板 |
| 多实例并存 | 本地管理器原生支持多实例列表/加载/卸载，无需 Plinth 0.1.9 才引入的 Nexus 实例契约 |
| 语音 ASR / TTS | 已有 whisper.cpp 与 OuteTTS 本地链路（Plinth 0.2.0 规划 sherpa-onnx，尚在计划中） |
| 本项目独有的大模块 | Writing、Adventure、Coding、RE、Dataset、写作基准、文档 RAG、Office/PDF 读取、Python 沙箱、远程 SSH/隧道、vast.ai 租用——Plinth 均无 |

## 二、本次已直接搬运落地的功能（第一批 5 项）

| # | Plinth 对应功能 | 本项目落地方案 | 状态 |
| --- | --- | --- | --- |
| 1 | **网络源检查（Network check，0.1.8 #221）**：探测 HF/镜像/ModelScope/GitHub 可用性与延迟并建议顺序 | `networkProbe.ts` 并行测 4 源延迟与可达性 → 给出 HF/镜像建议顺序；`hfMirror.ts` 支持手动 `mirror-first`/`hf-first`/`auto` 覆盖并同步作用于 API 与 aria2 下载；设置 › 网络与存储提供体检卡与「应用建议顺序」按钮 | ✅ 已落地（真实体检：本机主站超时、镜像 584ms、建议镜像优先） |
| 2 | **磁盘残留清理（`cache scan` / `cache clean`）**：扫描安装残留/旧运行目录，确认后才删 | `storageCleanup.ts` 只识别 `.aria2`、`.part`、`.crdownload`、`.backup`、`.tmp`（严格白名单，拒绝软链接/越界路径，绝不触碰 `.gguf`）；设置 › 网络与存储提供扫描、勾选、Popconfirm 确认清理 | ✅ 已落地（含越界路径拦截单测） |
| 3 | **模型启动参数配置档（Launch profiles，`models profile`）**：每个模型保存多套命名加载参数 | `loadProfileStore.ts`（本地持久化，每模型最多 16 档，同名覆盖）；模型详情 › 加载参数上方新增 `LoadProfileBar`（下拉选择套用、另存档位名、删除） | ✅ 已落地（UI 实测另存成功） |
| 4 | **测速结果存储对比（`bench results`）**：保存历次测速并回看 | `benchmarkHistoryStore.ts`（本地持久化最近 30 条，含中位 tok/s、耗时、时间）；速度测试弹窗底部展示历史列表并支持清空 | ✅ 已落地 |
| 5 | **「这是什么？」术语解释体系（Plinth 术语弹窗）**：向用户解释参数与术语含义 | `termGlossary.ts`（14 个常用术语词条，纯通俗解释）+ `TermHint` 问号气泡组件挂于加载参数/测速标题；设置 › 基础新增「术语速查」卡列出全部词条 | ✅ 已落地 |

## 三、值得后续搬运但需分期的功能（第二批建议）

> **2026-12-23 更新：第二批 4 项已全部实现并通过实机验收**（一次性构建直启，无热更新；ModelScope 真实下载 88MB 模型成功、请求自动加载返回真实模型输出、本地导入硬链接 nlink=2、监控页展示 RTX 4070 实时数据），提交于 `feat/local-llm-local` 分支。

## 二批落地说明（提交 5c5dec85b 之后）

| 项 | 实现位置 | 说明 |
| --- | --- | --- |
| ModelScope 第二模型源 | `modelScopeSource.ts` + `/local-llm/modelscope/search`、`/local-llm/modelscope/files` + 下载管理器 `source: 'modelscope'` | 找模型页新增「Hugging Face / ModelScope」来源胶囊切换；搜索走 ModelScope `PUT /api/v1/dolphin/models/`（过滤 GGUF 仓库），文件详情读取 `repo/files` 的 Path/Size/Sha256 并复用本机显存 fit 判定与「下载这个」推荐；下载落盘到同一模型目录布局并做 sha256 校验 |
| 请求自动加载与空闲卸载 | `localApiServer.ts` + `ApiServerSettings.autoLoadOnRequest` / `idleUnloadMinutes` + 开发者设置卡 | 修复了原先「自动加载失败仍继续用已加载的别的模型回答」的隐患：现在串行门控加载后必须确认目标模型实例就绪，失败明确返回 503；关闭自动加载时返回 409；空闲超过设定分钟（0–240 分钟，0 关闭）且无在途请求时自动卸载实例 |
| 本地模型文件夹导入 | `modelImporter.ts` + `/local-llm/models/import` + 设置 › 本地模型导入卡 | 支持系统文件夹选择框或手填路径；预览第一层 `.gguf` 文件、体积与是否同盘可硬链接；硬链接优先（跨盘自动退复制）或完整复制；原子临时文件改名避免半文件被扫入，完成后自动重扫模型目录 |
| 实时监控面板 | `gpuMonitor.ts` + `/local-llm/metrics/sample` + 新增 rail「监控」页 `MonitorWorkspace` | 2 秒按需轮询 `nvidia-smi` 显存/利用率/温度/功耗（无常驻采样进程）+ 运行实例与活跃请求 + 最近 20 次请求输出速度柱状图；非 N 卡或无 nvidia-smi 时如实提示并保留实例/请求统计 |

## 第三批落地说明（已全部实机验收通过）

| 项 | 实现位置 | 说明与验收 |
| --- | --- | --- |
| 监控增强：TTFT / 上下文预算 / 流式速度 | `localApiServer.ts`（`ttftMs` 与流式速度估算）+ `monitorSample` 扩展 + 监控页新卡 | 流式精确记录首数据块到达时间与输出速度，非流式记录首响应时间；上下文预算读取当前加载预设。实测 TTFT 均值 44ms、上下文 2048、速度 200+ tok/s |
| 引擎启动失败智能诊断 | `engineDiagnostics.ts` + `/local-llm/diagnose/last-fault` + `EngineDiagnosticsCard` | 8 类典型故障中文步骤（模型未找到、Smart App Control os error 4551、显存不足、端口冲突、超时、缺 DLL、模型损坏、通用），读取真实 `getLastFault()`；实机 `model_not_found` 验证通过 |
| 链接直达模型仓库 | `repoInputParser.ts` + `/local-llm/discover/resolve` + 找模型搜索框 | 粘贴 HF / hf-mirror / ModelScope 链接或 `owner/repo` 直接拉取文件列表推荐下载，无需先搜关键词；实机 ModelScope 链接解析 14 个文件验证通过 |
| 一键快速跑通（quickstart） | 工作台 `QuickstartCard` | 自动选模型（无则 ModelScope 下载）→ 加载 → 真实测速 → 去对话；实机跑出 **153.85 token/s** |

## 第四批落地说明（断点续传 + 历史曲线，已全部实机验收通过）

| 项 | 实现位置 | 说明与验收 |
| --- | --- | --- |
| 断点续传与常驻下载管理 | `LocalLlmModelDownloadManager`（原生 aria2 pause/resume + 保留断点文件重试）+ `downloads/list|pause|resume` 接口 + 顶栏 `DownloadBadge` 与 `DownloadManagerDialog` | 支持暂停/继续/取消/失败重试、实时速度与 ETA；修复半成品文件触发 `target_exists` 及镜像回退误删断点的问题；270MB 模型实机暂停-取消-断点续传直至 sha256 通过 |
| 低开销 NVML 采样历史曲线 | `gpuHistorySampler.ts`（常驻单 `nvidia-smi -lms 1000` 流进程 + 闲置 45s 自动休眠 + 120 点环形缓冲）+ 监控页 `HistoryCurve` 4 条曲线 | 显存、利用率、温度、功耗 4 张 SVG 面积折线图；实机各渲染 52 个连续采样点 |

| 优先级 | 功能 | Plinth 来源 | 搬运难度与前置条件 | 建议实现方式 |
| --- | --- | --- | --- | --- |
| P1 | **ModelScope 第二模型源（搜索 + 下载回退）** | 0.1.7/0.1.8 `ModelScope` 全链路 | 中：需在主进程写 ModelScope 搜索与文件列表适配器（`modelscope.cn/api/v1`）并在下载失败链中增加第二源 | 做成 `ModelSourceAdapter`（HF / ModelScope 二选一或自动回退），SHA256/文件大小以 HF 元数据为准校验 |
| P1 | **按请求自动切换/加载模型（auto-load on request）** | `models auto-load` / `autoload` / `/v1` 请求指定模型触发切换 | 中：需要 API 服务器转发层增加「请求 modelId 未加载 → 卸载当前 → 加载目标 → 409 switch_busy 排队」门控 | 在本地 API 服务器代理层加请求门控（已有 `modelId` 路由与 supervisor 能力），设置中加开关与空闲自动卸载定时器 |
| P2 | **导入本地模型文件夹（不移动原文件/硬链接入库）** | `library import`（hash + hardlink） | 中：需要把外部 GGUF 复制或硬链接进模型目录并触发重扫；跨盘硬链接失败自动退回复制 | 新增 `importModelFolder` 路由，先显示导入预览与磁盘剩余检查，用户确认后执行 |
| P2 | **实时监控面板（NVML 显存/温度/功耗 + 预填充/解码速度曲线）** | 0.1.x `metrics live` | 中高：需通过 `nvidia-smi` 或 NVML 采样器每秒采样一次，不能用每次启动进程 | 复用已有 GPU 探测，起单一 `nvidia-smi` 子进程流式输出；配合现有 `ApiRequestLog` 速度画折线图 |
| P2 | **引擎一键更新 + 启动测试通过才切换 + 旧版回滚** | `engine update` / `rollback` | 高：需 GitHub Release 包源（本机当前 GitHub API 403 配额限制）+ 引擎目录隔离存放与回退管理 | 先针对 llama.cpp 构建目录做「导入候选构建 → 启动自检通过再激活」的安全切换 |
| P3 | **统一 API 固定端口（模型切换端口不变）** | Plinth 网关 `17870` | 中：本地 API 服务器已经是固定端口转发，只需默认开启 autoStart 并引导客户端接入 | 工作台默认引导开启固定端口接口（本轮工作台已有启动接口按钮） |
| 不建议搬 | Strata / PolyStrata / Basalt 专用引擎适配与原生包转换 | Plinth 核心特色 | 极高且只服务于单一模型家族（Qwen4-35B-A3B），与本地模块 llama.cpp 通用 GGUF 引擎定位不同 | 保持 llama.cpp 通用路线，不引入三家专有包格式 |

## 四、开源与注释约束说明

- Plinth 使用 Apache License 2.0；本次搬运的是交互概念与功能行为（非逐行代码），注释已按仓库规范全部使用本仓库行为描述并通过 `pnpm run rules:check` 机械校验。
