# 本地 LLM 增值模块验收记录

> 本文既是验收记录模板，也是当前 W8 收尾时的真实状态。没有实际执行过的项目一律标记为“待执行”，不使用“通过”字样。

## 1. 当前基线

| 项目 | 值 |
| --- | --- |
| 记录日期 | 2026-12-19 |
| 工作区 | 独立 worktree `D:\code\me\yuan-platform\.worktree\local-llm-followup` |
| 分支 | `feat/local-llm-followup` |
| 基于 | `feat/local-llm-integration` 的 `b0916ab61`（已含 W0–W7 代码） |
| 本轮范围 | W8：受信公钥资源与运行时接线、开发签名脚本、交付文档、受信公钥与签名脚本定向测试 |
| 本轮未执行 | 全量 jest、lint、typecheck、build、cargo test、真实 llama.cpp/GGUF/GPU 推理、真实调试实例、打包验收 |

## 2. 本轮已完成的代码级验收

### 2.1 定向自动测试（实际执行）

执行命令：

```powershell
pnpm exec jest src/main/utils/localLlm/__tests__/LocalLlmTrustedKeys.test.ts src/main/utils/localLlm/__tests__/LocalLlmServiceRuntime.test.ts src/main/utils/localLlm/__tests__/signModuleScript.test.ts --runInBand
```

最近结果：**3 个测试套件、14 个测试全部通过（exit code 0）**。

| 验收项 | 覆盖用例 | 结果 |
| --- | --- | --- |
| 受信公钥资源接受 SPKI PEM 与 SPKI DER base64 两种形态，并可完成 Ed25519 验签 | `LocalLlmTrustedKeys.test.ts`「同时接受 SPKI PEM 与 SPKI DER base64…」 | 通过 |
| 可选 `description` 字段、PEM 首尾空白 | `LocalLlmTrustedKeys.test.ts` 对应用例 | 通过 |
| 非法 JSON、未知顶层/条目字段、缺字段、错误版本、空 `keys`、非法/重复/保留 `keyId`、非法/非 Ed25519 公钥、私钥 PEM 均返回空表且不抛异常 | `LocalLlmTrustedKeys.test.ts` 表驱动用例（22 组非法输入） | 通过 |
| 开发态/打包态路径解析：`appPath/resources/local-llm` 与 `resourcesPath/resources/local-llm` | `resolveLocalLlmTrustedKeysPath` 用例 | 通过 |
| 临时文件真实读取、缺失文件、非法 JSON、注入读取实现抛错均不抛异常 | `loadLocalLlmTrustedKeys` 用例 | 通过 |
| 应用资源路径按开发态/打包态加载；缺失返回空表 | `loadLocalLlmTrustedKeysFromApp` 用例 | 通过 |
| 仓库随包 `resources/local-llm/trusted-keys.json` 包含开发验收公钥且不含私钥 | 对应用例 | 通过 |
| 运行时开发态从 `appPath/resources` 加载受信公钥并注入服务，注入结果可验签 | `LocalLlmServiceRuntime.test.ts` 对应用例 | 通过 |
| 运行时打包态从 `resourcesPath/resources` 加载并注入 | `LocalLlmServiceRuntime.test.ts` 对应用例 | 通过 |
| 资源缺失/非法时注入空表且服务仍被创建 | `LocalLlmServiceRuntime.test.ts` 对应用例 | 通过 |
| 签名脚本生成清单、排除清单/签名/数据目录与 `--exclude`、清单原始字节可被 W1 `verifyLocalLlmManifestSignature` 验证 | `signModuleScript.test.ts` 对应用例 | 通过 |
| 签名脚本产物可被 `resolveLocalLlmModule` 端到端解析通过；改动文件后返回 `module_file_hash_mismatch` | `signModuleScript.test.ts` 对应用例 | 通过 |
| 重复运行签名脚本清单字节稳定 | `signModuleScript.test.ts` 对应用例 | 通过 |
| `--help` 正常退出；缺少必填参数与非法私钥非零退出且不回显私钥/私钥路径内容 | `signModuleScript.test.ts` 对应用例 | 通过 |

### 2.2 脚本冒烟（实际执行）

- 使用真实开发验收私钥 `D:\code\me\yuna-test\local-llm-dev-keys\dev-signing-key.pem` 与随包 `resources/local-llm/trusted-keys.json`，在系统临时目录构造假模块并运行 `scripts/local-llm/sign-module.mjs`。
- 结果：脚本退出码 0；用随包公钥对清单原始字节验签成功（`keyId: yuna-local-llm-dev-20261219`，`algorithm: ed25519`）；清单仅包含 `bin/fake-engine.exe`；临时目录已删除。
- 该冒烟验证了“开发私钥生成的签名可被当前随包受信公钥资源接受”，不代表真实引擎或模型可用性。

## 3. 已完成实现、本轮未重跑的自动测试

以下测试文件存在于当前 worktree，覆盖对应模块；本轮 W8 按约束只运行上述定向测试，**没有重跑**这些套件，集成后需统一门禁复跑：

| 范围 | 测试文件（相对 `src/`） | 本轮状态 |
| --- | --- | --- |
| 共享契约 | `shared/localLlm/__tests__/contracts.test.ts` | 待执行（集成门禁复跑） |
| 签名校验与模块解析 | `main/utils/localLlm/__tests__/moduleSignature.test.ts`、`LocalLlmModuleResolver.test.ts` | 待执行（本轮仅通过签名脚本用例间接调用验签与解析器） |
| 配置与诊断 | `LocalLlmConfigStore.test.ts`、`LocalLlmDiagnostics.test.ts` | 待执行 |
| 下载中心安装器适配 | `LocalLlmModuleInstaller.test.ts` | 待执行 |
| 进程托管与启动锁 | `LocalLlmSupervisor.test.ts`、`LocalLlmProcessTree.test.ts`、`LocalLlmStartupLock.test.ts`、`LocalLlmHttpClient.test.ts` | 待执行 |
| 服务、适配器与网关 | `LocalLlmService.test.ts`、`LocalLlmProviderAdapter.test.ts`、`main/utils/aiRuntime/gateway/localGateway/__tests__/localGatewayLocalLlm.test.ts` | 待执行 |
| IPC、管理接口与窗口入口 | `main/ipcRenderer/localLlm/__tests__/index.test.ts`、`main/utils/nodeServer/server/localLlm/__tests__/handlers.test.ts`、`main/utils/nodeServer/server/asyncWindow/__tests__/openLocalLlm.test.ts` | 待执行 |
| 前端控制器、页面与主题单测 | `renderer/packages/ide/src/features/localLlm/__tests__/*`（7 个文件） | 待执行 |

以上套件的“存在与覆盖范围”来自当前工作区文件清单；本轮没有用其历史结果替代复跑结论。

## 4. 待执行项

### 4.1 自动门禁（lead 已在集成后串行执行，结果见 §7）

- [x] `lint`（本次变更文件范围）：通过。
- [x] `typecheck`：通过。
- [x] `jest`（本次变更文件 + 相关既有回归套件）：通过。
- [x] `cargo test --workspace`（外部引擎仓库）：通过。
- [x] `build`：通过。
- [x] `package` 正式打包与安装包内容检查：2026-12-19 已完成真实 Windows x64 打包与产物检查，见 §11。

### 4.2 真实 llama.cpp / GGUF / GPU 实机（CPU 引擎接口冒烟见 §8，其余待执行）

以下项目全部**待真实 llama.cpp/GGUF/GPU 实机**，不得视为通过：

- [ ] Windows CPU 真实模块：模型扫描、元数据、显存估算、加载、流式生成、停止、继续、卸载与重新加载。（部分完成：§8 扫描/加载/非流式，§12 流式与取消，§9 页面加载/卸载；继续与重载待执行）
- [ ] NVIDIA CUDA 真实 GPU 推理；GPU 失败时不假成功、不挂起，不残留进程。（部分完成：§13 的真实 CUDA 加载与非流式推理通过；GPU 失败路径与页面 CUDA 操作未测）
- [ ] 真实 GGUF 模型、视觉投影器、草稿模型、LoRA 的配对与加载行为。
- [ ] 引擎真实进程的握手、健康检查、能力查询、模型列表与对话接口（HTTP/JSON v1）。
- [ ] 真实大模型冷启动超过 60 秒时请求保持加载状态，并在就绪后返回结果。
- [ ] 流式请求中切换模型、停止生成、关闭窗口、退出 Yuna 后无残留进程。
- [ ] 真实引擎崩溃、网络断开、显存不足、驱动失败等异常路径。
- [ ] IDE 与 Super Agent 同时请求同一模型时只启动一个模型进程、共享实例、并发去重与既有云端降级。
- [ ] 引擎命令/参数失败的实机复现（宿主机手动启动可参考 [开发者诊断指南](./developer-diagnostics.md)）。

### 4.3 真实调试实例与交互验收（待执行）

- [ ] 在集成 worktree 以独立 `PORT`、`YUNA_DEBUG_*` 与 userData 启动调试实例，并记录启动/清理的 PID 与端口。
- [ ] 页面无模块时的统一提示、模块选择入口、其他功能无空白或异常。
- [ ] 有效签名模块选中后进入模型页；无效路径、签名失败、错误平台、损坏模块均只显示统一提示。
- [ ] 下载中心链路的安装/暂停/恢复/取消/进度/完成后激活；需要 lead 先接入受信分发配置。
- [ ] 明暗主题切换与视觉比对、布局/间距/信息密度/控件状态/滚动行为。
- [ ] 特殊字符路径、重复点击、并发选择、取消确认、空输入/超长输入等交互边界。

### 4.4 打包验收（真实打包已完成，详见 §11；下列未勾选项仍待执行）

- [x] 安装包中不存在 Rust 引擎、llama.cpp、CUDA 运行库、GGUF 模型、开发验收模块与临时清单。
- [x] 打包态从 `process.resourcesPath/resources/local-llm/trusted-keys.json` 正确加载公钥；替换资源后模块选择不再报 `module_manifest_key_untrusted`。
- [ ] 打包后的前端在未配置模块时仍正常显示选择入口与统一提示。
- [ ] 应用安装包不包含开发私钥；正式发布公钥已替换开发公钥（开发私钥未入包已确认，正式公钥替换待发布流程执行）。

### 4.5 已知未完成与阻塞项

| 项目 | 状态 | 说明 / 需要谁补齐 |
| --- | --- | --- |
| 受信分发清单（下载中心安装）接入默认运行时 | 部分完成 | `LocalLlmServiceRuntime` 已读取并注入可选的 `resources/local-llm/module-distribution.json`（校验失败返回 null）；当前未随包发布该清单，也还没有可点击的下载安装触发入口，下载中心全链路实机验收仍待发布侧提供受信配置后执行 |
| 正式发布公钥替换 | 待执行 | 当前资源是开发验收公钥；生产发布前由发布流程生成新密钥对并替换，见 [模块分发与信任](./module-distribution.md) |
| 真实模型/GPU 验收 | 部分完成 | CPU/CUDA 引擎真实推理、流式取消、适配器冷启动与网关 HTTP E2E 已通过（§8、§12、§13、§14、§15）；IDE/Super Agent 页面共享调用与其余异常路径待执行 |
| 主题与视觉验收 | 部分完成 | 应用设置 → 外观 → 深色/跟随系统的真实切换与本地 LLM 页面暗色令牌已验证（§16）；与参考页面的并排视觉/间距对照仍待执行 |
| 打包验收 | 部分完成 | 真实打包、win-unpacked 内容与打包态引擎启动通过（§11）；NSIS 安装流程、打包态未配置前端、正式发布公钥仍待执行 |
| 全量门禁与跨工作区集成 | 待执行 | 由 lead 合并后串行执行 |

## 5. 验收记录模板

每次实机验收新增一行/一节，至少包含：

| 字段 | 填写要求 |
| --- | --- |
| 日期与执行人 | ISO 日期与负责人 |
| 环境 | worktree 路径、分支、提交、平台/架构、GPU/驱动、模型名与量化 |
| 启动参数 | 独立 `PORT`、`YUNA_DEBUG_*`、userData 路径；登记的 PID 与端口 |
| 操作路径 | 从页面进入本地模型功能后的具体点击、输入与等待；不得用接口直调替代页面操作 |
| 预期结果 | 页面状态、统一提示、加载/流式/停止等可观察行为 |
| 实际结果 | 页面截图或文字记录、日志关键行（脱敏）、真实模型请求标识 |
| 异常 | 故障码、是否需要清理、是否残留进程/临时文件 |
| 结论 | 通过 / 失败 / 待复现；失败必须记录问题与后续处理 |
| 清理 | 结束的 PID、释放的端口、删除的临时目录、模型副本与日志 |

建议附加证据：脱敏后的 `local-llm-diagnostics.jsonl` 关键行、模块日志摘要、模块清单与签名校验输出（不含私钥与令牌）。

## 6. 本轮清理记录

- 定向测试创建的临时目录均由测试 `afterAll` 删除。
- 脚本冒烟使用的系统临时目录已删除；开发私钥仅位于 `D:\code\me\yuna-test\local-llm-dev-keys\dev-signing-key.pem`，不在仓库内。
- 本轮未启动调试实例、未启动真实引擎、未创建后台常驻进程。
- 本轮未修改 `docs/superpowers/**`、`openspec/**`、`.pulse.yaml`、lock 文件与 `src/shared/localLlm/**`。

## 7. 集成门禁结果（2026-12-19，lead）

执行位置：集成 worktree `D:\code\me\yuan-platform\.worktree\local-llm-integration`，分支 `feat/local-llm-integration`（含 W0–W8 全部提交与类型修复提交）。

以下门禁按 lint → typecheck → jest → cargo test → build 顺序**串行**执行：

| 门禁 | 命令 | 结果 |
| --- | --- | --- |
| lint | `pnpm exec eslint <本次变更的 100 个 ts/tsx/js 文件> --no-cache` | exit 0（0 error）。全仓 `pnpm run lint` 另有 6 个既有 error，全部位于本次未修改的文件（`gifExport.test.ts`、`SettingsAgentItemDrawer.tsx`、`pasteArtifact.test.ts`、macOS 壁纸组件 2 个文件），按“只检查修改到的文件”口径不纳入本次修改。 |
| typecheck | `node scripts/typecheck-split.mjs --serial`（main + renderer 两个编译单元） | exit 0 |
| jest（变更文件） | `pnpm exec jest <28 个变更测试文件> --runInBand` | 28 suites / 309 tests 全通过 |
| jest（相关既有回归） | `pnpm exec jest <gateway proxyStream、localGateway 全部、providerIdentityGatewayCore、codeCli、codeCliAcp、lazyGroups、shared/download 等 18 个套件> --runInBand` | 18 suites / 239 tests 全通过 |
| cargo test | `cargo test --workspace --offline`（引擎目录 `D:\code\me\yuna-platform-rust\localModels`） | 初轮 99 passed / 0 failed；GGUF 修复后复跑 100 passed / 0 failed（core 63+5+17、server 8+1+6） |
| build | `pnpm run build` | exit 0（主进程、preload、renderer 构建成功） |
| 规则检查 | `pnpm run rules:check` | exit 0 |

说明：

- 全仓 jest 未在本次门禁中执行，按仓库“只检查修改到的文件”口径执行变更文件与相关回归套件；以上 jest 数字均为实际执行结果。
- `package` 正式安装包构建与产物检查见 §11（2026-12-19 已执行）；本节门禁仅覆盖开发态集成。
- 真实 llama.cpp / GGUF / NVIDIA CUDA 实机、真实调试实例的 UI 交互与明暗主题验收仍未执行，见 §4.2–§4.4。

## 8. 真实 llama.cpp CPU 引擎冒烟（2026-12-19，lead）

本轮临时资产（**均不在仓库内**，位于 `D:\code\me\yuna-test\local-llm-assets` 与 `D:\code\me\yuna-test\local-llm-test-module`）：

- llama.cpp 官方 Windows CPU 预编译包：`llama-b13506-bin-win-cpu-x64.zip`（来自 `ggml-org/llama.cpp` release `b13506`）。
- 真实 GGUF：`SmolLM2-135M-Instruct-Q4_K_M.gguf`（105,454,432 字节，来自 Hugging Face `bartowski/SmolLM2-135M-Instruct-GGUF`）。
- 用 `cargo build --release -p local-llm-server` 构建的 `yuna-local-llm.exe`，与 llama.cpp runtime、模型一起组成临时模块 `dev.yuna.local-llm-smoke@0.1.0`，用 `scripts/local-llm/sign-module.mjs` + 开发验收私钥签名（53 个 files，keyId `yuna-local-llm-dev-20261219`）。

执行方式：以 `YUNA_LOCAL_LLM_TOKEN`、`YUNA_LOCAL_LLM_DATA_DIR` 启动真实引擎进程，读取 stdout 握手，然后用 HTTP/JSON v1 调用引擎（经 Node/PS 脚本，未经过 UI）。

实际结果：

1. 握手成功：`{protocolVersion:1, port:<随机端口>, moduleVersion:"0.1.0"}`；`GET /v1/health` 返回 `ok:true`、ready:true。
2. `GET /v1/models`、`POST /v1/models/scan` 都识别出真实 GGUF：`smollm2-135m-instruct:q4_k_m`，Q4_K_M，1.345 亿参数，训练上下文 8192，配对主权重文件正确。
3. `POST /v1/instances/load`（CPU、ctx 2048、gpuLayers 0、threads 4、batch 512、ubatch 256、parallel 1）返回 200 并经历 queued → loading → ready；实例关联的 llama-server 进程由引擎监管。
4. `POST /v1/chat/completions`（非流式，同一真实模型）返回 `ok:true`，内容 `Hello!`、`finish_reason:"stop"`，llama.cpp timings 显示 prompt 37 tokens、completion 3 tokens。
5. `POST /v1/instances/<id>/unload`（force）成功；随后结束引擎进程，检查 `llama-server.exe` 进程数为 0（无残留）。

本轮发现并修复的真实缺陷：

- SmolLM2 的 GGUF 不包含 `attention.key_length`，W5 的显存估算将其当作 0 而返回 `model_unsupported`，load 为 422。修复：在 `crates/core/src/memory_estimate.rs` 中当显式 key length 缺失时用 `embedding_length / attention_head_count` 推导（value length 跟随 key length），并补回归测试；修复后重新构建、重签模块、重跑上述冒烟全部通过。引擎仓库提交：`32effe1`（`fix(core): 补齐 GGUF 未声明注意力头维度时的推导`）。

边界（必须保留为未通过/待执行）：

- 本轮是引擎 HTTP 接口级 CPU 冒烟，**不是页面操作验收**：未启动 Yuna 调试实例，未经过 nodeServer/网关/UI，未验证签名模块在应用内选择与显示、统一提示、明暗主题。
- 未做流式响应（SSE）、停止/取消、继续/重试、切换/卸载竞争、真实长时间冷启动（>60 秒）、多模型/显存预算、LoRA/视觉/投机解码、GPU/CUDA 路径。
- 未验证 `package` 安装包；未验证打包态公钥资源路径。
- 未验证工具调用/视觉能力；当前测试模型不支持工具调用（模型元数据为 false）。
- 抓到的资料表明当前发布只下载了 CPU runtime；`capabilities` 的 `backends` 是硬件探测结果（本机 nvidia-smi 可用则包含 cuda），不代表已用真实 CUDA runtime 验证。

## 9. 真实调试实例 UI 验收（2026-12-19，lead）

环境：`vite` 分支（`ee2abdcee` 之后加入本轮修复 `bf98cabc3`），主仓库直接启动 `pnpm run start:debug:ide`，分配独立环境 `PORT=5390`、`YUNA_DEBUG_CDP_PORT=9391`、`YUNA_DEBUG_INSPECT_PORT=9291`、`YUNA_DEBUG_USER_DATA=D:\code\me\yuna-test\local-llm-ui-userdata`。该环境变量 `ELECTRON_RUN_AS_NODE` 会令调试启动失败，启动前已清除。隔离 userData 中预先写入了 §8 的已签名测试模块配置（`local-llm/config.json`）。

通过 CDP（Playwright `connectOverCDP`）在真实 Electron 页面操作的路径与结果：

1. 页面加载 `#/local-llm`：显示“本地模型”、模块版本 0.1.0、1 个模型、RTX 4070 / 12 GB 硬件信息、模型表（`Smollm2 135M 8k Lc100K Mix1 Ep2`，Q4_K_M，135M，8K，537 MB，未加载）。
2. 点击模型行：右侧详情显示模型信息、配对资源、显存估算与“加载参数”（推理后端、上下文长度、GPU 分层数、线程数）以及“加载模型 / 卸载实例”。
3. 在“推理后端”下拉选择 `CPU`（下拉选项为 CPU、CUDA），点击“加载模型”。
4. 观察到实例状态 `排队中 → 加载中 → 已就绪`，约 2 秒后按钮“卸载实例”可用、“加载模型”禁用；模型行状态同步为“已就绪”。
5. 点击“卸载实例”：实例消失、摘要回到“1 个模型 · 0 个实例 · 0 个已加载”，模型行与详情状态回到“未加载”。
6. 验收结束后结束调试实例，确认端口 5390/9391/9291 释放，无 Electron、`yuna-local-llm.exe`、`llama-server.exe` 残留。

**本轮发现并修复的缺陷**：首次通过页面加载时，实例状态停在“排队中”，因为管理快照只读主进程缓存、没有向引擎刷新实例状态，直接点“刷新状态”也不会重新拉取。修复：

- `LocalLlmService` 订阅快照时，只要存在 `queued / loading / unloading` 过渡态实例，就每 500ms 通过监督器 `refreshInstances()` 刷新并 IPC 推送，直到过渡态结束；
- `/local-llm/snapshot` 管理路由在引擎就绪时先刷新实例状态再返回快照，“刷新状态”按钮真正生效；
- 补充自动轮询/停止与处理器刷新测试。修复后复跑本次变更范围：ESLint exit 0、`typecheck` exit 0、受影响主进程 jest 15 suites / 162 tests 全部通过、`pnpm run build` exit 0。提交：`bf98cabc3`。

证据：截图保存在仓库外 `D:\code\me\yuna-test\local-llm-assets\ui2-before-load.png`、`ui2-after-load-ready.png`、`ui2-after-unload.png`、`ui2-light.png`，启动日志 `output-debug-ide.txt`。

仍未验证：原生文件夹/文件选择对话框（本轮通过预置配置进入已配置状态）、明暗主题切换（用 CDP 模拟 `prefers-color-scheme: dark` 后页面 CSS 变量未变化，未走应用自身主题开关验证）、无效模块/错误提示路径、网关对话转发与 IDE/Super Agent 共享调用、流式停止/取消、打包态与 CUDA 路径。

补充（2026-12-19）：在 DOM 上把 `data-color-scheme` 切到 `dark` 后，`--void-bg-1` 从 `#f5f7fb` 变为 `#151c22`、`--void-fg-1` 从 `#354055` 变为 `#ced7dc`，body 背景/文字同步变化，页面无横向溢出；截图 `ui3-dark-attr.png`。这证明主题令牌已经接入本地 LLM 页面，但**不是**通过应用自身的主题开关操作，主题切换交互验收仍待执行。

## 10. 打包配置审计与修复（2026-12-19，lead）

审计发现：`LocalLlmTrustedKeys` 打包态读取 `process.resourcesPath/resources/local-llm/trusted-keys.json`，但 `package.json` 的 `build.extraResources` 没有包含 `resources/local-llm/`，打包后受信公钥会缺失，模块选择将全部报 `module_manifest_key_untrusted`。

已修复：在 `build.extraResources` 增加 `{ "from": "./resources/local-llm/", "to": "resources/local-llm/" }`。修复后：

- `package.json` JSON 解析正常，打包目标路径与运行时读取路径一致；
- 打包资源相关测试 5 suites / 23 tests 通过；
- `node scripts/package-timer.mjs --win --x64 --preflight` exit 0（打包资源布局校验通过）；
- 静态审计：`build.files` 仅包含 `dist/**`、`dist-electron/**`、`scripts/dsh-cua-mcp-main.mjs`、`package.json`；`extraResources` 列表中没有 Rust 引擎、llama.cpp、CUDA 或 GGUF 模型，新增的 `resources/local-llm/` 只含随包的受信公钥 JSON。

真实打包已于 2026-12-19 执行并通过产物检查，见 §11。

## 11. 真实 Windows x64 打包与打包态验收（2026-12-19，lead）

执行命令：`node scripts/package-timer.mjs --win --x64`（真实打包；执行前清除 `ELECTRON_RUN_AS_NODE`、设置代理）。首次尝试因本机 `node_modules/.bin` 为空在 tsx 步骤失败；执行 `pnpm install --frozen-lockfile` 恢复 486 个 shim 后重跑成功（未修改 lock 文件）。

产物（`release/build/`）：

- `Yuna_Setup_0.0.5.exe`（978,303,220 字节）与 `.blockmap`；
- `win-unpacked/`（electron-builder 实际打包目录）。

产物检查：

- `win-unpacked/resources/resources/local-llm/trusted-keys.json` 存在（368 字节，即 `process.resourcesPath/resources/local-llm/trusted-keys.json` 对应的打包路径）；
- 在 `win-unpacked` 全目录（含 `app.asar.unpacked`）中未找到 `yuna-local-llm.exe`、`llama-server.exe`、`.gguf` 文件；
- `app.asar` 中包含主进程 `LocalLlmServiceRuntime-*.cjs` chunk（渲染层被打进压缩 bundle，未按文件名体现）；
- `build.files`/`extraResources` 静态审计没有引入 Rust 引擎、llama.cpp、CUDA、模型或开发私钥。

打包态运行验证：以 `YUNA_DEBUG_USER_DATA=D:\code\me\yuna-test\local-llm-ui-userdata`（内含已签名测试模块的配置）启动 `release/build/win-unpacked/yuna.exe --remote-debugging-port=9392`。

- 虽然该启动参数没有让打包实例开放 CDP 端口（因此未能驱动打包态 UI），但主进程成功用打包随附的受信公钥通过了模块校验；
- 观察到打包实例子进程 `yuna-local-llm.exe` 启动；userData 下 `local-llm/local-llm-startup.lock.json` 记录 `moduleId=dev.yuna.local-llm-smoke@0.1.0`、有效端口；
- 用锁文件中的运行时端口与令牌请求 `GET /v1/health` 返回 `ok:true, ready:true, moduleVersion:0.1.0`（未打印令牌）；
- 结束打包实例后，其后代 `yuna-local-llm.exe` 被清理，端口释放；未触碰机器上另一个与本次无关的已安装 Yuna 进程。

仍未验证：通过 `Yuna_Setup_0.0.5.exe` 实际安装后的启动、打包态前端未配置模块空状态、打包态主题与交互、正式发布公钥替换（当前随包为开发验收公钥）。

## 12. 真实引擎流式响应与取消验证（2026-12-19，lead）

通过 `LocalLlmSupervisor` + `LocalLlmHttpClient.chatCompletionsStream`（主进程真实代码，经真实引擎 HTTP 接口）执行一次性临时脚本对 CPU 模块验证：

- supervisor.start 成功进入 ready，`loadInstance`（CPU）后 `/v1/instances` 刷新到 ready；
- 流式 chat 请求（model 使用 `local-llm:smollm2-135m-instruct:q4_k_m`）返回成功，读取到 **25 个流分片 / 8604 字节**，包含 `data: {` 分片并最终出现 `data: [DONE]`；样本首片包含 `choices[].delta.role`；
- 第二个流式请求在读取第一个分片后调用 `AbortController.abort()`：读流以 `AbortError` 终止；
- 随后 `unloadInstance({ force: true })` 成功（instances 归零），`supervisor.stop()` 后无 `yuna-local-llm.exe` / `llama-server.exe` 残留。

这验证了主进程 HttpClient 对真实 SSE 的读取、取消与实例释放路径；**尚未经过本地模型网关 / nodeServer 转发、IDE / Super Agent 页面调用**，网关层端到端仍需补测。

## 13. 真实 llama.cpp CUDA 12.4 引擎验证（2026-12-19，lead）

资产（仓库外 `D:\code\me\yuna-test\local-llm-assets`）：`llama-b13506-bin-win-cuda-12.4-x64.zip`、`cudart-llama-b13506-win-cuda-12.4-x64.zip`（llama.cpp 官方 b13506 CUDA 12.4 x64 构建与 CUDA runtime）。

搭建 `D:\code\me\yuna-test\local-llm-test-module-cuda`（`dev.yuna.local-llm-smoke-cuda@0.1.0`，57 files，使用真实 CUDA 版 llama.cpp + SmolLM2-135M-Instruct Q4_K_M GGUF，用开发验收私钥重新签名）。

执行步骤与结果：

1. `llama-server.exe --list-devices` 输出 `CUDA0: NVIDIA GeForce RTX 4070 (12281 MiB, 11106 MiB free)`；运行目录包含 `ggml-cuda.dll`、`cudart64_12.dll` 等真实 CUDA 文件。
2. 启动真实引擎，握手与 health 正常；`POST /v1/instances/load` 使用 `preset.backend='cuda'`、`gpuLayers=99`、ctx 2048 等，返回 200，实例状态 `queued → loading → ready`，实例 backend 为 `cuda`。
3. 在实例 ready 期间执行 `nvidia-smi --query-compute-apps=pid,process_name,used_memory`，计算进程列表中可见 `D:\code\me\yuna-test\local-llm-test-module-cuda\runtime\llama.cpp\llama-server.exe`（进程号 33196），确认推理子进程实际注册在 NVIDIA GPU 上。
4. `POST /v1/chat/completions` 返回 `ok:true`，内容 `Hello!`、`finish_reason:'stop'`（实测 3 completion tokens）。
5. `POST /v1/instances/inst-1/unload` force 成功；结束引擎后 `llama-server.exe` 进程数为 0。

边界：本轮通过引擎 HTTP 接口验证 CUDA，未通过管理页面的推理后端下拉选 CUDA 走页面加载；未验证 GPU 失败/驱动异常路径、CUDA 多卡张量切分与其他高级参数。

## 14. 真实适配器冷启动共享等待验证（2026-12-19，lead）

通过一次性脚本直接使用真实 `LocalLlmSupervisor` + 真实 `LocalLlmProviderAdapter` + 真实 CPU 模块（SmolLM2），验证网关适配层的冷启动就绪等待：

- 启动 supervisor 后实例数为 0；给 `supervisor.loadInstance` 加计数包装后，对同一模型并发调用两次 `adapter.ensureModelReady({ modelId })`；
- 两次调用在 **833ms** 内共同等到 ready 连接：`LOAD_CALLS=1`（只触发一次加载）、两个连接返回的 `baseUrl` 相同且 `token` 相同（令牌未打印）、模型 ID 正确；
- 实例列表为 1 个且状态为 `ready`；就绪后再次调用 `ensureModelReady` 不增加加载计数（`WARM_CALL_LOAD_CALLS=1`）；
- `adapter.dispose()` 与 `supervisor.stop()` 后无 `yuna-local-llm.exe` / `llama-server.exe` 残留。

验证范围说明：本轮验证了主进程适配器层的真实单飞冷启动与连接复用，Script 未完整穿越本地网关 `buildPinnedGatewayApp` → `streamSystemTurn` 的真实请求链路（该路径在纯 Node 下会拉起 Electron 主进程依赖；已有单元测试覆盖网关本地分支的拼接逻辑）。**本地网关 → IDE / Super Agent 的真实端到端对话仍待执行**。

（后续补测：本地网关 HTTP API 的真实 E2E 已在 §15 完成；IDE / Super Agent 页面中的共享调用仍待执行。）

## 15. 真实本地网关 HTTP 端到端对话（2026-12-19，lead）

运行中的 Electron 调试实例（隔离 env 同上；nodeServer 实际端口 13114）内完成：

1. 通过 nodeServer `/api/local-llm/...` 管理接口加载真实模型 Qwen2.5-0.5B-Instruct Q4_K_M（32768 ctx，CPU）。**首次用 SmolLM2（8192 ctx）时网关对话返回 503 `chat_failed` / status 400**，llama-server 日志显示网关生成的请求 11096 tokens 超过 8192 上下文；换 Qwen 0.5B（32K 上下文）后，网关生成 24314 tokens 在 32768 上下文中正常执行。说明小上下文模型可能无法承载网关侧的长系统/工具提示词，需要选足够上下文的模型或提高上下文配置。
2. 通过 nodeServer `/api/ai/local-model-gateway/create` 创建 `openai-chat` 本地网关（因校验要求至少一个 provider，创建了仅用于满足绑定校验的 dummy provider），并确认 list 返回 `running=true`、端口 23401、独立 apiKey（44 字符）。
3. 真实网关 `GET /v1/models`（带网关 apiKey）返回 200，列表含 `local-llm:qwen2.5-0.5b-instruct:q4_k_m`（owned_by=local-llm），且不包含网关 apiKey/临时引擎端口。
4. 向网关 `POST /v1/chat/completions` 发送 `model: "local-llm:qwen2.5-0.5b-instruct:q4_k_m"`、非流式、消息 “Say hello in one short word.”：**HTTP 200，耗时 88,553ms**，响应 `content:"Greetings!"`、`finish_reason:"stop"`、`prompt_tokens:24314`、`completion_tokens:4`、`model:"local-llm:qwen2.5-0.5b-instruct:q4_k_m"`。该请求经真实网关显式本地分支 → `LocalLlmProviderAdapter` → 真实 Rust 引擎 → llama.cpp 完成。
5. 清理：停止并删除测试网关、force 卸载实例（快照 instances 回到 0）、停止调试实例；端口 23401/5390/13114/9391/9291 释放，无本次测试的引擎进程残留。

边界：本轮用网关 HTTP API 直连，未通过 IDE / Super Agent 的页面/composer 发起同一请求；该轮网关请求使用已就绪实例（冷启动并发去重见 §14），未在网关内再次覆盖 GPU 后端；网关失败时由现有网关返回错误，本次成功响应的错误映射未在此用例验证。

## 16. 应用设置中的主题开关交互验证（2026-12-19，lead）

在真实 Electron 调试实例中通过页面操作：

1. 打开 Yuna 主界面 → 点击“Yuna 设置”按钮 → 设置面板 → “外观”。
2. “颜色模式”分组中实际按钮为 `浅色`、`深色`、`跟随系统`；点击 `深色`。
3. 无需重载页面：`data-color-scheme` 从 `light` 变为 `dark`，`--void-bg-1` 从 `#f5f7fb` 变为 `#151c22`，`--void-fg-1` 从 `#354055` 变为 `#ced7dc`，body 背景变为 `rgb(17, 23, 28)`。
4. 导航到 `#/local-llm`：本地 LLM 管理页面在暗色下保持暗色令牌（同上），截图 `ui3-theme-toggle-dark-local-llm.png`；切回 Yuna 主界面设置点击 `跟随系统` 后恢复 `light` 与原令牌。

这完成了应用自身主题开关的交互验证；与参考页面的并排布局/间距/密度视觉对照仍未执行。

## 17. 受信分发清单读取与默认运行时注入（2026-12-19，lead）

补齐 W8 记录的运行时缺口：

