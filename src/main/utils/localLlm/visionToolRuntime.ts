/**
 * 视觉推理运行时：供应用内视觉对话与对外 MCP 工具共同调用（自动加载视觉模型、图片问答、视频抽帧理解）。
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type {
  LocalLlmChatContentPart,
  LocalLlmChatMessage,
  LocalLlmChatRequest,
  LocalLlmChatCompletion,
  LocalLlmResult,
  LocalLlmLoadRequest,
  LocalLlmModelSummary,
} from '../../../shared/localLlm/contracts';
import { IMAGE_MIME_MAP, extractVideoFrames, resolveVisionFfmpegExe } from './visionDeploy';
import { isRemoteModelId } from '../../../shared/localLlm/remote';
import type { VisionMcpHandlers } from './visionMcp';

// 运行时依赖的最小模型实例状态视图
interface MinimalInstanceView {
  modelId: string;
  state: string;
}

// 运行时依赖的窄服务接口（LocalLlmService 结构满足）
export interface VisionRuntimeService {
  getSnapshot: () => { models: LocalLlmModelSummary[]; instances: MinimalInstanceView[] };
  loadInstance: (req: LocalLlmLoadRequest) => Promise<unknown>;
  refreshInstances: () => Promise<unknown>;
  getChatClient: () => {
    chatCompletions: (req: LocalLlmChatRequest, opts?: { timeoutMs?: number }) => Promise<LocalLlmResult<LocalLlmChatCompletion>>;
  } | null;
  // 经租卡 SSH 隧道调用远端 llama-server 的对话接口（远端模型时必需）
  remoteChat?: (name: string, body: Record<string, unknown>) => Promise<{ ok: boolean; value?: unknown; error?: string }>;
  // 列出当前已连接的租卡远程模型（用于对外 MCP 工具列表合并）
  listRemoteOptions?: () => Promise<Array<{ id: string; label: string }>>;
}

// 视觉推理调用入参
export interface RunVisionPromptInput {
  modelId: string;
  prompt: string;
  images: Array<{ dataUrl: string; label?: string }>;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  maxTokens?: number;
}

// 确保视觉模型已加载到显卡就绪，返回就绪的 modelId
export async function ensureVisionModelReady(service: VisionRuntimeService, modelId?: string): Promise<string> {
  // 租卡远程模型已在远端实例运行，绝不触发本地模型加载
  if (modelId && isRemoteModelId(modelId)) {
    if (!service.remoteChat) throw new Error('租卡隧道推理通道未就绪。');
    return modelId;
  }
  const models = service.getSnapshot().models.filter((m) => m.loadable && m.resources?.hasMmproj);
  if (!models.length) {
    throw new Error('本地尚未部署带 mmproj 的视觉模型，请先在应用「视觉理解」页点击「一键部署视觉模型」。');
  }
  const target = modelId ? models.find((m) => m.id === modelId) : models[0];
  if (!target) {
    throw new Error(`指定的模型 ${modelId} 不是已安装的视觉模型（需具备 mmproj 视觉投影），请先用 vision_list_models 查询。`);
  }
  const isReady = () => service.getSnapshot().instances.some(
    (i) => i.modelId === target.id && (i.state === 'ready' || i.state === 'idle'),
  );
  if (isReady()) return target.id;

  await service.loadInstance({
    modelId: target.id,
    preset: { contextSize: 16384, gpuLayers: 999, useMmproj: true },
  });
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1500));
    await service.refreshInstances().catch(() => undefined);
    if (isReady()) return target.id;
  }
  throw new Error(`视觉模型 ${target.id} 加载超时（120 秒），请检查显存占用。`);
}

// 执行一次视觉多模态问答（带时间标签的多图内容）
export async function runVisionPrompt(service: VisionRuntimeService, input: RunVisionPromptInput): Promise<{ text: string; durationMs: number }> {
  const parts: LocalLlmChatContentPart[] = [{ type: 'text', text: input.prompt.trim() }];
  input.images.forEach((img, idx) => {
    const tag = img.label ? `（第 ${idx + 1} 张画面：时间 ${img.label}）` : `（第 ${idx + 1} 张图片）`;
    parts.push({ type: 'text', text: tag });
    parts.push({ type: 'image_url', image_url: { url: img.dataUrl, detail: 'auto' } });
  });
  const messages: LocalLlmChatMessage[] = [
    { role: 'system', content: '你是本地视觉理解助手，请基于用户提供的图片或视频画面给出准确、具体的中文回答。' },
    ...(input.history ?? []).map((h) => ({ role: h.role, content: h.content })),
    { role: 'user', content: input.images.length > 0 ? parts : input.prompt.trim() },
  ];
  const maxTokens = input.maxTokens && input.maxTokens >= 32 && input.maxTokens <= 8192 ? Math.floor(input.maxTokens) : 1024;
  const t0 = Date.now();
  // 租卡模型分支：经隧道把多模态请求发给远端实例上的 llama-server
  if (isRemoteModelId(input.modelId)) {
    if (!service.remoteChat) throw new Error('租卡隧道推理通道未就绪。');
    const tunnelName = input.modelId.slice('vast/'.length);
    const res = await service.remoteChat(tunnelName, {
      messages,
      max_tokens: maxTokens,
      temperature: 0.3,
    });
    if (!res.ok || res.value === undefined) {
      throw new Error(
        `租卡远程实例推理失败：${res.error ?? '未知错误'}（用于视觉理解时请确认远端实例已用 --mmproj 启动多模态视觉模型）`,
      );
    }
    const value = res.value as { choices?: Array<{ message?: { content?: string } }> };
    const text = value.choices?.[0]?.message?.content ?? '';
    if (!text.trim()) throw new Error('租卡远程视觉模型返回了空内容，请确认远端视觉模型已正常加载。');
    return { text, durationMs: Date.now() - t0 };
  }
  const client = service.getChatClient();
  if (!client) {
    throw new Error('本地推理客户端尚未就绪，请确认视觉模型已加载。');
  }
  const result = await client.chatCompletions(
    { model: input.modelId, messages, max_tokens: maxTokens, temperature: 0.3 },
    { timeoutMs: 120_000 },
  );
  const durationMs = Date.now() - t0;
  if (!result.ok) {
    const code = (result as { fault?: { code?: string } }).fault?.code ?? 'vision_failed';
    throw new Error(`视觉模型推理失败：${code}`);
  }
  const value = result.value as { choices?: Array<{ message?: { content?: string } }> };
  const text = value.choices?.[0]?.message?.content ?? '';
  if (!text.trim()) throw new Error('视觉模型返回了空内容，请确认模型与 mmproj 配对正常。');
  return { text, durationMs };
}

// 将外部传入的本地路径或 base64 规范为图片 data URL（带大小与类型校验）
async function resolveImageDataUrl(input: { imagePath?: string; imageBase64?: string }): Promise<string> {
  if (input.imageBase64 && input.imageBase64.trim()) {
    const raw = input.imageBase64.trim();
    if (raw.length > 12_000_000) throw new Error('imageBase64 过大（base64 超过 12M 字符，原图请小于 9MB）');
    return raw.startsWith('data:image/') ? raw : `data:image/png;base64,${raw.replace(/^base64,/, '')}`;
  }
  if (input.imagePath && input.imagePath.trim()) {
    const fp = path.resolve(input.imagePath.trim());
    const mime = IMAGE_MIME_MAP[path.extname(fp).toLowerCase()];
    if (!mime) throw new Error(`不支持的图片扩展名（支持 png/jpg/jpeg/webp/gif/bmp）：${fp}`);
    const buf = await fs.readFile(fp).catch(() => null);
    if (!buf) throw new Error(`读取图片失败，文件不存在：${fp}`);
    if (buf.length > 25 * 1024 * 1024) throw new Error('图片文件超过 25MB 大小上限，请压缩后再试');
    return `data:${mime};base64,${buf.toString('base64')}`;
  }
  throw new Error('必须提供 imagePath（本地绝对路径）或 imageBase64 其中之一');
}

// 构造对外 MCP 工具的 4 个处理函数（外部调用驱动本地视觉模型）
export function makeVisionMcpHandlers(service: VisionRuntimeService): VisionMcpHandlers {
  return {
    listModels: async () => {
      const snap = service.getSnapshot();
      const models = snap.models
        .filter((m) => m.loadable && m.resources?.hasMmproj)
        .map((m) => ({
          modelId: m.id,
          name: m.displayName,
          ready: snap.instances.some((i) => i.modelId === m.id && (i.state === 'ready' || i.state === 'idle')),
          sizeGb: Number((m.sizeBytes / 1e9).toFixed(2)),
        }));
      const remoteOpts = service.listRemoteOptions ? await service.listRemoteOptions().catch(() => []) : [];
      const remoteModels = remoteOpts.map((r) => ({ modelId: r.id, name: r.label, ready: true, source: 'remote' }));
      return { models: [...models, ...remoteModels], count: models.length + remoteModels.length };
    },
    deployModel: async (input) => {
      const modelId = await ensureVisionModelReady(service, input.modelId);
      return { ok: true, modelId, message: '视觉模型已部署并就绪' };
    },
    analyzeImage: async (input) => {
      const dataUrl = await resolveImageDataUrl(input);
      const modelId = await ensureVisionModelReady(service, input.modelId);
      const out = await runVisionPrompt(service, { modelId, prompt: input.prompt, images: [{ dataUrl }], maxTokens: input.maxTokens });
      return { modelId, text: out.text, durationMs: out.durationMs };
    },
    analyzeVideo: async (input) => {
      const frameCount = Math.max(1, Math.min(Math.floor(input.frameCount ?? 8), 32));
      const ffmpegPath = resolveVisionFfmpegExe();
      if (!ffmpegPath) {
        throw new Error('未找到 ffmpeg 可执行文件，请安装 ffmpeg 或设置 YUNA_FFMPEG_PATH 环境变量后再分析视频。');
      }
      const frames = await extractVideoFrames({ videoPath: input.videoPath, frameCount, ffmpegPath });
      const modelId = await ensureVisionModelReady(service, input.modelId);
      const out = await runVisionPrompt(service, {
        modelId,
        prompt: input.prompt,
        images: frames.frames.map((f) => ({ dataUrl: f.dataUrl, label: f.timeLabel })),
        maxTokens: input.maxTokens,
      });
      return { modelId, durationSec: frames.durationSec, framesUsed: frames.frames.length, text: out.text };
    },
  };
}
