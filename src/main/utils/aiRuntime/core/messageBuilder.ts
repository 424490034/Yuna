import type { ModelMessage, ToolSet, UserContent, StopCondition } from 'ai';
import {
  ToolLoopAgent,
  type ToolLoopAgentSettings,
  type LanguageModel,
  stepCountIs,
} from 'ai';
import type { AiRuntimeStreamParams } from './types';
import type { HooksRunner } from '../../aiHelper/aiRuntime/core/hooks';
import { wrapToolsWithExecutionHooks } from './toolAdapter';
import { resolveLocalFileParts } from './fileProcessor';
import { resolveAttachments } from './messageAttachments';
import type { ModelCapabilities as RouterModelCapabilities } from './attachmentRouterTypes';
import { stripUnsupportedMedia } from './messageCapabilities';
import { fixMessages } from './messageRules';
import { getDeferredToolsSystemPrompt } from './deferredToolsPrompt';
import { createAiRepair } from './tools/repairToolCall';
import { META_TOOL_NAMES } from './tools/meta';
import { transformMessages, type TransformableMessage } from './transformMessagesCore';
import { aiLogger } from '../../logger';

// info 默认最大步数
export const DEFAULT_MAX_STEPS = 10;

// info 自定义停止条件：当前步骤没有工具调用时停止
// info 防止 ToolLoopAgent 在纯文本无工具调用时继续循环到 maxSteps
// info TD3: 类型收窄为 StopCondition<ToolSet>，与 AI SDK 签名一致
function hasNoToolCalls(): StopCondition<ToolSet> {
  return ({ steps }) => {
    if (steps.length === 0) return false;
    const lastStep = steps[steps.length - 1];
    return (lastStep.toolCalls?.length ?? 0) === 0;
  };
}

// info N6: 将用户消息内容归一化为 AI SDK 兼容格式
// info 字符串直接透传；数组中的 TextPart/ImagePart/FilePart 按 AI SDK 格式构建
// info 返回 UserContent 类型（比 ModelMessage['content'] 更窄，避免 user 消息类型抱怨）
function normalizeUserContent(
  content: AiRuntimeStreamParams['userMessage'],
): UserContent {
  if (typeof content === 'string') {
    return content;
  }

  // info 数组形式：直接透传（UserMessageContent 已约束为 TextPart|ImagePart|FilePart）
  return content;
}

// info N7: 组装系统提示词 — 支持变量替换 + 延迟工具清单注入
// info 变量格式：{{variableName}}，从 params.requestContext 中取值
function assembleSystemPrompt(
  basePrompt: string,
  params: AiRuntimeStreamParams,
): string {
  let result = basePrompt;

  // info N7: 变量替换 — 从 requestContext 中填充 {{var}} 占位符
  if (params.requestContext) {
    for (const [key, value] of Object.entries(params.requestContext)) {
      const placeholder = `{{${key}}}`;
      if (result.includes(placeholder)) {
        result = result.replaceAll(
          placeholder,
          typeof value === 'string' ? value : JSON.stringify(value),
        );
      }
    }
  }

  // info D4: 延迟工具清单注入 — 非空时追加到系统提示词末尾
  // info 告知模型有哪些工具被延迟曝光，可用 tool_search 发现、tool_invoke 调用
  // info 避免无延迟工具时浪费 token
  if (params.deferredToolEntries && params.deferredToolEntries.length > 0) {
    const deferredPrompt = getDeferredToolsSystemPrompt(
      params.deferredToolEntries,
    );
    if (deferredPrompt) {
      result = `${result}\n\n${deferredPrompt}`;
    }
  }

  return result;
}

