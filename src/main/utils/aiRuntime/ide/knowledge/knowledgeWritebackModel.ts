/**
 * knowledgeWritebackModel — 独立回写提取模型调用封装
 *
 * 职责：按提取路由解析实际模型运行时配置（每库专用模型需与当前模型条目匹配），
 * 用 AI SDK generateText 发起独立非流式调用；不进入主对话历史与缓存。
 */
import { generateText } from 'ai';
import { createLanguageModel } from '../../core/modelFactory';
import type { ExtractionRoute } from './knowledgeWritebackPolicyCore';
import { readKnowledgeSettingsRootSnapshot } from './knowledgeSettingsReader';

// info 回写模型调用入参
export interface WritebackModelRequest {
  /** 提取模型路由 */
  route: ExtractionRoute;
  /** 触发会话（用于账号解析/日志） */
  threadId?: string;
  /** 提取 system 提示 */
  system: string;
  /** 提取 user 提示 */
  prompt: string;
  /** 最大输出 token（默认 4096） */
  maxOutputTokens?: number;
  /** 外部取消信号 */
  signal?: AbortSignal;
}

// info 模型条目快照最小形状
interface ModelEntryLike {
  id?: unknown;
  providerId?: unknown;
}

/**
 * 校验并解析每库专用模型路由（条目必须存在且 provider 匹配）
 * @param route 提取路由
 * @returns 归一后用于解析的模型条目 ID
 * @throws 专用模型不存在/不匹配时抛出错误
 */
export function resolveDedicatedModelEntryId(route: ExtractionRoute): string {
  const modelId = (route.modelId ?? '').trim();
  const provider = (route.provider ?? '').trim();
  if (!provider) {
    return modelId;
  }
  // info 从 IDE 设置根快照读取模型条目验证 provider/model 组合
  const snapshot = readKnowledgeSettingsRootSnapshot();
  const models = snapshot.models as { entries?: unknown } | undefined;
  const entries: ModelEntryLike[] = Array.isArray(models?.entries)
    ? (models.entries as ModelEntryLike[])
    : [];
  const match = entries.find(
    (entry) => entry.id === modelId && entry.providerId === provider,
  );
  if (!match) {
    throw new Error(`专用回写模型不可用: ${provider}/${modelId}`);
  }
  return modelId;
}

/**
 * 调用独立回写提取模型并返回文本
 * @param request 调用入参
 * @returns 模型原始文本（交给解析器做严格 JSON 校验）
 */
export async function callWritebackExtractionModel(
  request: WritebackModelRequest,
): Promise<string> {
  // info 先验证专用路由（未配置专用模型时跳过）
  const entryId = resolveDedicatedModelEntryId(request.route);
  // info 延迟加载重依赖主对话模块，避免纯单测加载 Electron 链
  const ideChatModule = await import('../../chat/ideChatService');
  // info 解析当前生效模型运行时配置（缺省回退默认模型）
  const resolution = ideChatModule.resolveIdeModelRuntimeConfig(
    entryId || undefined,
    request.threadId,
  );
  if (!resolution.ok) {
    throw new Error(`回写模型不可用: ${resolution.error}`);
  }
  // info 独立非流式调用，温度 0 提高结构化输出稳定性
  const result = await generateText({
    model: createLanguageModel(resolution.config),
    system: request.system,
    prompt: request.prompt,
    maxOutputTokens: request.maxOutputTokens ?? 4096,
    temperature: 0,
    ...(request.signal ? { abortSignal: request.signal } : {}),
  });
  return result.text;
}
