/**
 * Coding 模式对话：用本地模型进行代码问答，使用 coding 模式的加载 / 采样 / 提示词设置。
 */
import { modePromptExtra, resolveModeLoad, resolveModeSampling, withPromptExtra } from '../../../shared/localLlm/modes';
import type {
  LocalLlmAppMode,
  LocalLlmChatMessage,
  LocalLlmLoadRequest,
  LocalLlmModeDefaults,
  LocalLlmModeSampling,
  LocalLlmSnapshot,
} from '../../../shared/localLlm/contracts';
import type { LocalLlmHttpClient } from './LocalLlmHttpClient';
import { CLOUD_ID_PREFIX, isCloudModelId } from '../../../shared/localLlm/cloud';
import { getOpenRouterRuntime } from './openRouterRuntime';
import { REMOTE_MODEL_PREFIX, isRemoteModelId } from '../../../shared/localLlm/remote';
import { getRemoteRuntime } from './remoteRuntime';

// 对话使用的服务端口
export interface CodingChatService {
  getSnapshot(): LocalLlmSnapshot;
  refreshInstances(): Promise<unknown>;
  loadInstance(request: LocalLlmLoadRequest): Promise<{ fault: unknown }>;
  unloadInstance?(request: { instanceId: string; force?: boolean }): Promise<unknown>;
  getSupervisor(): { getHttpClient(): LocalLlmHttpClient | null };
  // 配置目录（用于 OpenRouter 等服务）；测试假服务可缺省
  getConfigFilePath?: () => string;
}

// 一条对话消息
export interface CodingChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

// Coding 模式内置系统提示
export const CODING_SYSTEM_PROMPT = [
  'You are a helpful coding assistant working inside the user\'s IDE.',
  'Give concise, correct answers and complete code examples when asked.',
  'Explain key decisions briefly; do not pad the answer with filler.',
].join('\n');

// 等待指定毫秒
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 是否已就绪
function isReady(state: string): boolean {
  return state === 'ready' || state === 'busy' || state === 'idle';
}

// 把模式采样转为对话请求字段
function samplingRequest(
  sampling: LocalLlmModeSampling,
  seed: number,
): Record<string, unknown> {
  const request: Record<string, unknown> = { seed };
  if (sampling.temperature !== undefined) request.temperature = sampling.temperature;
  if (sampling.top_p !== undefined) request.top_p = sampling.top_p;
  if (sampling.top_k !== undefined) request.top_k = sampling.top_k;
  if (sampling.min_p !== undefined) request.min_p = sampling.min_p;
  if (sampling.repeat_penalty !== undefined) request.repeat_penalty = sampling.repeat_penalty;
  if (sampling.presence_penalty !== undefined) request.presence_penalty = sampling.presence_penalty;
  if (sampling.frequency_penalty !== undefined) request.frequency_penalty = sampling.frequency_penalty;
  if (sampling.max_tokens !== undefined && sampling.max_tokens > 0) {
    request.max_tokens = sampling.max_tokens;
  } else {
    request.max_tokens = 1024;
  }
  return request;
}

// 等待模型就绪，必要时加载
async function resolveModel(
  service: CodingChatService,
  modelId: string | null,
  modeDefaults: (modelId: string) => Partial<Record<LocalLlmAppMode, LocalLlmModeDefaults>> | undefined,
  mode: LocalLlmAppMode,
): Promise<{ modelId: string; contextLength: number }> {
  const findReady = (snapshot: LocalLlmSnapshot) => {
    const candidates = modelId
      ? snapshot.instances.filter((item) => item.modelId === modelId)
      : snapshot.instances;
    return candidates.find((item) => isReady(item.state)) ?? null;
  };
  let snapshot = service.getSnapshot();
  let instance = findReady(snapshot);
  if (!instance) {
    if (modelId === null) {
      throw new Error('当前没有已加载的模型。请先加载一个模型，或选择要使用的模型。');
    }
    const preset = resolveModeLoad({}, modeDefaults(modelId), mode);
    const loaded = await service.loadInstance({ modelId, preset });
    if (loaded.fault) throw new Error('无法加载该模型。');
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      await sleep(200);
      await service.refreshInstances().catch(() => undefined);
      snapshot = service.getSnapshot();
      instance = findReady(snapshot);
      if (instance) break;
    }
    if (!instance) throw new Error('等待模型加载超时。');
  }
  const model = snapshot.models.find((item) => item.id === instance.modelId);
  return { modelId: instance.modelId, contextLength: model?.contextLength ?? 8192 };
}