// info P0-G: contextMessages 卫生清洗 — 过滤空 content、合并连续同 role、校验 tool-call/tool-result 配对
// info 避免 AI SDK 对孤儿 tool-result / 空 content 消息报错
function sanitizeContextMessages(messages: ModelMessage[]): ModelMessage[] {
  if (messages.length === 0) return [];

  // info 步骤 1：过滤空 content
  const filtered = messages.filter((msg) => {
    if (msg.content === undefined || msg.content === null) return false;
    if (typeof msg.content === 'string') return msg.content.length > 0;
    if (Array.isArray(msg.content)) return msg.content.length > 0;
    return true;
  });

  // info 步骤 2：合并连续同 role 的 user/assistant 消息（仅文本，避免破坏 tool-call 结构）
  const merged: ModelMessage[] = [];
  for (const msg of filtered) {
    const last = merged[merged.length - 1];
    if (
      last &&
      last.role === msg.role &&
      (msg.role === 'user' || msg.role === 'assistant') &&
      typeof last.content === 'string' &&
      typeof msg.content === 'string'
    ) {
      // info 合并文本：避免 SDK 因连续同 role 报错
      merged[merged.length - 1] = {
        ...last,
        content: last.content + '\n\n' + msg.content,
      } as ModelMessage;
    } else {
      merged.push(msg);
    }
  }

  // info 步骤 3：tool-call/tool-result 配对校验 — 移除孤儿 tool-result（无对应 tool-call 的）
  // info AI SDK 对孤儿 tool-result 会抛 "tool-result without preceding tool-call" 错误
  const seenToolCallIds = new Set<string>();
  const result: ModelMessage[] = [];
  for (const msg of merged) {
    if (Array.isArray(msg.content)) {
      // info 收集本条消息中的 toolCallId（来自 tool-call part）
      for (const part of msg.content as unknown[]) {
        const p = part as { type?: string; toolCallId?: string; id?: string };
        if (p.type === 'tool-call' && (p.toolCallId ?? p.id)) {
          seenToolCallIds.add(p.toolCallId ?? p.id ?? '');
        }
      }
      // info 过滤掉没有对应 tool-call 的 tool-result part
      const filteredParts = (msg.content as unknown[]).filter((part) => {
        const p = part as { type?: string; toolCallId?: string };
        if (p.type !== 'tool-result') return true;
        const tcId = p.toolCallId ?? '';
        return tcId === '' || seenToolCallIds.has(tcId);
      });
      // info 若过滤后 part 为空，跳过整条消息
      if (filteredParts.length === 0) continue;
      result.push({
        ...msg,
        content: filteredParts as unknown,
      } as ModelMessage);
    } else {
      result.push(msg);
    }
  }

  return result;
}

// info 根据参数构建消息列表
// info P0-C: 异步入口 — 多模态 part 中的本地文件路径需读取为 data URL 内联

// info 请求前历史变换：重复 id 保留最后一条、缺 id 生成稳定 id、保持顺序
// info 变换后剔除内部 id，保持 provider 线格式不变；工具配对由后续卫生清洗兜底
function transformContextMessages(messages: ModelMessage[]): ModelMessage[] {
  if (messages.length === 0) return messages;
  const transformable = messages.map((message) => {
    const carrier = message as { id?: unknown };
    const id = typeof carrier.id === 'string' && carrier.id.trim() ? carrier.id : undefined;
    return { ...message, ...(id ? { id } : {}) } as ModelMessage & TransformableMessage;
  });
  const result = transformMessages(transformable);
  if (result.dedupedCount > 0) {
    aiLogger.info(
      `[ai-runtime] 消息历史变换: deduped=${result.dedupedCount}, assignedId=${result.assignedIdCount}, ` +
        `in=${messages.length}, out=${result.messages.length}`,
    );
  } else if (result.assignedIdCount > 0) {
    // info 仅补 id 不改条数时降为 debug，避免每轮请求刷日志
    aiLogger.debug(
      `[ai-runtime] 消息历史补 id: assignedId=${result.assignedIdCount}, total=${messages.length}`,
    );
  }
  return result.messages.map((message) => {
    const clone: Record<string, unknown> = { ...message };
    delete clone.id;
    return clone as unknown as ModelMessage;
  });
}

// info 从运行时配置中提取附件路由所需的模型能力
function extractRouterCapabilities(
  params: AiRuntimeStreamParams,
): RouterModelCapabilities | undefined {
  // info 读取运行时配置覆盖中的模型能力（AiRuntimeCore 解析配置后注入到 runtimeConfigOverride）
  const caps = params.runtimeConfigOverride?.capabilities;
  if (!caps) return undefined;
  return {
    // info 视觉模型（supportsVision）视为支持图片与文件输入
    supportsImages: caps.supportsVision === true,
    supportsFiles: caps.supportsVision === true, // 视觉模型通常也支持文件
  };
}