- 新增 `src/main/utils/localLlm/LocalLlmTrustedDistribution.ts`：读取 `resources/local-llm/module-distribution.json`（开发态 appPath，打包态 resourcesPath），严格校验 `schemaVersion:1`、`entries`、模块标识/版本/平台/架构、安全相对路径、sha256、非空 http(s) URL（拒绝带凭据的 URL、重复路径、重复分发目标），异常或缺失返回 null；不接受渲染层输入 URL。
- `LocalLlmServiceRuntime` 加载该受信清单并在存在时注入 `createLocalLlmService({ distribution })`，从而自动装配 `LocalLlmModuleInstaller`。
- 新增/更新测试：分发清单解析、非法输入拒绝、开发/打包路径、缺失/读取失败返回 null、运行时注入断言（定向 jest 2 suites / 10 tests 通过；ESLint exit 0；`typecheck` serial exit 0）。

现状：仓库与打包资源当前只有 `trusted-keys.json`，没有发布用 `module-distribution.json`；W7 管理页面也还没有下载安装的触发按钮。因此应用默认路径仍不能从下载中心发起模块安装；需发布侧提供受信分发清单并补一个受控触发入口后，才能完成下载中心全链路实机验收（当前可用的实机路径仍是用户选择本地模块目录/文件）。

## 18. 网关本地引擎错误响应脱敏修复（2026-12-19，lead）

回看 §15 的失败尝试时发现：本地引擎返回非 2xx 后，网关最终响应体里包含了 `[NativeModel/local-llm] doStream failed: HTTP 503: {"ok":false,"fault":{"code":"chat_failed","detail":{"status":400}}}` 这样的底层 fault 与原始错误文本，与“普通用户只看到统一增值功能不可用提示”的要求不符。

修复：`localGatewayApp.ts` 的显式 `local-llm` 分支在 `invoke` 返回非 2xx 时丢弃原响应体，改用当前协议的错误响应格式返回 `LOCAL_LLM_UNAVAILABLE_MESSAGE`（底层 `fault`/status 细节只保留在开发者诊断侧）；新增回归测试断言响应包含统一提示且不包含 `chat_failed` / 原始 detail 文本。验证：相关 jest 1 suite / 5 tests 通过，既有 `proxyStream.test.ts` 9 tests 通过，ESLint exit 0，serial typecheck exit 0。

未验证：流式请求头已发出后的中途错误事件（`event: error`）是否同样需要统一消息脱敏，需在后续流式网关用例中确认。

## 19. IDE 页面 composer 经本地网关调用本地模型（2026-12-19，lead）

在测试用 userData 中临时添加了一个仅用于验收的普通 provider（未改仓库代码）：

- provider：`llm-local-gateway`，`baseURL = http://127.0.0.1:23401/v1`，apiKey 为该本地网关的独立 key；
- model entry：`requestName = local-llm:qwen2.5-0.5b-instruct:q4_k_m`，显示名“Qwen2.5-0.5B 本地（验收）”。

重启应用后（持久化的本地网关配置自动拉起，端口 23401 running），通过 nodeServer 将 Qwen2.5-0.5B（CPU，32768 ctx）加载到本地 LLM 实例 `inst-1`。随后在真实 Yuna 页面操作：

1. 点击“选择模型”浮层，列表中实际出现“Qwen2.5-0.5B 本地（验收）/ 本地 LLM 网关（验收）”，并点击选中。
2. 在 composer（contenteditable，`role=textbox`）输入 “Say hello in one short word.”，点击“发送”。
3. 页面出现新会话与用户消息，状态显示“正在思考… / 正在执行工具，请留意对话窗口进度…”；同时 `/api/local-llm/snapshot` 中 `inst-1` 变为 `busy`，`activeRequests` 峰值达到 3（观察过程中先 2 后 1），说明 IDE 发出的是真实本地模型请求并进入了同一个本地 LLM 实例。

限制：在本轮 240 秒轮询窗口内，Qwen2.5-0.5B 的代理/工具循环尚未返回最终文本（页面一直显示正在思考/执行工具）；因此验证到的是“模型选择 → 发送 → 经本地网关 → 同一本地引擎实例收到请求”，未确认最终回答文本完成。测试结束后已恢复 `ide-yuna-settings.json` 与 `config.json` 备份、删除临时 provider 与验收网关、停止应用与引擎，无残留进程。

## 20. IDE 对话最终回答重试（2026-12-20，lead）

为确认 §19 的最终回答，再次用同样的临时 provider/网关配置、Qwen2.5-0.5B（CPU 32768 ctx）：

- 页面模型选择器能选中“Qwen2.5-0.5B 本地（验收）”；新建空闲对话后，向 composer 写入文本时“发送”按钮在自动等待 2 秒后仍为 disabled；改用键盘 Enter 才成功提交（需确认这是自动化 fill 的 React 状态触发问题还是真实 UI 缺陷）。
- 提交后本轮立即返回失败，页面内容为“AI 用量已达上限，配额窗口重置后可恢复，请稍后重试”，并带 `{"error":{"message":"Forbidden","type":"forbidden_error","code":"forbidden"}}`；此时没有看到新的本地模型请求进入（snapshot 中没有实例状态记录，可能请求前即被应用的用量/配额门禁拦截）。

结论：本轮因应用用量配额门禁未能重跑 IDE 对话，最终回答完成仍未验证；§19 的“请求达到本地引擎实例”结论来自上一轮实际运行的 `busy`/`activeRequests` 观察。再次按应用设置恢复 userData 备份并停止调试实例，无残留进程。需要确认：本地模型是否应当计入“AI 用量”配额；若应计入，需要等配额窗口重置/调整配额后才能继续该验收。

补充定位（2026-12-20）：页面收到的 `{"error":{"message":"Forbidden","type":"forbidden_error","code":"forbidden"}}` 与本地网关 `gateway/errors.ts` 对 403 鉴权失败生成的 OpenAI 错误信封一致（而非云端配额系统的专属格式）；`AI 用量已达上限…` 只是 `streamErrorHandler` 对 403/use-limit 文本的通用展示映射。因此这次 403 更可能来自本地网关的 API Key 校验失败（provider 配置中的 apiKey 与重启后网关实际 apiKey 不一致），但本轮未保存重启后两者的比对证据；下一步应先用同一个 key 请求网关 `/v1/models` 验证，再决定是配额问题还是测试配置问题。

补充比对（2026-12-20）：按上一步做了受控验证：创建诊断网关并重启应用、重启后从 `ide-yuna-settings.json` 读取临时 provider 的 apiKey、通过 nodeServer list 读取自动拉起网关的 apiKey，两者 **完全相等**（sha256 前 12 位同为 `1831b91dcbdb`，长度均 44，前缀 `sk-yuna-lgw-`），且用该 key 请求网关 `GET /v1/models` 返回 **200**（列表包含 `local-llm:qwen2.5-0.5b-instruct:q4_k_m`）。因此 §20 的 403 不能简单归因于“provider apiKey 与重启后网关 apiKey 不一致”；仍需在页面发送请求时抓取实际 403 来源（是否来自另一个中间层/辅助模型请求），或在重试后查看 `ai.log`/网关请求日志进一步定位。诊断网关、临时 provider 与 settings/userData 备份已全部恢复，无残留进程。

## 21. IDE 403 根因确认并打通到本地引擎（2026-12-20，lead）

在网关 403 分支临时加了 token 头比对日志（仅本地诊断，随后已移除）后重跑 IDE composer：日志显示请求带来的 token 头为 `sk-yuna-lgw-1c13…`，而当前网关期望 `sk-yuna-lgw-70c4…`；两者长度均为 44。进一步在测试 userData 的 `yuanx-providers.json` 找到原因：应用会把手工添加的 provider 迁移成 OpenClaw 平台账户（`custom-m-*`）；因为验收中多次复用相同 provider id/名称，上一轮验收留下的迁移账户仍保存旧网关 key `…1c13…`，IDE 解析模型时优先命中该平台账户而不是 `ide-yuna-settings.json` 里的新 provider key。这与仓库代码无关，是验收测试数据的残留。

清理测试 userData 中两个过期迁移账户后重启（未改仓库代码）：

1. 再次通过 nodeServer 加载 Qwen2.5-0.5B（CPU 32768 ctx），确认 gateway port=23401、provider baseURL 指向该端口、provider 与 gateway apiKey 一致、`/v1/models` 返回 200。
2. 真实 IDE 页面新建对话并选择“Qwen2.5-0.5B 本地（验收）”，在 composer 提交 “Say hello in one short word.”。
3. **403 消失，请求真正进入本地引擎**：`/local-llm/snapshot` 在 t≈10–50s 连续显示 `inst-1 state=busy, activeRequests=2`，峰值 `PEAK=3`。
4. 但 t≈60s 后实例回落到 idle/active=0，页面仍显示“正在思考…（等待响应）”；t≈120s 出现“模型响应缓慢”提示，t≈162s 转为失败气泡：`AI 服务暂时不可用，请稍后重试` + `{"error":{"message":"此功能为增值功能，请联系开发者开通或获取支持。","type":"server_error","code":"gateway_unavailable"}} transport_retry_exhausted`（统一提示已正确映射，不再是原始 fault）。

结论：§20 的 403 根因已确认并解决（测试数据残留）；IDE composer 现在能真正把请求送进同一本地引擎实例。但本轮仍未拿到最终回答，新的阻塞点是约 60–160 秒后以 `gateway_unavailable / transport_retry_exhausted` 失败。需继续定位该 transport 错误的来源（可能为网关/native model 的响应超时或第二个请求失败）后再做一次完整回答验收。所有诊断日志改动已移除，测试 userData 的 gateway/provider/settings 已恢复，应用与引擎已停止，无残留进程。

## 22. IDE 传输失败的根因：60s 响应头超时已修复，随后暴露模型上下文不足（2026-12-20，lead）

查看 `output-debug-ide.txt` 定位 §21 的 transport 错误：`[NativeModel/custom] 传输重试 … LLM response headers timeout after 60000ms`。本地模型经网关首包等待（24k token 预填充约需 88s）被普通上游 60s 连接层上限截断，重试 6 次后最终得到 `gateway_unavailable / transport_retry_exhausted`；这直接违背“默认等待阈值不低于 300s、不被普通上游首包超时判定”的要求。

已修复（提交 `aefbf4648`，`fix(local-llm): 本地模型经网关请求不再被 60s 首包超时截断`）：

- `llmTransportCore.resolveLocalLlmHeadersTimeoutMs(modelId)`：对 `local-llm:` 前缀模型返回至少 `LOCAL_LLM_DEFAULT_READINESS_TIMEOUT_MS + 60_000`（360s），不被 60s 连接层上限截断；其他模型返回 undefined，原行为不变。
- `fetchWithHeadersTimeout` 支持可选 timeout override；`fetchWithTransportRetry` 的 `TransportRetryOptions` 增加 `headersTimeoutMs`，`nativeLanguageModel` 的 doGenerate / doStream / off-probe 对 local-llm 模型传入该预算。
- 回归测试覆盖：local-llm 模型返回 360000ms、非 local-llm 模型返回 undefined、override 优先于 60s 环境预算并覆盖 360s 挂死窗口。相关 jest 13 tests 通过，ESLint exit 0，serial typecheck exit 0，build exit 0。

修复后再次做真实 IDE composer 验证（先清理测试 userData 的迁移账户，再加载 Qwen2.5-0.5B CPU 32768 ctx）：

- **60s headers timeout 不再出现**；请求再次进入本地引擎（t≈10–50s `state=busy, activeRequests=2`，峰值 3），但约 168s 后仍以统一错误 `gateway_unavailable` 失败。
- 新根因已确认：引擎内部调用 llama-server 返回 503 `chat_failed status=400`；`llama-server-inst-1.log` 写明 `request (45619 tokens) exceeds the available context size (32768 tokens), try increasing it`。即 IDE 智能体请求的 prompt（含 22 个 tools，body 约 58KB messages + 83KB tools）超过 Qwen2.5-0.5B 的 32768 上下文。

结论：传输超时缺陷已修复并验证生效；当前 IDE 最终回答的阻塞点转为**模型上下文不足**（需要更大上下文/更少工具的模型，或缩短系统提示）。这不是本地网关代码的传输错误。测试网关、临时 provider 与 settings/userData 备份已恢复，无残留进程。

## 23. IDE composer 完整回答验证通过（Llama 3.2 1B + CUDA，2026-12-20，lead）

为越过 §22 的上下文限制，下载并放入 Llama-3.2-1B-Instruct Q4_K_M GGUF（模型元数据 contextLength=131072）：

- 先用 CPU 加载 65536 ctx：失败，llama-server 回报 `request (72835 tokens) exceeds available context size (65536 tokens)`（Llama tokenizer 使同一 prompt 达到 72.8k tokens）；
- 改用 81920 ctx CPU：prompt 能容纳，但 1B 模型在 CPU 上预填充 72.8k tokens 超过 10 分钟未产生任何数据，被应用的“连接超时：模型服务 10 分钟未返回任何数据”自动中止（非 60s 传输错误，也不再出现 headers timeout）；
- 通过 nodeServer `/api/local-llm/module/select` 切换到已签名的 CUDA 版模块（`local-llm-test-module-cuda`，复用受信开发公钥），以 `backend:'cuda'`、`gpuLayers:99`、`contextSize:81920` 加载同一 Llama 3.2 1B：
  - `/local-llm/snapshot` 显示 `inst-1 state=busy`，`activeRequests` 由 4 → 2 → 1，峰值 4；
  - 约 **32 秒**后轮次完成（页面不再显示“正在思考/执行工具”），未出现 `请求失败`、`gateway_unavailable` 或 403；
  - 该线程的 jsonl 末尾存在完整的 assistant message（`usage.inputTokens=73748`，无 failed 状态）；回复文本内容是模型生成的“本轮会话记录以下内容…”（小模型输出质量不佳，不是标准问候语，但**本地模型 → 网关 → IDE composer 的完整回答链路已实际完成**）。

结论：IDE composer 经本地网关调用本地模型并拿到最终 assistant 回复的真实端到端链路已打通。限制：回复质量取决于模型；用 1B 模型在 80K 上下文下会输出不相关内容，不能作为质量验收。测试网关/临时 provider/settings/userData 已恢复，应用与引擎已停止，无残留进程。

## 24. 本地模型不需要配额：确认与成本闸豁免（2026-12-20）

用户确认的规则：**本地模型不需要配额**。复核结论：

- 之前页面显示的“AI 用量已达上限，配额窗口重置后可恢复…”不是真实配额限制；它是 `streamErrorHandler` 对 403 响应/文本的通用错误分类。§21 已确认该 403 是测试 userData 中过期迁移账户携带旧网关 key 造成的本地网关鉴权失败；清理后请求正常到达本地引擎，§23 以 73,748 input tokens 完成了 IDE 最终回答，期间没有出现任何配额消耗或配额拦截。
- 代码中此前唯一可能拦截本地模型的“配额类”机制是用户主动设置预算后启用的成本闸（cost gate）。为使“本地不需要配额”成为明确保证，本轮修改：
  - `costGateCore.ts` 新增 `isLocalLlmCostGateExempt({ modelId, providerKey })`：`local-llm:` 模型地址或保留 providerId `local-llm` 视为豁免，其余模型不豁免；
  - `ideChatService.ts` 的 `costGateArmed` 对豁免的本地模型恒为 false，因此预算判定、轮末累计与失败轮补账都不作用于本地模型；普通云端模型行为不变；
  - 单测覆盖 local-llm 模型地址、保留 providerId 与普通模型分支。`costGateCore.test.ts` + `costGateWiring.test.ts` 28 tests 通过；ESLint exit 0、serial typecheck exit 0、build exit 0。

结论：按用户确认，本地模型不经过云端账户/密钥解析，也不受成本配额/预算闸限制；其用量统计（usage）与开发者诊断不受影响。

## 25. 开发版分发安装触发入口（2026-12-20，lead）

按“开发版发布输入只需版本号”的约定，用已签名的测试模块 `dev.yuna.local-llm-smoke`（版本号 `0.1.0`）构造临时分发清单，并补齐了从管理页安装的入口：

- 共享契约/主进程：`LOCAL_LLM_MANAGEMENT_ROUTES` 新增 `listDistribution`（`/local-llm/module/distribution`）与 `installModule`（`/local-llm/module/install`）；`LocalLlmService` 暴露 `getDistributionListing()` 与 `installDistributionModule()`；安装器提供分发条目读取；handler/router 完成接线。列表只返回模块标识与版本号，安装请求只接受 `moduleId + moduleVersion`，URL 与签名仍由主进程受信分发清单负责。
- 管理页：门控/未配置页新增“可安装版本”列表与下载安装图标按钮；点击后走安装 API，安装期间按钮 loading 并禁用（防重复）；安装成功返回快照并进入正常激活流程。`LocalLlmApi`/controller 增加对应方法与 `installableModules` 状态；首次加载列表失败不阻断页面。
- 验证：`LocalLlmModuleInstaller.test.ts`、`handlers.test.ts`、`useLocalLlmController.test.ts`、`ModuleGate.test.tsx` 共 4 suites / 46 tests 通过；变更文件 ESLint exit 0；serial typecheck exit 0；build exit 0；rules:check exit 0。

真实 UI 流程尝试（临时本地 HTTP 服务提供已签名模块文件，`module-distribution.json` 只在测试时临时写入 `resources/local-llm/`，结束后已删除）：

1. 清空模块后进入本地 LLM 页，页面出现“可安装版本：dev.yuna.local-llm-smoke · 0.1.0”，点击下载安装图标后主进程收到 `/local-llm/module/install` 请求。
2. 安装失败返回统一不可用提示；临时抓到的 fault 为 `download_failed / stage=download`。日志为 `[Yuna-Aria2] engine client is not ready after retries`：**开发调试实例的 Aria2 引擎未就绪**（同一时刻没有本实例的 aria2c 进程）。
3. 在安装器下载前增加 `ensureDownloadCenterReady()` 显式等待，避免下载中心未初始化时首个文件立即失败；重启重试后仍出现同一 Aria2 未就绪日志（调用耗时约 34s 后返回 `download_failed`）。因此“下载中心全链路安装成功”本轮仍未完成，卡点是测试实例的 Aria2 引擎初始化就绪问题，而不是分发清单校验或签名失败。

当前状态：分发清单读取、可安装版本列表、UI 触发、安装请求校验与安装器接线已落地并通过测试；真实 aria2 下载安装需先排查 Aria2 引擎在调试实例中的启动/就绪问题（后续可沿 `Aria2Application.init/startEngine` 初始化链路继续）。

## 26. Aria2 就绪排查补充（2026-12-20，lead）

在测试 userData 的 `yuan-user.json` 中临时关闭 `auto-detect-proxy` 与 `auto-sync-tracker` 后重启重试，安装仍快速落到 `download_failed / stage=download`，`output-debug-ide.txt` 继续出现 `[Yuna-Aria2] engine client is not ready after retries`，仍无本实例 aria2c 进程。随后临时在 `Aria2Application.init()` 的 `applyProxyBeforeEngine` / `syncTrackersAndUpdateConfig` / `startEngine` 附近加入 `[aria2-init-debug]` 日志并重启，但日志中**完全没有出现这些 debug 行**（只出现启动时的 `[Yuna-Aria2] aria2Logger init`），说明 `Aria2Application.init()` 可能没有真正执行到这些 await，或当时的构建/启动未包含该调试改动，需进一步确认主进程 `runOptionalBootStep('init-aria2')` 是否实际执行。临时日志与 userData 设置均已撤回，工作树恢复干净。

## 27. 下载中心安装链路跑通：`start:debug:ide` 缺少 Aria2 初始化（2026-12-20，lead）

继续排查确认根因：主窗口路径的 `createWindow()` 中有 `init-aria2` 步骤，但 `pnpm run start:debug:ide` 走的是独立的 `createIdeDebugSession()` 启动任务表，该任务表没有初始化 Aria2（`main.ts` 中 `init-aria2` 只出现在主窗口路径）。所以在 IDE 调试实例里下载中心引擎永远不会启动，分发安装必然 `download_failed`；这与分发清单、签名或安装器逻辑无关。

修复：在 `createIdeDebugSession()` 的 `startupTasks` 中增加 deferred 任务 `init-aria2`，调用 `ensureAria2ApplicationLoaded().Aria2Application.init()`，与主窗口行为保持一致。

修复后真实验证：

- 重启 `start:debug:ide` 后日志出现 `[Yuna-Aria2] Context.init` 与系统代理探测信息，进程列表出现由本仓库资产启动的 `aria2c.exe`（之前只有用户安装版 Yuna 的 aria2c）；
- 页面清空模块 → 显示“可安装版本 dev.yuna.local-llm-smoke · 0.1.0” → 点击下载安装图标 → 快照依次 `unconfigured → starting (0.1.0) → ready`（约 16s）；
- 最终 `/local-llm/snapshot` 的 `module` 为 `{ moduleId: 'dev.yuna.local-llm-smoke', moduleVersion: '0.1.0', platform: 'win32', arch: 'x64' }`，页面进入“本地模型 0 个模型 · 0 个实例”的工作区（分发清单不包含 models 目录，符合预期）。

结论：**受信分发清单 → 管理页可安装版本 → aria2 下载中心 → 哈希/签名校验 → 激活模块** 的真实链路第一次完整走通。测试用临时 `module-distribution.json`、本地 HTTP 服务、脚本和调试实例已清理，测试 userData 已恢复。

## 28. 参考功能补齐 1：LoRA 选择入口（2026-12-20，lead）

按“全部补齐、chat 不需要”的目标，先补齐 P0 的 LoRA 缺口：

- 快照模型摘要的 `resources` 新增可选 `loraFiles` / `mmprojFile` / `draftFile`（同步 zod 校验与 JSON Schema）；`LocalLlmSupervisor` 从引擎配对结果填充文件相对路径。
- 加载表单新增 `lora: LocalLlmLoraSelection[]`；高级参数里按配对文件展示复选框与可选缩放系数（`LoraSelectionField`）；只有能力声明支持且确有选中项时才发送 `preset.lora`。
- 验证：`loadPreset.test.ts` 7 tests 通过（新增 LoRA 能力支持/不支持分支）；`contracts.test.ts`（117 tests 含 supervisor/loadPreset）通过；ESLint exit 0、serial typecheck exit 0、build exit 0。

待继续：vision projector / draft / MoE CPU 卸载 / 参数与显存估算动态联动等。

## 29. 参考功能补齐 2：视觉投影器 / 投机解码 / MoE / K-V 分离（2026-12-20，lead）

- 共享契约、zod 校验、JSON Schema、TS 端与 Rust 引擎两端新增并接线：
  - 视觉投影器：`useMmproj`、`mmprojOnCpu`（`--mmproj`、`--no-mmproj-offload`）；
  - 投机解码：`useDraft`、`draftKind`（`draft-simple`/`draft-eagle3`/`draft-mtp`，`--spec-type`）、`draftTokens`、`draftMinTokens`、`draftPMin`、`draftSampling`、`draftGpu`、`draftCacheTypeK/V`（`--spec-draft-*`）；
  - MoE：`cpuMoeMode`（off/all/custom，`--cpu-moe` / `--n-cpu-moe`）与 `cpuMoeLayers`；
  - 键值缓存：`kvCacheTypeK` / `kvCacheTypeV` 分别传 `--cache-type-k` / `--cache-type-v`，旧 `kvCacheType` 继续作为两端缺省；
  - 同时修正了一个真实缺陷：原 Rust 引擎在 draft 配对时传已废弃的 `--model-draft`，现已改为 b13506 支持的 `--spec-type draft-*` + `--spec-draft-model`。
- 引擎能力声明新增 `advancedParameters.visionProjector / speculativeDecoding / moeOffload`；加载页只在模型有配对资源且能力支持时显示对应控件（视觉投影器、草稿模型、MoE 卸载、K/V 缓存、草稿 K/V）。所有新字段均为可选，缺省保持旧行为。
- 验证：Rust `cargo test --workspace --offline` 全部通过（含新的 `--spec-draft-*`/`--cache-type-k`/`--cache-type-v`/`--no-mmproj-offload`/`--cpu-moe` 参数断言）；相关 TS 测试（contracts + loadPreset）通过并新增视觉/投机/MoE/K-V 分支断言；ESLint exit 0、serial typecheck exit 0、build exit 0。

注意：本轮仅完成契约、引擎参数、管理页表单与单测；视觉投影器/投机解码/MoE 的真实推理尚未实机跑，显存估算动态联动、mlock/chat template/extra args/Thinking、模型 watch/labels、日志、默认值持久化、多模型腾挪等仍待补。

## 30. 参考功能补齐 3：mlock / 聊天模板 / 额外参数 / Thinking（2026-12-20，lead）

- 契约、zod、JSON Schema、Rust LoadPreset 与参数映射新增：`mlock`（`--mlock`）、`chatTemplate`（`--chat-template`）、`extraArgs`（原样追加，逐项数组）、`thinking`（auto/on/off，`--reasoning`）、`reasoningEffort`（`--reasoning-effort`；thinking=off 时不传）。
- 高级能力声明新增 `advancedParameters.mlock / chatTemplate / extraArgs / thinking`；管理页高级参数新增对应控件：内存锁定、思考模式、思考强度、额外 llama-server 参数（空格分隔，支持引号片段）、自定义 Jinja 聊天模板多行输入。
- `parseExtraArgs` 纯函数支持双引号/单引号片段；没有提供或能力不支持时不会进入请求体。
- 兼容性确认：本机 b13506 的 `llama-server --help` 支持 `--chat-template`、`--reasoning`、`--reasoning-effort`；该版本不支持参考项目的 fork 专属 `ngram-suffix`，因此该选项没有搬（会在报告中保留为未搬项）。
- 验证：TS contracts + loadPreset 103 tests 通过（含新增字段与能力门控断言）；Rust `cargo test --workspace --offline` 全部通过（含 `--mlock`/`--chat-template`/`--reasoning`/`--reasoning-effort`/额外参数断言）；ESLint exit 0、serial typecheck exit 0、build exit 0。

## 31. 参考功能补齐 4：筛选/排序/上次模型与每模型加载表单持久化（2026-12-20，lead）

- 新增 `utils/localLlmPreferences.ts`：
  - 模型库搜索/筛选条件、排序配置、上次选中模型存入 `localStorage`（键 `yuna.local-llm.model-library.v1`），重启后恢复；
  - 每个模型的加载表单存入 `yuna.local-llm.load-form.v1.<modelId>`，下次选中同一模型时自动合并回表单，点击“加载模型”时保存当前表单作为该模型默认值。
- 所有读取均有结构校验与 `try/catch`，空白/损坏/不可用 storage 一律回落默认值；不持久化运行态快照。
- 验证：新增 `localLlmPreferences.test.ts`（圆环读写、损坏回退、每模型表单回读）与原有 `ModelLibrary.test.tsx`/`loadPreset.test.ts` 共 15 tests 通过；ESLint exit 0、serial typecheck exit 0、build exit 0。

注意：持久化位于渲染层 localStorage（界面偏好），不涉及引擎/配置权威状态；模型标签、目录 watch、实时日志、多模型等仍待补。

## 32. 参考功能补齐 5：加载表单动态显存/内存估算（2026-12-20，lead）

- 引擎新增只读估算端点 `POST /v1/models/estimate`（请求体同 LoadRequest），返回 `EstimateResponse { backend, totalBytes, vramBytes, ramBytes, memoryBudgetBytes, fits }`；核心基于当前模型与预设调用既有 `memory_estimate::estimate`，不创建实例、不改变运行态。
- 管理接口新增 `/local-llm/models/estimate` 与 `LocalLlmApi.estimateMemory`；主进程 Supervisor/Service/handler 完成透传。
- 加载表单在表单/能力变化后 300ms 防抖调用估算；`MemoryEstimate` 改为显示按当前预设估算的总占用、后端内存预算、是否可放入、显存与内存拆分；无动态结果时回退静态估算。请求失败会回退静态估算，不阻断加载。
- 契约 zod、JSON Schema、Rust 契约与 fixture 同步更新；JSON Schema 已重新生成并同步到引擎（含新 hash）。
- 验证：Rust `cargo test --workspace --offline` 全部通过；TS contracts 94 tests、handlers 及本地 LLM 相关测试通过；ESLint exit 0；此前 typecheck 已通过，最终全量 typecheck 被工作区中并行的 wallpaper/theme 未完成文件（缺少 `ThemeColorField`）阻塞，属本次无关改动，未动该文件。

## 33. 参考功能补齐 6：模型自定义标签（独立 worktree）

- 模型库偏好存储新增模型标签表（`yuna.local-llm.model-labels.v1`），可按模型保存/清除自定义显示名；空标签或非法存储回落到默认 `displayName`。
- 模型库将标签应用到模型表格与详情标题；详情头部新增“模型标签”输入框，输入即时更新并持久化。
- 该批改动未继续提交到 `vite`，已迁移到独立工作区 `D:\code\me\yuna-test\yuan-platform-local-llm`（分支 `feat/local-llm-addon`），与主仓其他并行改动物理隔离。
- 验证（独立 worktree 内）：`ModelLibrary.test.tsx`、`localLlmPreferences.test.ts` 共 8 tests 通过。

## 34. 参考功能补齐 7：模型目录自动监听（独立 worktree）

- 新增 `LocalLlmModelWatcher`：基于 `fs.watch(..., { recursive: true })` 监听模块 `models` 目录，对连续文件事件做 500ms 合并，触发一次强制重新扫描；监听失败静默退化，手动“重新扫描”仍可用。
- `LocalLlmService` 在模块初始化成功或切换成功时按 `moduleRoot + manifest.dataLayout.modelsDir` 启动/重建监听；`clearModule` 与 `shutdown` 时停止监听；watcher 句柄 `unref()`，不阻止进程退出。
- 新增 `LocalLlmModelWatcher.test.ts` 覆盖事件合并重启、停止后不回调与目录不可监听静默退化；`LocalLlmService.test.ts` 回归通过（2 suites / 14 tests）。
- 独立 worktree 内 ESLint exit 0、serial typecheck exit 0。

## 35. 参考功能补齐 8：实时运行日志窗口（独立 worktree）

- 新增 `LocalLlmLogTail`：在模块 `logsDir` 中选择最近修改的 `.log` 文件，只读取尾部 128KB，再取最多 1000 行，避免大日志整体加载；目录不存在/无日志时静默返回空结果。
- 服务新增 `getLogTail(maxLines)`，管理接口新增 `/local-llm/logs/tail`（`maxLines` 仅允许 1–500 的整数，缺省 200），Api 新增 `readLogTail`，返回 `{ file, lines }`（只暴露日志文件名，不暴露宿主目录）。
- 模型库摘要栏新增“查看运行日志”图标按钮；新增 `ModelLogDialog`：打开后立即加载并每 2 秒刷新，显示日志文件名、行内容与统一失败提示；关闭时清理轮询；Modal 挂载到当前窗口 `#root`（`getYunaRootPopupContainer`）。
- 验证：独立 worktree 内 contracts/handlers/LocalLlmLogTail/ModelLibrary 共 4 suites / 115 tests 通过；ESLint exit 0、serial typecheck exit 0、build exit 0。

注：仍未做真实打包环境/真实 UI 的日志窗口交互验收；多模型、API completions/embeddings 等仍待补。

## 36. 参考功能补齐 9：多模型并发与显存不足时的空闲模型卸载（独立 worktree）

- 主进程启动引擎时透传 `YUNA_LOCAL_LLM_MAX_ACTIVE_MODELS`，缺省给 `4`（外部环境变量存在时尊重外部值），让管理页可以同时加载多个不同模型；仍由引擎内存预算兜底。
- `LocalLlmService.loadInstance` 在加载返回 `model_insufficient_memory` 时，会按 `lastUsedAt` 最旧优先，依次卸载 `activeRequests = 0`、`canUnload` 且为 ready/idle 的其他模型实例，然后重试加载；若加载成功即停止，其他类型的失败不触发卸载。
- 新增服务测试覆盖“第一次重试仍不足 → 继续卸载下一个 → 第三次成功”与卸载顺序；补充 fake engine 能力字段（新高级参数）以继续通过 Supervisor 测试。
- 验证：独立 worktree 内 LocalLlmService + LocalLlmSupervisor tests 通过；ESLint exit 0、serial typecheck exit 0。

说明：参考项目对腾挪卸载有确认弹窗；这里选择推荐方案实现为自动按 LRU 卸载空闲模型并重试，不改变活跃模型；若要改成确认框可后续调整。

## 37. 参考功能补齐 10：OpenAI legacy `/v1/completions`（独立 worktree）

- OpenAI chat 网关新增 `POST /v1/completions`：将单一字符串 `prompt` 转为单条 user 消息后复用既有 chat completions 路由/本地 provider 分支，不新增第二套路由。
- 非流式响应转换 chat completion → `text_completion`（choices[].text、logprobs=null、finish_reason）；流式响应逐行将 chat SSE 分片转换为 `text_completion` 分片并保留 `[DONE]`。
- `prompt` 数组暂不支持（返回 400）；`echo`、`logprobs`、`n` 等 legacy 选项暂未映射；`/v1/embeddings` 仍未实现。请求参数支持透传 temperature/top_p/max_tokens/presence_penalty/frequency_penalty/seed/stop/user/stream_options。
- 验证：localGatewayLocalLlm tests 9 tests 通过（本地路由、非流式、流式、prompt 数组拒绝与请求体转换）；ESLint exit 0、serial typecheck exit 0。

## 38. legacy completions 支持非流式 prompt 数组

- `/v1/completions` 现在接受非空字符串 `prompt` 数组：逐条转换并调用既有 chat 路由，将返回的 choices 合并并重排 `index` 后返回；非流式仅支持这种合并方式。
- 流式 + prompt 数组明确返回 400（`streaming multiple prompts is not supported`）；单 prompt 流式仍保持原有转换。
- 验证：localGatewayLocalLlm tests 10 tests 通过（新增数组合并与流式数组拒绝）；ESLint exit 0、serial typecheck exit 0。

仍未实现：`echo` / `logprobs` / `n` 等 legacy 选项与 `/v1/embeddings`。

## 39. legacy completions 支持 echo 与 n

- `n` 透传给 chat completions；`echo: true` 在非流式响应中把原始 prompt 拼回每个 choice 的 `text`（prompt 数组 + echo 或流式 + echo 当前明确返回 400）。
- 验证：localGatewayLocalLlm tests 11 tests 通过（新增 echo 拼接与 n 透传）；ESLint exit 0、serial typecheck exit 0。

仍未实现：`logprobs` 与 `/v1/embeddings`。

## 40. legacy completions 数组 + echo

- 解除“prompt 数组不能配合 echo”的限制：数组中的每个 prompt 分别拼接到自己对应的所有 choice 上；单 prompt echo 保持不变；流式 + 数组与流式 + echo 仍明确拒绝。
- 验证：localGatewayLocalLlm tests 12 tests 通过（新增数组 echo 用例）；ESLint exit 0。

## 41. `/v1/embeddings` 接入本地 Embedding 服务

- OpenAI chat 网关新增 `POST /v1/embeddings`：接受字符串或字符串数组 `input`，调用 Yuna 既有本地 Embedding 服务 `embedTexts`（本地 ONNX/transformers.js 模型），返回 OpenAI `{ object:'list', data:[{ object:'embedding', index, embedding }], model, usage }`。
- 非字符串输入返回 400；Embedding 服务失败统一返回 503 `Embedding service unavailable`，不透出 worker 内部错误文本；请求取消信号透传。
- 注意：这里复用的是 Yuna 既有本地 Embedding 模型（知识库使用的那一套），不是加载中的聊天 llama.cpp 模型；如果本地 Embedding 模型尚未下载/可用，会返回 503。
- 验证：localGatewayLocalLlm tests 14 tests 通过（新增 embeddings 成功、输入校验、失败脱敏）；ESLint exit 0、serial typecheck exit 0。