// 运行一次 Coding 模式对话
export interface ModeChatInput {
  // 模式（决定加载与采样覆盖）
  mode: LocalLlmAppMode;
  // 系统提示词
  systemPrompt: string;
  // 模型；null 表示当前已加载
  modelId: string | null;
  // 对话消息
  messages: CodingChatMessage[];
}

// 运行一次指定模式的对话
export async function runModeChat(
  service: CodingChatService,
  modeDefaults: (modelId: string) => Partial<Record<LocalLlmAppMode, LocalLlmModeDefaults>> | undefined,
  input: ModeChatInput,
): Promise<{ text: string }> {
  if (!Array.isArray(input.messages) || input.messages.length === 0) {
    throw new Error('消息不能为空。');
  }
  // 云模型：经 OpenRouter 网关（不加载本地实例）
  if (input.modelId && isCloudModelId(input.modelId)) {
    const router = getOpenRouterRuntime(service);
    if (!router) throw new Error('OpenRouter 服务不可用。');
    const modes = modeDefaults(input.modelId);
    const sampling = resolveModeSampling(modes, input.mode);
    const system = withPromptExtra(input.systemPrompt, modePromptExtra(modes, input.mode));
    const result = await router.chat({
      model: input.modelId.slice(CLOUD_ID_PREFIX.length),
      messages: [
        { role: 'system', content: system },
        ...input.messages.map((message) => ({ role: message.role, content: message.content })),
      ],
      ...(sampling.temperature !== undefined ? { temperature: sampling.temperature } : {}),
      ...(sampling.top_p !== undefined ? { top_p: sampling.top_p } : {}),
      ...(sampling.max_tokens !== undefined && sampling.max_tokens > 0 ? { max_tokens: sampling.max_tokens } : {}),
    });
    if (!result.ok) throw new Error(result.error);
    const value = result.value as { choices?: { message?: { content?: string } }[] };
    return { text: value.choices?.[0]?.message?.content ?? '' };
  }
  // 租用实例模型：经隧道直连实例上的 llama-server
  if (input.modelId && isRemoteModelId(input.modelId)) {
    const runtime = getRemoteRuntime(service);
    if (!runtime) throw new Error('租用运行时未就绪。');
    const modes = modeDefaults(input.modelId);
    const sampling = resolveModeSampling(modes, input.mode);
    const system = withPromptExtra(input.systemPrompt, modePromptExtra(modes, input.mode));
    const result = await runtime.chat(input.modelId.slice(REMOTE_MODEL_PREFIX.length), {
      messages: [
        { role: 'system', content: system },
        ...input.messages.map((message) => ({ role: message.role, content: message.content })),
      ],
      ...(sampling.temperature !== undefined ? { temperature: sampling.temperature } : {}),
      ...(sampling.top_p !== undefined ? { top_p: sampling.top_p } : {}),
      ...(sampling.max_tokens !== undefined && sampling.max_tokens > 0 ? { max_tokens: sampling.max_tokens } : {}),
    });
    if (!result.ok) throw new Error(result.error);
    const value = result.value as { choices?: { message?: { content?: string } }[] };
    return { text: value.choices?.[0]?.message?.content ?? '' };
  }
  const model = await resolveModel(service, input.modelId, modeDefaults, input.mode);
  const client = service.getSupervisor().getHttpClient();
  if (!client) throw new Error('本地模型引擎尚未就绪。');
  const modes = modeDefaults(model.modelId);
  const sampling = resolveModeSampling(modes, input.mode);
  const system = withPromptExtra(input.systemPrompt, modePromptExtra(modes, input.mode));
  const messages: LocalLlmChatMessage[] = [
    { role: 'system', content: system },
    ...input.messages.map((message) => ({ role: message.role, content: message.content })),
  ];
  const result = await client.chatCompletions({
    model: model.modelId,
    messages,
    ...samplingRequest(sampling, Math.floor(Math.random() * 2_000_000_000)),
  } as never);
  if (!result.ok) throw new Error('模型调用失败。');
  const text = result.value.choices[0]?.message?.content ?? '';
  return { text };
}

// 运行一次 Coding 模式对话
export async function runCodingChat(
  service: CodingChatService,
  modeDefaults: (modelId: string) => Partial<Record<LocalLlmAppMode, LocalLlmModeDefaults>> | undefined,
  input: { modelId: string | null; messages: CodingChatMessage[] },
): Promise<{ text: string }> {
  return runModeChat(service, modeDefaults, {
    mode: 'coding',
    systemPrompt: CODING_SYSTEM_PROMPT,
    ...input,
  });
}
