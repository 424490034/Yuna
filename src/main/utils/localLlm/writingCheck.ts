/**
 * Writing 检查：把场景与设定集 / 状态交给本地模型，解析连续性问题等发现。
 */
import { modePromptExtra, resolveModeLoad, resolveModeSampling, withPromptExtra } from '../../../shared/localLlm/modes';
import type {
  LocalLlmAppMode,
  LocalLlmModeDefaults,
  LocalLlmSnapshot,
} from '../../../shared/localLlm/contracts';
import type { WritingCheckFinding, WritingProjectState } from '../../../shared/localLlm/writing';
import { CHECK_SCHEMA, parseWritingCheckReply } from '../../../shared/localLlm/writingChecks';
import { writingCheckUserMessage, writingSystemMessage } from '../../../shared/localLlm/writingPrompts';
import type { CodingChatService } from './codingChat';
import { isCloudModelId } from '../../../shared/localLlm/cloud';
import { getIdeCloudRuntime } from './ideCloudRuntime';

// 等待指定毫秒
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 是否已就绪
function isReady(state: string): boolean {
  return state === 'ready' || state === 'busy' || state === 'idle';
}

// 解析模型：优先已就绪实例，否则按 writing 模式加载覆盖加载并等待
async function resolveModel(
  service: CodingChatService,
  modelId: string | null,
  modeDefaults: (modelId: string) => Partial<Record<LocalLlmAppMode, LocalLlmModeDefaults>> | undefined,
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
    if (modelId === null) throw new Error('当前没有已加载的模型。');
    const preset = resolveModeLoad({}, modeDefaults(modelId), 'writing');
    const loaded = await service.loadInstance({ modelId, preset });
    if (loaded.fault) throw new Error('无法加载该写作项目的模型。');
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

// 运行一次写作检查
export async function runWritingCheck(
  service: CodingChatService,
  modeDefaults: (modelId: string) => Partial<Record<LocalLlmAppMode, LocalLlmModeDefaults>> | undefined,
  state: WritingProjectState,
  sceneId: string,
): Promise<WritingCheckFinding[]> {
  const cloudModel = Boolean(state.project.modelId && isCloudModelId(state.project.modelId));
  const modelId = cloudModel
    ? (state.project.modelId as string)
    : (await resolveModel(service, state.project.modelId, modeDefaults)).modelId;
  const modes = modeDefaults(modelId);
  const sampling = resolveModeSampling(modes, 'writing');
  const system = withPromptExtra(writingSystemMessage(state.project), modePromptExtra(modes, 'writing'));
  const user = writingCheckUserMessage(state, sceneId);
  if (!user) throw new Error('没有找到这个场景。');
  const request: Record<string, unknown> = {
    model: modelId,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    max_tokens: 1536,
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'writing_check', strict: true, schema: CHECK_SCHEMA },
    },
  };
  if (sampling.temperature !== undefined) request.temperature = sampling.temperature;
  if (sampling.top_p !== undefined) request.top_p = sampling.top_p;
  let text = '';
  if (cloudModel) {
    const result = await getIdeCloudRuntime(service).chat(request);
    if (!result.ok) throw new Error(result.error || '模型调用失败。');
    text = result.value.choices[0]?.message.content ?? '';
  } else {
    const client = service.getSupervisor().getHttpClient();
    if (!client) throw new Error('本地模型引擎尚未就绪。');
    const result = await client.chatCompletions(request as never);
    if (!result.ok) throw new Error('模型调用失败。');
    text = result.value.choices[0]?.message?.content ?? '';
  }
  return parseWritingCheckReply(text);
}