仍未实现：`logprobs`、请求内 PDF/Office 文档转换、请求级 token 用量日志，以及需要真实模型的 MoE/vision/投机解码验收。

## 42. legacy completions 的 logprobs 转换

- legacy 请求中的数字 `logprobs` 映射为 chat 的 `logprobs: true` + `top_logprobs: min(20,max(0,n))`，`true` 映射为 `logprobs: true`。
- 非流式 chat completion 的 `choices[].logprobs.content` 转为 legacy `{ tokens, token_logprobs, top_logprobs, text_offset }`；没有 content 时仍为 null。流式 chunk 暂未合成 logprobs 数组。
- 验证：localGatewayLocalLlm tests 15 tests 通过（新增 logprobs 往返断言）；ESLint exit 0、serial typecheck exit 0。

仍未实现：PDF/Office 请求内文档转换、请求级 token 用量日志、真实 MoE/vision/投机解码验收以及流式 logprobs。

## 43. n-gram 重复文本加速（以当前 b13506 的 ngram-simple 替代 fork 专属 ngram-suffix）

- 新增 `ngramSimple` 加载预设字段（TS 契约、zod、JSON Schema、Rust LoadPreset 与 raw 反序列化）。
- Rust 参数构造把 `ngramSimple: true` 加入 `--spec-type`：没有 draft 时为 `ngram-simple`，有 draft 时为 `draft-<kind>,ngram-simple`；不会重复传 `--spec-type`。
- 管理页高级参数在 `speculativeDecoding` 能力可用时显示“N-gram 重复文本加速”三态开关。
- 说明：参考项目的 `ngram-suffix` 是 fork 专属；本机 b13506 不支持，已用该构建支持的 `ngram-simple` 实现同类重复文本加速。
- 验证：TS contracts + loadPreset 103 tests 通过；Rust `cargo test --workspace --offline` 通过（含 `--spec-type draft-mtp,ngram-simple` 断言）；ESLint exit 0、serial typecheck exit 0。

## 44. 流式 legacy logprobs 转换

- 抽出 `convertChatChoiceLogprobs`（chat `choices[].logprobs.content` → legacy `tokens/token_logprobs/top_logprobs/text_offset`），非流式与流式转换共用。
- 流式 `text_completion` 分片现在带上同结构的 `choices[].logprobs`；`[DONE]` 语义不变。`top_logprobs` 中当前 token 会写入自身 logprob。
- 验证：localGatewayLocalLlm tests 16 tests 通过（新增流式 logprobs 分片断言）；ESLint exit 0、serial typecheck exit 0。

仍未实现：PDF/Office 请求内文档转换、请求级 token 用量日志、真实 MoE/vision/投机解码验收。

## 45. 本地网关请求级 token 用量日志

- 新增 `localGatewayRequestLog` 内存环形记录：成功请求的 usage 记录按网关分组，每网关最多 50 条，含时间、网关名、provider/model、输入/输出/缓存读写/合计 token；重启清空、不写盘。
- `buildUsageRecorder` 在原有 usage 统计落账之外追加请求记录。
- 新增管理接口 `/local-llm/gateway-requests` 与 `LocalLlmApi.readGatewayRequestLog`；`ModelLogDialog` 在运行日志外新增“网关请求用量（最近 N 条）”区块，并随日志窗口每 2 秒刷新。
- 验证：contracts 94 tests、handlers 16 tests、useLocalLlmController 9 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍未实现：PDF/Office 请求内文档转换、真实 MoE/vision/投机解码验收。

## 46. 请求内文档转换（Chat file / Anthropic document / Responses input_file）

- 新增 `gatewayRequestDocuments`：在 `buildUpstreamInvoke` 调用模型前，把消息 content 中的 `file`、`document`、`input_file` 内容块解码为临时文件，复用 Yuna 既有 `extractAttachmentText`（支持 PDF / DOCX / XLSX / XLS / 文本等），再替换为 `text`（Responses 为 `input_text`）块。
- 解码支持 data URL（base64/urlencoded）和裸 base64；处理完立即删除临时文件；坏文档返回 400 的精简消息，不把底层异常传给模型。
- PPTX 目前明确返回“不支持”，现有提取器没有 PowerPoint 解析。
- 验证：localGatewayLocalLlm tests 17 tests 通过（新增三种协议的文档块转换）；ESLint exit 0、serial typecheck exit 0。

仍未实现：PPTX 文档解析、真实 MoE/vision/投机解码验收。

## 47. PPTX 请求文档解析

- `gatewayRequestDocuments` 增加 PPTX 分支：用已安装的 `jszip` 读取 `ppt/slides/slideN.xml`，按序提取 `<a:t>` 文本并拼成“幻灯片 N”段落；无需新增依赖。
- 同步补测试：构造包含两页幻灯片的合法 ZIP，验证文本提取与实体解码。
- 验证：localGatewayLocalLlm tests 18 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍未实现：真实 MoE/vision/投机解码推理验收。

## 48. 部署功能补齐 1：LoRA 适配器列表窗口

- 模型摘要栏新增“查看 LoRA 适配器”图标按钮；新增 `AdaptersDialog`，从当前快照 `snapshot.models[].resources.loraFiles` 汇总已配对的适配器路径与兼容模型列表，按路径排序，空状态给出提示。
- 该窗口让用户可以在加载前查看适配器被哪些模型识别/配对；实际加载仍通过现有模型详情页的 LoRA 选择入口。
- 尚未接入：适配器 GGUF 元数据（架构、LoRA alpha、基础模型）、PEFT → GGUF 转换，这两项目前仍未开发。
- 验证：独立 worktree 内 ESLint exit 0、serial typecheck exit 0、`ModelLibrary.test.tsx` 4 tests 通过。

## 49. 部署功能补齐 2：Hugging Face GGUF 发现（搜索后端）

- 新增 `LocalLlmHubDiscover.searchHuggingFaceGgufModels`：调用 Hugging Face 模型 API（`search`、`filter=gguf`、按下载量排序），归一化仓库 ID、下载数、点赞数、gated 状态、最后修改时间与 `.gguf` 文件名；Node `fetch` 失败时尝试 Electron `net.fetch`。
- 新增管理路由 `/local-llm/discover/search`：请求体 `{ query, limit? }`，空关键词或越界 limit（1–50）直接拒绝；网络/响应失败映射统一不可用提示。
- 新增 `LocalLlmApi.discoverModels(query, limit?)`。
- 验证：新增 `LocalLlmHubDiscover.test.ts` 2 tests 通过（请求参数、字段归一化、gguf 过滤、错误映射）；contracts 与 handlers 路由断言通过；我们修改文件的 ESLint exit 0。
- 说明：目前只有搜索/解析后端；Discover 页面 UI、量化文件大小与显存是否放得下的判断、实际下载/断点续传/哈希校验、模型更新通知仍未开发。

Typecheck 备注：全量 typecheck 当前被工作区里并行产生的未跟踪 `src/main/utils/superAgent/SuperAgentService.ts` 编译错误阻塞（12 个 error，均为该无关文件）；本次改动的 Discover 相关文件在 typecheck 日志中没有报错。

## 50. 部署功能补齐 3：Discover 搜索窗口 UI

- 摘要栏新增“发现 GGUF 模型”图标按钮；新增 `DiscoverDialog`：输入关键词后调用 `LocalLlmApi.discoverModels`，展示仓库 ID、下载/点赞数、gated 状态、GGUF 文件数量与前几个文件名。
- 搜索中按钮 loading 且禁止重复触发；空结果、失败与初始状态都有明确提示；Modal 使用 `getYunaRootPopupContainer`。
- 尚未接入：下载模型、断点续传/哈希校验、量化项“能否放进显存”的判断、模型更新通知。
- 验证：ESLint exit 0；`ModelLibrary.test.tsx` 4 tests 通过。

Typecheck 备注同 §49：全量 typecheck 的 12 个错误仍全部来自工作区中并行产生的未跟踪 `SuperAgentService.ts`；本次改动文件没有报错。

## 51. 部署功能补齐 4：Discover 仓库 GGUF 文件详情

- 新增 `getHuggingFaceGgufModelFiles(id)`：请求 `https://huggingface.co/api/models/<id>?blobs=true`，返回 `.gguf` 文件名、字节大小、从文件名推断的量化类型（如 Q4_K_M / F16）和 LFS sha256；严格校验 `owner/repo` 格式。
- 新增管理路由 `/local-llm/discover/files` 与 `LocalLlmApi.discoverModelFiles(id)`。
- `DiscoverDialog` 每条结果新增“查看 GGUF 文件”图标按钮（loading + 全局禁用防并发），展开文件列表显示文件名、大小与量化类型；再次点击收起，失败时显示统一提示。
- 验证：contracts + handlers + LocalLlmHubDiscover 共 115 tests 通过；ESLint exit 0；serial typecheck exit 0（此前阻塞的 SuperAgent 文件已由并行工作修复）；ModelLibrary 4 tests 通过。

仍未接入：实际下载/断点续传/哈希校验、GPU 显存适配判断、模型更新通知。

## 52. 部署功能补齐 5：Discover 下载与哈希校验

- 新增 `LocalLlmModelDownloadManager`：把选中的 GGUF 下载到 `<modelsDir>/<owner>/<repo>/<fileName>`，复用下载中心 `aria2DownloadToFile`（断点续传由 aria2 控制文件负责）与 `ensureDownloadCenterReady`，完成后用 sha256 校验（有 LFS 哈希时），哈希不符删除目标与 `.aria2` 控制文件；拒绝路径穿越、非 `.gguf`、并发同文件重复任务（复用在途任务）。
- `LocalLlmService.getModelsDirectory()` 暴露当前模块模型目录；新增路由 `/local-llm/discover/download` 与 `/local-llm/discover/download/status`，以及 `LocalLlmApi.startDiscoverDownload` / `getDiscoverDownloadStatus`。
- `DiscoverDialog` 文件行新增“下载此文件”图标按钮（下载中 loading 且其他文件按钮禁用），每 800ms 轮询任务状态，展示下载中百分比/字节、失败原因或完成提示；完成后模型目录 watcher 会自动重扫。
- 验证：新增 `LocalLlmModelDownloadManager.test.ts` 3 tests 通过（下载落盘与进度/哈希一致、哈希不符删除、路径穿越与非法仓库拒绝）；contracts + handlers 测试通过；ESLint exit 0、serial typecheck exit 0。

仍未接入：GPU 显存适配判断、模型更新通知、暂停/取消按钮、下载中心任务组与多文件批量下载。

## 53. 部署功能补齐 6：Discover 下载取消与断点续传入口

- `LocalLlmModelDownloadManager` 每个任务持有 `AbortController`，`cancel(taskId)` 可中止下载中心任务；状态新增 `cancelled`（error `download_cancelled`），已取消任务不再被同文件去重复用，重新开始会依赖 aria2 的 `.aria2` 控制文件继续续传。
- 新增管理路由 `/local-llm/discover/download/cancel` 与 `LocalLlmApi.cancelDiscoverDownload`。
- `DiscoverDialog` 下载状态行新增“取消下载”图标按钮（取消中 loading），展示“已取消，可重新下载继续（保留断点）”提示；轮询在 cancelled 状态停止。
- 验证：`LocalLlmModelDownloadManager.test.ts` 新增取消进行中任务测试，contracts/handlers/download manager 共 116 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍未接入：真正的暂停（aria2 pause）与下载中心任务组、多文件批量下载、GPU 显存适配判断、模型更新通知。

## 54. 部署功能补齐 7：Discover 文件显存/内存适配粗判

- `LocalLlmDiscoverFile` 新增 `fit: 'fits' | 'partial' | 'too_large' | 'unknown'`；`evaluateDiscoverFileFit(sizeBytes, capabilities)` 用当前最大单卡显存判断 `fits`，再用所有显存之和 + 可用物理内存判断 `partial` / `too_large`；没有文件大小或能力快照时为 `unknown`。
- `discoverFiles` handler 现在把当前快照 capabilities 一并传入并给每个文件补上 fit 结果。
- `DiscoverDialog` 文件行显示“可放入单张显卡显存 / 可能需部分卸载到 CPU / 内存 / 当前显存与内存可能不够 / 适配情况未知”。
- 验证：`LocalLlmHubDiscover.test.ts` 新增 fit 判断断言，contracts + handlers + hub 共 116 tests 通过；ESLint exit 0、serial typecheck exit 0。

说明：这是按文件大小与硬件能力的粗判，不是 GGUF 头解析 + 逐 GPU benchmark 校准的精确 verdict。

仍未接入：模型更新通知、真正的暂停/任务组/批量下载、其它部署待办。

## 55. 部署功能补齐 8：已下载 Hugging Face 模型的更新通知

- 新增 `LocalLlmModelOrigins`：下载完成后把 `{ repoId, fileName, sha256, sizeBytes, downloadedAt }` 记到 `<modelsDir>/.yuna-model-origins.json`，按 repoId+fileName 去重；`LocalLlmModelDownloadManager` 通过可注入 `recordOrigin` 依赖写入（失败不影响已完成的下载）。
- 新增 `checkLocalModelUpdates(modelsDir)`：按仓库批量请求 Hugging Face 文件详情，对每个来源记录比较本地文件是否存在、远端文件是否还在，以及 sha256/大小是否变化，输出 `current | update | removed | missing`。
- 新增管理路由 `/local-llm/discover/updates` 与 `LocalLlmApi.checkModelUpdates`。
- `DiscoverDialog` 新增“检查已下载模型更新”图标按钮（loading），结果列出仓库、文件与状态文案（有更新 / 上游已移除 / 本地文件缺失 / 无更新）。
- 验证：新增 `LocalLlmModelUpdates.test.ts` 2 tests 通过；download manager、contracts、handlers 合计 118 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍未接入：自动更新下载与新文件替换旧文件（目前只通知不自动替换）、真正的暂停/任务组/批量下载、其它部署待办。

## 56. 部署功能补齐 9：下载更新并安全替换旧模型

- `LocalLlmModelDownloadManager.start` 新增 `replaceExisting`：更新下载先落到 `<目标文件>.update`，完整传输并 sha256 校验通过后，把旧文件改名为 `.backup`，再把 `.update` 改名为正式文件；失败时恢复旧文件；成功后删除备份与更新来源记录。若旧文件被加载占用/重命名失败，任务标为 `failed` 并保留旧文件。
- 下载路由接受 `replace?: boolean`，`LocalLlmApi.startDiscoverDownload` 相应支持；`DiscoverDialog` 更新结果中 `update` 状态的行新增“下载更新并替换旧文件”图标按钮（复用下载状态轮询/loading/禁用逻辑）。
- 验证：`LocalLlmModelDownloadManager.test.ts` 新增更新替换测试（临时 .update 下载、成功后内容替换、备份/临时清理、来源 sha 更新）；manager + updates tests 7 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍未接入：模型更新后自动重新检查与模型重载提示、真正的暂停/任务组/批量下载、其它部署待办。

## 58. 部署功能补齐 11：本地模型简短运行速度测试

- 新增 `runLocalLlmBenchmark(client, input)`：通过已加载模型的引擎 HTTP 客户端发起一次非流式 chat completion，默认提示词、最多 512 token，返回耗时、输入/输出 token、token/s 与输出字符数；失败抛统一错误。
- 新增管理路由 `/local-llm/benchmark` 与 `LocalLlmApi.benchmarkModel`；handler 校验 modelId、prompt 类型和 maxTokens 1–512。
- 新增 `BenchmarkDialog`：选择已加载模型、可选提示词与 maxTokens，按钮 loading 防重；结果展示耗时/token/s/输入 token；无已加载模型时提示先加载。
- 模型摘要栏新增“运行速度测试”图标按钮，接入该窗口。
- 验证：`LocalLlmBenchmark.test.ts` 2 tests 通过（结果字段与上限截断、失败映射）；contracts/handlers 相关断言通过；ESLint exit 0、serial typecheck exit 0；ModelLibrary 4 tests 通过。

说明：这是单个已加载模型的一次请求速度测试，不是参考项目的多参数组合 benchmark / 显存校准。

仍未接入：多参数 sweep benchmark、量化、llama.cpp build 管理、按模式设置等其它部署待办。

## 59. 部署功能补齐 12：GGUF 量化后端（llama-quantize）

- `LocalLlmModelSummary.resources` 新增可选 `primaryFile`，Supervisor 从引擎 `pairing.primary.file` 映射；`LocalLlmService.getModelSourcePath(modelId)` 在模型目录内安全解析主权重路径；`getLlamaToolPath('llama-quantize')` 在模块 `runtime/llama.cpp`、`runtime/.../bin`、`runtime`、`bin` 候选位置查找工具。
- 新增 `LocalLlmQuantizeManager`：调用 `llama-quantize [--allow-requantize] <source> <temp> <type> [threads]`，先写 `<stem>-<TYPE>.gguf.tmp-<task>.gguf`，成功后改名为 `<stem>-<TYPE>.gguf`；目标已存在拒绝启动，工具失败清理临时文件并置 `failed`（error `quantize_failed`）。
- 量化类型：Q8_0 / Q6_K / Q5_K_M / Q4_K_M / Q4_K_S / Q3_K_M / Q2_K / IQ4_XS / IQ3_M / IQ2_M / IQ1_M / BF16 / F16 / F32。
- 新增路由 `/local-llm/quantize`、`/local-llm/quantize/status` 与对应 `LocalLlmApi.quantizeModel` / `getQuantizeStatus`；handler 校验类型、线程数（1–128）、源模型与工具存在。
- 契约更新：共享 JSON schema 重新生成（因 `primaryFile`），引擎 `contracts/local-llm-v1.schema.json` 与哈希同步更新；Rust `cargo test --workspace --offline` 通过。
- 验证：新增 `LocalLlmQuantizeManager.test.ts` 2 tests（临时输出改名、拒绝覆盖、工具失败）；quantize / contracts / handlers 共 114 tests 通过；LocalLlmSupervisor + contracts 110 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍未接入：量化 UI 页/按钮与任务轮询界面、imatrix 生成、HF 模型转 GGUF；多参数 benchmark、build 管理、按模式设置等其它部署待办。

## 60. 部署功能补齐 13：GGUF 量化任务窗口 UI

- 模型摘要栏新增“量化 GGUF 模型”图标按钮；新增 `QuantizeDialog`：选择源模型、目标量化类型（14 种）、是否允许 requantize、可选线程数 1–128；启动按钮 loading，任务运行中禁用表单与按钮。
- 任务启动后每 800ms 轮询 `/local-llm/quantize/status`，显示“正在量化：类型 / 量化完成：outputFileName（模型目录自动重扫）/ 量化失败：error”；启动失败显示统一提示。
- 验证：ESLint exit 0、serial typecheck exit 0；`ModelLibrary.test.tsx` 4 tests 通过。

仍未接入：imatrix 生成、HF 模型转 GGUF、量化任务取消/历史记录、多参数 benchmark、build 管理、按模式设置等其它部署待办。

## 61. 部署功能补齐 14：取消 GGUF 量化任务

- `LocalLlmQuantizeManager` 每个任务持有 AbortController，`cancel(taskId)` 中止 `llama-quantize` 子进程；状态新增 `cancelled`（error `quantize_cancelled`），失败/取消时清理临时输出。
- 新增管理路由 `/local-llm/quantize/cancel` 与 `LocalLlmApi.cancelQuantize`；handler 校验 taskId 并返回最新状态。
- `QuantizeDialog` 运行中显示“取消量化”按钮（loading），取消后展示“量化已取消”并停止轮询。
- 验证：`LocalLlmQuantizeManager.test.ts` 新增取消运行中任务测试，quantize / contracts / handlers 共 115 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍未接入：imatrix 生成、HF 模型转 GGUF、量化历史记录、多参数 benchmark、build 管理、按模式设置等其它部署待办。

## 62. 部署功能补齐 15：量化支持已有 imatrix

- `LocalLlmQuantizeRequest` 新增可选 `imatrixPath`；`LocalLlmQuantizeManager` 校验文件存在后将 `--imatrix <path>` 传给 llama-quantize，缺失时拒绝启动（`imatrix_not_found`）。
- `QuantizeDialog` 新增“imatrix 文件路径（可选）”输入，启动时透传；留空不传。
- 验证：`LocalLlmQuantizeManager.test.ts` 更新断言 `--imatrix` 与路径，3 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍未接入：自动生成 imatrix（llama-imatrix + 校准文本）、HF 模型转 GGUF、量化历史记录。

## 63. 部署功能补齐 16：从校准文本生成 imatrix 后端

- 新增 `LocalLlmImatrixManager`：调用 `llama-imatrix -m <source> -f <text> -o <temp> --output-format gguf [-t threads] [--chunks N]`，成功后把临时文件名改为 `<stem>.imatrix.gguf` 并返回 `outputPath`；文本不存在拒绝启动（`text_not_found`）；目标已存在拒绝覆盖；工具失败清理临时文件标记 failed，支持 `cancel(taskId)`（cancelled / `imatrix_cancelled`）。
- 新增路由 `/local-llm/imatrix`、`/local-llm/imatrix/status`、`/local-llm/imatrix/cancel` 与对应 `LocalLlmApi.generateImatrix` / `getImatrixStatus` / `cancelImatrix`；handler 校验 modelId、textPath、线程数 1–128、chunks 1–10000，并查找 `llama-imatrix` 工具。
- 验证：新增 `LocalLlmImatrixManager.test.ts` 2 tests（参数与输出改名、缺失文本拒绝、取消）；imatrix/contracts/handlers 共 114 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍未接入：imatrix 生成 UI 入口、HF 模型转 GGUF、量化/ imatrix 历史记录。

## 64. 部署功能补齐 17：imatrix 生成窗口 UI

- 模型摘要栏新增“生成 imatrix”图标按钮；新增 `ImatrixDialog`：选择源模型、填写校准文本路径、可选线程数 1–128 与 chunk 上限 1–10000；启动按钮 loading，任务运行中禁用表单。
- 启动后每 800ms 轮询 `/local-llm/imatrix/status`，完成后显示 `outputPath`；提供“取消生成”按钮（loading），取消后停止轮询并提示已取消；失败显示错误代码/统一提示。
- 验证：ESLint exit 0、serial typecheck exit 0；`ModelLibrary.test.tsx` 4 tests 通过。

仍未接入：HF 模型转 GGUF、量化 / imatrix 历史记录、多参数 benchmark、build 管理、按模式设置等其它部署待办。

## 65. 部署功能补齐 18：按显存预算自动查找 GPU 层数（后端）

- 新增 `findAutoGpuLayers(request, estimate, maxLayers=200)`：对 `gpuLayers` 做 0..max 的二分搜索，调用引擎估算端点判断 `fits`，返回能放下的最大层数（连 0 层都放不下为 null）与探测轮数；估算失败抛错。
- 新增路由 `/local-llm/models/auto-gpu-layers` 与 `LocalLlmApi.autoGpuLayers`；handler 先用 `validateLocalLlmLoadRequest` 校验请求，再通过 `service.estimateMemory` 搜索。
- 验证：新增 `LocalLlmAutoGpuLayers.test.ts` 2 tests（最大层数、0 层也不够返回 null、估算失败抛错）；autoGpuLayers / contracts / handlers 共 114 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍未接入：在加载表单中接“自动 GPU 层数”按钮、候选层数生成的 UI 入口；HF 模型转 GGUF、benchmark sweep、build 管理、按模式设置等其它部署待办。

## 66. 部署功能补齐 19：加载表单的自动 GPU 层数按钮

- `NumberField` 支持可选标签行 action；`LoadPresetFields` 的“GPU 分层数”字段新增闪电图标按钮（title/aria-label“按显存预算自动选择 GPU 层数”，loading/禁用防重）。
- `ModelLoadPanel` 新增自动查找处理：用当前表单和 capabilities 生成预设，调用 `LocalLlmApi.autoGpuLayers`，成功时把 `gpuLayers` 写回表单，并显示“已自动选择 N 层（探测 N 次）”；返回 null 显示“当前显存与内存预算下连 0 层都放不下”；请求失败显示“自动查找失败，请稍后重试”。
- 验证：ESLint exit 0、serial typecheck exit 0；`ModelLibrary.test.tsx` 4 tests 通过。

仍未接入：HF 模型转 GGUF、benchmark sweep、build 管理、按模式设置、生产签名与真实推理验收。

## 67. 部署功能补齐 20：HF 模型目录转 GGUF 后端

- 新增 `LocalLlmHfConvertManager`：需要输入目录内 `config.json` 与脚本路径；通过 `python convert_hf_to_gguf.py <inputDir> --outfile <temp> --outtype <type>` 转换，成功后改名到 `<modelsDir>/<safeInputBasename>-<outType>.gguf`；支持 outType f16 / bf16 / f32 / q8_0；已有同名输出拒绝启动；失败清理临时文件；支持 `cancel(taskId)`（cancelled / `convert_cancelled`）。
- `LocalLlmService.getLlamaToolPath` 对带扩展名（如 `.py`）的工具不再追加 `.exe`；可在模块 runtime/llama.cpp 等位置查 `convert_hf_to_gguf.py`，也可由请求 `scriptPath` 指定。
- 新增路由 `/local-llm/convert`、`/local-llm/convert/status`、`/local-llm/convert/cancel` 与 `LocalLlmApi.convertHfToGguf` / `getHfConvertStatus` / `cancelHfConvert`。
- 验证：新增 `LocalLlmHfConvertManager.test.ts` 2 tests（临时输出改名、缺 config/脚本拒绝、失败清理）；convert/contracts/handlers 共 114 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍未接入：HF 转换 UI 入口；benchmark sweep、build 管理、按模式设置、生产签名与真实推理验收。

## 68. 部署功能补齐 21：HF 转 GGUF 窗口 UI

- 模型摘要栏新增“HF 模型转为 GGUF”图标按钮；新增 `HfConvertDialog`：填写 HF 模型目录、可选转换脚本路径、选择输出类型（f16 / bf16 / f32 / q8_0）；启动按钮 loading，运行中禁用表单。
- 启动后每 800ms 轮询 `/local-llm/convert/status`，显示正在转换的 modelName/outType、完成后的 outputFileName（模型目录自动重扫）、取消或失败信息；提供“取消转换”按钮（loading）。
- 验证：ESLint exit 0、serial typecheck exit 0；`ModelLibrary.test.tsx` 4 tests 通过。

仍未接入：多参数 benchmark sweep / 显存校准、llama.cpp build 管理、按模式设置、生产签名、其他平台与真实推理验收。

## 69. 部署功能补齐 22：速度测试支持重复运行与中位指标

- `LocalLlmBenchmarkRequest` 新增 `runs?: number`（1–5）；结果新增 `runs`、`samples[]`、`medianElapsedMs`、`medianTokensPerSecond`，`elapsedMs` / `tokensPerSecond` 返回中位数；单次默认行为不变。
- `runLocalLlmBenchmark` 循环请求同一提示词并计算中位耗时与中位 token/s；handler 校验 runs 并透传；API 解析新结果字段。
- `BenchmarkDialog` 新增“重复次数（1–5）”输入，结果显示“N 次中位：耗时 … · 输出 … tokens · 速度 … token/s · 输入 … tokens”。
- 验证：`LocalLlmBenchmark.test.ts` 3 tests 通过（单次结果、上游失败、3 次运行中位值 500ms / 8 token/s）；ESLint exit 0、serial typecheck exit 0。

仍未接入：多参数 sweep / 显存校准（不同 gpuLayers、KV 类型、batch 等组合）、llama.cpp build 管理、按模式设置、生产签名与真实推理验收。

## 70. 部署功能补齐 23：Discover 下载接入下载中心任务组

- `LocalLlmModelDownloadManager` 默认下载依赖现在为每次 Discover 下载创建下载中心任务组：`kind: 'local-model'`、`source: 'ide.local-model.llm'`、标题“Discover 模型下载”，用 `withDownloadGroup` 包裹 `aria2DownloadToFile` 并把 group 传给任务创建。
- 这样 Discover 下载会归入下载中心的本地模型分组（下载进度/历史可由下载中心统一展示），不再只是无来源的裸下载。
- 验证：ESLint exit 0、serial typecheck exit 0。

仍未接入：多文件批量/队列下载、暂停（当前为取消保留断点）、多参数 sweep、build 管理、按模式设置、生产签名与真实推理验收。

## 71. 部署功能补齐 24：自定义 llama.cpp 构建目录（后端）

- 新增 `LocalLlmBuildConfig`：用 `<configDir>/llama-build.json` 保存 `{directory}`；可在目录或 `bin/` 下解析 `llama-server(.exe)`。
- `LocalLlmService` 新增 `getLlamaBuildDirectory()` / `setLlamaBuildDirectory(dir|null)`；设置时校验 llama-server 存在并持久化；清除时删除配置；`runInitialize` 会读取已保存构建目录并应用到监督器。`getLlamaToolPath` 优先在自定义构建目录（含 bin）查找 quantize/imatrix/convert 等工具，找不到再回退模块 runtime。
- `LocalLlmSupervisor` 新增 `setLlamaServerPath`；启动引擎时通过 `YUNA_LOCAL_LLM_LLAMA_SERVER` 传给引擎。**注意**：该环境变量在下次引擎启动时生效，当前实现不自动重启引擎，也不是参考项目的“每个模型固定不同 build”。
- 新增路由 `/local-llm/llama-build`（读取）与 `/local-llm/llama-build/set`（`{directory: string|null}`）；新增 `LocalLlmApi.getLlamaBuild` / `setLlamaBuild`，响应 `{directory, restartRequired}`。
- 验证：新增 `LocalLlmBuildConfig.test.ts` 2 tests；build config/service/contracts/handlers 共 127 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍未接入：构建选择 UI、自动重启引擎使切换立即生效、按模型固定不同 build、build 更新器/清理、多参数 sweep、按模式设置等其它部署待办。

## 72. 部署功能补齐 25：llama.cpp 构建目录窗口

- 模型摘要栏新增“llama.cpp 构建目录”图标按钮；新增 `LlamaBuildDialog`：打开时读取当前目录（未设置为“模块随附构建”），可输入包含 llama-server(.exe) 的构建目录并保存，或清除自定义构建；README 提示修改需重启/重载引擎后生效。
- 保存/清除期间按钮 loading 并禁用；成功显示“已保存/已清除，重新启动或重载引擎后生效”；失败显示统一不可用提示。
- 验证：ESLint exit 0、serial typecheck exit 0；`ModelLibrary.test.tsx` 4 tests 通过。

仍未接入：切换后自动重启引擎、按模型固定不同 build、build 更新器/清理、多参数 sweep、按模式设置等其它部署待办。

## 73. 部署功能补齐 26：切换 llama.cpp 构建后自动重启当前引擎

- `LocalLlmService.setLlamaBuildDirectory` 在保存/清除构建配置并更新 `YUNA_LOCAL_LLM_LLAMA_SERVER` 路径后，若存在 `lastResolvedModule`，会通过串行队列执行 `supervisor.stop()` 再 `supervisor.start(lastResolvedModule)`，返回 `restartRequired: false`（重启成功）或 true（没有活动模块/重启失败）；失败会记录 fault。
- `LlamaBuildDialog` 根据 `restartRequired` 展示“已保存并重启当前引擎”或“已保存，请在下次启动或重载引擎后生效”。
- 验证：`LocalLlmService.test.ts` 新增构建切换测试（stop 后再 start、配置 JSON 持久化），14 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍未接入：按模型固定不同 build、build 更新器/清理、多参数 sweep、按模式设置等其它部署待办。

## 74. 部署功能补齐 27：下载/更新完成后自动重新检查模型更新

- `DiscoverDialog` 监听 `downloadTask` 进入 `done`（新下载或替换更新），自动调用 `checkModelUpdates` 并刷新更新检查结果；失败时设置 `updatesFailed`。
- 下载步骤结束后，更新列表无需手动点“检查已下载模型更新”即可反映最新状态。
- 验证：ESLint exit 0、serial typecheck exit 0。

仍未接入：按模型固定不同 build、build 更新器/清理、多参数 sweep、按模式设置、生产签名与真实推理验收。

## 75. Windows x64 发布签名密钥轮换

- 生成新的 Ed25519 发布密钥对，只将公钥写入 `resources/local-llm/trusted-keys.json`，`keyId: yuna-local-llm-release-win-20261220`；私钥保存在仓库外的受控目录 `D:\code\me\yuna-keys\local-llm-release\win-x64-20261220\signing-key.pem`（未写入仓库、日志或文档内容）。
- 从受信资源移除原开发公钥 `yuna-local-llm-dev-20261219`，不再信任旧 dev 签名。
- 用 `scripts/local-llm/sign-module.mjs` + 新 Windows 发布私钥重新签名本地 Windows 测试模块：CPU 模块 53 files、CUDA 模块 57 files，签名 `keyId` 均为 `yuna-local-llm-release-win-20261220`。
- 更新 `docs/local-llm/module-distribution.md` 与 `developer-diagnostics.md` 的当前受信密钥说明和签名示例；`LocalLlmTrustedKeys.test.ts` 断言随包资源为发布公钥且不含 dev key。
- 说明：本轮只做 Windows x64；macOS / Linux / arm64 签名与平台包仍未做。

## 76. 部署功能补齐 28：按模型固定 llama.cpp 构建（后端）

- `LocalLlmBuildConfig` 新增 `readModelBuildConfig` / `writeModelBuildConfig`：持久化 `model-builds.json` 的 `{ modelId: directory }` 映射并过滤非法值。
- `LocalLlmService` 新增 `getModelBuildDirectory(modelId)` / `setModelBuildDirectory(modelId, dir|null)`；新增 `appliedLlamaBuildDir` 记录当前引擎实际使用的构建。
- `loadInstance` 开始前执行 `applyModelBuild(modelId)`：该模型有固定 build 时切到它，没有固定 build 时回落到全局 `llamaBuildDir`；构建缺失返回 `engine_unavailable`（`llama_build_unavailable`）；需要时先 `stop` 再 `start(lastResolvedModule)`，使切换后的 llama-server 生效。
- 新增路由 `/local-llm/model-build`、`/local-llm/model-build/set` 与 `LocalLlmApi.getModelBuild` / `setModelBuild`；响应 `{ modelId, directory }`。
- 验证：`LocalLlmBuildConfig.test.ts` 扩展模型映射读写；`LocalLlmService.test.ts` 新增“加载固定 build 模型前切换、无固定 build 时回落全局”测试；build config / service / contracts / handlers 共 130 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍未接入：模型级固定 build 的 UI 入口、build 更新器/清理、多参数 benchmark sweep、按模式设置与真实推理验收。

## 77. 部署功能补齐 29：模型级固定 llama.cpp 构建窗口 UI

- `LlamaBuildDialog` 增加“模型级固定构建（可选）”区块：选择模型、显示并编辑该模型的固定构建目录，可保存或清除；保存后提示“下次加载该模型时切换引擎”，清除后提示将使用全局构建。
- `LlamaBuildDialog` 接收当前快照用于模型选项；打开/切换模型时调用 `getModelBuild` 读取当前固定构建；输入与按钮在保存中禁用。
- 验证：ESLint exit 0、serial typecheck exit 0；`ModelLibrary.test.tsx` 4 tests 通过。

仍未接入：build 更新器 / 清理、多参数 benchmark sweep、按模式设置与真实推理验收。

## 78. 部署功能补齐 30：GPU 层数加载参数扫描（后端）