/** 剔除历史变换用的内部 id，保持 provider 线格式 */
function stripMessageIds(list: ModelMessage[]): ModelMessage[] {
  return list.map((message) => {
    const copy: Record<string, unknown> = { ...message };
    delete copy.id;
    return copy as unknown as ModelMessage;
  });
}

export async function buildMessages(
  params: AiRuntimeStreamParams,
): Promise<ModelMessage[]> {
  const messages: ModelMessage[] = [];

  if (params.contextMessages && params.contextMessages.length > 0) {
    // info 请求前历史变换在卫生清洗之前执行：先按 id 去重补 id，再修复 tool 配对
    const transformed = transformContextMessages([...params.contextMessages]);
    // info P0-G: 走卫生清洗，避免空 content / 连续同 role / 孤儿 tool-result 导致 SDK 报错
    // info 历史变换生成的 id 仅用于去重，不能进入 provider 线格式
    messages.push(...stripMessageIds(sanitizeContextMessages(transformed)));
  }

  // info P0-C: 归一化 userMessage 为 UserContent
  const normalizedUserContent = normalizeUserContent(params.userMessage);

  // info 附件路由决策：根据模型能力决定原生发送还是 OCR/文档解析
  const routerCapabilities = extractRouterCapabilities(params);
  const routedUserContent = await resolveAttachments(
    normalizedUserContent,
    routerCapabilities,
    params.abortSignal,
  );

  // info P0-C: 把路由后的本地文件 part 内联为 data URL
  const resolvedUserContent = await resolveLocalFileParts(
    routedUserContent,
  );

  messages.push({
    role: 'user',
    content: resolvedUserContent as UserContent,
  });

  // info P0-C: 同时处理 contextMessages 中的本地文件（如历史图片消息）
  const fileResolved = await resolveMessageFileParts(messages);

  // info P0-1: 根据模型能力剥离不支持的媒体（历史消息从存储回放时未过滤，此处作为最后防线）
  const mediaStripped = routerCapabilities
    ? stripUnsupportedMedia(fileResolved, routerCapabilities)
    : fileResolved;

  // info P0-2: 消息序列规则修复（合并连续同角色、确保最后一条是 user，满足 provider 交替要求）
  return fixMessages(mediaStripped);
}

// info P0-C: 对所有数组 content 的消息做本地文件内联（内部辅助）
async function resolveMessageFileParts(
  messages: ModelMessage[],
): Promise<ModelMessage[]> {
  const result: ModelMessage[] = [];
  for (const msg of messages) {
    if (Array.isArray(msg.content)) {
      const resolved = await resolveLocalFileParts(msg.content);
      result.push({ ...msg, content: resolved as unknown } as ModelMessage);
    } else {
      result.push(msg);
    }
  }
  return result;
}

// info N7: 组装系统提示词的对外接口（供 createAgent 使用）
export function buildSystemPrompt(params: AiRuntimeStreamParams): string {
  return assembleSystemPrompt(params.systemPrompt, params);
}

// info N16: 构建 stopWhen 条件列表
// info 默认：stepCountIs(maxSteps) + hasNoToolCalls()
// info 可选：maxToolCalls 工具调用次数上限 + customStopWhen（Edge 等场景注入额外停止条件）
// info TD3: 类型收窄 any[] → StopCondition<ToolSet>[]，消除 any 用法
function buildStopWhenConditions(
  params: AiRuntimeStreamParams,
): StopCondition<ToolSet>[] {
  const conditions: StopCondition<ToolSet>[] = [
    stepCountIs(params.maxSteps ?? DEFAULT_MAX_STEPS),
    hasNoToolCalls(),
  ];

  // info N16: 最大工具调用次数限制
  if (params.maxToolCalls !== undefined && params.maxToolCalls > 0) {
    const maxCalls = params.maxToolCalls;
    conditions.push(({ steps }) => {
      const totalToolCalls = steps.reduce(
        (sum, step) => sum + (step.toolCalls?.length ?? 0),
        0,
      );
      return totalToolCalls >= maxCalls;
    });
  }

  // info F37 Edge 重构：Feature 注入的自定义停止条件（如检测 done 动作终止 loop）
  // info 终端不传 → 无额外条件（行为不变）
  if (params.customStopWhen && params.customStopWhen.length > 0) {
    conditions.push(...params.customStopWhen);
  }

  return conditions;
}

