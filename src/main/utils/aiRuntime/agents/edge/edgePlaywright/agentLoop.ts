// info agentLoop.ts：Edge 浏览器模型操作新自循环（VS Code 架构，标准 tool-call 直调 10 工具）
// info 定位：每轮注入页面观察 → AI SDK streamText 标准工具调用 → F36 审批链 → 直到完成/ask_user/50 步上限。
// info 复用 aiRuntime 基建（createToolAdapter 审批注入 + adaptChatStream 流映射），模型循环结束后释放会话。

import { stepCountIs, streamText } from 'ai';
import type { LanguageModel } from 'ai';
import { aiLogger } from '../../../../logger';
import type { AiRuntimeCore } from '../../../core/AiRuntimeCore';
import { getAiRuntimeCore } from '../../../core/AiRuntimeCore';
import type { EdgeChatParams, EdgeChatSseEvent } from '../types';
import { resolveRuntimeConfigForAccount } from '../../../core/resolveAIAssistantRuntimeConfig';
import { assembleSystemPrompt } from '../../../core/promptAssembler';
import { prepareRuntime } from '../../../core/prepareRuntime';
import { createProviderCompatContext } from '../../../compat/providerCompatRegistry';
import { createToolAdapter } from '../../../core/toolAdapter';
import { applyEdgePermissionMode } from './permissionMode';
import { getStreamManager } from '../../../core/stream';
import { collectStreamResult } from '../../../core/streamCollector';
import { adaptChatStream } from '../../../core/chatStreamAdapter';
import { buildEdgePlaywrightSystemPrompt } from './promptTemplates';
import type { EdgeNetworkFilterLike } from './types';
import type { EdgePlaywrightServiceLike } from './tools/types';
import { createEdgeBrowserTools } from './tools';
import { buildSharedPagesContext, formatSummary } from './tools/types';
import { getElementContext, formatElementContext } from './elementContext';
import { getEdgeViewElementResolver } from './edgePlaywrightWire';
import { getEdgeViewRegistry } from './edgeViewRegistry';
import { EdgeSharingState } from './types';
import { shouldResetStepBudget } from './stepBudget';

// info 单次任务最大步数上限
export const EDGE_PLAYWRIGHT_MAX_STEPS = 50;
// info LLM 流式响应超时（120s，防止 Provider 静默挂起）
const LLM_STREAM_TIMEOUT_MS = 120_000;
// info 同工具连续重复告警阈值（page_read_page 为只读观察，不计入）
const REPEAT_TOOL_LIMIT = 3;
// info 可重复的观察类工具（不计入重复告警）
const BENIGN_REPEAT_TOOLS = new Set(['page_read_page']);

// info 自循环依赖：注入服务与网络过滤器（便于挂载与测试）
export interface EdgePlaywrightLoopDeps {
  // info Playwright 服务（getSummary/tools invoke/deferred/dialog/dispose）
  readonly service: EdgePlaywrightServiceLike;
  // info 网络过滤（可选；缺省时工具层空列表=全拒绝的安全默认）
  readonly networkFilter?: EdgeNetworkFilterLike;
}

// info 同会话连续多次进入循环时累计的步数（跨越本轮 streamText 内部工具步与后续 continue 轮次）
const cumulativeStepByConversation = new Map<string, number>();