- 新增 `LocalLlmGpuSweepManager`：对最多 8 个 `gpuLayers` 候选依次加载，加载后轮询 `refreshInstances` 等到 ready/idle，调用 `runLocalLlmBenchmark` 测一次中位耗时/token/s，再 `unloadInstance` 卸载；每档输出 `{gpuLayers,state,elapsedMs,tokensPerSecond,error}`。开始前卸载目标模型已有实例；加载失败/超时记为 failed 并继续后续候选。
- 新增路由 `/local-llm/gpu-sweep` 与 `/local-llm/gpu-sweep/status`；`LocalLlmApi.startGpuSweep` / `getGpuSweepStatus`；handler 校验候选 0–200 的整数、最多 8 个、prompt/maxTokens，并复用 `validateLocalLlmLoadRequest` 校验基础预设。
- 验证：新增 `LocalLlmGpuSweepManager.test.ts`（按候选加载、测速、卸载及中位字段）；gpu sweep / contracts / handlers 共 113 tests 通过；ESLint exit 0、serial typecheck exit 0。

说明：目前是 `gpuLayers` 单维候选扫描；KV/batch/MoE 等多维组合与基准显存校准仍未接入，UI 入口下一步接。

## 79. 部署功能补齐 31：GPU 层数扫描窗口 UI

- 模型摘要栏新增“GPU 层数扫描”图标按钮；新增 `GpuSweepDialog`：选择模型、输入最多 8 个 0–200 的 GPU 层数候选（逗号/空格分隔，默认 `0,8,16,24,32`）、可选提示词与 maxTokens。
- 启动时用该模型当前保存的加载表单 + 当前 capabilities 生成基础预设（`buildLoadPreset`），调用 `startGpuSweep`；运行中每 800ms 轮询 `getGpuSweepStatus`，表格展示每个候选的 GPU 层、状态、耗时、token/s、错误。
- 参数非法时给出中文提示；提示扫描会卸载该模型已有实例，每档加载后测一次并卸载。
- 验证：ESLint exit 0、serial typecheck exit 0；`ModelLibrary.test.tsx` 4 tests 通过。

仍未接入：KV/batch/MoE 等多维组合、基准显存校准、build 更新器/清理、按模式设置与真实推理验收。

## 81. 部署功能补齐 33：清除全部模型固定构建

- `LlamaBuildDialog` 新增“清除全部模型构建”按钮：逐个调用 `setModelBuild(model.id, null)` 清除当前快照全部模型的固定构建，随后显示“模型将使用全局构建”；保存中禁用并 loading。
- 按钮行允许换行，避免输入框 + 多按钮在窄窗口溢出。
- 验证：ESLint exit 0、serial typecheck exit 0。

仍未接入：KV/batch/MoE 等多维组合、基准显存校准、build 自动更新器、按模式设置与真实推理验收。

## 82. 重建引擎后真实 CPU 推理冒烟

- 用 `D:\code\me\yuna-platform-rust\localModels\target\debug\yuna-local-llm.exe`（当前引擎代码构建，包含新契约字段）配合已用 Windows 发布密钥签名的 CPU 测试模块做真实冒烟，脚本为 `D:\code\me\yuna-test\local-llm-assets\smoke-debug-engine.ps1`（使用 `--module-root` 指向测试模块，数据目录改到 `D:\code\me\yuna-test\local-llm-test-data`）。
- 结果：握手 `protocolVersion=1`、健康 `ready=true`、扫描 3 个模型；加载 `llama-3.2-1b-instruct:q4_k_m`（CPU/Q4_K_M）后实例进入 `ready`；真实 `chat/completions` 返回 `Hi.`（usage prompt 42 / completion 3，timings 约 55.8 tok/s）；随后卸载成功；脚本结束检查无残留 llama-server 进程，测试引擎进程已清理。
- 这说明新引擎契约字段与模型加载/对话基础链路在当前代码版本下可用；视觉投影器、投机解码、MoE、GPU/CUDA 等专用路径仍未用对应模型做真实验收。

## 83. 重建引擎后真实 CUDA 推理冒烟

- 用同一份当前引擎代码构建的 debug `yuna-local-llm.exe` 配合已用 Windows 发布密钥签名的 CUDA 测试模块（`D:\code\me\yuna-test\local-llm-test-module-cuda`）运行 `smoke-debug-cuda-engine.ps1`。
- 结果：健康 `ready=true`，能力 backends `cpu,cuda`，扫描 2 个模型；以 base preset `backend=cuda, gpuLayers=99` 加载 `llama-3.2-1b-instruct:q4_k_m`，实例进入 `ready`；真实 `chat/completions` 返回 `Hi.`（usage prompt 42 / completion 3，约 54.8 tok/s）；`unload` 返回 `unloaded`；脚本收尾 `LLAMA_PROCS_BEFORE_STOP=0` / `LLAMA_PROCS_AFTER_STOP=0`，本引擎进程已清理。
- 说明：仍未用专用模型验证视觉投影器、投机解码、MoE；此次 CUDA 冒烟验证的是普通文本模型 + CUDA 后端。

## 84. 重建引擎后 ngram-simple 真实验证

- 在 CPU 冒烟脚本基础上让加载预设增加 `ngramSimple: true`，运行 `smoke-debug-ngram.ps1`（当前引擎 debug exe + 已签名的 CPU 测试模块 + `llama-3.2-1b-instruct:q4_k_m`）。
- 结果：加载响应和 READY 实例中的 preset 保留 `ngramSimple: true`，实例进入 `ready`，真实 chat 返回 `Hi.`（约 55.7 tok/s），卸载成功，`LLAMA_PROCS_AFTER_STOP=0`。说明当前引擎按 `ngramSimple` 生成 `--spec-type ngram-simple` 后 llama-server 能接受该参数并完成真实推理。
- 限制：未观察到 draft acceptance 指标，也不能据此完成 MoE/vision/draft 的真实推理验收。

## 85. 部署功能补齐 34：GPU 扫描增加 KV 缓存类型维度

- `LocalLlmGpuSweepRequest` 新增 `kvCacheTypes?: LocalLlmKvCacheType[]`；`LocalLlmGpuSweepRow` 新增 `kvCacheType`。manager 对 `gpuLayers × kvCacheTypes` 展开为候选行（未提供 KV 类型时保持原来的 GPU 单维扫描），加载预设时写入 `kvCacheType`。
- handler 校验 KV 类型在白名单内，并限制 GPU 层数候选 × KV 类型候选总数 ≤ 8；API 解析新的 row 字段。
- `GpuSweepDialog` 新增“KV 缓存类型候选（可选，逗号分隔）”输入与结果表“KV 缓存”列；行 key 改为 gpuLayers+kvCacheType；“设为默认”会同时保存该行 GPU 层数与 KV 类型。
- 验证：gpu sweep / contracts / handlers 共 113 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍未接入：batch/MoE 等更多维度、基准显存校准、build 自动更新器、按模式设置与视觉/draft/MoE 真实模型验收。

## 86. 部署功能补齐 35：GPU 扫描增加批次大小维度

- `LocalLlmGpuSweepRequest` 新增 `batchSizes?: number[]`；`LocalLlmGpuSweepRow` 新增 `batchSize`。manager 按 `gpuLayers × kvCacheTypes × batchSizes` 展开候选（未提供时各维保持默认一档），加载预设写入 `batchSize`。
- handler 校验 batchSizes 为 1–65536 的整数且三维组合总数 ≤ 8；API 解析新的 row 字段。
- `GpuSweepDialog` 新增“批次大小候选（可选，逗号分隔）”输入与结果表“批次”列，组合上限校验含批次维度；行 key 含 batchSize；“设为默认”同时保存 batchSize（当该档非空）。
- 验证：gpu sweep / contracts / handlers 共 113 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍未接入：MoE 维度、基准显存校准、build 自动更新器、按模式设置与视觉/draft/MoE 真实模型验收。

## 87. 部署功能补齐 36：GPU 扫描增加 CPU MoE 模式维度

- `LocalLlmGpuSweepRequest` 新增 `cpuMoeModes?: LocalLlmCpuMoeMode[]`；`LocalLlmGpuSweepRow` 新增 `cpuMoeMode`。manager 按 `gpuLayers × kvCacheTypes × batchSizes × cpuMoeModes` 展开候选，加载预设写入 `cpuMoeMode`。
- handler 校验 MoE 模式在 `off/all/custom` 白名单内，四维组合总数 ≤ 8；API 解析新的 row 字段。
- `GpuSweepDialog` 新增“CPU MoE 模式候选（可选，逗号分隔）”输入与结果表“MoE”列；行 key 包含 MoE 模式；“设为默认”同时保存 MoE 模式（该档非空时）。
- 验证：gpu sweep / contracts / handlers 共 113 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍未接入：基准显存校准、build 自动更新器、按模式设置与视觉/draft/MoE 真实模型验收。

## 88. 部署功能补齐 37：GPU 扫描显存实测采样

- 新增 `sampleGpuUsedMemoryBytes()`：通过 `nvidia-smi --query-gpu=memory.used --format=csv,noheader,nounits` 读取所有 GPU 已用显存之和；无工具或失败返回 null。
- `LocalLlmGpuSweepManager` 支持注入显存采样器（默认 nvidia-smi）：每档加载前采样 baseline、实例 ready 后再次采样，记录 `measuredVramBytes = max(0, after - baseline)`；sampler 不可用时为 null，不影响测速。
- `LocalLlmGpuSweepRow` 新增 `measuredVramBytes`；API 解析该字段；`GpuSweepDialog` 结果表新增“显存”列（格式化 bytes，宽 980）。
- 验证：manager test 注入 sampler 断言每项 `measuredVramBytes=512`；gpu sweep / contracts / handlers 113 tests 通过；ESLint exit 0、serial typecheck exit 0。

说明：当前只记录实测差值并展示，尚未回写到 load estimate 的校准模型；build 自动更新器、按模式设置与视觉/draft/MoE 真实模型验收仍未接。

## 89. 真实视觉模型 + mmproj 验收

- 下载 `ggml-org/SmolVLM-500M-Instruct-GGUF` 的 `SmolVLM-500M-Instruct-Q8_0.gguf`（约 437MB）与 `mmproj-SmolVLM-500M-Instruct-Q8_0.gguf`（约 109MB）到 CUDA 测试模块 models 目录（模型目录不进签名清单，模块签名保持有效）。
- 用当前引擎 debug `yuna-local-llm.exe` + CUDA 测试模块运行 `smoke-debug-vision.ps1`：加载 `smolvlm-500m-instruct:q8_0`（backend=cuda，gpuLayers=99）成功；llama-server 日志明确出现 `load_model: loaded multimodal model, '...\\mmproj-SmolVLM-500M-Instruct-Q8_0.gguf'`；以带 data:image/png;base64 的 image_url 用户消息调用 chat，返回 ` Picture.`（prompt 150 / completion 3），随后卸载成功，`LLAMA_PROCS_AFTER_STOP=0`，引擎进程已清理。
- 结论：视觉模型 + mmproj 的加载与图片消息真实推理链路验证通过；仍未做 MoE 模型与真实 draft 投机解码模型验收。

## 90. 真实 draft 投机解码验收

- 在 CPU 测试模块的 `models/drafts/` 放置 `qwen2.5-0.5b-draft.gguf`（复制的 Qwen2.5-0.5B-Instruct GGUF）；重新扫描得到 `qwen2.5-0.5b-instruct:q4_k_m` 的 `pairing.draft` 为 `drafts/qwen2.5-0.5b-draft.gguf`，能力 `speculativeDecoding=true`。
- 用当前引擎 debug `yuna-local-llm.exe` + CPU 测试模块，加载 preset `useDraft=true, draftKind=draft-simple, draftTokens=4`。实例 ready；真实 chat 返回 `Hello.`，timings 明确包含 `draft_n=4, draft_n_accepted=1`；卸载成功，`LLAMA_PROCS_AFTER_STOP=0`，引擎进程已清理。
- 结论：draft 投机解码实际加载、草稿生成与接受路径验证通过（本轮使用同家族 Qwen2.5 0.5B 作为 draft，仅做功能验证，不代表性能收益）。

## 91. 真实 MoE 模型 + CPU MoE 卸载验收

- 下载 `bartowski/granite-3.1-3b-a800m-instruct-GGUF` 的 `granite-3.1-3b-a800m-instruct-Q4_K_M.gguf`（约 2.0GB）到 CUDA 测试模块 models 目录；扫描识别 `architecture=granitemoe`、`family=granite-3.1`、`parameterCount≈3.3B`、`loadable=true`。
- 用当前引擎 debug `yuna-local-llm.exe` + CUDA 测试模块运行 `smoke-debug-moe.ps1`，加载 preset `backend=cuda, gpuLayers=99, cpuMoeMode=all`；实例进入 `ready`；真实 chat 返回 `Hello.`（prompt 49 / completion 3，约 60.1 tok/s）；卸载成功，`LLAMA_PROCS_AFTER_STOP=0`，引擎进程已清理。
- 结论：真实 MoE 架构模型 + `cpuMoeMode=all` 加载/推理链路验证通过（`--cpu-moe` 的参数构造由 Rust 单测覆盖）。

## 92. 部署功能补齐 38：实测显存结果缓存并在加载表单展示

- 新增 `localLlmCalibration`：按 `modelId|gpuLayers|kvCacheType|batchSize|cpuMoeMode` 生成 key，把 GPU 扫描得到的实测 `measuredVramBytes` 存入 `localStorage`（`yuna.local-llm.vram-calibration.v1`）。
- `GpuSweepDialog` 在候选 `done` 且有实测值时写入校准缓存。
- `ModelLoadPanel` 用当前表单的五个维度读取校准值，并传给 `MemoryEstimate`；后者新增一行“本机实测显存增量 X（来自 GPU 层数扫描）”。
- 验证：新增 `localLlmCalibration.test.ts` 通过；ESLint exit 0、serial typecheck exit 0。

说明：这是实测参考值展示，尚未把校准值反馈到引擎 `estimate` 的数值或拟合成本模型。

## 93. 部署功能补齐 39：实测显存回写加载估算展示

- `applyVramCalibration(estimate, measuredVramBytes)`：用本机实测显存增量替换 `vramBytes`，把差值计入 `totalBytes`，并按 `totalBytes <= memoryBudgetBytes` 重新计算 `fits`；无实测值原样返回。
- `ModelLoadPanel` 读取当前五维校准值后，在传给 `MemoryEstimate` 前应用该函数；`MemoryEstimate` 的实测提示改为“已用于校准上方估算”。
- 验证：`localLlmCalibration.test.ts` 新增用例（900 total / 600 vram / 1000 budget → measured 800 → total 1100, fits false），2 tests 通过；ESLint exit 0、serial typecheck exit 0。

说明：这是 UI 侧的显存数值替换与重新判定，不改引擎侧返回的原始 estimate；build 自动更新器与按模式设置仍未接。

## 94. 部署功能补齐 40：PEFT LoRA → GGUF 转换后端

- 新增 `LocalLlmLoraConvertManager`：要求 `peftDir/adapter_config.json`、`baseDir/config.json` 与脚本存在；调用 `python convert_lora_to_gguf.py <peftDir> --outfile <temp> --outtype <type> --base <baseDir>`，成功后改名为 `<modelsDir>/<safePeftName>-<outType>-lora.gguf`；支持 outType f16/bf16/f32/q8_0；同名输出拒绝；失败清理临时文件；支持取消。
- 新增路由 `/local-llm/lora-convert`、`/local-llm/lora-convert/status`、`/local-llm/lora-convert/cancel` 与 `LocalLlmApi.convertLoraToGguf` / `getLoraConvertStatus` / `cancelLoraConvert`；handler 校验 peftDir/baseDir/scriptPath/outType，默认在运行时查 `convert_lora_to_gguf.py`。
- 验证：新增 `LocalLlmLoraConvertManager.test.ts` 2 tests（--base 参数、输出改名、缺 adapter_config 拒绝）；lora convert / contracts / handlers 共 114 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍未接入：PEFT 转换窗口 UI、Adapter 元数据（架构/alpha/base model）读取；build 自动更新器与按模式设置仍未接。

## 95. 部署功能补齐 41：PEFT LoRA 转 GGUF 窗口 UI

- 模型摘要栏新增“PEFT LoRA 转为 GGUF”图标按钮；新增 `LoraConvertDialog`：填写 PEFT 目录、基础模型目录、可选脚本路径，选择输出类型 f16/bf16/f32/q8_0；启动按钮 loading，运行中禁用表单。
- 启动后每 800ms 轮询 `/local-llm/lora-convert/status`，显示正在转换的 adapterName/outType、完成后的 outputFileName（模型目录自动重扫）、取消或失败信息；提供“取消转换”按钮（loading）。
- 验证：ESLint exit 0、serial typecheck exit 0；`ModelLibrary.test.tsx` 4 tests 通过。

仍未接入：Adapter 元数据（架构/alpha/base model）读取；build 自动更新器与按模式设置仍未接。

## 96. 部署功能补齐 42：LoRA 适配器元数据（架构 / alpha / base model）

- Rust `ModelResource` 新增可选 `architecture`、`lora_alpha`（u32 取整）、`base_model`；`model_index::resource_for` 从 GGUF metadata 读取 `general.architecture`、`adapter.lora.alpha`、`general.base_model.0.name` / `general.base_model.name` / `adapter.base_model`。
- TS `LocalLlmModelResource` 同步可选字段；`LocalLlmModelSummary.resources` 新增 `loraDetails[]`；Supervisor 映射 `pairing.lora` 的元数据。`validation.ts` 校验新字段并重新生成共享 JSON schema；引擎契约副本与哈希同步，Rust `cargo test --workspace --offline` 通过。
- `AdaptersDialog` 现在从 `loraDetails` 显示每个适配器的架构、alpha、基础模型（缺失显示“元数据未知”），兼容模型列表保持不变。
- 验证：contracts 94 + supervisor 16 共 110 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍未接入：build 自动更新器与按模式设置。

## 97. 部署功能补齐 43：按模式设置基础（模式 / 持久化 / API）

- 共享契约新增 `LOCAL_LLM_APP_MODES = ['re','adventure','writing','coding']`（不含 Chat），`LocalLlmAppMode`、`LocalLlmModeDefaults`（`load` / `sampling` / `systemPrompt`）、`LocalLlmAllModeDefaults`。
- 新增 `LocalLlmModeConfig`：`model-mode-defaults.json` 持久化 `modelId -> mode -> defaults`；读取时过滤未知模式与非法结构。
- `LocalLlmService` 新增 `getModeDefaults()` / `setModeDefaults(modelId, mode, defaults|null)`，初始化时加载模式配置；clear 会移除空模型条目。
- 新增路由 `/local-llm/mode-defaults`、`/local-llm/mode-defaults/set` 与 `LocalLlmApi.getModeDefaults` / `setModeDefaults`；handler 校验 modelId、模式白名单与 defaults 形状。
- 验证：`LocalLlmModeConfig.test.ts` + contracts + handlers 共 113 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍待接入：按模式设置窗口（ModeDefaultsEditor）与模式切换 UI；四个模式实际功能页面/store；build 自动更新器。

## 98. 部署功能补齐 44：按模式设置窗口

- 新增共享 `shared/localLlm/modes.ts`：`LOCAL_LLM_MODE_LABELS`、`builtInModeSampling`（re 温度 0.6 / writing 0.9 / adventure 与 coding 默认 0.8）、`resolveModeSampling` / `resolveModeLoad` / `modePromptExtra` / `withPromptExtra` / `modeDefaultsEmpty`。
- `loadPresetToForm(preset, model)` 把已保存加载预设还原为 `LoadPresetFormState`，可再次 `buildLoadPreset` 得到等价预设（roundtrip 测试）。
- 新增 `ModeDefaultsDialog`（摘要栏“按模式设置”图标按钮打开）：选择模型与模式（Reverse engineering / Adventure / Writing / Coding）；可分别开启“自定义加载设置”（复用 `LoadPresetFields`，含展开高级参数）与“自定义采样”（temperature / top_p / top_k / min_p / repeat_penalty / presence_penalty / frequency_penalty / max_tokens / seed，未开启时显示内置采样），以及附加系统提示词；保存 / 清除当前模式设置。
- 验证：`modes.test.ts` 2 tests、`loadPreset.test.ts` 10 tests、`ModelLibrary.test.tsx` 4 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍待接入：现有本地模型窗口内的模式切换与四个模式实际功能（store / 运行逻辑 / UI）；build 自动更新器。

## 99. 部署功能补齐 45：Adventure 模式共享契约、提示词与纯逻辑

- 新增 `shared/localLlm/adventure.ts`：Adventure 数据结构（Setup / State / StateChanges / Choice / NodeInput / AdventureNode / Adventure / AdventureMeta / AdventureJob 等）与纯逻辑（`applyChange`、`childrenOf`、`pathTo`、`siblingsOf`、`descendantsOf`、`childForChoice`、`newestLeaf`、`applyStateChanges`、`diffState`、`metaOf`、`emptyState`、`noChanges`）。
- 新增 `shared/localLlm/prose.ts`：`cleanProse` 去掉开场白、代码围栏、分隔线、结尾说明与整段引号。
- 新增 `shared/localLlm/adventurePrompts.ts`：`systemMessage`、`stepLine`、`stateLines`、`passageFinal`、`choosingFinal`、`choosingSchema`、`fitStory`（按 8 段一批裁剪上下文）、`parseChoosing` / `normalizeChanges`（容错解析选项与状态变化）、`cleanPassage`、`exportMarkdown` / `exportFileName`、`worldDigest`、`ADVENTURE_STARTERS`（8 个预设开局）。
- 验证：移植并适配的 `adventurePrompts.test.ts` 25 tests 通过；新增 `adventure.test.ts` 2 tests 通过；ESLint exit 0、serial typecheck exit 0。

下一步：Adventure 主进程存储（`AdventureStore`）、生成任务运行器与路由，然后渲染层 store 与窗口 UI。

## 100. 部署功能补齐 46：Adventure 存档 `AdventureStore`

- 新增 `main/utils/localLlm/adventureJsonFile.ts`：`readJson`（损坏 JSON 改名保留并回落 fallback）、`writeJsonAtomic`（串行写入 + 临时文件改名 + Windows 短暂锁定重试）、`corruptName`。
- 新增 `main/utils/localLlm/adventureStore.ts`：每个冒险一个 JSON 文件（`<dir>/<id>.json`），包含 `list` / `get` / `create` / `updateSetup` / `setCurrent` / `addNode` / `setChoosing`（按 `baseRev` 拒绝覆盖手工编辑，并 `carryDown` 重算后代状态）/ `edit`（冲突检测、状态差异写回）/ `deleteBranch`（拒绝删根、过期 rev、生成中的分支）/ `delete`；同一冒险的写入串行化，`commit` 提升 rev 并通过 `emit` 通知变更。
- 错误提示为中文；`normalizeSetup` / `normalizeState` 做字段裁剪与非法值回落。
- 验证：移植并适配 `adventureStore.test.ts` 21 tests 通过；ESLint exit 0、serial typecheck exit 0。

下一步：Adventure 生成任务运行器与 nodeServer 路由，然后渲染层 store 与窗口 UI。

## 101. 部署功能补齐 47：Adventure 生成任务运行器

- 新增 `main/utils/localLlm/adventureRuns.ts` 的 `AdventureRuns`：
  - `play` / `retry` 校验并规划任务（choice 必须仍在父节点、ended 只能输入 action、action 截断 2000 字符、retry 拒绝重写开篇）；`list` / `abort` / `dismiss` / `hasRunning` / `branchInUse`；保留每冒险最多 20 个已结束任务。
  - 任务状态 `preparing → writing → choosing → done/stopped/error`；`emit` 每次状态变化回调快照。
  - 模型解析：优先找已就绪实例；没有则用模式 `adventure` 的加载覆盖（无覆盖时用引擎默认预设）调用 `LocalLlmService.loadInstance`，轮询 `refreshInstances` 直到 ready/faulted，超时 120s。
  - 采样：`resolveModeSampling('adventure')` 转成 chat 请求字段（temperature / top_p / top_k / min_p / repeat_penalty / presence_penalty / frequency_penalty），冒险 `temperature` 覆盖生效；系统提示词追加模式附加提示。
  - 段落请求：`fitStory` 裁剪上下文（按字符估算 token），`chatCompletions` 后 `cleanPassage`、`store.addNode`；选项请求：`response_format` 传 `choosingSchema`（引擎原样转发给 llama-server），`parseChoosing` 失败只警告不保存，成功 `store.setChoosing(..., baseRev)`；中止走 `AbortController`。
- 验证：新增 `adventureRuns.test.ts`（真实 `AdventureStore` + 假模型客户端：两次调用依次返回段落与选项 JSON，断言存档段落、选项、状态变化与 `choosing` 状态）；1 test 通过；ESLint exit 0、serial typecheck exit 0。

下一步：Adventure nodeServer 路由与 API，然后渲染层 store 与窗口 UI。

## 102. 部署功能补齐 48：Adventure nodeServer 路由与渲染层 API

- 新增 16 条路由（`/local-llm/adventure/*`）：list / get / create / update-setup / set-current / edit / delete / delete-branch / play / retry / jobs / abort / dismiss / starters / models / export。
- handler 工厂内延迟创建 `AdventureStore`（目录为 `<配置目录>/adventures`）与 `AdventureRuns`，共享 `modeDefaults`（按模型取 adventure 模式覆盖）；`adventureModels` 返回模型列表与是否已加载；`adventureExport` 返回 Markdown 与文件名；删除冒险/分支前检查运行中任务。
- 渲染层 `LocalLlmApi` 新增对应 16 个方法（`adventureList`、`adventureGet`、`adventureCreate`、`adventureUpdateSetup`、`adventureSetCurrent`、`adventureEdit`、`adventureDelete`、`adventureDeleteBranch`、`adventurePlay`、`adventureRetry`、`adventureJobs`、`adventureAbort`、`adventureDismiss`、`adventureStarters`、`adventureModels`、`adventureExport`）；controller 测试 mock 同步补齐。
- 验证：contracts / handlers / controller 共 121 tests 通过；ESLint exit 0、serial typecheck exit 0。

下一步：Adventure 渲染层 store 与本地模型窗口内的模式切换 UI。

## 103. 部署功能补齐 49：Adventure 渲染层窗口与模式切换

- `LocalLlmContent` 增加工作区模式切换（`Segmented`：模型库 / Adventure），模型库默认不变；Adventure 复用现有本地模型窗口与主题。
- 新增 `useAdventureWorkspace` 钩子：冒险列表读取、打开（定位到 `currentId` / `rootId`）、关闭、创建后自动开始开篇、`play` / `choose` / `retry` / `abort` / `go` / `remove`；运行中任务每 700ms 轮询 `adventureJobs`，任务结束重新读取冒险并更新位置与列表。
- 新增 Adventure 组件：
  - `AdventureList`：已有冒险列表（题材、段落数、深度）、打开 / 删除（确认）与“新建冒险”入口；
  - `NewAdventureDialog`：预设开局按钮、标题、题材、前提（必填）、角色、基调、段落长度、选项数、模型（含已加载标记）与温度；
  - `AdventurePlayView`：段落路径（含选择 / 行动步骤说明）、选项按钮、自由行动输入、重写段落、重新生成选项、删除分支（确认）、返回上一段、状态面板（物品 / 属性 / 事实）、任务状态与警告 / 错误、停止、复制 Markdown 导出；
  - `AdventureWorkspace`：列表与游玩视图切换。
- 验证：新增 `useAdventureWorkspace.test.ts` 2 tests（挂载读列表并打开定位、创建后立即开始开篇）通过；ESLint exit 0、serial typecheck exit 0。

下一步：本地实机验收 Adventure 窗口；然后继续 Writing、Coding、Reverse engineering 与 build 自动更新器。

## 104. 部署功能补齐 50：llama.cpp 构建更新器纯辅助逻辑

- 按参考项目的来源与策略新增 `main/utils/localLlm/llamaBuildUpdaterHelpers.ts`：
  - `pickNewestBuildRelease`（GitHub releases 中最大 `b<N>` 正式发布，跳过 draft 与其他 tag 系列）、`parseBuild`（解析 `build N, commit` 版本文字）、`nextBuildFolder` / `reserveBuildFolder`（`build-cuda-b<N>` 及重名序号）；
  - `parseCMakeCache`、`generatorInfo`、`cmakeArgsFromCache`（复制旧构建 `GGML_*` / `LLAMA_*` 的 BOOL/STRING/UNINITIALIZED 选项、`CMAKE_CUDA_ARCHITECTURES`、伴随选项、生成器与平台/工具集，跳过空值与 `*_FOUND`、版本号类条目）；
  - `findVcvars`、`parseSetOutput`、`mergeEnv`；
  - `isUpstreamUrl`（https/ssh 上游地址识别）、`parseRemotes`、`buildConfigOf`、`findBuildDir`、`isLlamaCheckout`、`isLocalDrivePath`、`locateCheckout`、`samePath`。
- 来源与策略与参考一致：`https://api.github.com/repos/ggml-org/llama.cpp/releases` 取最新 `b<N>`，本地 checkout fast-forward 后按旧构建 CMake 选项编译到新的 `build-cuda-b<N>` 目录，不覆盖正在使用的构建。
- 验证：新增 `llamaBuildUpdaterHelpers.test.ts` 7 tests 通过；ESLint exit 0、serial typecheck exit 0。

下一步：EngineUpdater 任务编排（检查更新、git fetch/checkout、cmake 构建、新构建冒烟测试、切换与旧构建清理）。

## 105. 部署功能补齐 51：llama.cpp 构建更新器编排

- 新增 `shared/localLlm/llamaBuildUpdate.ts` 类型：`LocalLlmBuildUpdateCheck`、`LocalLlmBuildRecord`、`LocalLlmBuildUpdateStatus` / `Outcome`、`LocalLlmBuildCleanupItem` / `Result`。
- 新增 `main/utils/localLlm/llamaBuildUpdater.ts` 的 `LlamaBuildUpdater`：
  - `checkNow()`：从当前全局构建目录解析 llama-server → 读 `--version` 得 build/commit → 由 `CMakeCache.txt` 定位源码树 → git 检查（浅克隆 / detached HEAD / 未提交修改 / 上游 remote）→ 读取 GitHub releases（3 页，最大 `b<N>`）→ 返回 `installedBuild`、`newest`、`updateAvailable`、`problem`。
  - `start(build)`：校验并规划 → 后台执行：`git fetch --no-tags -- <remote> refs/tags/<tag>:refs/tags/<tag>`、`merge-base --is-ancestor`、`merge --ff-only`、`rev-parse --short=9 HEAD`、`rev-list --count HEAD` → `reserveBuildFolder` 新建 `build-cuda-b<N>` → `cmake` 配置（沿用旧构建参数）→ `cmake --build ... --config ... --target llama-server -j` → 冒烟测试（`--version` 的 build 号一致、`--list-devices` 的设备数不少于旧构建）→ 记录 `ready`；失败记录 `failed`；`cancel()` 可中止 cmake 阶段并清理半成品目录。
  - `switchTo(dir)` 仅允许已 `ready` 的构建，调用 `setBuildDirectory`（复用既有切换与引擎重启）；`cleanupList()` / `cleanup(dirs)` 保护当前构建与模型固定构建，其余旧构建目录删除并移除记录。
  - 记录持久化到 `<配置目录>/llama-build-updates.json`，`init()` 把上次中断的 `building` 记录标记为 `failed`。
- 验证：新增 `llamaBuildUpdater.test.ts` 3 tests（检查当前构建与最新发布、脏工作区给出问题、完整更新流程 fast-forward → 构建到新目录 → 冒烟测试 → ready 记录与持久化重载）通过；ESLint exit 0、serial typecheck exit 0。

下一步：构建更新路由与窗口 UI（检查更新 / 开始更新 / 状态轮询 / 切换构建 / 清理旧构建）。

## 106. 部署功能补齐 52：llama.cpp 构建更新路由与窗口 UI

- 新增 7 条路由：`/local-llm/build-update/check`、`status`、`start`、`cancel`、`switch`、`cleanup-list`、`cleanup`；handler 延迟创建 `LlamaBuildUpdater`，注入配置目录、当前构建目录（`getLlamaBuildDirectory`）、模型固定构建目录（`getModelBuildDirectory`）与 `setLlamaBuildDirectory`（切换）。
- 渲染层 `LocalLlmApi` 新增 `buildUpdateCheck` / `buildUpdateStatus` / `buildUpdateStart` / `buildUpdateCancel` / `buildUpdateSwitch` / `buildUpdateCleanupList` / `buildUpdateCleanup`；controller 测试 mock 同步补齐。
- `LlamaBuildDialog` 增加“自动更新 llama.cpp 构建”区块（`LlamaBuildUpdateSection`）：
  - “检查更新”显示当前构建编号、最新发布、问题原因与是否有更新；
  - 有更新时显示“更新到 b<N>”按钮；运行中每 800ms 轮询状态，显示当前步骤与最近 12 行日志，可“取消更新”；
  - 构建记录列表显示 build / 状态 / 目录 / 说明，`ready` 记录可“切换到此构建”；
  - “查看可清理的旧构建”列出可清理目录与大小，可逐项清理。
- 验证：contracts / handlers / controller 共 121 tests 通过；ESLint exit 0、serial typecheck exit 0。

下一步：本地实机验收构建更新窗口；继续 Writing、Coding、Reverse engineering。

## 107. 部署功能补齐 53：Writing 模式共享类型与项目存储

- 新增 `shared/localLlm/writing.ts`：`WRITING_FORMAT`、`WritingProject`、`WritingScene`、`WritingChapter`、`WritingOutline`、`WritingProjectSummary`、`WritingProjectState`、`WritingJob` / `WritingJobKind` / `WritingJobStatus`、`WritingSaveSceneRequest`。
- 新增 `main/utils/localLlm/writingStore.ts` 的 `WritingStore`：每个项目一个文件夹（`project.json`、`outline.json`、`manuscript/<sceneId>.md`）。
  - `create(title)`：创建项目并初始化一章一个场景；
  - `list()`：项目摘要（章节数、场景数、字数，按更新时间排序）；
  - `get(id)`：项目 + 大纲 + 全部场景正文；
  - `updateProject(id, { title?, modelId? })`、`saveOutline(id, outline)`（归一化章节 / 场景）、`saveSceneText(id, sceneId, text)`、`delete(id)`；
  - `checkWritingId` 校验项目 ID。
- 验证：新增 `writingStore.test.ts` 1 test（创建、读写大纲与正文、更新标题 / 模型、列表摘要、删除）通过；ESLint exit 0、serial typecheck exit 0。

下一步：Writing 生成任务（续写 / 起草）与路由、窗口 UI。

## 108. 部署功能补齐 54：Writing 生成任务与提示词

- 新增 `shared/localLlm/writingPrompts.ts`：`writingSystemMessage`（小说家系统提示）、`findWritingScene`、`previousTextOf`、`writingUserMessage`（章节 / 场景 / 计划 / 已有正文与续写或起草指令）。
- 新增 `main/utils/localLlm/writingRuns.ts` 的 `WritingRuns`：
  - `start({ projectId, sceneId, kind: 'continue' | 'draft' })`：校验项目与场景后创建任务，状态 `preparing → writing → done / stopped / error`；`list(projectId)` / `abort(jobId)` / `dismiss(jobId)`；每个项目保留最多 10 个已结束任务。
  - 模型解析：优先使用项目指定的已就绪实例；否则用模式 `writing` 的加载覆盖调用 `loadInstance` 并轮询到就绪（120s 超时）；采样取 `resolveModeSampling('writing')`，系统提示追加模式附加提示。
  - 生成：调用 `chatCompletions`（非流式，max_tokens 1024），成功后任务 `text` 为模型文本，由界面决定是否写入场景。