// info N18: 按 activeTools 名称过滤 ToolSet
// info 始终保留 meta-tools 四件套（作为延迟工具发现入口）
function filterToolsByActiveNames(
  tools: ToolSet,
  activeNames?: string[],
): ToolSet {
  if (!activeNames || activeNames.length === 0) {
    return tools;
  }

  // info 始终保留 meta-tools — 使用 META_TOOL_NAMES 集合替换硬编码（消除重复定义）
  // info META_TOOL_NAMES 包含 tool_search/tool_inspect/tool_invoke/tool_exec 全部 4 个 meta-tool
  const activeSet = new Set(activeNames);
  for (const metaName of META_TOOL_NAMES) {
    activeSet.add(metaName);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const filtered: Record<string, any> = {};
  for (const [name, tool] of Object.entries(tools)) {
    if (activeSet.has(name)) {
      filtered[name] = tool;
    }
  }
  return filtered as ToolSet;
}

// info 构建 Agent 设置（生成参数在 Agent 创建时传递）
// info 温度、Top-P、最大 Token 数、推理力度在 Agent 创建时设置，而非 stream() 调用时
// info hooks.prepareStep / onStepFinish / onFinish 透传至 AI SDK ToolLoopAgent
export function buildAgentSettings(
  model: LanguageModel,
  params: AiRuntimeStreamParams,
  hooks?: HooksRunner,
): ToolLoopAgentSettings<never, ToolSet, never> {
  // info F14: 为所有工具的 execute 包装 onToolExecutionStart/End 钩子
  // info  Agent.ts:63 — wrapToolsWithExecutionHooks(params.tools, hooks)
  const wrappedTools = hooks
    ? wrapToolsWithExecutionHooks(
        params.tools as Record<string, unknown>,
        hooks,
      )
    : params.tools;

  // info N18: 按 activeTools 过滤工具子集（始终保留 meta-tools）
  const finalTools = filterToolsByActiveNames(
    wrappedTools as ToolSet,
    params.activeTools,
  );

  const settings: ToolLoopAgentSettings<never, ToolSet, never> = {
    model,
    // info N7: 通过 assembleSystemPrompt 组装（含变量替换）
    instructions: buildSystemPrompt(params),
    tools: finalTools,
    stopWhen: buildStopWhenConditions(params),
    // info P0-4: experimental_repairToolCall — 参数 schema 校验失败时用同模型 generateText 修回
    // info 仅 InvalidToolInputError 时介入，单次不重试，失败返回 null 走原生错误流
    experimental_repairToolCall: createAiRepair({
      model,
      ...(params.abortSignal ? { abortSignal: params.abortSignal } : {}),
    }),
    // info P1-3: experimental_context — 将 RequestContext 透传到工具 execute options
    // info 工具可通过 options.experimental_context 读取 requestId/conversationId 等请求级变量
    // info 作为 runWithRequestContext(AsyncLocalStorage) 的 SDK 原生补充，两者保持兼容
    // info experimental_context: opts.context
    // info W-1 修复：与 requestContext.ts:20 的空对象判定保持一致
    // info   requestContext.ts 用 Object.keys().length === 0 跳过 AsyncLocalStorage 注入
    // info   此处用同条件跳过 experimental_context 注入，避免两通道在空对象场景下行为分叉
    ...(params.requestContext && Object.keys(params.requestContext).length > 0
      ? { experimental_context: params.requestContext }
      : {}),
  };

  // info F14: 传递 hooks 到 Agent settings
  // info F37 Edge 重构：外部 prepareStep（params.prepareStep）与 hooks.getPrepareStep() 串联
  // info P2-1: 串联语义 composeHooks.chainPrepareStep
  // info   - messages 向前传递：下游 prepareStep 能看到上游对 messages 的修改
  // info   - 其他 key（model/system/toolChoice/...）shallow-merge last-wins
  // info   - 上游返回 undefined / null 时跳过其 messages 透传，仅当有返回值才合并
  // info 终端不传 params.prepareStep → 仅用 hooks.getPrepareStep()（行为不变）
  // info DRY 提示：本段与 HooksRunner.chainPrepareStep（HooksRunner.ts:170-191）为同语义双特化实现
  // info   因 HooksRunner 已构造完成无法追加 hookPart，此处特化把 external + hooks 当 2-part 链跑
  // info   未来 HooksRunner.chainPrepareStep 若调整语义（如深合并 messages），此处需同步
  const externalPrepareStep = params.prepareStep;
  if (hooks) {
    const hooksPrepareStep = hooks.getPrepareStep();
    if (externalPrepareStep && hooksPrepareStep) {
      settings.prepareStep = async (options) => {
        // info 链路：external → hooks，messages 在两者间透传
        let mutated = options;
        let merged: Record<string, unknown> | undefined;
        const externalResult = await externalPrepareStep(mutated);
        if (externalResult) {
          merged = { ...externalResult };
          if (externalResult.messages) {
            mutated = { ...mutated, messages: externalResult.messages };
          }
        }
        const hooksResult = await hooksPrepareStep(mutated);
        if (hooksResult) {
          merged = { ...merged, ...hooksResult };
        }
        return merged as
          Awaited<ReturnType<typeof hooksPrepareStep>> | undefined;
      };
    } else if (externalPrepareStep) {
      settings.prepareStep = externalPrepareStep;
    } else if (hooksPrepareStep) {
      settings.prepareStep = hooksPrepareStep;
    }
  } else if (externalPrepareStep) {
    settings.prepareStep = externalPrepareStep;
  }

  // info P0-3: 透传 provider-specific options（gateway converter 产出，已含各 provider 的 thinking/reasoning 映射）
  // info 未提供时回退到 reasoningEffort 的 openai 格式分支（行为不变）
  if (params.providerOptions) {
    settings.providerOptions = params.providerOptions;
  } else if (params.reasoningEffort !== undefined) {
    settings.providerOptions = {
      openai: {
        reasoningEffort: params.reasoningEffort,
      },
    };
  }

  // info 传递温度参数（0-2，控制生成随机性）
  if (params.temperature !== undefined) {
    settings.temperature = params.temperature;
  }

  // info C-P1-2: 传递工具选择策略（网关 tool_choice 参数映射而来）
  if (params.toolChoice !== undefined) {
    settings.toolChoice = params.toolChoice;
  }

  // info 传递 Top-P 采样参数（0-1，核采样阈值）
  if (params.topP !== undefined) {
    settings.topP = params.topP;
  }

  // info 传递最大输出 Token 数（AI SDK v6 字段名为 maxOutputTokens）
  if (params.maxTokens !== undefined) {
    settings.maxOutputTokens = params.maxTokens;
  }

  // info N16: 传递停止序列
  if (params.stopSequences && params.stopSequences.length > 0) {
    settings.stopSequences = params.stopSequences;
  }

  // info P0-I: 传递重试次数（AI SDK v6 内置 HTTP 429/5xx 指数退避重试）
  // info 默认 3 次，平衡可靠性与用户体验；设置 0 以禁用重试
  settings.maxRetries = params.maxRetries ?? 3;

  // info P0-OTel: 注入 telemetry 配置（dev-only 启用 tracing）
  // info 未提供时为 undefined，AI SDK 行为不变（禁用 tracing）
  settings.experimental_telemetry = params.telemetry;

  return settings;
}

// info 创建 ToolLoopAgent 实例
// info hooks.onStepFinish 和 hooks.onFinish 通过 stream() 调用时传递
export function createAgent(
  model: LanguageModel,
  params: AiRuntimeStreamParams,
  hooks?: HooksRunner,
): ToolLoopAgent {
  return new ToolLoopAgent(buildAgentSettings(model, params, hooks));
}
