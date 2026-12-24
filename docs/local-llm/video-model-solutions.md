# 本地视频生成模型（文生/图生）部署方案调研

> 2026-12-23。方向：视频生成（T2V / I2V）。本机目标硬件：RTX 4070 12GB（12282 MiB 显存）。状态：调研待 Sir 选型，未进入代码实现。

## 一、本机 12GB 显存下的可行模型甜区

| 模型族 | 权重形态 | 12GB 本机结论 | 配套组件（已核实来源） |
| --- | --- | --- | --- |
| Wan2.2 TI2V-5B（文生/图生一体稠密模型） | GGUF（如 QuantStack/Wan2.2-TI2V-5B-GGUF） | ✅ 首选甜区 | `wan_2.2_vae.safetensors` + `umt5_xxl` 文本编码器 |
| FastWan2.2 TI2V 5B（3 步 LCM 加速版） | safetensors / GGUF | ✅ 官方给出 `--max-vram 7` 预算示例，832x480 81 帧 | `wan_2.2_vae` + `umt5_xxl`；`lcm 3 steps cfg=1` |
| HunyuanVideo-1.5（8.3B） | GGUF / FP8 | ✅ 可跑（GGUF 可低至 8GB） | 480p 81~97 帧安全；120 帧易 OOM，需 Tiled VAE（ComfyUI issue #10855） |
| Wan2.2 A14B（MoE 高噪/低噪双专家） | GGUF Q4~Q8 | ⚠️ 本机偏紧需强卸载 | LowNoise + HighNoise 双权重 + `wan_2.1_vae` + `umt5_xxl` |
| LTX-2.3（音画一体） | GGUF / FP8 | ⚠️ 12GB 勉强，大显存或远端更佳 | transformer GGUF + 视频 VAE + 音频 VAE `--audio-vae` + Gemma3 12B 文本编码器 `--llm` |

## 二、开源库完整实现方案（仓库级）

### 方案 1：`leejet/stable-diffusion.cpp` 的 `sd-server`（推荐首选）

- 仓库：https://github.com/leejet/stable-diffusion.cpp （纯 C/C++ ggml，与 llama.cpp 同技术体系；许可证 MIT，集成前复核仓库 LICENSE）
- **开源完整实现现状**：自带 `sd-server`（含内嵌 Web UI + 完整 HTTP 异步任务 API），**视频生成已实现**（issue #1386 有真实调用示例，官方 `examples/server/api.md` 有 `vid_gen` 契约）。
- **已核实接口协议**：
  - 提交生成：`POST /sdcpp/v1/vid_gen` → `202 Accepted` `{ id, kind: "vid_gen", status: "queued", poll_url: "/sdcpp/v1/jobs/<id>" }`
  - 请求字段：`prompt`、`negative_prompt`、`width`、`height`、`video_frames`、`fps`、`seed`、`steps`、`cfg_scale`、`init_image`（图生视频 base64 / data URL，支持 webm/avi/webp/mp4 输入，带 ffmpeg 回退）、`end_image`（尾帧）、`ref_images`（特定模型条件）、`output_format`（`webm` 默认 / `webp` / `avi` / `mp4` 需编译 ffmpeg）与 `output_compression`
  - 查询状态：`GET /sdcpp/v1/jobs/{id}` → `status`（`queued | generating | completed | failed | cancelled`）、`progress`、`queue_position`、`result`（完成时返回单个编码容器 payload）与 `error`
  - 取消任务：官方 API 支持 cancel（幂等，`cancel_requested: true`，到取消检查点进入 `cancelled`）
- **已核实组件参数映射**（来源 `docs/models/wan.md`、`docs/models/ltx2.md`）：
  - Wan2.2 TI2V 5B：`--diffusion-model <gguf>` `--t5xxl <umt5 gguf>` `--vae wan_2.2_vae.safetensors`
  - Wan2.2 A14B：`--diffusion-model <LowNoise>` `--high-noise-diffusion-model <HighNoise>` `--vae wan_2.1_vae` `--t5xxl <umt5>`
  - 12GB 低显存运行参数示例（官方 FastWan2.2 模板）：`-W 832 -H 480 --video-frames 81 --fps 16 --sampling-method lcm --steps 3 --cfg-scale 1 --sigmas 1,0.757,0.522,0 --vae-tiling --flash-attn off,diffusion=on --offload-to-cpu --max-vram 7`
  - LTX-2.3：`--diffusion-model <gguf>` `--vae <video_vae>` `--audio-vae <audio_vae>` `--llm <gemma3 gguf>`
- **接入本项目方式**：把 `sd-server` 作为模块内第二推理二进制（放进现有签名模块的 `bin/` 随模块签名分发），复用 Supervisor 进程拉起与端口分配、现有 GGUF 下载器（含 hf-mirror 回退、sha256 校验）拉取扩散权重/VAE/文本编码器，主进程写一层轻量 `sd-server` HTTP 客户端（提交 `vid_gen` + 轮询 `jobs/{id}` + 取消 + 解码结果落 mp4/webm），前端新增「视频」工作区。
- 优点：无 Python 环境，部署包最小，GGUF 与现有签名/下载/目录管理直接复用；API 是异步任务模型，天然适合接入我们现有任务状态机。
- 局限：支持模型族少于 ComfyUI（Wan 系、LTX-2.3/2.5 等主流视频族已覆盖）；`mp4` 输出依赖编译时带 ffmpeg，否则可用 `webm`（或产物侧转码）。