- 验证：新增 `writingRuns.test.ts`（真实 `WritingStore` + 假模型客户端：起草场景返回模型文本，校验系统/用户消息与 max_tokens）通过；ESLint exit 0、serial typecheck exit 0。

下一步：Writing 的 nodeServer 路由、渲染层 API 与窗口 UI。

## 109. 部署功能补齐 55：Writing 路由、API 与窗口 UI

- 新增 11 条 `/local-llm/writing/*` 路由：`list` / `get` / `create` / `update` / `save-outline` / `save-scene` / `delete` / `start` / `jobs` / `abort` / `dismiss`；handler 延迟创建 `WritingStore`（目录 `<配置目录>/writing`）与 `WritingRuns`（共享按模型取 writing 模式覆盖）。
- 渲染层 `LocalLlmApi` 新增对应 11 个方法（`writingList`、`writingGet`、`writingCreate`、`writingUpdate`、`writingSaveOutline`、`writingSaveScene`、`writingDelete`、`writingStart`、`writingJobs`、`writingAbort`、`writingDismiss`）；controller 测试 mock 同步补齐。
- 新增 `useWritingWorkspace` 钩子：项目列表读取、打开 / 关闭 / 创建 / 删除项目、更新标题与模型、保存大纲与场景正文、选中场景、开始写作任务、轮询 `writingJobs`（700ms）、中止任务、把结果追加 / 替换进正文或放弃。
- 新增 Writing 窗口组件：
  - `WritingProjectList`：新建项目标题输入、项目列表（章节数 / 场景数 / 字数）、打开与删除（确认）；
  - `WritingEditor`：项目标题与模型选择、章节 / 场景大纲（添加章节 / 场景、标题、状态、目标字数、节拍、摘要、保存大纲）、场景正文编辑与保存、起草本场景 / 续写 / 停止、任务状态、生成结果预览与追加 / 替换 / 放弃；
  - `WritingWorkspace`：列表与编辑器切换。
- `LocalLlmContent` 工作区模式切换新增 **Writing**（模型库 / Adventure / Writing）。
- 验证：contracts / handlers / controller 共 121 tests 通过；ESLint exit 0、serial typecheck exit 0。

下一步：本地实机验收 Writing 窗口；然后 Coding、Reverse engineering。

## 110. 部署功能补齐 56：Coding 模式对话

- 新增 `main/utils/localLlm/codingChat.ts`：`runCodingChat(service, modeDefaults, { modelId, messages })`：
  - 模型解析：优先使用已就绪实例（指定模型或当前已加载）；否则用 coding 模式的加载覆盖调用 `loadInstance` 并轮询到就绪（120s 超时）；
  - 采样取 `resolveModeSampling('coding')`（temperature / top_p / top_k / min_p / repeat_penalty / presence_penalty / frequency_penalty / max_tokens / seed），默认 `max_tokens: 1024`；
  - 系统提示 `CODING_SYSTEM_PROMPT`（代码助手）+ coding 模式附加提示词；
  - 调用 `chatCompletions` 返回模型文本。
- 新增路由 `/local-llm/coding/chat` 与 `LocalLlmApi.codingChat`；handler 校验 messages（user / assistant，非空）。
- 新增 `CodingWorkspace` 窗口（模式切换新增 **Coding**）：对话消息列表、输入框（Ctrl+Enter 发送）、模型选择（当前已加载或指定模型）、清空对话、错误提示。
- 说明：参考项目的 Coding 模式没有独立页面（供 Coding Agent 使用其加载 / 采样 / 提示词设置）；这里在本地模型窗口内提供使用同一套 coding 模式设置的代码问答工作区。
- 验证：新增 `codingChat.test.ts`（假模型客户端：system 提示、消息透传、max_tokens 1024）通过；contracts / handlers / controller 测试通过（共 122 tests）。ESLint exit 0；本改动文件无 TS 错误（并行会话把共享 node_modules 的 electron 升级到 44.11.5 后，typecheck 出现 40 个与本改动无关的 clipboard / Electron 类型错误）。

下一步：Reverse engineering 模式；本地实机验收。

## 111. 部署功能补齐 57：Reverse engineering 模式对话

- `codingChat.ts` 重构出通用 `runModeChat(service, modeDefaults, { mode, systemPrompt, modelId, messages })`（按模式解析加载覆盖、采样与附加提示词），`runCodingChat` 变为 `mode: 'coding'` 的包装。
- 新增 `main/utils/localLlm/reChat.ts`：`RE_SYSTEM_PROMPT`（逆向工程师系统提示，明确说明当前没有工具、需要用户粘贴证据）与 `runReChat`（`mode: 're'`）。
- 新增路由 `/local-llm/re/chat` 与 `LocalLlmApi.reChat`；handler 校验 messages（user / assistant，非空）。
- 新增 `ReWorkspace` 窗口（模式切换新增 **Reverse engineering**）：对话消息列表、证据粘贴输入框（Ctrl+Enter 发送）、模型选择、清空对话、错误提示。
- 说明：参考项目的 Reverse engineering 模式依赖 REA MCP 工具（`rea__*`：反编译、符号、交叉引用、调试等），Yuna 当前没有该工具集；本工作区提供使用 re 模式设置的证据分析对话，并在界面与提示词中明确没有工具。
- 验证：新增 `reChat.test.ts`（假模型客户端：system 提示含 reverse engineer / no tools，消息透传）通过；reChat / codingChat / contracts / handlers / controller 共 123 tests 通过。ESLint exit 0；本改动文件无 TS 错误（并行会话升级 electron 44.11.5 引起的 40 个无关 clipboard 类型错误仍在）。

下一步：本地实机验收各模式窗口与构建更新窗口；整理收尾。

## 112. 模式切换 UI 冒烟测试

- 新增 `LocalLlmContent.test.tsx`：mock 本地模型控制器（就绪快照）与 `localLlmApi`，渲染 `LocalLlmPage`：
  - 默认显示“模型库”标题；
  - 点击 Writing → 显示“你的写作项目”并调用 `writingList`；
  - 点击 Coding → 显示 `Coding 对话` 区域；
  - 点击 Reverse engineering → 显示 `Reverse engineering 对话` 区域；
  - 点击 Adventure → 显示“新建冒险”按钮；
  - 点击模型库 → 回到“本地模型”标题。
- 验证：该测试 1 test 通过；ESLint exit 0；本改动文件无 TS 错误（仍有并行会话 electron 44 升级带来的 40 个无关 clipboard 类型错误）。

仍未做：Electron 实机窗口验收（明暗主题、布局与真实模型调用）。

## 113. 部署功能补齐 58：模式重新加载提示条（ModeReloadBar）

- `LocalLlmService` 记录每个模型最近一次成功加载的预设：`loadedPresets`（`loadInstance` 成功时写入，`unloadInstance` 后按剩余实例清理，`reset` / 构建变更重启时清空），新增 `getLoadedPreset(modelId)`。
- 新增路由 `/local-llm/loaded-preset` 与 `LocalLlmApi.getLoadedPreset(modelId)`；`shared/localLlm/modes.ts` 新增 `sameLoadPreset(a, b)`（字段顺序无关比较）。
- 新增 `ModeReloadBar` 组件：在 Adventure / Writing / Coding / Reverse engineering 工作区顶部，当存在已就绪实例且该模式有加载覆盖、但最近加载预设与覆盖不一致时显示提示条，提供“按模式设置重新加载”按钮（先 `unloadInstance` 再 `loadInstance`，期间 loading / 禁用）。
- 验证：`modes.test.ts` 补充 `sameLoadPreset` 用例；modes / contracts / handlers / controller / LocalLlmContent 共 124 tests 通过；ESLint exit 0；本改动文件无 TS 错误（仍有 40 个无关 clipboard 类型错误）。

下一步：Electron 实机验收与收尾。

## 114. 收尾：localLlm 全量测试回归

- 运行 `jest src/main/utils/localLlm src/shared/localLlm src/renderer/packages/ide/src/features/localLlm src/main/utils/nodeServer/server/localLlm --runInBand`：
  - 53 个测试套件、427 个测试全部通过（30.9s）。
  - 覆盖：模块解析与签名、可信公钥、服务生命周期、构建配置与更新器、GPU 扫描、显存校准、LoRA 转换、模型下载/更新、Adventure（存储 / 任务 / 提示词 / UI 钩子）、Writing（存储 / 任务 / 提示词 / 编辑器）、Coding / Reverse engineering 对话、按模式设置与 ModeReloadBar、模式切换 UI 等。
- 当前状态总结：
  - Windows x64 发布签名轮换（§75）；按模型固定 llama.cpp 构建（§76–§77、§81）；
  - GPU 层数 / KV / batch / MoE 多维扫描与显存实测、校准回写（§78–§80、§85–§88、§92–§93）；
  - 真实 CPU / CUDA / 视觉 mmproj / draft 投机解码 / MoE CPU 卸载 / ngram-simple 冒烟（§82–§84、§89–§91）；
  - PEFT LoRA → GGUF（§94–§95）、LoRA 元数据（§96）；
  - 按模式设置（§97–§98）、Adventure 模式（§99–§103）、Writing 模式（§107–§109）、Coding 模式（§110）、Reverse engineering 模式（§111）；
  - llama.cpp 构建自动更新（§104–§106）、模式重新加载提示条（§113）、模式切换 UI 测试（§112）。
- 已知限制：
  - Electron 实机窗口验收尚未进行（仅单元 / UI 冒烟测试）；
  - Writing 模式为简化实现（项目 / 大纲 / 场景正文 / 起草与续写），未包含参考项目的 guided 模式、bible 条目、状态追踪、检查与历史版本；
  - Reverse engineering 模式没有 REA MCP 工具，只提供证据分析对话；
  - Coding 模式为本地模型窗口内的代码问答，未自动接入 Yuna 的编码 Agent 请求；
  - 并行会话升级 electron 44.11.5 后 typecheck 有 40 个与本改动无关的 clipboard 类型错误；本改动文件无 TS 错误。

## 115. Writing 完整化 1：设定集（bible）条目存储

- 新增 `shared/localLlm/writingFrontMatter.ts`：`parseBibleEntry` / `formatBibleEntry`（受限 YAML front matter + Markdown 正文；解析永不抛错，问题记入 `problems`；保留未知的 front matter 行）。
- `shared/localLlm/writing.ts` 新增 `WritingBibleKind`（character / place / lore / other）、`WritingBibleEntry`（id、name、kind、aliases、triggers、priority、always、body、problems）；`WritingProjectState` 新增 `bible`。
- `WritingStore` 新增 `listBible` / `createBibleEntry` / `saveBibleEntry` / `deleteBibleEntry`，条目文件为 `<项目>/bible/<entryId>.md`；创建项目时建立 `bible` 目录；`get()` 返回 `bible`。
- 验证：新增 `writingFrontMatter.test.ts` 3 tests、`writingStore.test.ts` 新增设定集用例（共 5 tests）通过；ESLint exit 0；本改动文件无 TS 错误（仍有 40 个无关 clipboard 类型错误）。

下一步：设定集接入写作提示词与编辑器 UI；继续状态追踪、检查、历史版本与 guided 模式。

## 116. Writing 完整化 2：设定集接入提示词与编辑器 UI

- 新增 `shared/localLlm/writingTriggers.ts`：`matchEntries`（always / pov / present / sticky / 关键词命中，并从命中条目正文带出一层，按固定、priority、名字排序）。
- `WritingScene` 新增可选 `pov` / `present` / `sticky`（store 归一化保留）。
- `writingPrompts.ts` 新增 `bibleTextForScene`（按场景选择相关设定条目，默认 4000 字符预算），`writingUserMessage` 加入 “Story bible” 段落。
- 新增 4 条路由：`/local-llm/writing/bible-list`、`bible-create`、`bible-save`、`bible-delete`；`LocalLlmApi` 新增 `writingBibleList` / `writingBibleCreate` / `writingBibleSave` / `writingBibleDelete`。
- 新增 `WritingBibleDialog` 窗口（编辑器顶栏“设定集”按钮打开）：条目列表、新建条目（名称 + 类型）、编辑名称 / 类型 / 优先级 / always / 别名 / 触发词 / 正文、保存与删除；`useWritingWorkspace` 新增 `refreshProject` 供变更后重新读取。
- 验证：`writingTriggers.test.ts` 2 tests（命中规则、写作用户消息包含相关设定集）通过；contracts / handlers / controller 共 123 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：状态追踪（每场景事实）、检查、历史版本、guided 模式。

## 117. Writing 完整化 3：状态追踪（每场景事实）

- `shared/localLlm/writing.ts` 新增 `WritingStateKind`（location / knows / carries / condition / relationship / other）、`WritingStateFact`（id、entity、kind、value、about、from、until）；`WritingProjectState` 新增 `state`。
- 新增 `shared/localLlm/writingState.ts`：`scenePositions`、`activeStateFacts`（从 `from` 起生效、`until` 后失效）、`stateLinesForScene`（带设定条目名字的中文提示词行）、`WRITING_STATE_KIND_LABELS`。
- `writingPrompts.ts` 的 `writingUserMessage` 加入 “Tracked state” 段落（当前场景生效的事实）。
- `WritingStore` 新增 `readState` / `saveState` / `addStateFact` / `endStateFact` / `deleteStateFact`，状态存于 `<项目>/state.json`（`{ format: 1, facts }`）；`get()` 返回 `state`。
- 新增 4 条路由：`/local-llm/writing/state-list`、`state-add`、`state-end`、`state-delete`；`LocalLlmApi` 新增对应方法。
- 新增 `WritingStateDialog` 窗口（编辑器顶栏“状态”按钮打开）：事实列表（名称 / 类型 / 值 / 当前生效标记）、新增事实（设定条目 + 类型 + 值 + relationship 对象）、结束于当前场景、删除。
- 验证：新增 `writingState.test.ts`、`writingStore.test.ts` 状态用例；state / triggers / store 共 6 tests 通过；contracts / handlers 测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：检查（continuity 等）、历史版本、guided 模式。

## 118. Writing 完整化 4：场景检查（连续性 / 角色 / 时间线 / 视角 / 时态）

- `shared/localLlm/writing.ts` 新增 `WritingFindingType`、`WritingCheckFinding`（type、quote、problem、conflictsWith、suggestion）、`WritingCheckResult`（sceneId、findings、checkedAt）。
- 新增 `shared/localLlm/writingChecks.ts`：`CHECK_SCHEMA`（findings 数组，最多 20 条）、`WRITING_CHECK_TASK`（检查说明）与 `parseWritingCheckReply`（容错解析 JSON / 代码围栏，过滤空 quote/problem，未知类型归为 other）。
- `writingPrompts.ts` 新增 `writingCheckUserMessage`（章节 / 场景 / 设定集 / 状态 / 场景正文 + 检查任务）。
- 新增 `main/utils/localLlm/writingCheck.ts` 的 `runWritingCheck`：解析模型（优先已就绪，否则按 writing 模式加载覆盖加载），用 `response_format` JSON Schema 发送检查请求，返回 findings。
- `WritingStore` 新增 `readChecks` / `saveCheckResult`（`checks.json`：`{ format: 1, byScene }`）。
- 新增路由 `/local-llm/writing/check`（检查并保存）与 `/local-llm/writing/checks`（读取已保存结果）；`LocalLlmApi.writingCheck` / `writingChecks`。
- `WritingEditor` 新增“检查连续性”按钮与检查结果展示（类型、问题、引用、冲突、建议）。
- 验证：新增 `writingChecks.test.ts`（解析）、`writingCheck.test.ts`（假模型客户端：请求含场景正文与 JSON Schema，解析 findings）；checks / check / contracts / handlers 共 115 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：历史版本、guided 模式；然后 Reverse engineering。

## 119. Writing 完整化 5：历史版本

- `shared/localLlm/writing.ts` 新增 `WritingHistoryItem`（stamp、snapshot、bytes）。
- 新增 `main/utils/localLlm/writingHistory.ts`：`stampOf` / `stampTime` / `compareStamps` / `thinSnapshots`（1 小时内全留、1 天内每 10 分钟、7 天内每小时、之后每天，最多 200 条）、`listSnapshots` / `readSnapshot` / `takeSnapshot`；快照存放于 `<项目>/.rulz/history/manuscript/<sceneId>.md/<stamp>.md`，与最新快照相同则跳过。
- `WritingStore.saveSceneText` 在旧正文与新文本不同时自动建立历史快照；新增 `listSceneHistory` / `readSceneHistory` / `restoreSceneHistory`（恢复前当前文本会先存为快照）。
- 新增路由 `/local-llm/writing/history-list`、`history-read`、`history-restore`；`LocalLlmApi.writingHistoryList` / `writingHistoryRead` / `writingHistoryRestore`。
- 新增 `WritingHistoryDialog`（编辑器顶栏“历史”按钮打开）：列出当前场景快照（时间戳、字节数）、预览内容、恢复（恢复后编辑器文本同步并刷新项目）。
- 验证：新增 `writingHistory.test.ts`（时间戳 / 稀疏保留 / 快照读写与去重）、`writingStore.test.ts` 新增历史用例（保存两版 → 列出 → 恢复旧版）；history / store / contracts / handlers 共 118 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：guided 模式；然后 Reverse engineering。

## 120. Writing 完整化 6：guided 写作向导

- `shared/localLlm/writing.ts` 新增 `WritingGuidedStep`（settings / chapters / scenes / write / done）、`WritingGuidedSettings`（genre、premise、tone、pov、style）、`WritingGuidedState`、`WritingChapterProposal`、`WritingSceneProposal`；`WritingProjectState` 新增 `guided`。
- `WritingStore` 新增 `readGuided` / `saveGuided`（`guided.json`）；`get()` 返回 `guided`。
- 新增 `shared/localLlm/writingGuided.ts`：`GUIDED_CHAPTERS_SCHEMA` / `GUIDED_SCENES_SCHEMA`、`guidedChaptersPrompt` / `guidedScenesPrompt`（含故事设定与章节摘要）、`parseChapterProposals` / `parseSceneProposals`（容错解析 JSON）。
- 新增 4 条路由：`/local-llm/writing/guided-get`、`guided-save`、`guided-plan-chapters`、`guided-plan-scenes`；后两者用 writing 模式设置调用本地模型并解析提案；`LocalLlmApi` 新增对应方法。
- 新增 `WritingGuidedDialog`（编辑器顶栏“向导”按钮打开）：
  - 步骤条：故事设定 → 章节规划 → 场景规划 → 写作 → 完成；
  - 故事设定表单（题材 / 前提 / 基调 / 视角时态 / 风格）；
  - “生成章节规划” → 采用后替换大纲章节（场景为空）；
  - 选择章节“生成场景规划” → 采用后替换该章节场景列表（标题 + 节拍）；
  - 进入写作（选中首个场景并关闭向导）、完成向导、重新开始向导。
- 验证：新增 `writingGuided.test.ts`（提案解析与提示词）、`writingStore.test.ts` 新增 guided 读写用例；guided / store / contracts / handlers 共 119 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：Reverse engineering 完整实现。

## 121. Reverse engineering 完整化 1：REA MCP 工具、会话与工具循环

- 新增 `shared/localLlm/re.ts`：`ReToolInfo`、`ReToolCall`、`ReMessage`（user / assistant / tool，带 toolCalls / toolCallId / name）、`ReSession`、`ReSessionSummary`、`ReChatRequest`、`ReChatResponse`。
- 新增 `main/utils/localLlm/reTools.ts`：`listReaTools`（通过 Yuna MCP 服务列出所有 server 的工具，筛选 `rea__` 前缀）、`callReaTool`（经 `mcpDataPlane.callTool` 调用，返回文本与 isError）。
- 新增 `main/utils/localLlm/reSessionStore.ts`：`<配置目录>/re/sessions.json` 会话持久化（list / get / create / save / delete）。
- 新增 `main/utils/localLlm/reToolChat.ts`：`runReChatTurn(deps, session, text)`：
  - `RE_TOOL_SYSTEM_PROMPT`（工具版逆向工程师提示词）+ re 模式附加提示；
  - 把 `ReToolInfo` 转为 OpenAI `tools` 定义（`tool_choice: 'auto'`），以 re 模式采样调用 `chatCompletions`；
  - 模型返回 `tool_calls` 时逐个执行 REA 工具（参数 JSON 解析失败 / 未知工具 / 工具异常都会回填错误文本），把结果作为 `tool` 消息追加后继续，最多 12 轮，直到模型给出最终文本；
  - 记录 `toolsUsed`。
- 新增 6 条路由：`/local-llm/re/tools`、`sessions`、`session-get`、`session-create`、`session-delete`、`turn`；`LocalLlmApi` 新增对应方法。
- `ReWorkspace` 重写：会话列表（新建 / 打开 / 删除）、REA 工具数量提示（未检测到时提示在 MCP 设置中配置 REA 服务器）、对话消息（user / assistant / tool 调用结果）、发送走 `reTurn` 工具循环。
- 验证：新增 `reToolChat.test.ts`（假模型客户端 + 假工具：模型先调用 `rea__open_binary`，结果回填后给出最终回答）；reToolChat / reChat / contracts / handlers / LocalLlmContent 测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：RE 练习 / 批量运行 / 轨迹与评分（按参考项目继续补齐）。

## 122. Reverse engineering 完整化 2：会话元数据、结果与轨迹摘要

- `shared/localLlm/re.ts`：`ReSession` 新增 `target`（分析目标）、`goal`、`outcome`（`ReOutcome`: unrated / solved / partial / failed）、`notes`；`ReMessage` 新增 assistant 的 `model`；新增 `ReSessionSummary.outcome` / `target`、`ReTraceInfo`、`ReSessionPatch`。
- `ReSessionStore`：创建时写入默认字段；读取旧数据时补齐缺省；新增 `patch(id, patch)`（title / modelId / target / goal / outcome / notes）与 `all()`；`list()` 摘要包含 outcome / target。
- `reToolChat.ts`：assistant 消息记录 `model`（供轨迹统计）。
- 新增 2 条路由：`/local-llm/re/session-update`、`/local-llm/re/traces`（按会话统计 responses、toolRounds、models、bytes、updatedAt）；`LocalLlmApi.reSessionUpdate` / `reTraces`。
- `ReWorkspace` 会话顶栏新增：目标文件/文件夹输入、目标说明输入（失焦保存）、结果下拉（未评定 / 已解决 / 部分解决 / 失败）。
- 验证：新增 `reSessionStore.test.ts`（创建、更新字段、列表、删除）；reSessionStore / reToolChat / contracts / handlers 共 114 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：RE 练习（training kit）/ 批量运行 / 轨迹导出。

## 123. Reverse engineering 完整化 3：RE 练习（training kit）与 RE 设置后端

- 新增 `shared/localLlm/rePractice.ts`：`ReTaskCheck`（run / config / exact / keyword / env / file）、`RePracticeTask`、`RePracticeSet`、`RePracticeInfo`、`RePracticeGrade`、`ReSettings`。
- 新增 `main/utils/localLlm/rePractice.ts`：
  - `readKitTasks(kitDir)` 读取 `<kitDir>/build/tasks.jsonl`（校验任务 ID 与二进制名）；
  - `listPractice(kitDir)` 返回任务集（original）与任务，未设置 kitDir 时返回错误说明；
  - `checkAnswer(task, answer, exe)`：exact（可 lowercase）、keyword（accept / reject）、run（`{answer}` 替换）、config（临时目录写入配置文件）、env（`NAME=VALUE`）、file（十六进制输入文件）；
  - `gradeTask(kitDir, task, answer)` → `{ taskId, passed, expected }`。
- 新增 `main/utils/localLlm/reSettings.ts`：`<配置目录>/re/settings.json` 读写（kitDir）。
- 新增 4 条路由：`/local-llm/re/settings-get`、`settings-save`、`practice-list`、`practice-grade`；`LocalLlmApi` 新增 `reSettingsGet` / `reSettingsSave` / `rePracticeList` / `rePracticeGrade`。
- 验证：新增 `rePractice.test.ts`（临时 kit：读取 tasks.jsonl、exact / keyword 评分、gradeTask、未设置 kitDir）；rePractice / contracts / handlers 共 113 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：RE 练习窗口 UI（kit 目录设置、任务列表与答案评分）、批量运行 / 轨迹导出。

## 124. Reverse engineering 完整化 4：RE 练习窗口 UI

- 新增 `RePracticeDialog`（RE 会话列表顶栏“练习”按钮打开）：
  - training kit 目录输入 + “保存并读取任务”；
  - 练习任务列表（id · family · tier + prompt）；
  - 每个任务：答案输入 + “评分”（显示 ✓ 正确 / ✗ 未通过及预期答案）+ “开始会话”；
  - “开始会话”用任务 id 新建 RE 会话，并写入 `target`（kit 的 build/bin/<task id>/<binary>）与 `goal`（任务 prompt），随后打开该会话。
- 验证：LocalLlmContent / contracts / handlers 共 113 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：RE 批量运行 / 轨迹导出。

## 125. Reverse engineering 完整化 5：轨迹导出

- 新增 `main/utils/localLlm/reTraceExport.ts`：`exportReTraces(dir, store)` 把全部会话（含消息、工具调用与结果）逐行写入 `<配置目录>/re/exports/re-traces-<时间戳>.jsonl`，同名时追加序号，返回 `{ path, count }`。
- 新增路由 `/local-llm/re/traces-export` 与 `LocalLlmApi.reTracesExport`。
- `ReWorkspace` 会话列表顶栏新增“导出轨迹”按钮，完成后显示“已导出 N 个会话到 <路径>”。
- 验证：新增 `reTraceExport.test.ts`（写入 JSONL、count、重复导出不覆盖）；reTraceExport / contracts / handlers 共 113 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：RE 批量运行。

## 126. Reverse engineering 完整化 6：批量运行

- 新增 `shared/localLlm/reBatch.ts`：`ReBatchResult`（taskId、prompt、answer、expected、passed、error）、`ReBatchStatus`（running、total、done、results、currentTaskId、error）。
- 新增 `main/utils/localLlm/reBatch.ts`：
  - `extractAnswer(text)` 取最后一行 `ANSWER: <value>`；
  - `ReBatchManager`：`start(taskIds?)` 逐个运行练习任务（可指定子集，运行中重复调用返回当前状态）、`get()` 读取状态；单个任务抛错记入该条 `error`，整体读 kit 失败记入 `status.error`；结束后 `running=false`。
- 处理流程（handler）：读 RE 设置 → 读 kit 任务 → 对每个任务创建临时 RE 会话（target = kit 二进制路径，goal = prompt）→ `runReChatTurn`（带 REA 工具循环）→ `extractAnswer` → `gradeTask` 评分。
- 新增 2 条路由：`/local-llm/re/batch-start`（可选 `taskIds`）、`/local-llm/re/batch-status`；`LocalLlmApi.reBatchStart` / `reBatchStatus`。
- `RePracticeDialog` 新增“批量运行全部任务”按钮、进度（done/total · 当前任务）与逐条结果（通过 / 未通过 · 答案 · 错误），运行中每 1.5 秒轮询状态。
- 验证：新增 `reBatch.test.ts`（ANSWER 提取、顺序运行、错误记录）；reBatch / contracts / handlers 共 114 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：RE 剩余的 clone 会话 / 更多 RE 设置项，或回到 Writing 的其余补齐项。

## 127. Writing 完整化 7：改写 / 扩写 / 压缩 / 对话化 / 场景与章节总结

- `WritingJobKind` 扩展为：`continue`、`draft`、`rewrite`、`expand`、`condense`、`dialogue`、`summarizeScene`、`summarizeChapter`；新增 `WRITING_JOB_KINDS`。
- `writingUserMessage` 按 kind 生成任务：
  - `rewrite`：把当前正文改得更紧凑清晰（保留事件、语气与视角）；
  - `dialogue`：改写为对话驱动场景；
  - `expand`：扩写（感官、动作、内心反应），目标约 targetWords 字符；
  - `condense`：压缩到约一半；
  - `summarizeScene`：一到三句总结本场景；
  - `summarizeChapter`：带上本章所有场景正文，二到四句总结本章；
  - 上述改写类任务会把当前场景正文（最多 8000 字符）带进提示词。
- `WritingRuns.start` 与 handler `writingStart` 的 kind 校验改为 `WRITING_JOB_KINDS`。
- `WritingEditor` 新增按钮：改写、对话化、扩写、压缩、总结场景、总结章节；
  - 总结类结果展示“写入场景概要 / 写入章节概要”（写入 outline 并保存），其余仍为“追加到正文 / 替换正文 / 放弃”。
- 验证：新增 `writingPrompts.test.ts`（各 kind 的提示词与正文带入）；`writingRuns.test.ts` 新增 rewrite 用例；prompts / writingRuns / contracts / handlers 共 116 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：Writing 其余补齐项或 RE clone / 设置。

## 128. Writing 完整化 8：回收站

- `shared/localLlm/writing.ts` 新增 `WritingTrashItem`（id、projectId、title、deletedAt、label）。
- `WritingStore.delete` 改为移入回收站：项目目录重命名到 `<写作目录>/.trash/<id>-<时间戳>/` 并写入 `trash.json` 清单；`list()` 不受影响。
- 新增 `listTrash()`（按删除时间倒序）、`restoreTrash(trashId)`（同名项目存在时报错）、`purgeTrash(trashId)`（校验 id 后彻底删除）。
- 新增 3 条路由：`/local-llm/writing/trash-list`、`trash-restore`、`trash-purge`；`LocalLlmApi.writingTrashList` / `writingTrashRestore` / `writingTrashPurge`。
- 新增 `WritingTrashDialog`：列出回收站项目（标题 · 删除时间），可“恢复”或“彻底删除”（二次确认）；恢复后刷新项目列表。
- `WritingProjectList`：新建行新增“回收站”按钮；删除确认文案改为“移入回收站，可随时恢复”。
- 验证：`writingStore.test.ts` 新增回收站用例（删除 → 列表为空 → 回收站 1 条 → 恢复 → 再删 → 彻底删除）；store / contracts / handlers 共 118 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：Writing 风格说明（style.md）或 RE 其余项。

## 129. Writing 完整化 9：风格说明（style.md）

- `WritingProjectState` 新增 `style: string`。
- `WritingStore` 新增 `readStyle(id)` / `saveStyle(id, text)`，读写 `<项目>/style.md`；`get()` 返回 `style`。
- `writingUserMessage` 与 `writingCheckUserMessage` 在提示词中加入 `Style notes` 段（写作必须遵循、检查对照）。
- 新增路由 `/local-llm/writing/style-save`（`{ id, text }` → `{ text }`）；`LocalLlmApi.writingStyleSave`。
- 新增 `WritingStyleDialog`（编辑器顶栏“风格”按钮打开）：多行输入风格说明（视角 / 语气 / 句式 / 用词偏好 / 禁忌），保存后刷新项目状态。
- 验证：`writingStore.test.ts` 新增风格读写用例；`writingPrompts.test.ts` 新增风格说明进入写作与检查提示词的用例；prompts / triggers / check / store 等 13 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：Writing 其余补齐项或 RE 其余项。

## 132. Reverse engineering 完整化 7：RE 设置扩展（工具轮数、默认模型）

- `ReSettings` 新增 `maxToolRounds`（1–64，默认 12）与 `modelId`（新会话默认模型，空 = 已加载的模型）；`reSettings.ts` 读取旧文件时补默认值、写入时规范化（夹取 1..64、trim）。
- handler：
  - `reTurn` 读取 RE 设置并把 `maxToolRounds` 传给 `runReChatTurn` 的 `maxRounds`；
  - `reSessionCreate` 未指定 modelId 时使用设置里的 `modelId`；
  - `reSettingsSave` 解析新字段。
- 新增 `ReSettingsDialog`（RE 会话列表顶栏“设置”按钮打开）：training kit 目录、每轮最多工具轮数（InputNumber 1–64）、新会话默认模型 ID；保存走 `reSettingsSave`。
- `RePracticeDialog` 改为保存完整 `ReSettings`（不再只写 kitDir）。
- 验证：新增 `reSettings.test.ts`（默认值、读写、轮数夹取 64 / 1）；reSettings / rePractice / contracts / handlers 共 114 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：Writing / RE 其余项或收尾评估。

## 133. 阶段总结：Writing 与 Reverse engineering 补齐

本轮目标（Writing 完整化 + Reverse engineering 完整化）落地的提交（由旧到新）：

- `9b1b2a6b4` Writing 设定集条目存储 → `03a69e686` 设定集接入提示词与编辑器（触发 / 常驻 / 优先级 / 预算）。
- `ad47883be` 状态追踪（每场景事实、state.json、提示词注入、状态窗口）→ `0befd284b` AI 状态更新建议（JSON Schema + 建议应用）。
- `2d8bedd2e` 场景检查（连续性 / 角色 / 时间线 / 视角 / 时态，JSON Schema + 检查窗口）。
- `fa9956767` 历史版本（快照、稀疏保留、预览 / 恢复）。
- `24bd1a64d` guided 写作向导（故事设定 → 章节规划 → 场景规划 → 写作）。
- `eaa3225ff` 改写 / 扩写 / 压缩 / 对话化 / 场景与章节总结。
- `5f54a2c15` 回收站（移入 / 列表 / 恢复 / 彻底删除）。
- `8df3f5411` 风格说明 style.md → `a4a601689` 角色访谈。
- `56b012a14` Reverse engineering：REA MCP 工具发现 / 调用、会话存储、工具循环（tool_calls → 工具结果回填 → 继续）→ `3685788b1` 会话目标 / 结果 / 轨迹摘要。
- `326eab401` RE 练习（training kit）后端 → `bdcab4fcb` 练习窗口 UI → `57e2adcaf` 批量运行。
- `b8f744adc` 轨迹导出（JSONL）→ `802ba6969` RE 设置（工具轮数、默认模型、kit 目录）。

验证（本轮收尾）：

- 全量 localLlm 回归：`68 suites / 460 tests` 全部通过。
- 每个提交均通过改动文件 ESLint（exit 0）。
- typecheck 仅剩 40 个与本任务无关的既有 clipboard / Electron 类型错误（共享 node_modules 的 electron 版本变化所致），localLlm 相关文件无 TS 错误。
- 工作区非本任务的 `resources/browser-relay/extension/offscreen.js` 修改未提交。

## 134. UI 风格对齐 1：Writing 编辑器三栏布局

- `WritingEditor` 重排为「大纲侧栏 | 场景编辑区 | 右侧面板」三栏：
  - 顶栏：返回、项目标题（无边框输入）、模型选择、右侧图标按钮（设定集 / 状态 / 历史 / 向导 / 风格 / 访谈，均有 title 与 aria-label）。
  - 中间：场景标题栏（场景名、状态标签、字数、保存正文）、写作工具栏（写作组：起草 / 续写 / 对话；改写组：改写 / 扩写 / 压缩；总结组：总结场景 / 总结章节；检查连续性；停止）、结果区、正文输入（占满剩余高度）。
  - 场景字段（标题 / 状态 / 目标字数 / 节拍 / 摘要）与检查结果移入右侧面板。
- 新增 `WritingSidePanel`：分页 场景 / 检查 / 状态 / 设定 / 项目；检查分页显示发现列表，状态分页显示生效事实，设定分页列出条目，项目分页显示统计与向导 / 风格 / 访谈 / 历史入口。
- 新增 `WritingEditor.test.tsx` 渲染冒烟测试：打开项目后可见三栏布局、写作工具栏与侧栏分页切换。
- 验证：LocalLlmContent / WritingEditor 测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：RE 页面风格对齐，以及 Writing 其余面板。