// info Edge 新自循环
// info @param params Edge 对话参数（含消息/历史/会话/当前 tab）
// info @param deps 服务与网络过滤器依赖
// info @returns EdgeChatSseEvent 异步迭代器（供 wrapEdgeChatWithSession 消费）
export async function* runEdgePlaywrightLoop(
  params: EdgeChatParams,
  deps: EdgePlaywrightLoopDeps,
): AsyncIterable<EdgeChatSseEvent> {
  const conversationId = params.conversationId ?? 'default';
  const viewId = params.tabId ?? conversationId;
  const core: AiRuntimeCore = getAiRuntimeCore();
  const streamManager = getStreamManager();
  const abortSignal = params.signal;

  // info 运行时准备（MCP 同步 + Skills 加载）
  await prepareRuntime();

  // info 当前会话可见视图清单（wire 注入 registry 快照；供共享页面上下文与 page_open_page 复用检测）
  const listViews = () => {
    const registry = getEdgeViewRegistry();
    return registry
      .getAllViews()
      .filter((view) =>
        view.audiences.some((aud) => aud.sessionId === conversationId),
      )
      .map((view) => {
        const contents = view.webContents;
        return {
          tabId: view.tabId,
          url: contents.getURL() || 'about:blank',
          title: contents.getTitle() || '',
          shared:
            registry.getSharingState(view.tabId).state ===
            EdgeSharingState.Shared,
          // info 活动页提示：聚焦的 webContents 视为当前活动视图（对齐 VS Code (active)）
          active: contents.isFocused(),
        };
      });
  };

  // info 组装系统提示词（basePrompt + personality/skills/memory）
  // info 注入共享页面清单上下文（对齐 VS Code Browser Pages 上下文，模型无需先调工具即可感知共享页面）
  const sharedPagesContext = buildSharedPagesContext(
    listViews(),
    true,
    deps.networkFilter,
  );
  const basePrompt = buildEdgePlaywrightSystemPrompt(
    params.tabUrl,
    sharedPagesContext,
  );
  const systemPrompt = await assembleSystemPrompt({
    basePrompt,
    featureType: 'edge',
    userMessage: params.message ?? '',
    skillFilter: params.skillFilter,
  });

  // info 构建 10 工具并转换为 SDK ToolSet（createToolAdapter 注入 F36 审批 needsApproval）
  const browserTools = createEdgeBrowserTools({
    service: deps.service,
    networkFilter: deps.networkFilter,
    getConversationId: () => conversationId,
    getActiveViewId: () => viewId,
    // info 视图清单（供 page_open_page 同 host 复用检测与共享清单展示）
    listViews,
  });
  const toolSet = createToolAdapter(
    browserTools,
    undefined,
    undefined,
    conversationId,
  );
  // info Edge 权限模式注入：auto 全免审批 / explore 只读放行 / ask 维持原审批
  applyEdgePermissionMode(toolSet, params.permissionMode);

  // info 按模型名解析运行时配置覆盖
  const runtimeConfigOverride = params.modelId
    ? ((await resolveRuntimeConfigForAccount(params.modelId)) ?? undefined)
    : undefined;

  // info 注入首轮观察（页面概要 + 用户选中元素富上下文）
  // info P0: 观察调用必须限时且轻量——视图未就绪/ariaSnapshot 挂起时若无限等待，agent 会在
  // info 调用模型前卡死（现象：抽屉「正在连接服务器 / 长时间未响应」）。
  // info 首轮用 full=false（跳过 ariaSnapshot，仅取标题/URL/事件），更快且不易挂起；
  // info 完整快照由模型按需调用 page_read_page 获取。
  let observation = '';
  let lastAriaSnapshot: string | undefined;
  const OBSERVATION_TIMEOUT_MS = 15000;
  try {
    const summary = await Promise.race([
      deps.service.getSummary(conversationId, viewId, false),
      new Promise<never>((_, reject) =>
        setTimeout(
          () =>
            reject(new Error(`页面观察超时（>${OBSERVATION_TIMEOUT_MS}ms）`)),
          OBSERVATION_TIMEOUT_MS,
        ),
      ),
    ]);
    observation = formatSummary(summary);
    lastAriaSnapshot = summary.ariaSnapshot;
  } catch (err) {
    aiLogger.warn(
      `[edge-loop] 获取页面观察失败: ${err instanceof Error ? err.message : String(err)}`,
    );
    observation = '(无法获取当前页面观察，可先尝试 page_open_page 打开页面)';
  }

  // info 用户选中元素接入：前端拾取元素携带 selector，经 resolver 跨 frame 提取富上下文，
  // info 追加到首轮观察，让模型感知用户关心的元素（ref/htmlPath/样式/位置），可据此定向操作。
  const selectedSelector = params.elementContext?.selector;
  if (typeof selectedSelector === 'string' && selectedSelector.length > 0) {
    try {
      const elementContext = await getElementContext(
        getEdgeViewElementResolver(),
        viewId,
        { selector: selectedSelector },
      );
      const elementBlock =
        `【用户选中元素】\n${formatElementContext(elementContext)}\n` +
        '（上述为前端选中的页面元素；如需操作请优先使用其中的引用 ref：page_click_element / page_type_in_page 等工具）';
      observation = observation
        ? `${observation}\n\n${elementBlock}`
        : elementBlock;
    } catch (err) {
      aiLogger.warn(
        `[edge-loop] 用户选中元素上下文提取失败（降级为仅使用页面观察）: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // info 步数 / 重复 / 页面变化检测状态
  let stepCount = cumulativeStepByConversation.get(conversationId) ?? 0;
  let lastToolName: string | undefined;
  let repeatCount = 0;
  let repeatWarned = false;
  let sawActionableTool = false;
  // info 本轮是否发生审批挂起（tool-approval-request）：
  // info 对齐 VS Code onDidDisposeSession 语义——资源/预算只在任务真正结束时释放；
  // info 审批挂起时任务未完成，必须保留累计步数供 continueConversation 恢复后继续，
  // info 否则 continue 每轮重置预算，50 步上限可被审批轮次绕过
  let sawApprovalRequest = false;
  // info 步数上限是否已触发（触发后结束本轮，跳过后续处理）
  let stepLimitReached = false;

  const llmTimeoutController = new AbortController();
  const llmTimer = setTimeout(
    () => llmTimeoutController.abort(),
    LLM_STREAM_TIMEOUT_MS,
  );
  llmTimer.unref?.();
  const combinedAbort = abortSignal
    ? AbortSignal.any([abortSignal, llmTimeoutController.signal])
    : llmTimeoutController.signal;

  let streamResult: Awaited<ReturnType<typeof streamText>> | undefined;
  try {
    // info 历史消息 + 首轮观察 + 当前用户消息
    const rc = runtimeConfigOverride ?? (await core.resolveRuntimeConfig());
    const compatContext = createProviderCompatContext(rc);
    const llmModel: LanguageModel = core.createModel({ ...rc, compatContext });

    const streamParams: Parameters<typeof streamText>[0] = {
      model: llmModel,
      system: systemPrompt,
      messages: [
        ...(params.history ?? []).map((h) => ({
          role: (h.role === 'assistant' ? 'assistant' : 'user') as
            'assistant' | 'user',
          content: h.content,
        })),
        ...(observation
          ? [
              {
                role: 'user' as const,
                content: `【当前页面观察】\n${observation}`,
              },
            ]
          : []),
        { role: 'user' as const, content: params.message ?? '' },
      ],
      tools: toolSet,
      // info 多步自循环：工具执行后 SDK 自动携带结果续轮，直到模型给出最终回答或步数耗尽
      // info （缺省 stopWhen 仅单步 —— 工具调用后即结束且无 done 广播，话题状态会永久悬挂）
      stopWhen: stepCountIs(EDGE_PLAYWRIGHT_MAX_STEPS),
      abortSignal: combinedAbort,
      maxRetries: 3,
      ...(params.temperature !== undefined
        ? { temperature: params.temperature }
        : {}),
      ...(params.maxTokens !== undefined
        ? { maxOutputTokens: params.maxTokens }
        : {}),
    };

    streamResult = streamText(streamParams);

    // info 消费流：把 SDK part 映射为 EdgeChatSseEvent 并逐条 yield
    for await (const event of adaptChatStream(
      streamResult,
      { signal: combinedAbort, idleTimeoutMs: LLM_STREAM_TIMEOUT_MS },
      { text: '' },
    )) {
      // info 工具调用步数统计 + 同工具连续重复告警
      if (event.type === 'tool-call') {
        stepCount += 1;
        if (!BENIGN_REPEAT_TOOLS.has(event.toolName)) {
          if (event.toolName === lastToolName) {
            repeatCount += 1;
          } else {
            repeatCount = 1;
          }
          lastToolName = event.toolName;
          sawActionableTool = true;
          if (repeatCount >= REPEAT_TOOL_LIMIT && !repeatWarned) {
            repeatWarned = true;
            yield {
              type: 'text-delta',
              content: `\n[提示] 已连续 ${REPEAT_TOOL_LIMIT} 次调用同一工具「${event.toolName}」，请基于最新页面观察调整策略，避免无效重复操作。\n`,
            };
          }
        }
      } else if (event.type === 'tool-approval-request') {
        // info 审批挂起标记：本轮模型触发了需用户确认的动作，任务尚未完成
        sawApprovalRequest = true;
      }
      yield event;
      // info 步数上限：最后一步工具调用已交付执行后结束本轮，避免无限循环
      if (stepCount >= EDGE_PLAYWRIGHT_MAX_STEPS) {
        stepLimitReached = true;
        yield {
          type: 'text-delta',
          content: `\n[提示] 已达到本任务最大步数上限（${EDGE_PLAYWRIGHT_MAX_STEPS}），已停止继续执行。\n`,
        };
        break;
      }
    }
    cumulativeStepByConversation.set(conversationId, stepCount);

    if (stepLimitReached) {
      // info 步数上限终止：跳过页面变化检测，直接广播完成并结束本轮
      // info 任务终止 → 清理步数预算（shouldResetStepBudget 判定）
      if (shouldResetStepBudget(true, '', sawApprovalRequest)) {
        cumulativeStepByConversation.delete(conversationId);
      }
      streamManager.broadcastDone(conversationId, {
        topicId: conversationId,
        executionId: 'default',
        finalMessage: { role: 'assistant', content: '' },
      });
      yield { type: 'done', finishReason: 'length' };
      return;
    }

    // info 页面变化检测：存在动作工具但观察快照与动作前一致 → 提示可能未生效
    const collect = await collectStreamResult(streamResult);
    if (collect.finishReason === 'stop' || collect.finishReason === 'length') {
      if (sawActionableTool && lastAriaSnapshot !== undefined) {
        try {
          const fresh = await deps.service.getSummary(
            conversationId,
            viewId,
            true,
          );
          if (fresh.ariaSnapshot === lastAriaSnapshot) {
            yield {
              type: 'text-delta',
              content:
                '\n[提示] 页面可访问性快照在操作后未发生变化，最近的动作可能未生效，请重新观察并调整。\n',
            };
          }
        } catch {
          /* 观察失败时忽略该提示 */
        }
      }
      // info 正常完成：广播并返回 done（任务结束，清理累计步数预算）
      if (
        shouldResetStepBudget(
          stepLimitReached,
          collect.finishReason,
          sawApprovalRequest,
        )
      ) {
        cumulativeStepByConversation.delete(conversationId);
      }
      streamManager.broadcastDone(conversationId, {
        topicId: conversationId,
        executionId: 'default',
        finalMessage: { role: 'assistant', content: '' },
      });
      yield { type: 'done', finishReason: collect.finishReason };
      return;
    }

    // info 其余 finishReason（error/tool-calls/other 等）：必须显式广播 done 并结束本轮，
    // info fix：此前非 stop/length 结束时不 yield done，前端 SSE 流静默终止、话题状态悬挂
    aiLogger.warn(
      `[edge-loop] 循环以 finishReason=${collect.finishReason} 结束，显式广播完成`,
    );
    // info 清理步数预算仅在任务真正终止时：审批挂起（tool-approval-request）时任务未完成，
    // info 保留累计值供 continueConversation 恢复后继续（对齐 VS Code 会话结束才释放资源）
    if (
      shouldResetStepBudget(
        stepLimitReached,
        collect.finishReason,
        sawApprovalRequest,
      )
    ) {
      cumulativeStepByConversation.delete(conversationId);
    } else {
      aiLogger.info(
        `[edge-loop] 审批挂起，保留步数预算 ${stepCount}/${EDGE_PLAYWRIGHT_MAX_STEPS} 供恢复继续`,
      );
    }
    streamManager.broadcastDone(conversationId, {
      topicId: conversationId,
      executionId: 'default',
      finalMessage: { role: 'assistant', content: '' },
    });
    yield { type: 'done', finishReason: collect.finishReason };
    return;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    aiLogger.error(`[edge-loop] 循环异常: ${msg}`);
    yield {
      type: 'error',
      message: `浏览器操作失败: ${msg}`,
      code: 'EDGE_PLAYWRIGHT_LOOP_ERROR',
      retryable: true,
    };
    return;
  } finally {
    clearTimeout(llmTimer);
    // info 保留累计步数（跨审批轮次生效）：下次进入循环从上次累计值继续，防止每轮重置绕过步数上限
    cumulativeStepByConversation.set(conversationId, stepCount);
    // info 不在此每轮销毁会话：由 EdgePlaywrightService 的 30 分钟不活动清理回收，组级 CDP 连接得以跨轮复用
  }
}