### 方案 2：ComfyUI 无头服务托管（生态最广）

- 仓库：`comfyanonymous/ComfyUI`（**GPL-3.0**）、官方工作流模板 `Comfy-Org/workflow_templates`（MIT 许可，可随包使用模板 JSON）、`city96/ComfyUI-GGUF`（GGUF 加载节点）
- 完整 API 链路：`POST /prompt { prompt: <api graph>, client_id }` → `WS /ws?clientId=<uuid>` 获取 `progress`/`executing` → `GET /history/{prompt_id}` → `GET /view?filename=...&type=output` 取 mp4；参考图先 `POST /upload/image`。
- 许可与分发策略（重要）：ComfyUI 本体 GPL-3.0，**不随我们的增值安装包直接捆绑**，而是提供「连接本机已运行的 ComfyUI」或「按需下载官方独立包到隔离目录运行」；仅把 MIT 许可的 workflow JSON 模板纳入仓库并抽成参数槽位。
- 优点：HunyuanVideo-1.5、Wan 全家桶、LoRA/Lightning 加速、后期超分插帧生态最丰富；12GB 下 Tiled VAE/卸载社区方案成熟。
- 缺点：运行环境重（4~6 GB），节点版本兼容需要锁定与维护。

### 方案 3：Python 守护进程自建 —— 参照 `Capsize-Games/airunner`（Apache-2.0）

- 仓库：https://github.com/Capsize-Games/airunner （Apache-2.0，纯 headless 守护服务；另有官方推理包 `ltx-pipelines` 的 OffloadMode：NONE ~28GB VRAM、CPU ~36GB RAM+~5GB VRAM、DISK ~5GB RAM+~5GB VRAM）
- 可参考的完整设计（`docs/video-ltx-architecture.md` 与 `services/`）：
  - 架构决策：**直接 `diffusers` 管线跑在 daemon 内**（优于再托管一个 ComfyUI，少一层进程监督且可复现），`VideoService` **单飞队列（single-flight）** 防并发请求同时占满显存，FastAPI `/api/v1/video` 路由 + 遥测下载 + 持久化任务记录。
  - 模型选择经验：diffusers 布局需要明确的 FP8 仓库（例如 Lightricks/LTX-2 19B distilled FP8，含 text_encoder/vae/audio_vae 分开目录）；BF16 大文件不适合本机。
- 我们的落地方式：不整包搬 airunner（它体量庞大且 LTX 部分 FP8 解码仍在完善），而是参照其单飞队列与 API 设计，用 ~500 行 Python（`diffusers` 或 `ltx-pipelines`）写独立 `video-daemon.py`，通过我们现有的本地 Python 运行时/便携 Python 拉起，由 Supervisor 管理。
- 优点：接口完全自控、与 Supervisor/签名进程模型同构；缺点：需要内置 Python 环境，模型管线适配工作量大。

### 方案 4：SGLang Diffusion（OpenAI 兼容服务端，远端大显存）

- 仓库：`sgl-project/sglang`（Apache-2.0）
- 接口：`sglang serve --model-path <HF 模型> --port <端口> --performance-mode ...`；`GET /v1/models` / `GET /model_info` 查询 `supported_task_types`；提供 OpenAI 兼容的视频生成接口（异步视频任务）并支持组件卸载 / 层间卸载 / 多卡并行（官方 `performance-mode`）。
- 定位：**远端 GPU（结合我们已实现的 vast.ai 租用 + 隧道能力）跑 Wan A14B / HunyuanVideo / LTX-2 大模型**，本地 12GB 不作为该方案主战场。

### 方案 5（红线排除直接打包）：WanGP / `mmgp` 低显存实现

- 仓库：`deepbeepmeep/WanGP`（其 `mmgp` 内存管理能 6GB 显存跑大视频模型，七档 Profile 分块交换/显存预载）
- **许可证红线**：`WanGP Community License 2.0`（非 OSI 开源），明确禁止把软件作为「付费功能、增值附加组件或收费后端组件」向客户交付；只允许免费非盈利分发与内网内部使用。
- 结论：**本项目本地模型模块属增值模块，严禁直接复制/打包 WanGP 或 mmgp 代码**。只可借鉴分块交换思想，或将来由用户自行安装后纯网络调用（亦需商务确认）。

## 三、推荐结论

**首选方案 1（`sd-server` 原生托管）做第一期**：模型/协议/取消/低显存参数全部现成、无需 Python、直接融入现有签名模块与 GGUF 下载链，本机 12GB 主推 Wan2.2 TI2V-5B（文生/图生一体）与 FastWan 三步加速预设。

**后续扩展**：对 HunyuanVideo-1.5 或社区新节点玩法有强需求时，再叠加方案 2（连接独立 ComfyUI）；对满血 A14B / LTX-2 大片生成需求走方案 4（远端 GPU）。