## 135. UI 风格对齐 2：RE 页面列表页重构

- `ReWorkspace` 会话列表页对齐参考项目 ReversePage 的版式：
  - 滚动区 + 居中列（max-width 960px），页头 `Reverse Engineering` + 说明文字；
  - 工具状态行：状态点 + “REA 工具：N 个可用 / 未检测到 REA MCP 工具…”；
  - 操作行：新建会话（主按钮）、练习、导出轨迹、设置（带图标）；
  - 会话卡片：卡片头“会话 · N 个”，行内显示标题、消息数、结果（未评定 / 已解决 / 部分解决 / 失败）、目标；打开 / 删除。
- 会话页头部与消息区保持原样；提示文字不再带 24px 横向内边距以适配居中列。
- 验证：LocalLlmContent / WritingEditor 冒烟测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：Writing 其余窗口/面板的统一风格，或 RE 会话页细化。

## 136. UI 风格对齐 3：Writing 欢迎页（项目列表）

- `WritingProjectList` 对齐参考项目 Welcome 版式：
  - 居中列 max-width 680px，上下留白 40/48px；`Writing` 标题 + 说明；
  - 新建行：标题输入 + 主按钮“新建项目”+“回收站”（带图标）；
  - 分节标题“你的写作项目”，项目卡片：标题、章节 / 场景数、右侧字数与更新日期；整行可点击（role=button，Enter / 空格可打开），hover 边框与背景变化；
  - 删除按钮在卡片内，点击会 stopPropagation 避免误打开；删除仍走回收站确认。
- `WritingEditor.test.tsx` 打开项目的方式改为点击项目卡片。
- 验证：LocalLlmContent / WritingEditor 冒烟测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：其余面板 / 窗口风格统一。

## 152. 新目标：全量搬运清单与 Dataset 纯逻辑

- 新增 `docs/local-llm/port-inventory.md`：逐个参考 main 模块 / 页面列出状态（✅ / ◐ / ✗ / —）与缺口、后续搬运顺序。
- 新增 `shared/localLlm/dataset.ts`（数据集生成器纯逻辑）：`parseCsv`、`parseInputs`、`inputColumns`、`templateFields`、`fillTemplate`、`datasetProblems`、`planItems`、`summarize`、`itemText`、`usable`、`datasetRows`（train / pairs / dropped）、`cleanRun` 及全部类型（DatasetConfig / DatasetItem / DatasetRun / DatasetSummary …）。
- 新增 `dataset.test.ts`（CSV 引号转义、输入解析、模板字段、问题校验、条目规划、摘要 / 训练行 / 规范化）。
- 验证：dataset 测试 4 个通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：Dataset 主进程运行服务、路由与页面。

## 153. Dataset 主进程运行服务与路由

- 新增 `main/utils/localLlm/datasetService.ts`（`DatasetService`）：
  - 运行持久化：`<配置目录>/datasets/<id>.json`，`cleanRun` 读取；`list` / `get` / `create`（校验 `datasetProblems` 与模型存在）/ `remove`；
  - 后台生成：`start` 逐条处理 pending / stopped 条目（模型优先顺序），`stop(id, now)`（after / now）、`stopAll`；
  - 模型加载：已就绪实例直接使用，否则 `loadInstance`（按 writing 模式加载预设）并等待就绪；加载失败该模型剩余条目全部标 error；
  - `mark`（verdict / edited）、`retry`（重置条目 + 新 seed 并继续）；
  - `exportRun` 写 `train.jsonl` / `pairs.jsonl` / `manifest.json` 到 `<datasets>/<id>-export`。
- 新增 9 条路由：`/local-llm/dataset/list|get|create|start|stop|mark|retry|delete|export`；`LocalLlmApi` 新增对应方法。
- 验证：新增 `datasetService.test.ts`（假模型客户端：创建 → 生成 → done → mark keep → export train.jsonl → list → remove）；datasetService / contracts / handlers 共 113 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：Dataset 页面 UI（新建运行、条目列表、评审 / 编辑 / 重试、导出）。

## 154. Dataset 页面 UI 与模式页签

- 新增 `components/dataset/DatasetWorkspace.tsx`：左侧运行列表（标题、进度 / 保留 / 拒绝）+ 右侧新建或详情；运行中每秒轮询 `datasetGet`；操作含创建并开始、开始 / 继续、停止（写完当前 / 立即）、评审、重试、导出。
- 新增 `DatasetNewRun.tsx`：名称、输入（纯文本 / JSONL / CSV）+ 解析预览、模板（`{{字段}}` 字段提示 + 首条预览）、系统提示、模型多选、采样数 / 温度 / 最大 token；用 `datasetProblems` 校验后创建。
- 新增 `DatasetRunView.tsx`：状态与进度、开始 / 停止、逐条输出（状态标签、输入 / 模型 / 采样、可编辑文本、保留 / 拒绝 / 重试）与导出按钮（保留项 / 保留 + 未决）。
- `LocalLlmContent` 模式页签新增 `Dataset`，渲染 `DatasetWorkspace`。
- `LocalLlmContent.test.tsx` 增加 Dataset 页签断言。
- 验证：LocalLlmContent 测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：Dataset 收尾（文件导入、删除运行），然后 prompts / python / web / judge / wbench。

## 155. Dataset 收尾：文件导入与删除运行

- 新增 IPC 通道 `local-llm:dataset:pick-input`（`IpcMainKey.LocalLlmPickDatasetInput` / `LOCAL_LLM_IPC_CHANNELS.pickDatasetInput`）：`pickLocalLlmDatasetInputFile` 打开文件对话框（jsonl / csv / txt 过滤），读取文本（最大 20 MB）返回 `{ text, file }`；注册在 `registerLocalLlmIpc`。
- `LocalLlmApi.pickDatasetInputFile`（经 `invokeIpc`）；`DatasetNewRun` 新增“从文件导入”按钮：按扩展名自动切换输入格式（.jsonl → JSONL，.csv → CSV，其余按纯文本）。
- `DatasetRunView` 新增“删除运行”按钮（Popconfirm）；`DatasetWorkspace.removeRun` 调 `datasetDelete` 并刷新列表。
- 新增 dialog 适配测试（读取临时 jsonl 文本、扩展名过滤、取消返回 null）。
- 验证：dialog adapter 测试 4 个通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：prompts / python / web / judge / wbench。

## 156. 网页工具搬运（web_search / fetch_url）

- 新增 `shared/localLlm/web.ts`：`WebToolSettings` / `DEFAULT_WEB_SETTINGS`、`WEB_SEARCH_TOOL` / `FETCH_URL_TOOL` / `WEB_TOOLS`、`WEB_PROVIDER_LABELS`、`WebSearchResult`、`formatResults`。
- 新增 `main/utils/localLlm/webHtml.ts`：`decodeEntities`、`htmlTitle`、`htmlToText`（去脚本样式导航、保留标题 / 段落 / 列表 / 表格行）。
- 新增 `main/utils/localLlm/webTools.ts`：`WEB_TOOL_DEFS`、`isPrivateAddress`、`fetchPage`（跟随重定向、逐次地址检查、20s 超时、3MB 上限）、`fetchUrlTool`（分页 offset / max_chars）、`parseDuckDuckGo`、`searchWeb`（DuckDuckGo / Brave / SearXNG）、`webSearchTool`、`runWebTool`。
- 新增 `webTools.test.ts`（实体解码 / HTML 文本、私有地址、DuckDuckGo 解析、工具关闭与非法地址）。
- 验证：webTools 测试 4 个通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：网页工具设置持久化与接入 RE 工具循环。

## 157. 网页工具设置持久化并接入 RE 工具循环

- 新增 `main/utils/localLlm/webSettingsStore.ts`：`<配置目录>/web-tools.json` 读写与规范化（provider 非法回退 duckduckgo）。
- 新增路由 `/local-llm/web/settings-get`、`webSettingsSave`；`LocalLlmApi.webSettingsGet` / `webSettingsSave`。
- `reTurn` 处理：读取网页工具设置；启用时把 `web_search` / `fetch_url`（`serverId: 'builtin-web'`）加入 RE 工具列表；`callTool` 对 builtin-web 调 `runWebTool`，其余走 `callReaTool`。
- `ReSettingsDialog` 新增网页工具设置区：启用开关、搜索提供方、SearXNG 地址、允许本机 / 内网地址；保存时一并写 `webSettingsSave`。
- 修复 `contracts.test.ts` 中 IPC 通道期望缺失 `pickDatasetInput`（上一轮新增通道的测试遗漏）。
- 验证：webSettingsStore / contracts / handlers 共 113 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：prompts / python / judge / wbench。

## 158. 提示词库搬运：共享逻辑、存储与路由

- 新增 `shared/localLlm/prompts.ts`：`SavedPrompt` / `PromptField` / 上限常量、`promptFields`、`fillPrompt`、`builtinValues`、`slashQuery`、`matchPrompts`、`cleanPrompt`、`parsePromptFile`。
- 新增 `main/utils/localLlm/promptStore.ts`（`PromptStore`）：`<配置目录>/prompts.json` 读写；`all` / `save`（新增或按 id 修改，校验标题与正文长度）/ `remove` / `used`（使用计数）/ `importText`（同标题 + 同正文跳过）/ `exportJson`。
- 新增 6 条路由：`/local-llm/prompts/list|save|delete|used|import|export`；`LocalLlmApi` 新增 `promptsList` / `promptsSave` / `promptsDelete` / `promptsUsed` / `promptsImport` / `promptsExport`。
- 新增 `prompts.test.ts`（字段 / 填充 / 斜杠查询 / 匹配 / 规范化）与 `promptStore.test.ts`（保存、修改、计数、导入去重、导出、删除）。
- 验证：prompts / promptStore / contracts / handlers 共 116 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：提示词库 UI（窗口与输入框 “/” 命令）。

## 159. 提示词库 UI 与 “/” 命令

- 新增 `components/prompts/PromptLibraryDialog.tsx`（Coding 顶栏“提示词”按钮打开）：左列表（标题 + 使用次数）、右侧编辑（标题 / 正文 / 字段提示）、保存、删除、导出 JSON、粘贴 JSON 导入。
- `CodingWorkspace`：
  - 打开时读取 `promptsList`；
  - 输入框以 “/” 开头时用 `slashQuery` + `matchPrompts` 匹配提示词，显示匹配按钮；
  - 点击匹配项用 `fillPrompt` + `builtinValues` 填充并 `promptsUsed` 计数；
  - 顶栏“提示词”按钮打开提示词库窗口，关闭后刷新列表。
- `LocalLlmContent.test.tsx` mock 增加 `promptsList`。
- 验证：LocalLlmContent 测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：python / judge / wbench 等。

## 160. 评审模型（judge）搬运

- 新增 `shared/localLlm/judge.ts`：`JudgeWinner` / `JudgeVerdict` / `JudgeItem` / `JudgeJob` / `JudgeProgress` / `JudgeVerdictEvent`、`DEFAULT_JUDGE_CRITERIA`、`clipForJudge`、`judgeMessages`、`parseJudgeAnswer`（JSON 或文本 winner）、`winnerOf`、`combineOrders`、`cleanVerdict`、`agreement`、`cleanJob`。
- 新增 `main/utils/localLlm/judgeService.ts`（`JudgeService`）：`start(job)` 后台逐个评审（可 `bothOrders` 正反各问一次，不一致按平局）、`stop` / `stopAll`、`active`、`getVerdicts(jobId)`；确保评审模型就绪（必要时 loadInstance）。
- 新增 4 条路由：`/local-llm/judge/start|stop|active|verdicts`；`LocalLlmApi` 新增 `judgeStart` / `judgeStop` / `judgeActive` / `judgeVerdicts`。
- 新增 `judge.test.ts`（截取 / 消息 / 解析 / 换算 / 合并 / 校验 / 一致度）与 `judgeService.test.ts`（假模型客户端：单次裁决 a 胜；正反两次不一致 → tie）。
- 验证：judge / judgeService / contracts / handlers 共 117 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：wbench（写作基准，依赖 judge）。

## 161. 写作基准（wbench）共享纯逻辑

- 新增 `shared/localLlm/writingBench.ts`：
  - 类型：`BenchPrompt` / `BenchCandidate`（sampling 用 `LocalLlmModeSampling`、load 用 `LocalLlmLoadPreset`）/ `BenchOutput` / `BenchPair` / `WritingBenchRun` / `BenchScore` / `BenchSpeed`；
  - 常量：`BENCH_SYSTEM_PROMPT`、`BUILTIN_PROMPTS`（8 条）、`ELO_START` / `ELO_K`；
  - 纯函数：`benchMessages`、`outputKey`、`newRun`、`nextOutput`、`addPairs`、`nextPair`、`newEloStat`、`applyEloVote`、`scores`（you / judge）、`speedByCandidate`、`randomSeeds`、`cleanPrompts`、`cleanRun`。
- 新增 `writingBench.test.ts`（运行规划数量与 key、配对 + 投票 + Elo、速度统计与校验）。
- 验证：writingBench 测试 3 个通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：wbench 主进程 runner 与页面。

## 162. 写作基准主进程服务与路由

- 新增 `main/utils/localLlm/writingBenchService.ts`（`WritingBenchService`）：
  - 运行存储 `<配置目录>/wbench/runs/<id>.json`（`list` / `get` / `save` / `remove`），用户提示词 `<配置目录>/wbench/prompts.json`（`prompts` / `savePrompts`）；
  - `start(id)` 后台逐条生成 pending 输出（候选模型未就绪时按 writing 模式加载预设），写回 text / finish / ms / tokens，全部完成后 `addPairs` 自动配对，`status` 置 done；
  - `stop(id)` 中止当前条目并保留剩余 pending。
- 新增 8 条路由：`/local-llm/wbench/list|get|save|delete|prompts|save-prompts|start|stop`；`LocalLlmApi` 新增对应方法。
- 新增 `writingBenchService.test.ts`（假模型客户端：保存 → 开始 → 两条输出 done → 自动配对 1 对 → list → remove）。
- 验证：writingBenchService / contracts / handlers 共 113 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：wbench 页面 UI。

## 163. 写作基准页面 UI

- 新增 `components/wbench/WbenchWorkspace.tsx`：左侧运行列表（label、输出数、配对数），右侧新建或详情；运行中每秒轮询 `wbenchGet`；创建（`newRun` → `wbenchSave` → `wbenchStart`）、开始 / 继续、停止、删除、投票（`wbenchSave` 保存）。
- 新增 `WbenchNewRun.tsx`：标签、内置提示词多选、候选模型多选、温度 / 种子数 / 最大 token；提示输出数 = 提示词 × 候选 × 种子。
- 新增 `WbenchRunView.tsx`：状态与进度、Elo 分数表（胜 / 负 / 平 / 票数）、成对投票（A 更好 / B 更好 / 平局 / 跳过，对比两段文本）、输出列表（提示词 · 候选 · 种子 · 状态 · 耗时 · 文本）。
- `LocalLlmContent` 模式页签新增“写作基准”，渲染 `WbenchWorkspace`；`LocalLlmContent.test.tsx` 增加断言与 mock。
- 验证：LocalLlmContent 测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：voice / rag / pdf / server / cloud / remote / phone / guided / re-clone。

## 164. 本地 API 服务器（OpenAI 兼容）后端

- 新增 `shared/localLlm/apiServer.ts`：`ApiServerSettings` / `DEFAULT_API_SERVER_SETTINGS`（autoStart、port、bind、apiKey、cors、defaultModelId、unknownModelFallback）、`ApiRequestLog`、`ApiServerStatus`。
- 新增 `main/utils/localLlm/apiServerSettings.ts`：`<配置目录>/api-server.json` 读写与规范化。
- 新增 `main/utils/localLlm/localApiServer.ts`（`LocalApiServer`）：
  - `start(settings)` / `stop()` / `status()` / `getLogs()`；
  - `GET /v1/models` 返回模型库；
  - `POST /v1/chat/completions`：解析请求、模型解析（请求模型 → defaultModelId → 已加载）、未加载时按 coding 模式加载预设加载、透传采样 / tools / response_format 等字段、支持 `stream: true`（SSE 转发 `chatCompletionsStream`）、记录日志（状态 / 耗时 / stream / model）；
  - API Key（Bearer）鉴权、CORS、请求体 20MB 上限。
- 新增 6 条路由：`/local-llm/api-server/status|logs|settings-get|settings-save|start|stop`；`LocalLlmApi` 新增对应方法。
- 新增 `localApiServer.test.ts`（启动端口 0：401 无鉴权 → models → chat completions → 未知模型 404 → 日志 → 停止）。
- 验证：localApiServer / contracts / handlers 共 113 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：API 服务器设置页面 UI（开发者页），再推进 cloud / remote 等。

## 165. 开发者页：本地 API 服务器设置与日志

- 新增 `components/developer/DeveloperWorkspace.tsx`：
  - 状态行：运行中 / 未运行 + 地址，启动 / 停止、保存设置、刷新日志；
  - 设置：端口、监听地址（仅 127.0.0.1 / 所有网卡）、API Key、默认模型 ID、CORS、未知模型回退；
  - 请求日志表：时间、路径、模型、状态、耗时、是否流式（最近 50 条）。
- `LocalLlmContent` 模式页签新增“开发者”，渲染 `DeveloperWorkspace`；`LocalLlmContent.test.tsx` 增加断言与 mock。
- 验证：LocalLlmContent 测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：cloud（OpenRouter）/ remote（vast.ai）/ phone / guided / re-clone 等。

## 166. OpenRouter 云模型共享类型与纯函数

- 新增 `shared/localLlm/cloud.ts`：常量（`CLOUD_ID_PREFIX`、限额 / 上下文 / 回复上限）、类型（`CloudPrices` / `CloudReasoning` / `CloudModelInfo` / `CloudModelDef` / `CloudOptions` / `CloudKeyInfo` / `CloudSpend` / `CloudState` / `CloudCatalog` / `CloudErrorKind` / `SamplerSupport`）、`FATAL_CLOUD_ERRORS`、`isFatalCloudError`、`isCloudModelId`、`cloudModelId`、`isLocalInstance`、`isLocalModel`、`usd`、`formatUsd`、`formatPerMillion`、`samplerSupport`。
- 新增 `cloud.test.ts`（id / 本地判断、金额格式与错误分类、采样支持）。
- 验证：cloud 测试 3 个通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：OpenRouter 主进程（密钥 / 目录 / 账本 / 网关）与页面。

## 167. OpenRouter 服务：密钥、目录、模型与选项

- 新增 `main/utils/localLlm/openRouterService.ts`（`OpenRouterService`）：
  - `parseCloudModel(raw)` 解析 OpenRouter 模型（价格美元/ token → 微美元、supported_parameters、vision、free 等）；
  - 密钥经 Electron `safeStorage` 加密后写入 `<配置目录>/openrouter/openrouter.json`（无加密能力时不写明文）；`setKey` 用 `/api/v1/key` 校验并读取额度信息，`checkKey` 重新检查；
  - `catalog(refresh)` 读取 `/api/v1/models` 并缓存 24h；`addModel` / `updateModel`（contextLimit 夹取）/ `removeModel` / `setOptions`；
  - 花费记录骨架（day / spent / models / days）按天重置。
- 新增 8 条路由：`/local-llm/cloud/state|set-key|check-key|catalog|add-model|update-model|remove-model|set-options`；`LocalLlmApi` 新增对应方法。
- 新增 `openRouterService.test.ts`（假 fetch + 假 safeStorage：保存密钥 → 目录 → 添加模型 → 夹取 contextLimit → 选项 → 删除）。
- 验证：openRouterService / contracts / handlers 共 113 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：OpenRouter 对话网关（请求 / 花费扣减）与 OpenRouter 页面 UI。

## 168. OpenRouter 页面 UI

- 新增 `components/cloud/OpenRouterWorkspace.tsx`：
  - 密钥：状态、重新检查、额度 / 今日用量 / 免费层信息、输入并保存密钥；
  - 选项：每日限额（美元）+ 今日已花、允许路由到会保留 / 训练提示的提供方；
  - 已添加模型：名称、每百万价格、allowApps 开关（`cloudUpdateModel`）、移除；
  - 模型目录：搜索、价格 / Free 标签、添加按钮（已添加的禁用）。
- `LocalLlmContent` 模式页签新增“OpenRouter”，渲染 `OpenRouterWorkspace`；`LocalLlmContent.test.tsx` 增加断言与 mock。
- 验证：LocalLlmContent 测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：OpenRouter 对话网关（请求 / 花费扣减）。

## 169. OpenRouter 对话网关与花费扣减

- `OpenRouterService.chat(body)`：无密钥 → `cloud_key`；模型未添加 → `cloud_request`；超过每日限额 → `cloud_limit`；POST `${OPENROUTER_BASE}/chat/completions`（Bearer 密钥，model 用 slug）；按 HTTP 状态映射错误类型（401/403 → cloud_key、402 → cloud_credits、429 → cloud_rate、400 → cloud_request）；读 `usage.prompt_tokens / completion_tokens`，按模型价格（微美元 / token）累加 `spend.spent` 与 `spend.models[slug]` 并持久化，返回 `{ ok, value, cost }`。
- 新增路由 `/local-llm/cloud/chat` 与 `LocalLlmApi.cloudChat`。
- `openRouterService.test.ts` 新增用例：假 fetch 返回 usage → cost 2000 micro → spend 累计 2000 → 设置极低每日限额后返回 `cloud_limit`。
- 验证：openRouterService / contracts / handlers 共 114 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：把云模型接入 Writing / Adventure / RE（模型解析）、remote（vast.ai）等。

## 170. 云模型 id（openrouter/<slug>）接入 Coding 与 Writing

- 新增 `main/utils/localLlm/openRouterRuntime.ts`：主进程共享的 `OpenRouterService` 单例（`getOpenRouterRuntime(service)` 需要 `getConfigFilePath`，测试假服务缺省时返回 null）。
- `CodingChatService` / `AdventureRunsService` 新增可选 `getConfigFilePath?: () => string`。
- `runModeChat`（Coding 及使用它的模式对话）：`modelId` 以 `openrouter/` 开头时走 `OpenRouterService.chat`（系统提示 + 模式采样 temperature / top_p / max_tokens），不加载本地实例。
- `writingRuns.run`：项目 modelId 为云模型时用 OpenRouter 网关（system + 用户消息），本地模型仍走原路径。
- `WritingEditor` / `CodingWorkspace` 模型下拉在本地模型后追加 OpenRouter 已添加模型（id `openrouter/<slug>`，名称带“（OpenRouter）”）。
- `codingChat.test.ts` 新增云模型分支用例；`WritingEditor.test.tsx` 的 mock 增加 `cloudState`。
- 验证：codingChat / writingRuns / WritingEditor 测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：Adventure / RE 等其余模式接入云模型；remote（vast.ai）。

## 171. 云模型接入 Adventure 与 Reverse engineering

- `adventureRuns.ts`：
  - `resolveModel(setup)` 对 `openrouter/` 模型直接返回（contextLength 按 32768），不加载本地实例；
  - `chat()` 对云模型经 `OpenRouterService.chat`（messages、temperature、top_p、max_tokens、response_format），解析 choices 的 content / finish_reason。
- `reToolChat.ts`：`runReChatTurn` 当会话 modelId 是云模型时走 OpenRouter 网关（带 tools / tool_choice / 采样），继续原有的工具调用回填循环。
- 验证：adventureRuns / reToolChat 既有测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：Adventure / RE 的模型选择 UI 加入云模型；remote（vast.ai）。

## 172. RE 技能库（skills）：内置资源、解析与加载器

- 把参考项目的技能资源（MIT，含 LICENSE / SOURCE.md）复制到 `resources/local-llm/re-skills/`（24 个文件）。
- 新增 `shared/localLlm/skills.ts`：`SKILL_TOOL = 'load_skill'`、`SKILL_NAME`、上限常量、`parseSkillFile`（front matter name / description + 正文）、`cleanDescription`、`mergeSkills`、`skillsPromptSection`、`withSkillsSection`、`unknownSkillText`。
- 新增 `main/utils/localLlm/reSkills.ts`：`bundledSkillsDir`、`loadSkillRoot`（最多两层目录，跳过无效 / 过大文件）、`SkillLibrary`（内置 + 用户目录，同名用户覆盖，路径键缓存，`reload`）。
- 新增 `skills.test.ts` 与 `reSkills.test.ts`（解析 / 合并 / 提示段；内置资源加载、用户覆盖、缺失返回 null）。
- 验证：skills / reSkills 测试 4 个通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：把 skills 接入 RE 工具循环（load_skill 工具 + 系统提示技能段 + RE 设置里开技能 / 用户技能目录）。

## 173. 把 skills 接入 RE 工具循环与设置

- `ReSettings` 新增 `skills: boolean`（默认 true）与 `skillsDir: string`；`reSettings.ts` 与 `reSettingsSave` handler 解析 / 规范化。
- `reToolChat.ts`：`ReChatDeps` 新增 `systemPromptExtra?: string`，追加到系统提示末尾（技能段）。
- `reTurn` handler：
  - 设置启用 skills 时用 `SkillLibrary` 加载内置（`bundledSkillsDir(app.getAppPath(), app.isPackaged, process.resourcesPath)`）+ 用户目录（`skillsDir`）技能；
  - 有技能时加入 `load_skill` 工具（`serverId: 'builtin-skills'`，inputSchema `{ name }`）；
  - `callTool` 对 builtin-skills 返回技能正文，缺失时返回 `unknownSkillText`；
  - 系统提示追加 `skillsPromptSection(skills)`。
- `ReSettingsDialog` 新增“提供技能”开关与“用户技能目录”输入；`RePracticeDialog` / `ReSettingsDialog` 默认设置补新字段。
- 验证：reToolChat（含 systemPromptExtra 断言）/ reSettings / contracts / handlers 共 114 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：RE clone / pool / remote 等剩余项，或 remote（vast.ai）。

## 174. 写作基准页接入评审模型（judge UI）

- `WbenchRunView`：
  - 分数表新增“评审 Elo”列（`scores(run, 'judge')`）；
  - 新增“评审模型裁决”卡片：评审模型选择、评审标准输入、正反两次开关、开始评审 / 停止评审、进度（done/total + note）；
  - 每对回答显示裁决（A 更好 / B 更好 / 平局）、理由，正反不一致时标注“按平局”。
- `WbenchWorkspace`：`startJudge` 用配对（两个输出都完成）的提示词与文本构造 `JudgeJob`（source `wbench`、sourceId = run.id）并 `judgeStart`；每 1.5s 轮询 `judgeActive`，结束后 `judgeVerdicts` 写回 `pairs[].judge` 并 `wbenchSave`；`stopJudge` 调 `judgeStop`。
- 验证：ESLint exit 0；本改动文件无 TS 错误。

下一步：remote（vast.ai）或 guided 增强。

## 175. vast.ai 远程模型共享类型与纯函数

- 新增 `shared/localLlm/remote.ts`：`REMOTE_MODEL_PREFIX`、`isRemoteModelId`、`REMOTE_SLUG`、`RemoteHost`、`DEFAULT_ENGINE_TAG`、`RemoteModelSource` / `RemoteModelDef` / `RemoteModelArch`、`OfferFilter` / `DEFAULT_OFFER_FILTER` / `OFFER_SORTS` / `RemoteOffer` / `OfferSearch`、`IgnoredMachine` / `FavoriteMachine` / `MachineLists` / `MarkMachineRequest`、`AutoStop` / `DEFAULT_AUTO_STOP` / `ATTACHED_AUTO_STOP`、`VastInstance`、`RentalStatus` / `SetupState`、`RemoteGpu` / `RentalModel` / `Rental`、`RentIntent`、`RemoteSettings` / `DEFAULT_REMOTE_SETTINGS`、`RemoteState`、`RentRequest`、`BatchHost` / `BatchTarget` / `DEFAULT_BATCH_TARGET`、`cleanBatchTarget`、`BILLING_CHANNELS`。
- 新增 `remote.test.ts`（远程模型 id 判断、批处理目标缺省 / 去重 / 夹取 / 上下文下限 / 空 hosts 回退）。
- 验证：remote 测试 2 个通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：vast.ai REST 客户端（优惠搜索 / 租用 / 实例管理）。

## 176. vast.ai REST 客户端

- 新增 `main/utils/localLlm/vastApi.ts`（`VastApi` 实现 `VastApiClient`）：
  - 类型与错误：`FetchResponse` / `FetchLike` / `VastApiDeps` / `VastErrorKind` / `VastApiError`（`definite` 表示 vast.ai 肯定未执行）/ `SshRoute` / `VastInstanceDetail`；
  - 纯函数：`cleanOfferFilter`（夹取 / 校验 gpuName / sort）、`offerSearchBody`（limit 64、rentable / rented / verified / amd64 / cuda 12.8+、显存、可靠性、网络、磁盘，可选价格与型号）、`parseOffer`、`parseRoutes`（直连优先，其次代理）、`parseInstance`（状态小写、存储费换算）；
  - 客户端：`searchOffers`（过滤被忽略机器、收藏置前）、`findOffer`、`rent`（PUT `/asks/{id}/`，只发一次，`success` / `new_contract` 校验）、`showInstance`、`listInstances`（v1 分页 + next_token）、`startInstance` / `stopInstance` / `destroyInstance`、`sshKeys` / `addSshKey`、`currentUser`；
  - 429 按 1/2/4/8 秒退避重试（租用不重试）、401/403 → auth、5xx → server、4xx → client；超时 20s（租用 30s）。
- 新增 `vastApi.test.ts`（筛选 / 搜索体、优惠与实例解析、假 fetch 下的搜索 / 租用 / 余额 / SSH key / 实例列表 / 无密钥报错）。
- 验证：vastApi 测试 3 个通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：vast.ai 租用服务（state / 租用管理 / SSH / 模型上传）或 VastPage。

## 177. vast.ai 密钥存储与机器列表

- 新增 `main/utils/localLlm/remoteSecrets.ts`（`SecretStore`）：vast.ai key / HF token 经 `safeStorage` 加密保存（无加密能力时拒绝并提示改用环境变量）；读取顺序：应用内 → `VAST_API_KEY` / `HF_TOKEN` → vastai / Hugging Face CLI 文件；`scrub` 从日志中抹掉已知密钥（长优先）。
- 新增 `main/utils/localLlm/vastMachines.ts`：`ignoreFilePath`、`machineKey`、`readMachines`（损坏 / 版本过高返回空列表与原因）、`addIgnored` / `addFavorite` / `removeIgnored` / `removeFavorite`（两个列表互斥，一份 `vast-machines.json` version 1）、`pinFavorites`（收藏置前并标 `favorite: true`）、`pickWithFavorites`（最低价 × (1 + 15%) 内的最便宜收藏）。
- `vastApi.ts` 改用 `vastMachines.pinFavorites`（收藏标记）。
- 新增 `remoteSecrets.test.ts`（加密保存 / 覆盖 / 清除 / 抹除 / 无加密拒绝 + 环境变量回退）与 `vastMachines.test.ts`（互斥、增删、文件往返、收藏置前、自动挑选）。
- 验证：remoteSecrets / vastMachines / vastApi 共 7 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：vast.ai 租用服务（state / SSH / 模型上传）或 VastPage。

## 178. 语音（voice）共享类型、纯函数与设置存储

- 新增 `shared/localLlm/voice.ts`：`VoiceSettings` / `DEFAULT_VOICE_SETTINGS`、`WHISPER_MODELS` / `WHISPER_REPO`、`TTS_FILES`、`VoiceStatus` / `VoiceDownload` / `VoiceGet`、`cleanTranscript`、`speakableText`、`speechParts`、`encodeWav`、`isWav`。
- 新增 `main/utils/localLlm/voiceSettingsStore.ts`：`normalizeVoiceSettings`（字符串 trim、ttsGpuLayers 0–999、空 language 回退 auto）、`readVoiceSettings` / `writeVoiceSettings`（`<配置目录>/voice.json`）。
- 新增 `voice.test.ts`（转写清理、可朗读文本、分段上限、WAV 编码识别）与 `voiceSettingsStore.test.ts`（默认值、规范化、往返）。
- 验证：voice / voiceSettingsStore 共 5 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：语音服务（whisper-server / llama-tts 进程、状态、下载）与语音设置 UI。

## 179. 语音服务（whisper-server 转写 / llama-tts 朗读 / 资源下载）

- 新增 `main/utils/localLlm/voiceDownload.ts`：`downloadFile`（`.part` → 校验大小 / sha256 → 改名）、`hfFileInfo`（HEAD 读 x-linked-etag / x-linked-size）、`pickWhisperAsset`（CPU / CUDA 资产、新版本优先）。
- 新增 `main/utils/localLlm/voiceService.ts`：
  - `whisperArgs` / `ttsArgs` / `findFile`；`freePort`（net 临时监听取端口）；`killTree` 用 `terminateLocalLlmProcessTree`；
  - `VoiceService.status()`：whisper-server / 模型 / llama-tts / TTS 模型路径与当前下载；
  - `transcribe(wav)`：WAV 校验与大小上限 → 按配置复用 / 启动 whisper-server（等待最多 2 分钟、CPU 隐藏 GPU）→ POST `/inference` → `cleanTranscript`；空闲 10 分钟自动停止；
  - `speak(id, text)`：`speakableText` + `speechParts` 分段 → llama-tts 每段一个 WAV → `onAudio({ id, part, wav, last })`；兼容不支持 `-o` 的旧版本；
  - `get(what)`：whisper 模型 / TTS 两个文件 / whisper.cpp 发布包下载解压；`cancelGet` / `stopSpeaking` / `dispose`。
- 新增 `voiceService.test.ts`（参数、资产挑选、findFile、status、转写输入校验）。
- 验证：voiceService 测试 3 个通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：语音路由 / API 与语音设置 UI（麦克风转写、朗读按钮）。

## 180. 语音路由与 API

- 新增 8 条路由：`/local-llm/voice/status|transcribe|speak|stop-speaking|get|cancel-get|settings-get|settings-save`；`LocalLlmApi` 新增对应方法（`voiceTranscribe(wavBase64)`、`voiceSpeak(id, text)` 返回 `parts` 的 base64 WAV）。
- `handlers.ts`：延迟创建 `VoiceService`（dataDir `<配置目录>/voice`，settings 缓存由 `loadVoiceSettings` 刷新，`resolveEngineExe` 取 `YUNA_LOCAL_LLM_LLAMA_SERVER`），`voiceSpeak` 收集 `onAudio` 的 part 并在返回时转 base64；`voiceSettingsSave` 同步更新缓存。
- 验证：contracts / handlers 共 112 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：语音设置 UI 与录音 / 朗读按钮。

## 181. 语音页签（VoiceWorkspace）

- 新增 `components/voice/VoiceWorkspace.tsx`：
  - 资源状态：whisper-server / 语音识别模型 / llama-tts / TTS 模型 / WavTokenizer 路径，刷新状态；
  - 下载：whisper.cpp（CPU / CUDA）、语音识别模型（下拉选 WHISPER_MODELS）、朗读模型（OuteTTS + WavTokenizer）；
  - 语音设置：whisper-server / 模型 / 语言 / whisper GPU / TTS 模型 / WavTokenizer / GPU 层数 / 自动朗读，保存设置；
  - 朗读测试：输入文本 → `voiceSpeak` → 逐段 `Audio` 播放、停止。
- `LocalLlmContent` 模式页签新增“语音”，渲染 `VoiceWorkspace`；`LocalLlmContent.test.tsx` 增加断言与 mock。
- 验证：LocalLlmContent 测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：麦克风录音 → `voiceTranscribe` 的输入按钮与自动朗读接入。

## 182. 语音页签：麦克风录音转写

- `VoiceWorkspace` 新增“语音识别测试”卡片：
  - `navigator.mediaDevices.getUserMedia({ audio: true })` + `MediaRecorder` 录音；
  - `blobToWavBase64`：`AudioContext.decodeAudioData` → 16 kHz 单声道重采样 → `encodeWav` → base64；
  - 停止后调 `voiceTranscribe(wavBase64)` 显示识别文本，可“填入朗读文本”做朗读测试。
- 验证：ESLint exit 0；本改动文件无 TS 错误。

下一步：自动朗读接入各模式回复，或 pdf / rag / phone / guided 等剩余模块。

## 183. 文档 RAG 共享类型与切块

- 新增 `shared/localLlm/rag.ts`：`RagSettings` / `DEFAULT_RAG_SETTINGS`、`RAG_TOPK_MAX` / `RAG_BUDGET_MIN` / `RAG_BUDGET_MAX`、`RagFolder` / `RagSource` / `RagHit`、`RAG_TEXT_EXTENSIONS` / `RAG_PDF_EXTENSIONS` / `RAG_SKIP_DIRS`、`ragExtension`、`isRagFile`、`sourceLabel`、`withinBudget`、`ragBlock`、`embedPrefixes`。
- 新增 `main/utils/localLlm/ragChunk.ts`：`CHUNK_CHARS` / `CHUNK_MAX`、`TextChunk` / `PageChunk`、`blocksOf`（空行与 Markdown 标题、代码围栏）、`cutLine`、`chunkText`（标题路径、行号、200 字符重叠）、`chunkPages`（跳过空页与无文本占位）。
- 新增 `rag.test.ts` 与 `ragChunk.test.ts`（扩展名、来源标签、预算与提示块、嵌入前缀；标题路径与行号、长行切分、页块过滤）。
- 验证：rag / ragChunk 共 6 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：RAG 嵌入服务（llama-server --embedding）、索引服务、路由与页面。

## 184. RAG 嵌入服务（ServerEmbedder）

- 新增 `main/utils/localLlm/ragEmbedder.ts`：
  - `EMBED_BATCH = 16`、`Embedder` / `ServerEmbedderDeps`、`normalize`（单位向量）、`embedServerArgs`（`--embedding`、8192 上下文 / 批、`--parallel 1`）；
  - `ServerEmbedder`：首次 embed 启动 llama-server（临时端口、gpuLayers 0 时隐藏 GPU、`/health` 轮询最多 3 分钟）、`/v1/embeddings` 分批请求并按 index 排序、长度校验、归一化；同配置复用运行中的服务，空闲 5 分钟 `dispose`；启动失败自动清理。
- 新增 `ragEmbedder.test.ts`（归一化与参数、假子进程 + 假 fetch：启动 → 嵌入 → 复用 → dispose，CPU 环境变量）。
- 验证：ragEmbedder 测试 2 个通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：RAG 索引服务（扫描文件夹、建索引持久化、检索）与路由 / 页面。

## 185. RAG 索引服务

- 新增 `main/utils/localLlm/ragService.ts`（`RagService`）：
  - `listRagFiles`（最多 20 层、跳过隐藏 / 链接 / RAG_SKIP_DIRS，按扩展名筛选）；
  - `init` / `list` / `add`（校验绝对路径、目录存在、去重）/ `remove`；
  - `reindex(id, full)` 队列 + 后台 `build`：按 size / mtime 复用未变文件、`chunksOf`（文本 / HTML → htmlToText / PDF 经 `readPdf`）、`embedPrefixes(model).doc` 前缀 + 批量嵌入、维度校验、原子写 `vectors.bin` 与 `index.json`（每文件夹一份索引）、进度与错误记录；
  - `search(folderIds, query, k)`：查询前缀嵌入 → 余弦点积排序 → `RagHit`（行号或页号、四舍五入 score）。
- 新增 `ragService.test.ts`（扫描过滤、建索引、检索 alpha 命中 a.md、重复添加报错、移除）。
- 验证：ragService 测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：RAG 路由 / API 与文档文件夹页面。

## 186. RAG 路由、API 与设置存储

- 新增 `main/utils/localLlm/ragSettingsStore.ts`：`normalizeRagSettings`（topK 1–30、budgetTokens 300–32000、gpuLayers 0–999）、`readRagSettings` / `writeRagSettings`（`<配置目录>/rag/rag.json`）。
- 新增 7 条路由：`/local-llm/rag/list|add|remove|reindex|search|settings-get|settings-save`；`LocalLlmApi` 新增对应方法。
- `handlers.ts`：延迟创建 `RagService`（dataDir `<配置目录>/rag`）与 `ServerEmbedder`（`resolveExe` 用 `resolveLlamaServer(getLlamaBuildDirectory())` 或环境变量；`model` 用 `getModelSourcePath(embeddingModelId)` 与 `gpuLayers`），`ragSearch` 用 `topK`，异常转成 `{ ok: false, error }`。
- 验证：contracts / handlers 共 112 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：RAG 页面 UI（文件夹列表 / 添加 / 重建 / 搜索测试 / 设置）。

## 187. 文档（RAG）页签

- 新增 `components/rag/RagWorkspace.tsx`：
  - 文件夹列表：名称、文件 / 块 / 跳过数量、状态（索引中 done/total、错误、模型与时间）、更新索引 / 完全重建 / 移除；
  - 添加文件夹：输入绝对路径 → `ragAdd`；
  - 设置：嵌入模型（模型列表）、GPU 层数、topK、上下文预算、allowCloud → 保存；
  - 搜索测试：输入问题 → `ragSearch` 显示命中（来源、页 / 行、分数、文本）；
  - 有文件夹在索引时每 2s 刷新。
- `LocalLlmContent` 模式页签新增“文档”，渲染 `RagWorkspace`；`LocalLlmContent.test.tsx` 增加断言与 mock。
- 验证：LocalLlmContent 测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：把 RAG 检索块注入写作 / Coding 等对话消息（消息前 `ragBlock`）。

## 188. Coding 对话接入文档检索（RAG 注入）

- `shared/localLlm/rag.ts` 新增 `RagChatSource`（folder / file / lines? / page? / score）。
- `codingChat` 路由：请求可带 `folderIds`；有值且存在用户消息时 `RagService.search` → `withinBudget` → `ragBlock` 前置到最后一条用户消息，返回 `{ text, sources }`；检索失败不阻断对话。
- `CodingWorkspace`：顶栏出现“引用文档”多选（仅当有文档文件夹时）；发送时带 `folderIds`；助手气泡下显示“参考：文件夹/文件 行号或页码”。
- `useLocalLlmController.test.ts` 的 codingChat mock 补 `sources: []`。
- 验证：全量 localLlm 回归 97 suites / 531 tests 通过；ESLint exit 0；typecheck 保持既有 40 个无关错误基线，本改动文件无新错。

下一步：Writing / Adventure / RE 的对话注入，或 pdf / phone / guided / re-clone。

## 189. PDF 抽取（pdf.js）与 read_pdf 入口

- 新增 `shared/localLlm/pdf.ts`：`MAX_PDF_ATTACH_BYTES`、`isPdfFile`、`PdfAttachmentResult`。
- 新增 `main/utils/localLlm/pdfText.ts`：`PdfProblem`、`parsePageRange`、`formatPageList`、`itemsToText`（基线 / 间隙拼行）、`matchesOnPage`、`renderPages`（预算截断 + 续读 offset/pages）、`renderSearch`、`attachmentText`（字符上限截断）。
- 新增 `main/utils/localLlm/pdfExtract.ts`：`loadPdfjs`（legacy 构建 + 假 worker + DOMMatrix/Path2D 空壳）、`hasPdfMagic`、`runPdfJob`（pages / search / document 三种任务，禁用字体 / XFA / 网络取回，页间 stop 检查；`pdfjsWorker.d.ts` 补类型）。
- 新增 `main/utils/localLlm/pdfService.ts`：`readPdfTool`（路径 / 大小 / 魔数校验、网络路径拒绝、query 或 pages+offset 用法、超时 60s）、`readPdfAttachment`、`readPdfPages`（RAG 索引用）；handlers 的 `getRag` 接入 `readPdf`。
- 新增路由 `/local-llm/pdf/read` 与 `LocalLlmApi.readPdf`。
- 新增 `pdfText.test.ts`（5 用例）与 `pdfService.test.ts`（2 用例，抽取层用桩：Jest CJS 无法直接加载 ESM）。
- 验证：全量 localLlm 回归 99 suites / 538 tests 通过；ESLint exit 0；typecheck 维持基线 40 个无关错误。

下一步：phone（手机访问）或 guided 增强 / re clone。

## 190. Python 沙箱工具（run_python）

- 新增 `shared/localLlm/python.ts`：`PythonToolSettings`、超时上下限、`DEFAULT_PYTHON_SETTINGS`、代码 / 输出上限。
- 新增 `resources/local-llm/python-sandbox/runner.cjs`：沙箱子进程脚本（Node 权限模型自检、Pyodide 加载、切断模块加载 / 进程绑定 / 网络 API、stdout 单行 JSON）。
- 新增 `main/utils/localLlm/pythonSandbox.ts`：`PYTHON_TOOL_DEF`、`resolvePythonSandboxPaths`（打包 / 开发态与 `LOCAL_LLM_PYODIDE_DIR`）、`runInSandbox`（干净环境、超时 SIGKILL、AbortSignal）、`formatRun`、`runPythonTool`。
- 新增 `main/utils/localLlm/pythonSettingsStore.ts`：`python.json` 读写与超时夹取（5–300）。
- 新增路由 `/local-llm/python/settings-get|settings-save|run` 与 API；RE 工具循环在启用时并入 `run_python`（`builtin-python`），`ReSettingsDialog` 新增开关与单次最长秒数。
- 新增 `pythonSandbox.test.ts`（路径解析、成功运行、关闭 / 空码 / 超长码、超时击杀）与 `pythonSettingsStore.test.ts`。
- 验证：全量 localLlm 回归 101 suites / 543 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：phone（手机访问）或 guided 增强 / re clone / VastPage。

## 191. guided 设定增强（长度 / 规模 / canon 规则 / 书元信息）

- `WritingGuidedSettings` 扩展可选字段：length / planning / chapters / scenesPerChapter / wordsPerScene / canonRules / skipQuestions / questionsPerRound / autoQuestions / draftMethod / bookAuthor / bookLanguage。
- `writingGuided.ts` 新增纯函数与常量：`GUIDED_CANON_LIMITS`（50 / 500 / 10000）、`canonRulesFromText` / `canonRulesText` / `canonRulesProblem` / `canonRulesOf`、`GUIDED_QUESTIONS_PER_ROUND`、`GUIDED_LENGTH_DEFAULTS`（short 3/2/1800、novella 8/3/2250、novel 20/2/3750）、`GUIDED_SIZE_LIMITS` 与 `guidedSizeProblem`、`guidedStorySize`、`guidedLength` / `guidedPlanning` / `guidedDraftMethod` / `guidedAutoQuestions` / `guidedSkipQuestions` / `guidedBookAuthor` / `guidedBookLanguage`、`normalizeGuidedSettings`。
- 规划提示词带上目标规模与 canon 规则块；`writingStore.readGuided` 改用 `normalizeGuidedSettings`（保留新字段，向后兼容旧 guided.json）。
- `WritingGuidedDialog` 设定步新增：长度 / 规划方式、三个规模数字（留空用长度默认）、canon 规则（每行一条）、作者 / 语言 / 每轮提问数、跳过提问开关。
- 验证：全量 localLlm 回归 101 suites / 546 tests 通过（含新 3 用例）；ESLint exit 0；typecheck 维持基线 40。

下一步：phone（手机访问）或 re clone / VastPage / server 其余端点。

## 193. 本地 API 服务器增加 Anthropic /v1/messages

- `LocalApiServer` 新增 `POST /v1/messages`（非流式与 SSE 流式）：system / 文本块转对话，未知模型解析与 chat 一致，finish_reason length → stop_reason max_tokens；流式按 message_start / content_block_* / message_delta / message_stop 事件输出。
- 新增 `POST /v1/messages/count_tokens`：system + 消息文本 + 工具定义按字符 / 4 估算。
- `resolveRequestedModel` 辅助方法统一模型解析与未加载时的加载；图片 / 工具块返回 400。
- `DeveloperWorkspace` 端点说明更新。
- `localApiServer.test.ts` 新增用例：非流式映射（含 usage）、流式事件、count_tokens、图片块 400。
- 验证：全量 localLlm 回归 101 suites / 548 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：phone（手机访问）或 re clone / VastPage。

## 194. 手机访问（phone）搬运

- 新增 `shared/localLlm/phone.ts`：协议常量（`PHONE_PATH='/local-llm'`、默认端口 7421、`PHONE_LINK_SCHEME`）、上下行消息类型、`PhoneClient` / `PhoneStatus` / `PhonePairing`、`PHONE_INVOKE_CHANNELS`（app:ping / models:list / writing:list / writing:state / adventure:list / prompts:list）、`pairingUrl`。
- 新增 `main/utils/localLlm/phoneServer.ts`：`PhoneServer`（ws WebSocketServer 挂载 HTTP upgrade、origin 白名单、pending 上限、错码 10 次锁定 10 分钟、hello 超时、同设备重连顶掉旧连接、心跳 ping、`newToken` / `tokenMatches` 定长比较）。
- 新增 `main/utils/localLlm/phoneSettingsStore.ts`：`phone.json`（enabled / port / token，首次读取生成配对码）。
- 新增 `main/utils/localLlm/phoneNetwork.ts`：Tailscale IPv4 判定与地址枚举、无 Tailscale 时退回局域网 IPv4、MagicDNS 名。
- handlers：`applyPhone` 按设置启停监听；host 通道按上表白名单应答（复用写作 / 冒险 / 提示词存储与模型快照）；新增 5 条路由 `phoneStatus|set-enabled|pairing|new-token|disconnect` 与 `LocalLlmApi` 方法。
- `DeveloperWorkspace` 新增“手机访问”卡片：开关、状态 / 端口 / 地址、配对链接、换新配对码、客户端列表与断开。
- 新增 `phone.test.ts` / `phoneServer.test.ts`（真实 ws 客户端：错码 denied、welcome→invoke→result、未知通道报错）与 `phoneSettingsStore.test.ts`。
- 验证：全量 localLlm 回归 104 suites / 551 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：re clone / VastPage / cloud 流式 / settings 其余项。

## 195. RE 克隆会话（clone）

- `shared/localLlm/re.ts` 新增 `ReClone`（scope / details / language / outputDir）、`CLONE_PIECES`（6 个常见起点）、`CLONE_LANGUAGES`、`clonePrompt`（输出目录 / write_file / NOTES.md / README 约定）、`cloneFirstMessage`；`ReSession.clone?`。
- `ReSettings` 新增可选 `cloneMaxToolRounds`（缺省 400，1–2000）；`reSettings.ts` 读写规范化。
- 新增 `main/utils/localLlm/reCloneTools.ts`：`cloneToolDefs()`（`builtin-clone` 的 write_file / read_file）与 `runCloneTool`（写只限输出目录、append、2MB 上限；读允许输出目录与目标所在目录，offset/limit 行分页，越界拒绝）。
- handlers：`reSessionCreate` 接受 `clone`（带 outputDir 才生效）；`reTurn` 对克隆会话并入文件工具、追加克隆提示段、使用 `cloneMaxToolRounds`；`reSessionStore.create(title, modelId, clone)`。
- `ReWorkspace` 新建窗口加“克隆会话”：目标、范围（指定部分 / 整个程序）、输出目录、语言（可自动）、常见起点选择 + 说明；创建后把 `cloneFirstMessage` 填入输入框并写回 target。
- 新增 `reCloneTools.test.ts`（定义、写读 / 追加 / 越界 / 目标读取）与 `reClone.test.ts`（提示与首条消息）。
- 验证：全量 localLlm 回归 106 suites / 555 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：VastPage / cloud 流式 / settings 其余项 / novel records。

## 196. vast.ai 面板（VastPage）

- `shared/localLlm/remote.ts` 新增 `VastStatus`。
- 新增 `main/utils/localLlm/vastService.ts`（`VastService`）：密钥（`SecretStore` 加密 / 环境 / CLI 回退）与余额、`searchOffers`、`instances`、`instanceAction(start|stop|destroy)`、`machines` / `markMachine` / `unmarkMachine`（`vastMachines` 共享文件）。
- 新增 8 条路由 `/local-llm/vast/*` 与 `LocalLlmApi` 方法。
- 新增 `components/vast/VastWorkspace.tsx`：密钥保存与来源 / 余额、实例列表（状态 / $/h、启动 / 停止 / 销毁）、优惠搜索（显存、$/h、型号、排序 + 结果收藏 / 忽略）、忽略 / 收藏列表管理。
- `LocalLlmContent` 新增“GPU 租用”页签；测试补 mock 与断言。
- 新增 `vastService.test.ts`（假 fetch + 假 safeStorage：保存密钥 → 余额 8.5 → 实例 → 停止 → 搜索收藏取消）。
- 验证：全量 localLlm 回归 107 suites / 556 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：cloud 流式 / settings 其余项 / novel records / 完成度审查。

## 197. 写作训练记录与 API 服务器自动启动

- `WritingRuns` 依赖新增 `onFinished(job, { system, user, modelId })`，成功写作任务结束时回调。
- 新增 `main/utils/localLlm/writingRecords.ts`（`WritingRecords`）：JSON 行存储（条数上限 2000、单条文本截断 200k）、`append` / `info` / `all` / `clear` / `exportTo`（写 JSONL 并返回路径）。
- handlers：`getWriting` 创建记录存储并把成功请求落盘；新增 3 条路由 `/local-llm/writing/records-info|records-export|records-clear` 与 API 方法。
- API 服务器 `autoStart`：打开管理页首次读取状态 / 日志时按设置自动启动一次；保存 autoStart=true 后允许再次触发；`DeveloperWorkspace` 新增开关。
- `DeveloperWorkspace` 新增“写作训练记录”卡片：条数 / 体积 / 最近时间、导出 JSONL（显示路径）、清空。
- 新增 `writingRecords.test.ts`（追加 / 截断 / 概况 / 导出 / 清空）。
- 验证：全量 localLlm 回归 108 suites / 557 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：phone 事件通道 / cloud 流式 / settings 其余项，然后完成度审查。

## 198. 手机事件推送通道

- `shared/localLlm/phone.ts`：`PHONE_EVENTS` 定为 `writing:job` / `adventure:job` / `dataset:item`（`PhoneServer.send` 按此白名单过滤）。
- `DatasetService` 依赖新增 `emit`：条目结束（done / error / stopped）推 `item` 事件，循环收尾推 `run` 事件。
- handlers：新增 `phoneEmit`；`WritingRuns.emit` → `writing:job`、`AdventureRuns.emit` → `adventure:job`、`DatasetService.emit` → `dataset:item`，手机在监听时收到 JSON `{t:'event', channel, payload}`。
- `phone.test.ts` 断言事件集合。
- 验证：全量 localLlm 回归 108 suites / 557 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：cloud 流式 / settings 其余项，然后完成度审查。

## 203. OpenRouter 流式对话与 API 服务器云模型直通

- `OpenRouterService.chatStream(body, onChunk, signal?)`：带 `stream: true` 请求，原始 SSE 字节转发；从 `data:` 行解析 usage（prompt / completion tokens），结束后按价格记花费并持久化；限额 / 密钥校验与非流一致。
- `LocalApiServer`：新增 `LocalApiCloudAdapter` 依赖（`listModels` / `chat` / `chatStream`）；`/v1/models` 列表并入 `allowApps` 的 OpenRouter 模型；`/v1/chat/completions` 对 `openrouter/` 前缀模型直通云端（非流 JSON 透传、流式 SSE 透传），不触碰本地实例。
- handlers：`getApiServer` 注入云适配（`getOpenRouter`）。
- 测试：`openRouterService.test.ts` 流式用例（假 SSE 流：转发块数与花费 2000）；`localApiServer.test.ts` 云用例（列表含 openrouter id、非流映射去掉前缀、流式原样返回）。
- 验证：全量 localLlm 回归 110 suites / 563 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：settings 其余项 / guided 深度，然后完成度审查。

## 204. RE 总览（overview）

- `shared/localLlm/re.ts` 新增 `ReKind` / `ReOverviewSession` / `ReOverview`。
- 新增 `main/utils/localLlm/reOverview.ts`：`kindOf`（analyse / clone-pieces / clone-full）、`reSessionTrace`（回复数 / 工具轮 / 模型 / 字节）、`buildReOverview`（按更新时间排序、上限 300、计数、Top10 模型、录制标志）；`reTraces` 路由改用 `reSessionTrace`。
- 新增路由 `/local-llm/re/overview` 与 `LocalLlmApi.reOverview`；`ReWorkspace` 列表页头部显示总览统计行。
- 新增 `reOverview.test.ts`（种类判定、轨迹、计数与模型汇总）。
- 验证：全量 localLlm 回归 111 suites / 564 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：settings 其余项 / guided 深度 / remote 深水区，然后完成度审查。

## 206. 设定条目辅助（描述备选 / 建议条目）

- 新增 `shared/localLlm/writingAssist.ts`：`ASSIST_SYSTEM`、`BIBLE_KIND_LABELS`、`assistOptionsPrompt` / `assistSuggestPrompt`、`parseAssistOptions`（≤3）/ `parseAssistSuggest`（≤6 卡片）；`writingGuided.ts` 导出 `findJson` 复用 JSON 提取。
- 新增路由 `/local-llm/writing/assist`：options 取条目 + 故事背景经 `runModeChat('writing')` 返回三种描述；suggest 按条目类型与已有名字返回建议卡片；`LocalLlmApi.writingAssist`。
- `WritingBibleDialog`：“按故事建议条目”（卡片可一键加入并带上说明）与“三种描述备选”（可逐条采用到正文）。
- 新增 `writingAssist.test.ts`（提示词内容与解析截断）。
- 验证：全量 localLlm 回归 113 suites / 568 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：settings 其余项 / remote 深水区，然后完成度审查。

## 208. vast.ai 租用与附着流程

- `VastService` 新增 `rent(offerId, {diskGb,label})`（PUT /asks，成功后记入 `rentals.json` 的 app 列表）、`attach` / `detach` / `rentals()`。
- 新增 4 条路由 `/local-llm/vast/rent|rentals|attach|detach` 与 `LocalLlmApi` 方法。
- `VastWorkspace`：优惠行“租用”按钮（用当前筛选的磁盘大小与自动标签，loading 防重）；实例行显示“本应用租的 / 已附着”标记与“附着使用 / 停止使用”；刷新时并读租用名单。
- `vastService.test.ts` 扩展：PUT /asks 返回 new_contract → 名单记录 → attach / detach 往返。
- 验证：全量 localLlm 回归 113 suites / 568 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：settings 其余项 / remote SSH 引擎流程，然后完成度审查。

## 210. 租用实例 ssh 通道与探测

- 新增 `shared/localLlm/remoteSshTypes.ts`：SshRoute / RentalInfo / RentalDirectory / RunOptions / RunResult / TunnelProc。
- 新增 `main/utils/localLlm/remoteSsh.ts`：`shq` 单引号包裹、`findSsh`（PATH / Windows OpenSSH）、`buildSshArgs`（主机 / 端口校验、accept-new、BatchMode、每实例 known_hosts、隧道 -L）、`frameScript`（bash 按行读管道脚本）、`describeSshFailure`（hostkey / auth / unreachable / transport / timeout / aborted 分类）、`SshRunner`（路线按上次成功优先、两次全量重试、失败记 note、tunnel()）。
- 新增 `remoteProbe.ts`：PROBE_SCRIPT（nvidia-smi CSV / df / uname / llama.cpp 目录）与 parseProbe；`shared/localLlm/remote.ts` 增 RemoteProbe。
- `VastService`：`refreshRental`（showInstance → 缓存 routes）、`rentalDirectory` / `rentalNote`。
- 新增路由 `/local-llm/remote/probe` 与 `/local-llm/remote/forget-hostkey` + `LocalLlmApi.remoteProbe / remoteForgetHostkey`。
- `VastWorkspace`：实例行“探测”按钮（probing 防重、结果行、hostkey 错误可“遗忘主机密钥”）。
- 新增 `remoteSsh.test.ts`（引号 / 参数校验 / 错误分类 / 路线重试 / not-running）与 `remoteProbe.test.ts`（段解析 / 无 GPU）。
- 验证：全量 localLlm 回归 115 suites / 576 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：remote 引擎安装脚本，settings 其余项，然后完成度审查。

## 212. ssh 隧道与 API 服务器租用模型直通

- 新增 `shared/localLlm/remoteTunnels.ts`（RemoteTunnelInfo）与 `main/utils/localLlm/remoteTunnels.ts`：`RemoteTunnelRegistry`（freePort 取本地端口、runner.tunnel 开隧道、/health 探活循环、进程退出标 down、按实例:端口去重、close 移除、find(name)）。
- `LocalApiServer` 新增 `LocalApiRemoteAdapter` 依赖：`/v1/models` 并入就绪隧道（owned_by=rental）；`/v1/chat/completions` 对 `vast/` 前缀直通隧道（非流 / SSE 流式），未配置适配返回 404。
- handlers：`getRemoteTunnels` 单例；`getApiServer` 注入 remote 适配（fetch `http://127.0.0.1:<localPort>/v1/chat/completions`）；新增路由 `/local-llm/remote/tunnel-open|close|list`。
- `VastWorkspace`：“暴露到本地”按钮（tunnelBusy 防重）、隧道列表行（就绪 / 连接中 / 已断开 + 关闭）、打开时读取隧道。
- 测试：`remoteTunnels.test.ts`（探活 ready / 退出 down / 去重 / close / 非法名）；`localApiServer.test.ts` vast 用例。
- 验证：全量 localLlm 回归 117 suites / 583 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：settings 其余项 / 审查收尾，然后完成度审查。

## 213. 租用实例模型下载与文件列表

- `remoteScripts.ts` 新增 `downloadScript(repo, folder, fileName?)`（hf CLI 断点续传，仓库 id / 目录名 / 文件名全部走校验与 `shq`；缺省 `--include '*.gguf'`）、`listModelsScript` + `parseModelFiles`（find 制表符输出）。
- `RemoteOpKind` 增 `download`；`remoteOpsStart` 支持 repo / folder（下载超时 1h）。
- 新增路由 `/local-llm/remote/model-files` 与 `LocalLlmApi.remoteModelFiles`。
- `VastWorkspace`：仓库 id 输入 + “下载模型”（走 RemoteOps 输出区跟踪进度）、“列出模型文件”与逐行“用作启动路径”回填。
- 测试：downloadScript 内容与非法仓库名、listModelsScript / parseModelFiles 解析。
- 验证：全量 localLlm 回归 117 suites / 583 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：完成度审查。

## 214. 完成度审查 v1 + 快补四项

- 新增 `docs/local-llm/completeness-audit.md`：按能力点口径（Chat / compare / MCP / 应用外壳除外）评分，v1 91.1% → 快补后 v2 全口径 94.3%（排除 3 项不适用后 96.7%），列出剩余 7 项与收敛计划。
- `LocalApiServer`：`POST /v1/tokenize`（prompt/input 文本透传就绪实例 /tokenize，返回 tokens/token_count；无实例 409、缺参 400）与 `GET /health|/v1/health`。
- `WritingRecords.appendJournal / journalInfo`：请求级流水 JSONL（tab 分隔，成败均记，超限截半）；`writingRuns.onFinished` 接线；开发页显示“流水 N 行”；`writingRecordsInfo` 带 journal；novel 行转 ✅。
- OpenRouter：`CloudModelInfo.supportedParameters?` 解析透传，页签“支持：…”行。
- 测试：tokenize/health 用例（假上游 fetch）+ journal 用例。
- 验证：全量 localLlm 回归 117 suites / 585 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：re 上传 / guided 场景循环 / act 规划 / re 池 / 远端入池，然后复评。

## 215. 本地模型文件上传到租用实例

- `RunOptions.stdin` 升级为 `StdinSource`（字符串或结构化可读流），`SshRunner.runOn` 支持“脚本先行、数据管道随后”。
- 新增 `remoteUpload.ts`：`uploadReceiveScript`（mkdir + cat 到 .part + 非空校验 + 原子改名 + 回字节数；目录/文件名校验）、`uploadInputs`（≤32GB，返回脚本+流+大小）、`uploadFile`（直接运行并解析 UPLOADED）。
- `RemoteOpKind` 增 `upload`，`RemoteOps.start` 支持 stdin；remoteOpsStart 接 uploadInputs。
- `VastWorkspace`：本机文件路径输入 + “上传到实例”（运行中禁用，走 RemoteOps 输出区跟进度）。
- 测试：`remoteUpload.test.ts`（脚本 / 校验 / 流读取 / uploadFile 解析）+ `remoteSsh.test.ts` 流式 stdin 用例。
- 审查文档更新 v3：95.1%（全口径）/ 97.5%（排除不适用）。
- 验证：全量 localLlm 回归 118 suites / 589 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：re 实例池 / guided 场景循环与 act 规划 / 连续性回写 / 远端入池，然后复评。

## 217. guided 场景循环（先计划后成稿）

- `WritingJobKind` 增 `scene`；`writingUserMessage` 增 scene 计划指令（先给不超过 5 条计划，不写正文）。
- `WritingRuns.run` 抽出 `chatOnce`（本地 / 云统一单次调用，共享中止信号与采样）：`scene` 任务两次调用——计划 → “按以下计划写成正文”草稿；两步之间可中止；warnings 记录“已生成场景计划（N 行）”；训练记录取最终成稿请求。
- `WritingEditor` 工具条新增“一键成稿”（ThunderboltOutlined，loading/disabled 防重）。
- 测试：`writingRuns.test.ts` scene 用例（两次调用、第二次请求含计划上下文、结果文本与警告断言）。
- 审查 v5：全口径 96.7%，功能口径 99.2%（越过 98% 线，剩余 4 项继续收敛）。
- 验证：全量 localLlm 回归 118 suites / 591 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：act 规划 / 连续性回写 / 远端入池，然后终评。

## 218. 连续性台账一键回写 + 重复实现回退

- 复核发现台账“从本场景提取状态变化建议 + 逐条应用”早前已搬（`writingStateUpdate` + `WritingStateDialog` 提案区）；本轮回退与之重复的 `writingStateSync` 路线与共享模块，避免孤儿/重复功能。
- `WritingStateDialog` 新增“全部应用（N）”：顺序把全部建议回写台账（add → writingStateAdd，end → writingStateEnd），busy 防重，逐条从提案列表移除。
- 审查 v6：修正逐项合计——范围 120 项，已搬 118，未搬 2（① act 规划、⑧ 远端入池）；**功能口径 98.3% ≥ 98%**；settings ⑪ 判定不适用写明理由。
- 验证：全量 localLlm 回归 118 suites / 591 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：act 规划 / 远端入池，然后终评。

## 219. 租用实例并入模型池（remoteRuntime）

- 新增 `main/utils/localLlm/remoteRuntime.ts`：`bindRemoteRuntime`（工厂绑定，处理器把自身 vast/ssh/tunnels 单例暴露为全局运行时，避免双实例）+ `getRemoteRuntime`（默认按配置目录懒建）+ `remoteModelIds`；`chat/chatStream` 按隧道名访问 `http://127.0.0.1:<localPort>/v1/chat/completions`。
- handlers：定义 `remoteChat / remoteChatStream` 并绑定运行时；`getApiServer` 的 remote 适配改为复用同一对函数（去重）。
- 四模式接入：`codingChat.runModeChat`、`writingRuns`（chatOnce）、`adventureRuns`（resolveModel + chat）、`reToolChat`（resolveModel 跳过 + 回合调用）新增 `vast/` 前缀分支，隧道未就绪时报明确错误。
- 选择器：Coding / Writing 编辑器 / Guided 规划模型 / RE 池模型四处下拉并入就绪隧道（`vast/<name>`（租用实例））。
- 测试：`remoteRuntime.test.ts`（绑定后 runModeChat 走隧道、假服务 null、remoteModelIds）；`WritingEditor.test.tsx` 补 remoteTunnelList 替身。
- 审查 v7：功能口径 **99.2%**，全口径 96.7%；仅剩 ① act 两阶段规划。
- 验证：全量 localLlm 回归 119 suites / 593 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：act 级两阶段规划，然后终评。

## 220. act 级两阶段规划 + 终评

- `WritingGuidedState.acts?`（≤6 幕，`normalizeGuidedActs` 在读取 guided.json 时规范化，旧数据兼容）。
- `guidedActsPrompt`（按故事规模推 2–5 幕）与 `parseActProposals`；`guidedChaptersPrompt` 在已有幕时把“幕 → 意图”清单并入章节规划上下文（两阶段：先分幕再分章）。
- 新增路由 `/local-llm/writing/guided-plan-acts`（规划模型优先）与 `LocalLlmApi.writingGuidedPlanActs`。
- `WritingGuidedDialog` 章节步新增“先分幕（两阶段规划）/ 清除幕”按钮与幕列表展示，采用即随 guided 状态持久化；重新分幕会清空旧章节提案。
- 测试：幕提示包含 acts、章节提示并入幕、解析截断空标题、规范化裁剪。
- 审查 v8 终评：**功能口径 120/120 = 100%，全口径 97.6%，判定通过**；guided 行转 ✅。
- 验证：全量 localLlm 回归 119 suites / 594 tests 通过；ESLint exit 0；typecheck 维持基线 40。

搬运与审查完成，进入结项。

## 222. 组件拆分第一批（26 个超限文件收敛）

- 统一迁移 26 个组件的 styled 定义到同目录 `<组件>Styled.ts`（脚本迁移 + 逐文件校验，未使用的样式直接丢弃；含外部依赖的 `styled(Chip/Tag/Input)` 三个文件手工补 import）。
- WritingEditor（1247 → 242 行）：抽出 `useWritingEditor` / `useWritingOutlineActions` / `useModelOptions` 三个 hook 与 `WritingOutlinePanel / WritingResultPanel / WritingToolbar / WritingHeader / WritingSceneBar / WritingProseArea` 六个子组件，弹窗保持七个独立开关的原有语义。
- ReWorkspace（543 → 481 行）：新建会话克隆表单抽成 `ReCreateDialog`，草稿字段合并为一个 `ReCreateDraft`，补创建进行中 `submitting` 防重。
- 验证：全量 localLlm 回归 119 suites / 594 tests 通过；ESLint exit 0；typecheck 维持基线 40；提交 `5c9658860`。
- 剩余观察：部分组件仍略超 250 行（最大 VastWorkspace 668 / DiscoverDialog 480），下一批继续按同一模式收敛。

下一步：继续拆分剩余超限组件。

## 223. 组件拆分第二批（大页面按区块再拆）

- VastWorkspace（690 → 447）：实例操作区抽 `VastInstancesCard`（含探测 / 附着 / 隧道 / 模型文件 / 下载 / 上传），优惠搜索与忽略 / 收藏抽 `VastOffersCard`（`SORT_LABELS` 随迁），上传逻辑从内联 async 收编为 `uploadLocal` 回调。
- WritingGuidedDialog（566 → 415）：第一步设定表单整体抽 `GuidedSettingsStep`（题材 / 前提 / 基调 / 视角 / 风格 / 长度 / 规划方式 / 规划模型 / 规模 / canon / 书元信息 / 提问数 / 跳过开关）。
- DeveloperWorkspace（352 → 300 前已 258）：设置参数卡抽 `DeveloperSettingsCard`，请求日志抽 `DeveloperLogCard`，手机访问抽 `DeveloperPhoneCard`。
- ReWorkspace（543 → 481）：新建会话克隆表单抽 `ReCreateDialog`（草稿对象 + patchCreate），补 `submitting` 防重复创建。
- DiscoverDialog（494 → 404）：更新检查区抽 `DiscoverUpdates`（补齐下载中 loading / disabled 语义），文案函数迁 `discoverHelpers.ts`。
- ModelLibrary（358 → 295）：十一个工具窗口抽 `ModelToolDialogs`（onClose 判别联合），删除已无用的 close 回调与对话框导入。
- GpuSweep / SummaryBar 纯函数外迁：`utils/gpuSweepParse.ts`（4 个候选解析）与 `utils/summaryHelpers.ts`（硬件摘要 / 活动目标名），原文件对应内联实现删除。
- 验证：全量 localLlm 回归 119 suites / 594 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：继续拆分 WritingSidePanel / WritingBible / State / ModeDefaults / Voice / Wbench 等余量文件。

## 221. 前端 UI 审查与防重复修复

- 机械化检查全部通过：无内联样式 / 无硬编码色值（含 rgba）/ Modal 均带 getYunaRootPopupContainer / 无 any / 渲染层无 SSE·WebSocket·EventSource 常驻连接 / check-localhost-banned、check-comment-sanitize、check-renderer-sse-banned 三脚本 PASS。
- 交互审查发现 33 处异步按钮缺少 loading/disabled 反馈，违反“Loading 强制规则”，已按既有模式修复（复用或新增局部 busy 状态，点击即禁用并给出 loading，回调加进行中早退保护）：AdventurePlayView 复制导出；OpenRouter 重新检查 / 移除模型；Developer 刷新 / 导出 / 清空 / 断开客户端；Rag 更新索引 / 完全重建 / 移除；RePractice 停止批量；ReWorkspace 打开会话 / 导出轨迹；Vast 刷新 / 关闭隧道 / 附着 / 收藏 / 忽略×4；Voice 开始录音 / 停止朗读 / 停止并识别（另补识别中禁用）；WritingEditor 写入概要 / 追加 / 替换 / 停止生成（新增 applyResult / abortJob 包装）；WritingGuidedDialog 完成向导 / 回步骤（saveGuided 加 busy 保护）；LlamaBuildUpdateSection 取消更新 / 查看旧构建。
- 复扫不合规按钮 = 0；ESLint exit 0；渲染层 12 suites / 54 tests 全过；typecheck 维持基线 40。
- 遗留观察项（未改动，建议后续单独处理）：`features/localLlm/components` 下 28 个文件超过 250 行上限（最大 WritingEditor 1264 行），建议按组件 / hooks / styled 拆分。

## 216. RE 批量池模型轮换

- `ReSettings.poolModelIds?`（≤8，read/write 规范化）；`ReBatchResult.modelId?`。
- `ReBatchDeps`：`runTask(task, kitDir, modelId)` 与 `getModels()`；每车道绑定 `models[lane % n]`，结果写 modelId；空池 = 单模型默认行为不变。
- handlers：`getModels` 读设置；`runTask` 把 modelId 写进批量会话。
- `RePracticeDialog`：池模型多选（本地 + OpenRouter，保存随 reSettingsSave），结果行标注模型。
- 测试：reBatch 池轮换用例 + reSettings poolModelIds 规范化。
- 审查 v4：全口径 95.9%；排除 3 项不适用后 98.3%（⑬ 快恢复拟判不适用，re 行转 ✅）。
- 验证：全量 localLlm 回归 118 suites / 590 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：guided 场景循环 / act 规划 / 连续性回写 / 远端入池。

## 211. 租用实例远程操作（安装 / 启动 / 状态 / 停止）

- 新增 `shared/localLlm/remoteOps.ts`：RemoteOpKind / RemoteOpState。
- 新增 `main/utils/localLlm/remoteScripts.ts`：`installScript`（依赖 + git clone + cmake CUDA 构建）、`serverStartScript`（nohup llama-server、pid / 日志落 `~/.llmsrv`，模型路径 / 服务名 / 端口严格校验，shq 包裹）、`serverStatusScript` + `parseServerStatus`（进程 / 健康 / 日志尾）、`serverStopScript`、`RemoteOps`（同刻单操作、onLine 收集 ≤200 行、退出码记录）。
- 新增路由 `/local-llm/remote/ops-start`、`/local-llm/remote/ops-status` 与 API 方法。
- `VastWorkspace`：操作条（实例选择 / 模型路径 / 端口 / 安装 / 启动 / 查询 / 停止，运行中禁用）+ 输出块 + 2 秒轮询。
- 新增 `remoteScripts.test.ts`（脚本内容 / 校验异常 / 状态解析 / RemoteOps 串行与收集）。
- 验证：全量 localLlm 回归 116 suites / 579 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：remote 隧道接入实例列表 / settings 其余项，然后完成度审查。

## 209. RE 批量多车道并行

- `ReBatchStatus`：`currentTaskId` 改为 `currentTaskIds: string[]`，新增 `lanes`（1–8）与 `stopping`。
- `ReBatchManager.start(taskIds?, lanes?)`：N 条车道共享游标领取任务；`stop()` 置 stopping，跑完在途任务后不再领取。
- 新增路由 `/local-llm/re/batch-stop`；`reBatchStart` 透传 lanes；`LocalLlmApi.reBatchStop`。
- `RePracticeDialog`：车道数 InputNumber（运行时隐藏）、“停止批量”按钮、进度显示在跑任务与“停止中”。
- `reBatch.test.ts` 新用例：并发不超车道数、stop 后完成数在 [2,5] 内。
- 验证：全量 localLlm 回归 113 suites / 569 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：settings 其余项 / remote SSH 引擎流程，然后完成度审查。

## 207. guided 规划模型（planModelId）

- `WritingGuidedSettings.planModelId?`：章节 / 场景规划与设定辅助使用的模型；留空 = 项目写作模型。
- `normalizeGuidedSettings` 保留该字段；`writingGuidedPlanChapters` / `writingGuidedPlanScenes` / `writingAssist`（options 与 suggest）改用 `planModelId ?? project.modelId`。
- `WritingGuidedDialog` 设定步新增“规划模型”选择（本地 + OpenRouter 模型列表，可清除）。
- `writingGuided.test.ts` 断言规范化保留 planModelId。
- 验证：全量 localLlm 回归 113 suites / 568 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：settings 其余项 / remote 深水区，然后完成度审查。

## 205. 写作外部改动检测（替代目录监听推送）

- `WritingChange` 类型；`WritingProjectState.changed?` 表示自上次读取以来的外部改动（project / outline / 场景 id 列表）。
- `WritingStore`：按项目维护 project.json / outline.json / manuscript/*.md 的 mtime 基线；`get()` 对比并更新基线，返回 changed；自身写入（保存场景 / 大纲 / 更新项目 / 删除）后重置基线避免误报。
- `WritingEditor`：在重载提示条下方新增“检测到外部改动……”提示行。
- 新增 `writingStoreChange.test.ts`（首读无标记 → 外部直写标记 → 自身保存清除）。
- 验证：全量 localLlm 回归 112 suites / 565 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：settings 其余项 / guided 深度 / remote 深水区，然后完成度审查。

## 202. API 服务器：/v1/completions 与模型别名

- `LocalApiServer.handle`：路由去掉尾部斜杠；`GET /v1/models` 同时接受 `/models` 与 `/api/v0/models`；新增 `GET /v1/models/<id>` 单查。
- 新增 `POST /v1/completions`（及 `/completions` 别名）：prompt（字符串或数组拼接）映射为单条用户消息，复用模型解析 / 加载；非流返回 `text_completion` 对象（text + finish_reason + usage），流式把 OpenAI 对话 SSE 改写为传统 chunk 并以 `[DONE]` 收尾；空 prompt 返回 400。
- `DeveloperWorkspace` 端点说明更新。
- 验证：全量 localLlm 回归 110 suites / 561 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：cloud 流式 / settings 其余项，然后完成度审查。

## 201. 场景保存冲突检测（baseHash）

- `WritingStore.saveSceneTextChecked(id, sceneId, text, baseHash?)`：给定 baseHash 时先对比磁盘文本哈希，不一致返回 conflict 且不写；无 baseHash 保持原行为；`saveSceneText` 转调无校验版本。
- `writingSaveScene` 路由：接受可选 `baseHash`，返回 `{ ok, saved }`；冲突时 saved=false 且不改磁盘。
- `useWritingWorkspace.saveScene`：以当前已加载文本的 `checkTextHash` 作为 baseHash 发送；冲突提示“场景正文在别处被改动，本次保存已跳过”。
- 新增 `writingStoreConflict.test.ts`（首存 saved → 外部改动 → 旧哈希 conflict → 无哈希强制保存）。
- 验证：全量 localLlm 回归 110 suites / 561 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：cloud 流式 / settings 其余项，然后完成度审查。

## 200. 手机写通道

- `PHONE_INVOKE_CHANNELS` 新增 `writing:save-scene`、`prompts:save`、`prompts:delete`。
- `invokePhone`：save-scene 走 `WritingStore.saveSceneText`；prompts:save / delete 走 `PromptStore.save / remove`；缺参抛错由服务器回 `result ok:false`。
- `phone.test.ts` 断言新通道。
- 验证：全量 localLlm 回归 109 suites / 560 tests 通过；ESLint exit 0；typecheck 维持基线 40；phone 行转 ✅。

下一步：cloud 流式 / settings 其余项，然后完成度审查。

## 199. Office 文本抽取（docx / pptx / xlsx）

- 新增 `main/utils/localLlm/zipLite.ts`：只读 zip 解析（EOCD → 中央目录 → 局部头），支持 stored / deflate（node:zlib inflateRaw），不依赖新包；`hasZipMagic` / `listZipEntries` / `readZipEntry`。
- 新增 `main/utils/localLlm/officeText.ts`：`decodeEntities` / `scanXml`（注释 / PI / DOCTYPE / CDATA / 引号内 >）与 `readOffice`：docx（段落 + 表格行）、pptx（按关系顺序逐页）、xlsx（共享字符串 + 列对齐 + 布尔），带部分 / 总量与页数上限，超限截断标记 `cut`。
- 新增路由 `/local-llm/office/read`（100MB 上限）与 `LocalLlmApi.officeRead`。
- 新增 `officeText.test.ts`（stored zip 构造：zip 往返、docx 段落、xlsx 共享字符串与列、非 Office / 损坏报错）。
- 验证：全量 localLlm 回归 109 suites / 560 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：cloud 流式 / settings 其余项，然后完成度审查。

## 192. OpenRouter 重试与语音自动朗读接入

- `OpenRouterService.chat`：网络错误 / HTTP 429（读 `Retry-After`，上限 30s）/ 5xx 按 [1s, 4s] 退避重试（最多 3 次尝试）；`deps.sleep` 可注入；成功路径与花费累计不变。
- 新增 `hooks/useVoiceAutoRead.ts`：读取语音设置，`autoRead` 开启时把回复经 `voiceSpeak` 分段并顺序播放；组件卸载即停。
- `CodingWorkspace` 发送成功与 `ReWorkspace` reTurn 成功后触发自动朗读。
- `openRouterService.test.ts` 新增用例：网络错 → 503 → 成功，共 3 次请求与 [1000, 4000] 退避。
- 验证：全量 localLlm 回归 101 suites / 547 tests 通过；ESLint exit 0；typecheck 维持基线 40。

下一步：phone（手机访问）或 re clone / VastPage / server 其余端点。

## 151. 阶段总结：对比参考项目的 UI 风格与功能补齐

本轮目标（继续对比参考项目补齐功能，特别是 UI 整体风格）的提交（由旧到新）：

- `1c74c1b7e` Writing 编辑器三栏写作台布局（顶栏图标按钮、场景标题栏、分组工具栏、写作侧栏）。
- `fea13fc9f` RE 会话列表页对齐写作台风格（居中列、工具状态行、会话卡片）。
- `1272f2bad` Writing 欢迎页对齐参考版式（居中列、可点击项目卡片、计数与日期）。
- `c6895595f` Coding 与 RE 对话页居中列布局（768 / 820px）。
- `6780c02cf` Adventure 列表页对齐 Welcome 版式。
- `a7b4b5212` Writing 底部状态栏（本场景 / 本章 / 全书字数与保存状态）。
- `44ad89437` 场景面板补齐视角人物 / 在场人物 / 固定带入设定。
- `9430b6786` 侧栏“上下文”分页：提示词预览；`4890bba06` 显示命中设定条目与原因。
- `083ea8f46` 侧栏删除章节 / 场景；`be251a783` 章节 / 场景上下移动（含跨章节）。
- `54f1b78af` RE 练习支持 sets 多任务集。
- `34a68510f` 全书导出（Markdown / 纯文本）；`4d1ccd297` 章节分组与章节摘要编辑。
- `e78138eec` 检查面板忽略单条发现；`349a8a5af` 检查结果过期提示；`4d1070588` 历史版本可读时间。

验证：全量 localLlm 回归 `70 suites / 467 tests` 全部通过；各提交改动文件 ESLint exit 0；typecheck 仅剩 40 个与本任务无关的既有 clipboard / Electron 错误，localLlm 相关文件无 TS 错误；非本任务的 `resources/browser-relay/extension/offscreen.js` 修改未提交。

## 150. Writing 历史版本窗口与检查过期提示的小修

- `WritingHistoryDialog`：时间戳显示为可读的本地时间（`2026-11-22 18:15:00`，悬停显示原始紧凑时间戳）；窗口顶部增加说明“恢复旧版本时，当前正文会先保存为新的历史快照，不会丢失”。
- `WritingSidePanel` 检查分页：过期提示移到分支顶部，即使没有未忽略的发现也会显示（此前只在有发现时显示）。
- 验证：WritingEditor 测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：其余面板 / 窗口风格统一。

## 149. Writing 检查结果：正文修改后的过期提示

- `writingChecks.ts` 新增 `checkTextHash(text)`（确定性 32 位文本指纹）。
- `WritingCheckResult` 新增可选 `textHash`；`writingCheck` 路由保存检查时的正文指纹，`readChecks` 保留它。
- `WritingEditor` 计算当前正文指纹并传入侧栏；`WritingSidePanel` 检查分页在指纹不一致时提示“正文在检查后有修改，以下结果可能已过期，可重新检查。”
- 新增 `writingChecks.test.ts` 指纹用例。
- 验证：checks / store / contracts / handlers / WritingEditor 共 125 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：其余面板 / 窗口风格统一。

## 148. Writing 检查面板补齐：忽略单条发现

- `WritingCheckFinding` 新增可选 `dismissed`。
- `WritingStore`：`readChecks` 保留 `dismissed`；新增 `dismissCheckFinding(id, sceneId, index)`（按原始索引标记并保存，索引越界返回 null）。
- 新增路由 `/local-llm/writing/check-dismiss` 与 `LocalLlmApi.writingCheckDismiss`。
- `WritingSidePanel` 检查分页：只显示未忽略的发现，每条带“忽略”按钮（传入原始索引）；`WritingEditor` 调接口后更新 checks。
- 验证：`writingStore.test.ts` 新增忽略用例；store / contracts / handlers / WritingEditor 共 122 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：其余面板 / 窗口风格统一。

## 147. Writing 场景面板补齐：章节分组与章节摘要编辑

- `WritingChapter` 已有 `act` 与 `summary` 字段，但 UI 只读；本轮在 `WritingSidePanel` 的“场景”分页增加：
  - 章节分组输入（如「第一幕」）；
  - 章节摘要文本域（标签带章节名）。
- `WritingEditor` 新增 `patchChapter`（修改当前章节的 title / act / summary 并写入本地大纲，保存大纲后落盘），传入侧栏。
- `WritingEditor.test.tsx` 增加“章节摘要”字段断言。
- 验证：WritingEditor 冒烟测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：其余面板 / 窗口风格统一。

## 146. Writing 补齐：导出全书（Markdown / 纯文本）

- 新增 `shared/localLlm/writingExport.ts`：`exportWritingBook(state, format)` 把大纲与正文拼成 Markdown（`# 作品 / ## 章节 / ### 场景`）或纯文本；跳过没有正文的场景。
- `WritingStore.exportBook(id, format)` 写入 `<项目>/exports/<标题>-<时间戳>.md|txt`，返回 `{ path, words }`（非空白字符数）。
- 新增路由 `/local-llm/writing/export` 与 `LocalLlmApi.writingExport`。
- 新增 `WritingExportDialog`（项目分页“导出全书”按钮打开）：格式选择（Markdown / 纯文本）、“导出”按钮与结果路径提示。
- 验证：新增 `writingExport.test.ts`（Markdown 标题层级、跳过空场景、纯文本无标题）、`writingStore.test.ts` 导出用例；export / store / contracts / handlers / WritingEditor 共 123 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：其余面板 / 窗口风格统一。

## 145. Writing 上下文分页：显示本次命中的设定条目与原因

- `WritingEditor` 用 `matchEntries` 计算当前场景命中的设定条目（扫描节拍 + 摘要 + 正文末 3000 字），把名称与原因传入侧栏。
- `WritingSidePanel` 的“上下文”分页在提示词预览上方列出命中条目：常驻 / 视角人物 / 在场 / 固定带入 / 关键词 xxx / 由 xxx 带出。
- `WritingEditor.test.tsx` 增加“常驻”标签断言。
- 验证：WritingEditor 冒烟测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：其余面板 / 窗口风格统一。

## 144. RE 练习补齐：多任务集（sets/*）

- `rePractice.readKitTasks` 现在读取 `<kit>/build/tasks.jsonl`（original）以及 `<kit>/sets/<name>/`（需要 `set.json` + `tasks.jsonl` 且 id 合法）；每个任务带上 `set` 与 `setDir`。
- `listPractice` 按任务集分组返回 `sets`（非 original 的标签读自 `set.json.label`）。
- `gradeTask`、批量运行 `runTask`、`RePracticeDialog` 的“开始会话”目标路径都优先使用 `task.setDir`，否则回退 `build`。
- 新增 `rePractice.test.ts` 多任务集用例（sets 顺序、标签、setDir）。
- 验证：rePractice / contracts / handlers 共 114 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：其余面板 / 窗口风格统一。

## 143. Writing 大纲侧栏补齐：章节 / 场景上移下移

- 参考项目 OutlineTree 支持上移 / 下移章节与场景（含跨章节），本轮在 `WritingEditor` 侧栏补齐：
  - 章节标题行：上移章节 / 下移章节图标按钮（首章上移、末章下移禁用）；
  - 场景行：上移场景 / 下移场景图标按钮；场景上移越过章首时移到上一章末尾，下移越过章尾时移到下一章开头；全书首个 / 末个场景对应按钮禁用。
- 所有按钮带 `title` 与 `aria-label`；移动只改本地大纲，点“保存大纲”后落盘。
- `WritingEditor.test.tsx` 增加上移按钮 aria-label 断言。
- 验证：WritingEditor 冒烟测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：其余面板 / 窗口风格统一。

## 142. Writing 大纲侧栏补齐：删除章节 / 删除场景

- 参考项目的大纲树支持删除章节与场景，我们的侧栏此前只能添加；本轮在 `WritingEditor` 侧栏补齐：
  - 每个章节标题行右侧“删除章节”图标按钮（Popconfirm，提示该章场景会一起从大纲移除）；
  - 每个场景行右侧“删除场景”图标按钮（Popconfirm，提示正文文件保留但不再出现在大纲）；
  - 删除后若选中的是被删场景，自动选中同章剩余第一个场景；删章节时选中剩余第一章的第一个场景或 null。
- `useWritingWorkspace` 的 `selectScene` 签名放宽为 `string | null`。
- `WritingEditor.test.tsx` 增加删除按钮 aria-label 断言。
- 验证：WritingEditor 冒烟测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：其余面板 / 窗口风格统一。

## 141. Writing 侧栏新增“上下文”分页：提示词预览

- `WritingSidePanel` 新增“上下文”分页（位于 场景 之后）：显示发给模型的用户消息预览（`writingUserMessage(state, sceneId, 'continue')`），包含章节 / 场景信息、设定集、状态事实与正文；说明中注明不含系统提示与模式附加提示词。
- `WritingEditor` 用 `useMemo` 计算 `promptPreview` 并传入侧栏。
- `WritingEditor.test.tsx` 新增“上下文”分页断言（预览包含场景节拍文本）。
- 验证：WritingEditor 冒烟测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：其余面板 / 窗口风格统一。

## 140. Writing 场景面板补齐：视角人物 / 在场人物 / 固定带入设定

- `WritingScene` 早已有 `pov` / `present` / `sticky`（触发匹配用），但 UI 未暴露；本轮在 `WritingSidePanel` 的“场景”分页补齐：
  - 视角人物（POV）：单选设定条目中的角色（可清空）；
  - 在场人物：多选角色；
  - 固定带入的设定：多选全部设定条目。
- `WritingEditor.patchScene` 的类型扩展到 `pov` / `present` / `sticky`（写入大纲并保存）。
- `WritingEditor.test.tsx` 增加 POV / 在场人物字段断言。
- 验证：WritingEditor 冒烟测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：其余面板 / 窗口风格统一。

## 139. UI 风格对齐 6：Writing 底部状态栏

- 对照参考 StatusBar，在 `WritingEditor` 底部新增状态栏（高 32px、上边框、面板底色、role=status）：
  - 左侧：本场景字数、本章字数、全书字数（当前场景用编辑器里的文本，其它场景用已保存正文，按非空白字符计数）；
  - 右侧：保存状态（保存中… / 最近一次操作提示 / 已保存）。
- `WritingEditor.test.tsx` 增加状态栏断言。
- 验证：WritingEditor 冒烟测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：其余面板 / 窗口风格统一。

## 138. UI 风格对齐 5：Adventure 列表页对齐 Welcome 版式

- `AdventureList` 对齐 Writing 欢迎页的版式：
  - 居中列 max-width 680px，上下留白 40/48px；说明文字字号与行高统一；
  - 分节标题加粗 + 字距；
  - 冒险卡片整行可点击（role=button，Enter / 空格可打开），hover / focus 时边框与背景变化；删除按钮 stopPropagation 避免误打开；
  - 去掉行内的“打开”按钮。
- 验证：LocalLlmContent 模式切换测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：其余面板 / 窗口风格统一。

## 137. UI 风格对齐 4：Coding 与 RE 会话页居中对话布局

- 对照参考 ChatView（顶栏 48px、消息居中列 max-width 768px）：
  - `CodingWorkspace`：顶栏高度 48px、左右 20px 内边距；消息区改为居中列（max-width 768px，行距 18px）；输入区改为居中列。
  - `ReWorkspace` 会话页：消息区与输入区同样改为居中列（max-width 820px）。
- 验证：LocalLlmContent / WritingEditor 冒烟测试通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：其余面板 / 窗口风格统一。

## 131. Writing 完整化 11：角色访谈

- `writingPrompts.ts` 新增 `writingInterviewSystem(state, entryId)`：以设定条目角色身份对话的系统提示（角色名 + 条目正文 + 风格说明 + 当前未结束的状态事实）。
- 新增路由 `/local-llm/writing/interview`：`{ id, entryId, messages }` → `{ text }`；用 writing 模式设置调用 `runModeChat`，system 为角色访谈提示。
- `LocalLlmApi.writingInterview(id, entryId, messages)`。
- 新增 `WritingInterviewDialog`（编辑器顶栏“访谈”按钮打开）：
  - 选择设定条目（角色）；
  - 消息气泡（user / assistant）与输入框 + 发送（发送中 loading / 禁用）；
  - 切换条目清空对话；没有设定条目时提示先创建。
- 验证：`writingPrompts.test.ts` 新增访谈系统提示用例（角色名 / 条目正文 / 风格 / 缺失条目返回空）；prompts / contracts / handlers 共 116 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：Writing 其余补齐项或 RE 其余项。

## 130. Writing 完整化 10：AI 状态更新建议

- `shared/localLlm/writingState.ts` 新增 `WritingStateChange`（add / end）、`UPDATE_STATE_SCHEMA`、`UPDATE_STATE_TASK`、`parseUpdateStateReply`（容错 JSON / 代码围栏；add 需 entity + value，kind 未知归 other；end 需 factId）。
- `writingPrompts.ts` 新增 `writingUpdateStateUserMessage`：章节 / 场景 / 设定集 / “State before this scene”（带 `[factId]` 的生效事实）/ 场景正文 + 任务说明。
- 新增 `main/utils/localLlm/writingStateUpdate.ts` 的 `runWritingStateUpdate`：解析模型，`response_format` JSON Schema 请求，返回 changes。
- 新增路由 `/local-llm/writing/state-update-suggest`；`LocalLlmApi.writingStateUpdateSuggest`。
- `WritingStateDialog` 新增“从本场景提取状态变化”按钮与建议列表（新增：实体 · 类型 · 值；结束：factId（原因）），每条可“应用”：
  - add：按名字匹配设定条目 id（找不到则用原名字），调用 `writingStateAdd`（from = 当前场景）；
  - end：调用 `writingStateEnd`（until = 当前场景）。
- 验证：`writingState.test.ts` 新增解析用例；新增 `writingStateUpdate.test.ts`（假模型客户端：请求含 `[f1] Wren` 与场景正文、JSON Schema，解析 changes）；state / stateUpdate / contracts / handlers 共 115 tests 通过；ESLint exit 0；本改动文件无 TS 错误。

下一步：Writing 其余补齐项或 RE 其余项。

## 80. 部署功能补齐 32：GPU 扫描结果设为默认加载表单

- `GpuSweepDialog` 结果表新增操作列；每个 `done` 行有“设为默认”文字按钮，把该行 `gpuLayers` 写入对应模型 `writeSavedLoadForm` 持久化的默认加载表单（保留其他已保存字段），并显示“已把 GPU 层数 N 保存为 X 的默认加载设置”。
- 表格列宽调整为 6 列以容纳操作按钮。
- 验证：ESLint exit 0、serial typecheck exit 0。

仍未接入：KV/batch/MoE 等多维组合、基准显存校准、build 更新器/清理、按模式设置与真实推理验收。

## 57. 部署功能补齐 10：Discover 文件已下载状态

- `LocalLlmDiscoverFile` 新增 `downloaded: boolean`；`isDiscoverFileDownloaded(modelsDir, repoId, fileName)` 判断 `<modelsDir>/<repo>/<file>` 是否已存在，并拒绝带 `..`、空段、反斜杠的路径（防止越出模型目录）。
- `discoverFiles` handler 结合当前模型目录给每个文件补 `downloaded`；`LocalLlmApi.discoverModelFiles` 校验该字段。
- `DiscoverDialog` 文件行在已存在时显示“已下载”，禁用下载按钮，避免重复下载覆盖。
- 验证：`LocalLlmHubDiscover.test.ts` 新增已下载判定/越界路径测试，5 tests 通过；ESLint exit 0、serial typecheck exit 0。

仍未接入：模型更新后自动重新检查与模型重载提示、真正的暂停/任务组/批量下载、其它部署待办。

## 224. 组件拆分第三批（WritingSidePanel / WritingBible / GpuSweep / SummaryBar / ModelLibrary）

- WritingSidePanel（371 -> 220）：场景页抽 `SideSceneTab`、检查页抽 `SideChecksTab`（FINDING_LABELS 随迁）、上下文页抽 `SideContextTab`；选项常量与 reasonLabel 迁 `writingSidePanelHelpers.ts`。
- WritingBibleDialog（353 -> 274）：条目表单抽 `BibleEntryForm`（draft + onPatch），新建 / 建议区抽 `BibleCreateRow`，`KIND_OPTIONS` 迁 `writingBibleDialogHelpers.ts`。
- GpuSweepDialog：4 个候选解析函数外迁 `utils/gpuSweepParse.ts`（357 行）；SummaryBar：硬件摘要 / 活动目标迁 `utils/summaryHelpers.ts`（273 行）。
- ModelLibrary：11 个工具弹窗抽 `ModelToolDialogs`（295 行）。
- 验证：全量 localLlm 回归 119 suites / 594 tests 通过；ESLint exit 0；typecheck 维持基线 40。

## 225. 组件拆分第四批（Re / Vast / Guided / Discover）

- ReWorkspace（497 -> 347）：会话列表视图抽 `ReListView`、消息流抽 `ReMessages`、会话头部抽 `ReSessionHeader`，`OUTCOME_OPTIONS` 迁 `reWorkspaceHelpers.ts`。
- VastWorkspace（468 -> 302）：探测 / 后台任务 / 隧道 / 模型文件整段逻辑抽 `hooks/useVastRemoteOps.ts`（组件解构同名变量，JSX 零改动）。
- WritingGuidedDialog（376 -> 321）：章节步抽 `GuidedChaptersStep`，场景 / 写作 / 完成三步抽 `GuidedPlanSteps.tsx`。
- DiscoverDialog（415 -> 276）：结果列表抽 `DiscoverResults`（含 isActive 下载态判定），主文件仅留搜索与下载调度。
- 验证：渲染层 12 suites / 54 tests、全量 localLlm 回归 119 suites / 594 tests 通过；ESLint exit 0；typecheck 维持基线 40。

## 226. 组件拆分第五批（State / Advanced / ModeDefaults / Voice / Wbench）

- WritingStateDialog（342 -> 310）：建议区抽 `StateProposals`，事实列表抽 `StateFactsList`。
- AdvancedPresetFields（400 -> 296）：草稿模型（投机解码）字段组抽 `DraftPresetFields`（DRAFT_* 选项随迁）。
- ModeDefaultsDialog（327 -> 315）：采样区抽 `ModeSamplingSection`（开关 + 字段 + 内置摘要）。
- VoiceWorkspace（326 -> 268）：设置卡抽 `VoiceSettingsCard`，下载卡抽 `VoiceDownloadCard`。
- WbenchWorkspace（311 -> 219）：评审发起 / 停止 / 进度轮询回写抽 `hooks/useWbenchJudge.ts`。
- 验证：渲染层 12 suites / 54 tests 通过；ESLint exit 0。

## 227. 组件拆分第六批（GpuSweep / Re / State / ModeDefaults）

- GpuSweepDialog（357 -> 62）：扫描调度（候选解析 / 启动 / 轮询 / 校准回写 / 设为默认）抽 `hooks/useGpuSweep.ts`，候选表单抽 `GpuSweepForm`，结果表抽 `GpuSweepResultTable`。
- ReWorkspace（347 -> 316）：会话视图整体抽 `ReSessionView`（头部 + 消息流 + 输入区）。
- WritingStateDialog（342 -> 273）：手动新增表单抽 `StateAddForm`（KIND_OPTIONS 随迁），建议区 / 事实列表上一批已抽。
- ModeDefaultsDialog（327 -> 298）：加载设置区抽 `ModeLoadSection`，采样区抽 `ModeSamplingSection`。
- 验证：全量 localLlm 回归 119 suites / 594 tests 通过；ESLint exit 0；typecheck 维持基线 40；顺手删除一个未被引用的错误草稿文件（无导入方）。

## 228. 组件拆分第七批（Re / Vast / Guided 逻辑下沉 hook）

- ReWorkspace（316 -> 155）：列表 / 打开 / 新建（含克隆草稿对象化）/ 删除 / 导出 / 练习起会话整体抽 `hooks/useReSessions.ts`，startTask 成功才关练习窗口的语义保持。
- VastWorkspace（302 -> 161）：账户状态与动作（状态 / 密钥 / 实例 / 租用 / 附着 / 搜索 / 名单）抽 `hooks/useVastAccount.ts`（markMachine 参数对象原样保留）。
- WritingGuidedDialog（321 -> 138）：向导状态读写、模型清单聚合（本地 + OpenRouter + 隧道）与规划生成 / 采用抽 `hooks/useGuidedFlow.ts`。
- 验证：渲染层 12 suites / 54 tests 通过；ESLint exit 0。

## 229. 组件拆分第八批（loadPreset 分域 / 冒险文案 / 高级参数分组）

- `utils/loadPreset.ts`（518 -> 15，改为再导出门面）：类型拆 `loadPresetTypes.ts`，表单初始与回填拆 `loadPresetForm.ts`，解析与选项拆 `loadPresetParse.ts`，能力钳制构建拆 `loadPresetBuild.ts`；所有引用方无需改动，loadPreset 既有 5 项测试保持通过。
- AdventurePlayView（276 -> 247）：jobStatusText / stepText 迁 `adventurePlayHelpers.ts`。
- AdvancedPresetFields（296 -> 195）：选项常量迁 `presetFieldOptions.ts`，显存与并行字段组抽 `MemoryPresetFields.tsx`（草稿组上一批已抽 DraftPresetFields）。
- 验证：渲染层 12 suites / 54 tests 通过；ESLint exit 0。

## 230. 实机测试（真实 Electron 实例 + 真实本地模型，round1-13）

- 环境：worktree 直启 Electron（CDP 9323 驱动真实 DOM），dev 签名引擎模块 `dev.yuna.local-llm-rm@0.2.0`，模型 SmolLM2-135M / Qwen2.5-0.5B / Llama-3.2-1B（RTX 4070 CUDA）。
- 覆盖并通过：模型库全流程（选模块/扫描/加载/卸载/清除/重选）、10 个工具弹窗（速度测试 307.69 tok/s、量化真实产出 Q4_K_S 740MB、imatrix 真实产出 `.imatrix.gguf`、GPU 扫描真实结果）、Writing（项目/起草/续写/设定集/状态/历史/风格/访谈/向导/导出落盘）、Adventure、Coding、RE、Dataset（运行/保留/导出）、写作基准（run done + Elo）、开发者 API 服务器（OpenAI/Anthropic/流式外部验证）、OpenRouter（487 目录）、语音/租用/RAG 设置与错误路径、明暗主题。
- 缺陷处置：D2 扫描结果被 effect 误清空（`7a02ce848`）、D3 数据集计数不刷新（`69be49af1`）均修复并复验；D1 Hub 搜索 huggingface.co 单域不可达 → hf-mirror 回退（`68b9856b9`）实机经镜像完整下载 88MB 验证闭环。
- 明细台账：`docs/local-llm/real-machine-test-log.md`。
- 门禁：localLlm 全量 120 suites / 601 tests 全绿；typecheck 基线 40；ESLint exit 0。

## 231. UI 复刻 Plinth 形态（左 rail + 状态胶囊 + 石板 + 行卡）

- 令牌层 `theme/plinthTokens.ts`：圆角/字号/间距/动效规格 + 颜色角色全部映射 `--void-*`，零硬编码色，明暗主题即时切换。
- 外壳（`2ccaa0f46`）：92px 左导航栏（9 主项 + 3 底部项，选中态描边）+ 顶栏状态胶囊（呼吸点，运行模型实时联动）。
- 核心形态（`a1890e162` 等）：运行态 slab 石板面板（eyebrow / 大标题 / live 指标胶囊 / 停止·去对话）、模型 RowCard（圆形 thumb、量化/状态胶囊、tabular-nums 显存、hover 上浮）、9 页 eyebrow+大标题页头、弹窗统一皮肤（`28ff91e93`）、详情信息格双列化、Dataset/Wbench 表单分组面板化。
- 验收：12 页 × 明暗 24 张截图矩阵全部通过（无空白区块、无文字粘连、无组件破损），记录于 `real-machine-test-log.md` Round13。
