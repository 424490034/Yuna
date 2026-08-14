// info Edge 浏览器智能体自循环（page-agent 模式，多 tab 支持）
// info observe→think→act 自循环，每一步并行感知所有可访问 tab，模型指定目标 tab 操作
// info 当前 tab 始终保留（不切换），后台 tab 可并行感知和操作

import { streamText, tool } from 'ai';
import type { LanguageModel } from 'ai';
import { aiLogger } from '../../logger';
import type { AiRuntimeCore } from '../core/AiRuntimeCore';
import { getAiRuntimeCore } from '../core/AiRuntimeCore';
import type { EdgeChatParams, EdgeChatSseEvent } from '../agents/edge/types';
import {
  filesToImageParts,
  buildAttachmentManifest,
  assembleMultimodalContent,
} from '../agents/shared/fileUtils';
import type { AIAssistantRuntimeConfig } from '../core/types';
import { AiRuntimeError } from '../core/types';
import { resolveRuntimeConfigForAccount } from '../core/resolveAIAssistantRuntimeConfig';
import { buildEdgeSystemPrompt } from '../agents/edge/edgePrompt';
// info 统一提示词组装器（personality → basePrompt → skills → memory）
import { assembleSystemPrompt } from '../core/promptAssembler';
import { getEdgeAiTools } from '../agents/edge/edgeTools';
import * as z from 'zod';
import { agentStepSchema } from '../agents/edge/pageActionTools/pageActionSchemas';
import { getEdgeIpcBridge } from '../agents/edge/edgeIpcBridge';
import { formatElementContext } from '../agents/edge/elementContextFormatter';
import { createProviderCompatContext } from '../compat/providerCompatRegistry';
import { runWithRequestContext } from '../core/requestContext';
// info F41: AutoPilot 桥接（替代 PageControllerBridge，提供 Playwright 级 DOM 操作 + 快照引擎）
import { autoPilotBridge } from '../agents/edge/autoPilotBridge';
// info F41: 快照变化检测（fingerprint 比对 + 无效点击识别）
import {
  detectSnapshotChange,
  isIneffectiveClick,
} from '../agents/edge/autopilotHelpers';
import { listTools } from '../core/toolAdapter';
import { prepareRuntime } from '../core/prepareRuntime';
import { getStreamManager } from '../core/stream';
import type { ChatChunk } from '../core/stream';

// info Edge 智能体最大执行步数（导出供 EdgeAiAgent.ts 共享，避免硬编码不一致）
export const EDGE_MAX_STEPS = 50;
const MAX_STEPS = EDGE_MAX_STEPS;
const MAX_TOTAL_SCROLLS = 10; // info 连续滚动上限：超过后拦截 scroll 动作，防止无限滚动

// info 可取消的等待函数（对齐 page-agent waitFor，支持 abortSignal）
function cancellableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(
        signal.reason instanceof Error
          ? signal.reason
          : new DOMException('Aborted', 'AbortError'),
      );
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(
        signal?.reason instanceof Error
          ? signal.reason
          : new DOMException('Aborted', 'AbortError'),
      );
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// info 构建 AgentOutput 宏工具 schema（对齐 page-agent MacroTool）
// info 模型通过 tool_choice 被强制输出此工具，保证结构化（所有模型兼容）
// info AgentOutput 宏工具：使用 Zod union 强类型化 action 字段（对齐 page-agent packMacroTool）
// info agentStepSchema 已含反思字段 + 12 动作 union，SDK 自动转换为 JSON Schema 发给模型
function buildAgentOutputTool() {
  return tool({
    description:
      '每步必须调用此工具输出下一步动作。action 是 {动作名: {参数}} 格式的对象。',
    inputSchema: agentStepSchema,
    execute: async (input: unknown) => JSON.stringify(input),
  });
}

// info dispatch 映射
const TOOL_DISPATCH: Record<
  string,
  (args: Record<string, unknown>) => Promise<string>
> = {};

function initDispatch(): void {
  if (Object.keys(TOOL_DISPATCH).length > 0) return;
  const allTools = [...getEdgeAiTools(), ...listTools()];
  for (const tool of allTools) {
    if (!TOOL_DISPATCH[tool.name]) {
      TOOL_DISPATCH[tool.name] = async (args: Record<string, unknown>) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const result = await (tool as any).execute(args);
        return typeof result === 'string'
          ? result
          : JSON.stringify(result, null, 2);
      };
    }
  }
  aiLogger.info(
    `[edge-agent] dispatch 加载: ${Object.keys(TOOL_DISPATCH).length} 个工具`,
  );
}

// info 同 conversation 重入互斥锁（I1 修复）
// info 新请求到来时 abort 同 conversationId 的旧运行，避免并发交叉污染 tab 状态
const conversationRunMap = new Map<string, AbortController>();

export async function* runEdgePageAgent(
  params: EdgeChatParams,
): AsyncIterable<EdgeChatSseEvent> {
  const conversationId = params.conversationId ?? 'default';
  const streamManager = getStreamManager();

  // info 互斥：abort 同 conversationId 的旧运行（防止并发交叉污染）
  const prevController = conversationRunMap.get(conversationId);
  if (prevController) {
    aiLogger.info(`[edge-agent] 检测到重入，终止旧运行: ${conversationId}`);
    prevController.abort();
    conversationRunMap.delete(conversationId);
  }
  // info 创建本运行的 AbortController，组合外部 signal
  const mutexController = new AbortController();
  conversationRunMap.set(conversationId, mutexController);
  // info 外部 signal（用户取消）传播到 mutexController
  if (params.signal) {
    if (params.signal.aborted) {
      mutexController.abort();
    } else {
      params.signal.addEventListener('abort', () => mutexController.abort(), {
        once: true,
      });
    }
  }
  // info 注入组合后的 abortSignal（替换原始 params.signal）
  const innerParams = { ...params, signal: mutexController.signal };

  try {
    for await (const event of runEdgePageAgentInner(innerParams)) {
      // info StreamManager 旁路广播（对齐终端 AI：每个事件广播到 IPC 监听器）
      streamManager.broadcastChunk(conversationId, 'default', {
        topicId: conversationId,
        executionId: 'default',
        chunk: event as ChatChunk,
      });
      yield event;

      // info done/error 时广播结束
      if (event.type === 'done') {
        streamManager.broadcastDone(conversationId, {
          topicId: conversationId,
          executionId: 'default',
          finalMessage: { role: 'assistant', content: '' },
        });
      } else if (event.type === 'error') {
        // info 从 SSE error 事件中提取结构化字段，保留 AiRuntimeError 分类信息
        const runtimeErr = new Error(event.message);
        streamManager.broadcastError(conversationId, {
          topicId: conversationId,
          executionId: 'default',
          error: runtimeErr,
          errorCode: event.code,
          statusCode: event.statusCode,
          retryable: event.retryable,
          retryAfterMs: event.retryAfterMs,
        });
      }
    }
  } catch (err) {
    aiLogger.error(`[edge-agent] 未捕获: ${String(err)}`);
    // info 从 AiRuntimeError 提取结构化字段
    const runtimeError = err instanceof AiRuntimeError ? err : null;
    const errorCode = runtimeError?.code ?? 'UNCAUGHT_ERROR';
    const errorEvent = {
      type: 'error',
      message: `服务端异常: ${String(err)}`,
      code: errorCode,
      statusCode: runtimeError?.statusCode,
      retryable: runtimeError?.retryable,
      retryAfterMs: runtimeError?.retryAfterMs,
    } as EdgeChatSseEvent;
    streamManager.broadcastError(conversationId, {
      topicId: conversationId,
      executionId: 'default',
      error: err instanceof Error ? err : new Error(String(err)),
      errorCode,
      statusCode: runtimeError?.statusCode,
      retryable: runtimeError?.retryable,
      retryAfterMs: runtimeError?.retryAfterMs,
    });
    yield errorEvent;
  } finally {
    // info 清理互斥锁（允许同 conversationId 的后续运行）
    if (conversationRunMap.get(conversationId) === mutexController) {
      conversationRunMap.delete(conversationId);
    }
  }
}

async function* runEdgePageAgentInner(
  params: EdgeChatParams,
): AsyncIterable<EdgeChatSseEvent> {
  const core: AiRuntimeCore = getAiRuntimeCore();
  const conversationId = params.conversationId ?? 'default';
  // info 页面操作目标 Tab ID（解耦后与会话 ID 分离，运行时绑定当前活跃 Tab；回退兼容旧行为）
  let tabId = params.tabId ?? conversationId;
  // info F41 修复：自动同步 tabId 到实际注册的 session（前端可能未传入正确的 tabId）
  // info 当 tabId 不在任何已注册 session 中时，回退到第一个可用 session
  try {
    const sessions = getEdgeIpcBridge().getAllSessions();
    const sessionIds = new Set(sessions.map((s) => s.conversationId));
    if (!sessionIds.has(tabId) && sessions.length > 0) {
      const prevTabId = tabId;
      tabId = sessions[0].conversationId;
      aiLogger.info(
        `[edge-agent] tabId 自动同步: ${prevTabId} → ${tabId}`,
      );
    }
  } catch {
    /* 忽略 */
  }
  const startTime = Date.now();
  const abortSignal = params.signal;
  initDispatch();

  // info Fxx: 每次 AI 调用前准备运行时环境（MCP 同步 + Skills 加载）
  await prepareRuntime();

  // info StreamManager 旁路广播（对齐终端 AI：IPC 监听器实时接收事件）
  const streamManager = getStreamManager();
  streamManager.createExecution(conversationId, 'default');
  streamManager.updateStatus(conversationId, 'streaming');

  // info 统一组装系统提示词（personality → basePrompt → skills → memory）
  // info buildEdgeSystemPrompt 已包含 tabUrl 上下文 + skills 片段（通过 loadSkills 注入）
  // info assembleSystemPrompt 负责统一注入 personality/skills/memory，故 buildEdgeSystemPrompt 不再传 skills
  const basePrompt = await buildEdgeSystemPrompt(undefined, params.tabUrl);
  const systemPrompt = await assembleSystemPrompt({
    basePrompt,
    featureType: 'edge',
    userMessage: params.message ?? '',
    skillFilter: params.skillFilter,
  });
  const initialHistory = params.history ?? [];
  const stepHistory: Array<{
    // info 模型对上一步的评估（来自模型反思，对齐 page-agent evaluation_previous_goal）
    evaluation: string;
    // info 模型的跨步记忆（来自模型反思，对齐 page-agent memory）
    memory: string;
    // info 模型本步目标（来自模型反思，对齐 page-agent next_goal）
    nextGoal: string;
    eval: string;
    actionName: string;
    input: string;
    result: string;
  }> = [];
  const accessibleTabs = new Set<string>([tabId]);
  // info 导航检测（对齐 page-agent URL 变化 → waitFor(0.5) 稳定等待）
  let lastUrl = '';
  // info 按账户/模型名解析运行时配置覆盖（未指定 modelId 时为 undefined，使用默认配置）
  const runtimeConfigOverride: AIAssistantRuntimeConfig | undefined =
    params.modelId
      ? ((await resolveRuntimeConfigForAccount(params.modelId)) ?? undefined)
      : undefined;

  // === 多 tab 并行感知（使用 PageControllerBridge.getBrowserState 替代 IPC perceivePage）===
  async function observeAll(): Promise<string> {
    const bridge = getEdgeIpcBridge();

    // info 从 bridge 获取当前实际注册的 session（每次刷新，不累积过期 tabId）
    const activeSessions = new Set<string>();
    try {
      const allS = bridge.getAllSessions();
      for (const s of allS) activeSessions.add(s.conversationId);
      // info 重置 accessibleTabs 只保留当前活跃 session
      accessibleTabs.clear();
      for (const s of activeSessions) accessibleTabs.add(s);
      aiLogger.info(
        `[edge-agent] sessions: ${Array.from(activeSessions).join(', ')}`,
      );
    } catch {
      /* 忽略 */
    }

    const tabStates: string[] = [];
    // info 优先当前 tabId，再按活跃 session 列表排序
    const orderedTabs = [
      tabId,
      ...Array.from(activeSessions).filter((t) => t !== tabId),
    ].slice(0, 5);

    for (let i = 0; i < orderedTabs.length; i++) {
      const targetTabId = orderedTabs[i];

      // info 后台 tab 等待真实会话注册（1s × 最多 20 次），前端创建 webview 后 registerSession
      if (i > 0) {
        const ready = await bridge.waitForSessionReady(targetTabId);
        if (!ready) {
          tabStates.push(
            `【后台 tab: ${targetTabId.slice(0, 16)}…】\n页面暂不可用（注册超时）`,
          );
          continue;
        }
      }

      try {
        // info 获取目标 tab 的 webContents
        const wc = bridge.getTabWebContents(targetTabId);
        if (!wc) {
          tabStates.push(
            `【${targetTabId === tabId ? '当前' : '后台'} tab: ${targetTabId.slice(0, 16)}…】\n页面暂不可用（webContents 不可用）`,
          );
          continue;
        }

        // info F41: 注入 AutoPilot RPC IIFE（替代 PageControllerBridge.injectPageController）
        await autoPilotBridge.injectIIFE(wc.id);

        const isCurrentTab = targetTabId === tabId;
        const prefix = isCurrentTab
          ? '【当前 tab】'
          : `【后台 tab: ${targetTabId.slice(0, 16)}…】`;

        if (isCurrentTab) {
          // info 当前 tab：生成完整快照（含 #hashID 标注，供 AI 引用元素定位）
          const { snapshot, refStoreSize } =
            await autoPilotBridge.generateSnapshot(wc.id);

          // info 导航检测 + 稳定等待（URL 变化 → waitFor(0.5)）
          const currentUrl = wc.getURL();
          if (currentUrl && currentUrl !== lastUrl) {
            if (lastUrl) {
              tabStates.push(`<sys>页面已导航到 → ${currentUrl}</sys>`);
            }
            lastUrl = currentUrl;
            try {
              await cancellableSleep(500, abortSignal);
            } catch {
              /* 不阻塞 */
            }
          }

          tabStates.push(
            `${prefix}\n当前 URL：${currentUrl || '（未知）'}\n<snapshot>\n${snapshot}\n</snapshot>`,
          );
          aiLogger.info(
            `[edge-agent] 感知当前 tab ${targetTabId}: snapshot=${snapshot.length}, refStoreSize=${refStoreSize}`,
          );
        } else {
          // info 后台 tab：仅获取 url/title 轻量摘要（只读感知，不生成完整快照以省 token）
          const info = await autoPilotBridge.getPageInfo(wc.id, 'url_title');
          tabStates.push(`${prefix}\n${info}`);
          aiLogger.info(
            `[edge-agent] 感知后台 tab ${targetTabId}: ${info.slice(0, 80)}`,
          );
        }
      } catch {
        tabStates.push(
          `【${targetTabId === tabId ? '当前' : '后台'} tab: ${targetTabId.slice(0, 16)}…】\n<snapshot>\n⚠️ 页面状态暂不可用：获取页面状态失败\n</snapshot>`,
        );
      }
    }

    return tabStates.join('\n\n---\n\n');
  }

  // === 获取操作目标 tabId（优先 params.tabId，否则当前 tab）===
  function resolveTargetTab(params: Record<string, unknown>): string {
    const t = params.tabId as string | undefined;
    if (t) {
      // info 实时检查 tab 是否已注册
      try {
        const sessions = getEdgeIpcBridge().getAllSessions();
        const sessionIds = new Set(sessions.map((s) => s.conversationId));
        if (sessionIds.has(t)) return t;
      } catch {
        /* 忽略 */
      }
    }
    return tabId;
  }

  // info 构建工具名称列表（仅名称，参数由系统提示词和 Zod schema 定义，避免冗余）
  const allRegisteredTools = listTools();
  const globalToolNames = allRegisteredTools
    .filter(
      (t) =>
        !t.name.startsWith('page_') &&
        !t.name.startsWith('image') &&
        t.name !== 'agent_step' &&
        t.name !== 'ffmpeg' &&
        t.name !== 'ffprobe' &&
        !t.name.startsWith('pandoc') &&
        !t.name.startsWith('__'),
    )
    .slice(0, 30)
    .map((t) => t.name)
    .join(', ');
  const toolListBlock = globalToolNames
    ? `\n【全局工具】${globalToolNames}\n`
    : '';
  aiLogger.info(`[edge-agent] 工具描述段: ${allRegisteredTools.length} 工具`);

  try {
    let completed = false;
    // info 滚动卡住检测：连续滚动但内容无变化时告警（覆盖无限加载页面 Y 轴持续增加的场景）
    let consecutiveScrollNoNewContent = 0;
    let lastScrollContent: string | null = null;
    // info 同动作重复检测（对齐 page-agent "Do not repeat one action for more than 3 times"）
    let lastActionName = '';
    let consecutiveSameAction = 0;
    // info 等待累积检测（对齐 page-agent totalWaitTime >= 3 告警）
    let totalWaitTime = 0;
    // info 滚动上限检测：累计滚动次数 ≥ MAX_TOTAL_SCROLLS 时拦截 scroll 动作
    let totalScrollCount = 0;
    // info 无效输出重试计数（P2 修复：模型输出纯文本时修正重试，不对齐 page-agent retryable InvokeError）
    let invalidOutputCount = 0;
    const MAX_INVALID_OUTPUT_RETRIES = 2;
    // info 连续截图检测（对齐 page-agent prompt 层 "不重复同一动作 > 3 次"，+ 硬拦截 >= 5 次）
    let consecutiveScreenshot = 0;
    // info F41: 快照指纹（用于无效点击检测 — click 后指纹不变则提示换目标）
    let lastFingerprint: string | null = null;

    while (!completed && stepHistory.length < MAX_STEPS) {
      // info Fix 3: 检查 abortSignal，前端暂停时立即退出循环
      if (abortSignal?.aborted) break;

      // ===== 1. OBSERVE =====
      const multiTabState = await observeAll();
      const stepNum = stepHistory.length + 1;

      // info C2/F2 修复：所有 tab 已关闭时自动终止，避免空转耗步
      const liveSessions = getEdgeIpcBridge().getAllSessions();
      if (liveSessions.length === 0) {
        aiLogger.info('[edge-agent] 所有 tab 已关闭，自动终止');
        yield {
          type: 'text-delta',
          content: '所有浏览器标签页已关闭，任务终止。',
        };
        completed = true;
        break;
      }

      // ===== 观察注入（对齐 page-agent #handleObservations）=====
      const observations: string[] = [];

      // info F41: 快照指纹变化检测（无效点击识别 — 上轮交互动作后页面未变则提示换目标）
      const { changed: snapshotChanged, fingerprint: currentFingerprint } =
        detectSnapshotChange(multiTabState, lastFingerprint);
      if (
        lastFingerprint !== null &&
        isIneffectiveClick(lastActionName, snapshotChanged)
      ) {
        observations.push(
          `⚠️ 上一步「${lastActionName}」后页面未发生变化（快照指纹一致），该元素可能无效，请更换目标或调整策略。`,
        );
      }
      lastFingerprint = currentFingerprint;

      // info 等待累积告警（对齐 page-agent totalWaitTime >= 3）
      if (totalWaitTime >= 3) {
        observations.push(
          `⚠️ 已累积等待 ${totalWaitTime} 秒。除非有充分理由，不要再等待。`,
        );
      }

      // info 剩余步数告警（对齐 page-agent：剩 5 步/2 步时提醒）
      const remaining = MAX_STEPS - stepNum;
      if (remaining === 5) {
        observations.push(
          `⚠️ 仅剩 ${remaining} 步。考虑收尾或调用 done 给出部分结果。`,
        );
      } else if (remaining === 2) {
        observations.push(
          `⚠️ 关键：仅剩 ${remaining} 步！必须完成任务或立即调用 done。`,
        );
      }

      // info 滚动卡住检测：连续滚动但无新可交互元素 → 注入"停止滚动"观察
      // info 覆盖无限加载页面（知乎等）：Y 轴持续增加但元素内容重复
      if (consecutiveScrollNoNewContent >= 2) {
        observations.push(
          `⚠️ 已连续滚动 ${consecutiveScrollNoNewContent} 次但未发现新的可交互元素。页面可能是无限加载或内容已浏览完毕。请停止滚动，基于已有信息总结或调用 done。`,
        );
        consecutiveScrollNoNewContent = 0; // info 重置，避免重复告警
      }

      // info Fix 2: 累计滚动次数超过上限 → 注入"停止滚动"强警告
      if (totalScrollCount >= MAX_TOTAL_SCROLLS) {
        observations.push(
          `⚠️ 已累计滚动 ${totalScrollCount} 次（达到上限 ${MAX_TOTAL_SCROLLS} 次）。页面可能是无限加载，滚动已被系统限制。请调用 done 总结已有信息，或使用 screenshot 查看页面状态。`,
        );
      }

      // info 同动作重复检测：同一动作连续 3 次 → 注入"换方案"观察
      if (consecutiveSameAction >= 3) {
        observations.push(
          `⚠️ 已连续执行 "${lastActionName}" ${consecutiveSameAction} 次。页面可能未按预期变化，请换方案（如 wait 等待加载、或 done 总结已有信息）。`,
        );
        consecutiveSameAction = 0;
      }

      // info 连续截图 >= 3 次：强警告（P2 修复：截图不改变页面内容，应尝试其他操作）
      if (consecutiveScreenshot >= 3) {
        observations.push(
          `🔴 已连续截图 ${consecutiveScreenshot} 次，但截图不改变页面内容。请立即停止截图，改用 read_content、click 或 scroll 操作。`,
        );
      }

      const obsBlock =
        observations.length > 0
          ? observations.map((o) => `<sys>${o}</sys>`).join('\n') + '\n'
          : '';

      // ===== 构建 history（滚动窗口 + 早期摘要，平衡上下文完整性与 token 成本）=====
      // info 最近 15 步全量注入，更早的步骤仅保留动作+结果摘要（避免 O(n²) prompt 膨胀）
      const RECENT_WINDOW = 15;
      const totalSteps = stepHistory.length;
      const recentStart = Math.max(0, totalSteps - RECENT_WINDOW);
      const recentSteps = stepHistory.slice(recentStart);
      const earlySteps = stepHistory.slice(0, recentStart);
      let historyBlock = '';
      if (totalSteps > 0) {
        const startStepNum = stepHistory.length - recentSteps.length + 1;
        // info 早期步骤摘要（仅动作+结果，省略反思，控制 token 膨胀）
        const earlySummary =
          earlySteps.length > 0
            ? `<early_steps_summary>\n${earlySteps
                .map(
                  (s, i) =>
                    `第${i + 1}步: 动作=${s.actionName}, 结果=${s.result.slice(0, 80)}`,
                )
                .join('\n')}\n</early_steps_summary>\n`
            : '';
        historyBlock =
          '<agent_history>\n' +
          earlySummary +
          recentSteps
            .map((s, i) => {
              // info 回显模型反思字段（对齐 page-agent 跨步记忆链，截断防膨胀）
              const REFLECTION_MAX_LEN = 500;
              const truncate = (str: string): string =>
                str.length > REFLECTION_MAX_LEN
                  ? str.slice(0, REFLECTION_MAX_LEN) + '…'
                  : str;
              const reflectionLines = [
                s.evaluation ? `评估：${truncate(s.evaluation)}` : '',
                s.memory ? `记忆：${truncate(s.memory)}` : '',
                s.nextGoal ? `目标：${truncate(s.nextGoal)}` : '',
              ].filter(Boolean);
              // info 有反思时加换行，无反思时不产生多余空行
              const reflectionBlock =
                reflectionLines.length > 0
                  ? reflectionLines.join('\n') + '\n'
                  : '';
              return `<step_${startStepNum + i}>\n${reflectionBlock}动作：${s.actionName}\n参数：${s.input}\n结果：${s.result.slice(0, 300)}\n</step_${startStepNum + i}>`;
            })
            .join('\n') +
          '\n</agent_history>\n\n';
      }

      let userContent =
        params.message && stepNum === 1 ? params.message : '请继续。';

      // info 首步注入用户选中的元素上下文（使模型能识别用户关注的特定元素）
      if (stepNum === 1 && params.elementContext) {
        const elementBlock = formatElementContext(params.elementContext);
        userContent = `${userContent}\n\n${elementBlock}`;
      }

      const multiTabStates = `【所有 tab 状态】\n${multiTabState}\n`;

      const currentUserMsgText = `${obsBlock}${historyBlock}${multiTabStates}\n【用户】\n${userContent}${buildAttachmentManifest(params.files, { allowPath: false })}\n${toolListBlock}`;

      // info 多模态内容：图片附件转为 ImagePart 后与文本内容组合
      const imageParts = filesToImageParts(params.files, { allowPath: false });
      const currentUserMsg = assembleMultimodalContent(
        currentUserMsgText,
        imageParts,
      );

      yield { type: 'think', content: `正在执行步骤 ${stepNum}/${MAX_STEPS}…` };

      let rawText = '';
      let action: { name: string; params: Record<string, unknown> } | null =
        null;
      // info 模型反思字段（每步重置，对齐 page-agent AgentReflection，在 try 外声明保证跨块可用）
      let reflectionEvaluation = '';
      let reflectionMemory = '';
      let reflectionNextGoal = '';

      // info LLM 超时定时器（在 try 外声明，确保 catch/finally 可访问）
      let llmTimeoutTimer: ReturnType<typeof setTimeout> | undefined;

      try {
        const rc = runtimeConfigOverride ?? (await core.resolveRuntimeConfig());
        const compatContext = createProviderCompatContext(rc);
        const llmModel: LanguageModel = core.createModel({
          ...rc,
          compatContext,
        });

        // info 模型特定参数适配（对齐 page-agent modelPatch）
        // info 归一化模型名：去前缀/去下划线/去点号 → gpt52, claudeopus47 等
        const rawModelId = rc.modelId?.toLowerCase() ?? '';
        const modelId = rawModelId
          .split('/')
          .pop()! // 去 provider 前缀
          .replace(/[_.]/g, ''); // 去标点归一化
        const isDisableToolChoice =
          modelId.startsWith('deepseek') || modelId.startsWith('grok');
        // info DeepSeek/Grok 不支持 tool_choice，不设置 toolChoice
        // info 依赖系统提示词引导模型输出 JSON + normalizeResponse 兜底解析
        // info 其他模型强制调用 AgentOutput 工具保证结构化输出

        // info 模型特定 providerOptions（用 SDK streamText 的 providerOptions 类型，避免 any）
        const providerOptions: NonNullable<
          Parameters<typeof streamText>[0]['providerOptions']
        > = {};
        // info 从 params 传入的 reasoningEffort（OpenAI GPT-5.x 系列）
        if (params.reasoningEffort !== undefined) {
          providerOptions.openai = {
            ...(providerOptions.openai ?? {}),
            reasoningEffort: params.reasoningEffort,
          };
        }
        // info GPT-5.x: 设置低 verbosity（对齐 page-agent GPT patch）
        if (modelId.startsWith('gpt')) {
          providerOptions.openai = {
            ...(providerOptions.openai ?? {}),
            verbosity: 'low',
          };
        }
        // info Qwen: 禁用 thinking（对齐 page-agent Qwen patch）
        // info temperature 提升在 streamParams 声明后处理（见下方）
        if (modelId.startsWith('qwen')) {
          providerOptions.openai = {
            ...(providerOptions.openai ?? {}),
            enable_thinking: false,
          };
        }
        // info DeepSeek: 移除 tool_choice（通过上方 isDisableToolChoice 控制）
        // info Grok: 禁用 thinking/reasoning（对齐 page-agent Grok patch）
        if (modelId.startsWith('grok')) {
          providerOptions.openai = {
            ...(providerOptions.openai ?? {}),
            thinking: { type: 'disabled', effort: 'minimal' },
            reasoning: { enabled: false, effort: 'low' },
          };
        }
        // info Gemini: 设置 minimal reasoning（对齐 page-agent Gemini patch）
        if (modelId.startsWith('gemini')) {
          providerOptions.google = {
            ...(providerOptions.google ?? {}),
            reasoning_effort: 'minimal',
          };
        }

        // info 流式调用（对齐 page-agent：注册 AgentOutput 宏工具 + 强制 toolChoice）
        const agentOutputTool = buildAgentOutputTool();
        const streamParams: Parameters<typeof streamText>[0] = {
          model: llmModel,
          system: systemPrompt,
          messages: [
            ...initialHistory.map((h) => ({
              role: h.role as 'user' | 'assistant',
              content: h.content,
            })),
            { role: 'user' as const, content: currentUserMsg },
          ],
          tools: { AgentOutput: agentOutputTool },
          abortSignal,
          ...(params.temperature !== undefined
            ? { temperature: params.temperature }
            : {}),
          ...(params.maxTokens !== undefined
            ? { maxOutputTokens: params.maxTokens }
            : {}),
          ...(Object.keys(providerOptions).length > 0
            ? { providerOptions }
            : {}),
          maxRetries: 3,
        };
        // info Qwen: 用户未指定 temperature 时提升到 1.0（对齐 page-agent Qwen patch）
        if (modelId.startsWith('qwen') && params.temperature === undefined) {
          streamParams.temperature = 1.0;
        }

        if (!isDisableToolChoice) {
          streamParams.toolChoice = { type: 'tool', toolName: 'AgentOutput' };
        }

        // info 超时保护：防止 LLM 静默 hang 死导致主循环永久阻塞（对齐总结生成的 15s 超时模式）
        const LLM_STREAM_TIMEOUT_MS = 120_000; // info 2 分钟超时（流式 LLM 正常响应在 30-60s 内）
        const llmTimeoutController = new AbortController();
        llmTimeoutTimer = setTimeout(
          () => llmTimeoutController.abort(),
          LLM_STREAM_TIMEOUT_MS,
        );
        // info 组合用户 abort 和超时 abort
        const combinedAbort = abortSignal
          ? AbortSignal.any([abortSignal, llmTimeoutController.signal])
          : llmTimeoutController.signal;
        streamParams.abortSignal = combinedAbort;

        const streamResult = streamText(streamParams);

        // info 逐 token 流式推送（作为 think 事件，推理 UI 展示）
        for await (const delta of streamResult.textStream) {
          rawText += delta;
          yield { type: 'think', content: delta };
        }
        // info 清理超时定时器
        clearTimeout(llmTimeoutTimer);

        // info 从 tool_call 提取 action 和反思字段（对齐 page-agent normalizeResponse 从 tool_calls 解析）
        try {
          const toolCalls = await streamResult.toolCalls;
          if (toolCalls && toolCalls.length > 0) {
            const tc = toolCalls[0];
            // info jsonSchema 返回 Schema<unknown>，input 类型为 unknown，这里窄化为对象
            const tcInput = tc.input as Record<string, unknown> | undefined;
            if (
              tcInput &&
              tcInput.action &&
              typeof tcInput.action === 'object'
            ) {
              const actionObj = tcInput.action as Record<string, unknown>;
              const actionKeys = Object.keys(actionObj);
              if (actionKeys.length > 0 && isValidAction(actionKeys[0])) {
                action = {
                  name: actionKeys[0],
                  params: coercePrimitiveParams(
                    actionKeys[0],
                    actionObj[actionKeys[0]],
                  ),
                };
                aiLogger.info(
                  `[edge-agent] 从 tool_call 提取 action: ${action.name}`,
                );
              }
            }

            // info 从 tool_call input 提取反思字段（AgentOutput schema 定义了这些字段）
            if (tcInput) {
              if (typeof tcInput.evaluation_previous_goal === 'string') {
                reflectionEvaluation = tcInput.evaluation_previous_goal;
              }
              if (typeof tcInput.memory === 'string') {
                reflectionMemory = tcInput.memory;
              }
              if (typeof tcInput.next_goal === 'string') {
                reflectionNextGoal = tcInput.next_goal;
              }
            }
          }
        } catch {
          /* toolCalls 获取失败，走文本回退 */
        }

        // info 推送 token 用量（对齐终端 AI onTokenUsage）
        try {
          const usage = await streamResult.usage;
          if (usage) {
            yield {
              type: 'token-usage',
              inputTokens: Number(usage.inputTokens ?? 0),
              outputTokens: Number(usage.outputTokens ?? 0),
              cachedTokens: Number(
                usage.inputTokenDetails?.cacheReadTokens ?? 0,
              ),
              reasoningTokens: Number(
                usage.outputTokenDetails?.reasoningTokens ?? 0,
              ),
              totalTokens: Number(usage.totalTokens ?? 0),
            } as EdgeChatSseEvent;
          }
        } catch {
          /* usage 获取失败不阻塞 */
        }

        aiLogger.info(
          `[edge-agent] LLM 流式响应 ${rawText.length} 字符: ${rawText.slice(0, 100)}`,
        );

        // ===== 3. NORMALIZE RESPONSE =====
        // info 优先用 tool_call 提取结果（line 336 已设），无 tool_call 时回退文本解析
        if (!action) {
          action = normalizeResponse(rawText);
        }

        // info 提取模型反思字段（对齐 page-agent AgentReflection 契约）
        const reflectionSource = extractReflection(rawText);
        if (reflectionSource) {
          reflectionEvaluation =
            reflectionSource.evaluation_previous_goal || '';
          reflectionMemory = reflectionSource.memory || '';
          reflectionNextGoal = reflectionSource.next_goal || '';
        }
      } catch (llmErr) {
        // info 区分用户取消与真实失败（避免取消被当作错误上报）
        if (abortSignal?.aborted) {
          aiLogger.info('[edge-agent] 用户取消，正常终止');
          yield { type: 'text-delta', content: '\n\n[已停止]' };
        } else {
          aiLogger.error(`[edge-agent] LLM 失败: ${String(llmErr)}`);
          yield {
            type: 'error',
            message: `LLM 失败: ${String(llmErr)}`,
            code: 'LLM_FAILED',
          };
        }
        break;
      } finally {
        // info 确保超时定时器被清理（正常路径 + 异常路径）
        if (llmTimeoutTimer) clearTimeout(llmTimeoutTimer);
      }

      if (!action) {
        // info P2 修复：模型空响应（0 字符 + 无 tool_call）时同样重试，等价于 page-agent retryable NO_TOOL_CALL
        if (invalidOutputCount < MAX_INVALID_OUTPUT_RETRIES) {
          invalidOutputCount++;
          const isTextEmpty = !rawText.trim();
          // info B1: 强化重试消息（特别是无 tool_choice 的模型，如 DeepSeek/Grok，必须强制输出 AgentOutput 工具）
          const retryMsg = isTextEmpty
            ? `【关键】你必须通过 AgentOutput 工具输出 JSON action 来完成下一步操作。输出格式必须严格为：{"evaluation_previous_goal":"...","memory":"...","next_goal":"...","action":{"动作名":{参数}}}。不要输出任何其他文本。`
            : `【强制】你刚才输出了普通文本，但没有调用 AgentOutput 工具。这是不允许的。你**必须**调用 AgentOutput 工具输出下一步的 JSON action，不要输出任何其他文本或解释。格式：{"evaluation_previous_goal":"...","memory":"...","next_goal":"...","action":{"动作名":{参数}}}。`;
          aiLogger.info(
            `[edge-agent] 无效输出修正重试 (${invalidOutputCount}/${MAX_INVALID_OUTPUT_RETRIES}): ${isTextEmpty ? '空响应' : rawText.slice(0, 80)}`,
          );
          // info 将修正消息追加到 userContent，供下一轮 LLM 调用使用
          userContent += `\n\n${retryMsg}`;
          stepHistory.push({
            evaluation: '',
            memory: '',
            nextGoal: '',
            eval: `无效输出修正 (${invalidOutputCount}/${MAX_INVALID_OUTPUT_RETRIES})`,
            actionName: '_retry',
            input: '',
            result: isTextEmpty
              ? '模型空响应（无文本、无 tool_call）'
              : `模型输出非 JSON: ${rawText.slice(0, 100)}`,
          });
          continue; // info 跳回循环顶，重新 observe + LLM 调用
        }
        // info 超出重试次数，正常终止
        if (rawText.trim()) {
          yield { type: 'text-delta', content: rawText };
        } else {
          yield {
            type: 'text-delta',
            content: '模型未返回有效动作，任务结束。',
          };
        }
        completed = true;
        break;
      }

      // ===== 4. ACT =====
      // info 序列化动作参数（供日志、history、校验共用）
      const actionInputStr = JSON.stringify(action.params);

      // info 参数校验（对齐 page-agent validateAction，在 dispatch 前拦截非法参数）
      const validationError = validateActionParams(action.name, action.params);
      if (validationError) {
        aiLogger.warn(
          `[edge-agent] 参数校验失败: ${action.name} — ${validationError}`,
        );
        stepHistory.push({
          evaluation: reflectionEvaluation,
          memory: reflectionMemory,
          nextGoal: reflectionNextGoal,
          eval: `参数校验失败`,
          actionName: action.name,
          input: actionInputStr,
          result: `❌ 参数校验失败: ${validationError}`,
        });
        continue;
      }

      const targetTab = resolveTargetTab(action.params);
      const dispatchName = mapActionToTool(action.name);
      const dispatchFn = TOOL_DISPATCH[dispatchName];

      if (
        !dispatchFn &&
        ![
          'wait',
          'done',
          'ask_user',
          'switch_tab',
          'open_tab',
          'close_tab',
        ].includes(action.name)
      ) {
        aiLogger.warn(`[edge-agent] 未知动作: ${action.name}`);
        stepHistory.push({
          evaluation: reflectionEvaluation,
          memory: reflectionMemory,
          nextGoal: reflectionNextGoal,
          eval: `未知动作 ${action.name}`,
          actionName: action.name,
          input: actionInputStr,
          result: '未知动作',
        });
        await cancellableSleep(400, abortSignal);
        continue;
      }

      // info Fix 2: 拦截超过上限的滚动动作
      if (action.name === 'scroll' && totalScrollCount >= MAX_TOTAL_SCROLLS) {
        const blockMsg = `滚动已被系统限制（已累计 ${totalScrollCount} 次，上限 ${MAX_TOTAL_SCROLLS}）。请调用 done 总结当前结果，或使用 screenshot 查看页面。`;
        aiLogger.info(`[edge-agent] 拦截 scroll: ${blockMsg}`);
        stepHistory.push({
          evaluation: reflectionEvaluation,
          memory: reflectionMemory,
          nextGoal: reflectionNextGoal,
          eval: blockMsg,
          actionName: 'scroll',
          input: actionInputStr,
          result: blockMsg,
        });
        yield {
          type: 'tool-result',
          toolName: 'page_scroll',
          result: JSON.stringify({ success: false, error: blockMsg }),
        } as unknown as EdgeChatSseEvent;
        await cancellableSleep(400, abortSignal);
        continue;
      }

      // info 特殊动作：done（对齐 page-agent，保留 success 语义）
      if (action.name === 'done') {
        const success = action.params.success !== false;
        const doneText = String(action.params.doneText ?? '完成。');
        yield {
          type: 'text-delta',
          content: success ? doneText : `⚠️ 任务未完全成功：${doneText}`,
        };
        completed = true;
        break;
      }
      // info ask_user：向用户提问并结束当前轮次（P2 修复 → 兼容 generator 模型：结束轮次而非挂起）
      // info 用户回复通过新的 HTTP 请求到达后端，由 EdgeAiAgent 启动新一轮运行，自动带上 stepHistory 上下文
      if (action.name === 'ask_user') {
        const question = String(
          action.params.question ?? '需要您的输入才能继续。',
        );
        yield { type: 'ask_user', question, conversationId };
        stepHistory.push({
          actionName: 'ask_user',
          eval: `提问: ${question.slice(0, 100)}`,
          input: `提问: ${question.slice(0, 200)}`,
          result: `⏸️ 等待用户回复`,
          evaluation: reflectionEvaluation,
          memory: reflectionMemory,
          nextGoal: reflectionNextGoal,
        });
        completed = true;
        break;
      }
      if (action.name === 'wait') {
        const s = Math.min(Math.max(Number(action.params.seconds ?? 1), 1), 10);
        yield { type: 'think', content: `等待 ${s} 秒…` };
        try {
          await cancellableSleep(s * 1000, abortSignal);
        } catch {
          // info 等待被 abortSignal 中断，退出循环
          break;
        }
        totalWaitTime += s; // info 累积等待时间（对齐 page-agent totalWaitTime）
        stepHistory.push({
          evaluation: reflectionEvaluation,
          memory: reflectionMemory,
          nextGoal: reflectionNextGoal,
          eval: `等待 ${s}s`,
          actionName: 'wait',
          input: `{seconds:${s}}`,
          result: `已等待 ${s}s`,
        });
        continue;
      }

      // info 执行（在目标 tab 的 requestContext 中）
      yield {
        type: 'think',
        content: `${action.name} → ${targetTab === tabId ? '当前 tab' : targetTab.slice(0, 16)}…`,
      };
      yield {
        type: 'tool-call',
        toolName: dispatchName,
        args: action.params,
      } as EdgeChatSseEvent;

      let actionResult: string;
      try {
        actionResult = await runWithRequestContext(
          { conversationId: targetTab },
          () => dispatchFn(action.params),
        );
      } catch (dispatchErr) {
        const errMsg = String(dispatchErr);
        if (errMsg.includes('会话已关闭') || errMsg.includes('不可用')) {
          // info failover：从 accessibleTabs 找替代 tab
          const sessions = getEdgeIpcBridge().getAllSessions();
          const alt = sessions.find((s) => s.conversationId !== targetTab);
          actionResult = alt
            ? JSON.stringify({
                success: false,
                error: `tab ${targetTab} 已关闭，可用 tab: ${alt.conversationId}`,
              })
            : JSON.stringify({ success: false, error: '所有 tab 已关闭' });
        } else {
          actionResult = JSON.stringify({ success: false, error: errMsg });
        }
      }

      yield {
        type: 'tool-result',
        toolName: dispatchName,
        result: actionResult,
      } as unknown as EdgeChatSseEvent;

      // info Fix 3: 工具执行完成后检查 abortSignal
      if (abortSignal?.aborted) break;

      // info P2 导航保护：点击后若页面发生导航，等 2s 让页面稳定再继续（避免感知拿到过渡状态）
      if (action.name === 'click') {
        try {
          const parsed = JSON.parse(
            typeof actionResult === 'string' ? actionResult : '{}',
          );
          if (parsed?.navigated === true) {
            aiLogger.info('[edge-agent] 页面已导航，等待 2s 稳定…');
            yield { type: 'think', content: '页面正在加载，请稍候…' };
            await cancellableSleep(2000, abortSignal);
          }
        } catch {
          // info 解析失败不影响主流程
        }
      }

      // info F41: 滚动卡住检测 — 滚动后用 generateSnapshot 快照文本判断是否有新内容
      // info 覆盖无限加载页面（知乎等）：Y 轴持续增加但可交互元素可能重复或不变
      if (action.name === 'scroll') {
        totalScrollCount++;
        try {
          const targetWc = getEdgeIpcBridge().getTabWebContents(targetTab);
          if (targetWc) {
            const postScrollResult = await autoPilotBridge.generateSnapshot(
              targetWc.id,
            );
            const currentContent = postScrollResult.snapshot;
            if (
              lastScrollContent !== null &&
              currentContent === lastScrollContent
            ) {
              consecutiveScrollNoNewContent++;
            } else {
              consecutiveScrollNoNewContent = 0;
            }
            lastScrollContent = currentContent;
          }
        } catch {
          /* 感知失败忽略 */
        }
      }

      // info 同动作重复检测（对齐 page-agent "Do not repeat one action for more than 3 times"）
      if (action.name === lastActionName) {
        consecutiveSameAction++;
        if (action.name === 'screenshot') consecutiveScreenshot++;
      } else {
        consecutiveSameAction = 1;
        lastActionName = action.name;
        consecutiveScreenshot = action.name === 'screenshot' ? 1 : 0;
      }

      // info P2 修复：连续截图 >= 5 次 → 强制结束（截图不改变页面内容）
      if (consecutiveScreenshot >= 5) {
        const msg = `已连续截图 ${consecutiveScreenshot} 次，截图不变页面内容。总结已获取的信息并结束任务。`;
        aiLogger.info(`[edge-agent] 强制终止截图循环: ${msg}`);
        yield { type: 'text-delta', content: msg };
        stepHistory.push({
          evaluation: reflectionEvaluation,
          memory: reflectionMemory,
          nextGoal: reflectionNextGoal,
          eval: `连续截图 ${consecutiveScreenshot} 次终止`,
          actionName: 'done',
          input: '',
          result: msg,
        });
        completed = true;
        break;
      }

      stepHistory.push({
        evaluation: reflectionEvaluation,
        memory: reflectionMemory,
        nextGoal: reflectionNextGoal,
        eval: `${action.name} 在 ${targetTab === tabId ? '当前 tab' : '后台 tab'}`,
        actionName: action.name,
        input: actionInputStr,
        result: actionResult.slice(0, 500),
      });

      // info 步间延迟（对齐 page-agent waitFor，支持取消）
      try {
        await cancellableSleep(400, abortSignal);
      } catch {
        break;
      }
    }

    // info Fix 4: maxSteps 耗尽 → 生成总结（使用独立 abortController 避免被 client-disconnect 中断）
    if (!completed && stepHistory.length >= MAX_STEPS) {
      aiLogger.info('[edge-agent] 达到最大步数，生成总结');
      yield { type: 'think', content: '已达最大步数，正在总结…' };
      // info 独立超时控制器 + 联动主 abortSignal（E2 修复：用户取消时立即终止总结，不再等满 15s）
      const summaryAbortController = new AbortController();
      const summaryTimeout = setTimeout(
        () => summaryAbortController.abort('timeout'),
        15000,
      );
      // info 主 abortSignal 触发时联动取消总结（取消后立即结束，无需等超时）
      if (abortSignal) {
        if (abortSignal.aborted) {
          summaryAbortController.abort('user-cancel');
        } else {
          abortSignal.addEventListener(
            'abort',
            () => summaryAbortController.abort('user-cancel'),
            { once: true },
          );
        }
      }
      try {
        const rc = runtimeConfigOverride ?? (await core.resolveRuntimeConfig());
        const compatContext = createProviderCompatContext(rc);
        const llmModel: LanguageModel = core.createModel({
          ...rc,
          compatContext,
        });
        const stepSummary = stepHistory
          .map((s, i) => {
            // info 包含反思字段，提供更丰富的上下文给总结模型
            const reflection = [
              s.evaluation ? `评估=${s.evaluation}` : '',
              s.nextGoal ? `目标=${s.nextGoal}` : '',
            ]
              .filter(Boolean)
              .join(', ');
            return `第${i + 1}步: ${reflection ? `[${reflection}] ` : ''}动作=${s.actionName}, 结果=${s.result.slice(0, 150)}`;
          })
          .join('\n');
        const summaryResult = await streamText({
          model: llmModel,
          system:
            '你是 Edge Assistant。已达最大执行步数限制。请基于历史步骤，用中文简洁总结已完成的工作和未完成的部分。',
          prompt: `用户请求：${params.message}\n\n已执行步骤：\n${stepSummary}\n\n请总结已完成的工作和未完成的部分。`,
          abortSignal: summaryAbortController.signal,
          maxRetries: 1,
        });
        const summaryText = await summaryResult.text;
        if (summaryText?.trim()) {
          yield {
            type: 'text-delta',
            content: `\n\n【已达最大执行步数总结】\n${summaryText}`,
          };
        } else {
          yield {
            type: 'text-delta',
            content: `\n\n【已达最大执行步数】任务已执行 ${stepHistory.length} 步，自动结束。`,
          };
        }
      } catch {
        // info 总结失败则输出步骤摘要作为兜底
        const fallback = stepHistory
          .map((s, i) => `第${i + 1}步: ${s.actionName}`)
          .join(' → ');
        yield {
          type: 'text-delta',
          content: `\n\n【已达最大执行步数】已执行 ${stepHistory.length} 步：${fallback}。任务自动结束。`,
        };
      } finally {
        clearTimeout(summaryTimeout);
      }
    }

    yield { type: 'done', finishReason: completed ? 'stop' : 'length' };
  } finally {
    // info 清理所有活跃 session（不含累积过期 tabId）。逐 tab 清理，单 tab 失败不中断其他 tab
    const cleanupTabs = new Set<string>();
    try {
      const sessions = getEdgeIpcBridge().getAllSessions();
      for (const s of sessions) cleanupTabs.add(s.conversationId);
    } catch (err) {
      aiLogger.error(`[edge-agent] 清理阶段获取 sessions 失败: ${String(err)}`);
    }
    for (const s of accessibleTabs) cleanupTabs.add(s); // 加 accessibleTabs 兜底
    for (const tabId of cleanupTabs) {
      try {
        // info 遮罩功能已移除，仅清理高亮标签
        await getEdgeIpcBridge().clearHighlight(tabId);
      } catch (err) {
        aiLogger.error(`[edge-agent] 清理 tab ${tabId} 失败: ${String(err)}`);
      }
    }
    aiLogger.info(
      `[edge-agent] 结束: steps=${stepHistory.length}, ${Date.now() - startTime}ms, 清理 ${accessibleTabs.size} tab`,
    );
  }
}

// info 安全 JSON 解析（对齐 page-agent safeJsonParse）
function safeJsonParse(input: unknown): unknown {
  if (typeof input === 'string') {
    try {
      return JSON.parse(input.trim());
    } catch {
      return input;
    }
  }
  return input;
}

/**
 * 从文本中提取第一个合法的 JSON 对象（对齐 page-agent retrieveJsonFromString）
 * 使用平衡括号匹配而非贪婪正则，避免文本中混有 {} 时捕获过多
 * 支持 markdown 代码块（```json ... ```）和嵌入文本
 *
 * 关键：跟踪字符串边界（避免 JSON 字符串值内的 { } 干扰深度计数）和转义符
 */
function extractFirstJsonObject(text: string): string | null {
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    // info 处于字符串内：只关心转义和闭合引号
    if (inString) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') inString = false;
      continue;
    }
    // info 字符串外：引号进入字符串，{ } 计深度
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0 && start >= 0) {
        const candidate = text.slice(start, i + 1);
        try {
          JSON.parse(candidate);
          return candidate;
        } catch {
          // 当前 {} 块不是合法 JSON，继续查找下一个
          start = -1;
        }
      }
    }
  }
  return null;
}

/**
 * 从可能包含反射字段和 action 的 JSON 对象中提取动作（对齐 page-agent autoFixer normalizeResponse）
 *
 * 按优先级识别以下格式：
 * 1. {toolName: params} — 单键动作格式，如 {"click": {"elementIndex": 1}}
 * 2. {evaluation_previous_goal, memory, next_goal, action: {...}} — 反思+动作格式
 * 3. {action: {toolName: params}} — action 嵌套格式
 * 4. {type: 'click', elementIndex: 1} — 旧版 flat 格式
 * 5. {name: 'AgentOutput', arguments: '...'} — page-agent 包装格式
 * 6. {type: 'function', function: {name, arguments}} — 嵌套函数调用格式
 */
// info 工具名称 → 默认参数字段映射（用于原始值自动装箱）
// example: {"click": 1} → {"click": {"elementIndex": 1}}
// page-agent 通过 Zod schema 推导，这里用预定义映射
const PRIMITIVE_PARAM_MAP: Record<string, string> = {
  click: 'elementIndex',
  type: 'elementIndex',
  scroll: 'direction',
  select: 'elementIndex',
  hover: 'elementIndex',
  press: 'key',
  wait: 'seconds',
  done: 'doneText',
};

/**
 * 原始值自动装箱（对齐 page-agent autoFixer validateAction 的 primitive coercion）
 *
 * example:
 *   {"click": 1} → params = {"elementIndex": 1}
 *   {"wait": 2}  → params = {"seconds": 2}
 *   {"done": "完成"} → params = {"doneText": "完成"}
 *   {"click": {"elementIndex": 1}} → params = {"elementIndex": 1}（object，不做转换）
 */
function coercePrimitiveParams(
  name: string,
  value: unknown,
): Record<string, unknown> {
  if (value !== null && typeof value === 'object') {
    return value as Record<string, unknown>;
  }
  const defaultKey = PRIMITIVE_PARAM_MAP[name];
  if (defaultKey) {
    aiLogger.info(
      `[edge-agent] 原始值自动装箱: {"${name}": ${JSON.stringify(value)}} → {"${name}": {"${defaultKey}": ${JSON.stringify(value)}}}`,
    );
    return { [defaultKey]: value };
  }
  return {};
}

// info 结构化字段名集合：识别反思/action/包装格式，不作为单键工具名
const STRUCTURED_KEYS = [
  'action',
  'evaluation_previous_goal',
  'memory',
  'next_goal',
  'thinking',
  'name',
  'type',
  'function',
];

function extractAction(
  obj: Record<string, unknown>,
): { name: string; params: Record<string, unknown> } | null {
  const keys = Object.keys(obj);

  //  Format 1: {toolName: params} — 单键动作格式
  if (keys.length === 1) {
    const value = safeJsonParse(obj[keys[0]]);
    // info Bug fix: 避免 {"type":"click"} 这类 flat 格式被误判为 type 工具
    // 当 key 是 'type' 且值本身是合法 action 字符串时，应走 flat 格式（Format 3）而非 type 工具装箱
    const isFlatTypeField =
      keys[0] === 'type' && typeof value === 'string' && isValidAction(value);
    if (isValidAction(keys[0]) && !isFlatTypeField) {
      return {
        name: keys[0],
        params: coercePrimitiveParams(keys[0], value),
      };
    }
    // Format 1b: {action: {toolName: params}} — action 后跟工具
    if (keys[0] === 'action' && value && typeof value === 'object') {
      const innerResult = extractFromActionValue(
        value as Record<string, unknown>,
      );
      if (innerResult) return innerResult;
    }
  }

  // Format 2: 多键反思格式 {evaluation_previous_goal, memory, next_goal, action}
  // 先检查 action 字段
  if (obj.action) {
    if (typeof obj.action === 'string') {
      const parsedAction = safeJsonParse(obj.action);
      if (parsedAction && typeof parsedAction === 'object') {
        // info Bug fix: 解析失败不阻塞后续格式判断
        const inner = extractAction({ action: parsedAction });
        if (inner) return inner;
      }
    } else if (typeof obj.action === 'object' && obj.action !== null) {
      const innerResult = extractFromActionValue(
        obj.action as Record<string, unknown>,
      );
      if (innerResult) return innerResult;
    }
  }

  // Format 3: {type: 'click', elementIndex: 1} — flat 格式
  if (typeof obj.type === 'string' && isValidAction(obj.type)) {
    const rest: Record<string, unknown> = { ...obj };
    delete rest.type;
    return { name: obj.type as string, params: rest };
  }

  // Format 4: {name: 'AgentOutput', arguments: '...'} — page-agent 包装格式
  if (obj.name === 'AgentOutput' && typeof obj.arguments === 'string') {
    const parsedArgs = safeJsonParse(obj.arguments);
    if (parsedArgs && typeof parsedArgs === 'object') {
      const inner = extractAction(parsedArgs as Record<string, unknown>);
      if (inner) return inner;
    }
  }

  // Format 5: {type: 'function', function: {name, arguments}} — 嵌套函数调用
  if (
    obj.type === 'function' &&
    obj.function &&
    typeof obj.function === 'object'
  ) {
    const func = obj.function as Record<string, unknown>;
    if (typeof func.arguments === 'string') {
      const parsedArgs = safeJsonParse(func.arguments);
      if (parsedArgs && typeof parsedArgs === 'object') {
        const inner = extractAction(parsedArgs as Record<string, unknown>);
        if (inner) return inner;
      }
    }
  }

  // Format 6 (page-agent #4): 扫描顶层合法动作键（兼容反思与动作同级格式）
  // example: {"evaluation_previous_goal": "...", "click": {"elementIndex": 1}} → click
  // info 即使有 structuredKey（反思字段），仍优先扫描顶层合法动作键，避免动作提取失败
  if (keys.length > 0) {
    const validKey = keys.find((k) => isValidAction(k));
    if (validKey) {
      aiLogger.info(`[edge-agent] #4 多键顶层动作修正: 取键 "${validKey}"`);
      return {
        name: validKey,
        params: coercePrimitiveParams(validKey, obj[validKey]),
      };
    }
  }

  // Format 7: 兜底递归 — 某个键的值本身是合法动作 JSON
  for (const key of keys) {
    if (STRUCTURED_KEYS.includes(key)) continue;
    const value = obj[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const nested = extractAction(value as Record<string, unknown>);
      if (nested) return nested;
    }
  }

  return null;
}

/**
 * 从 action 字段的值（对象）中提取动作
 * 处理 Format 1b / 2a / 2b：{toolName: params}、{type:'...', ...}、多键含非 action 首键
 * 扫描所有键而非只看首键（对齐 page-agent，避免 {"action":{"reason":"...","click":{...}}} 失配）
 */
function extractFromActionValue(
  actionObj: Record<string, unknown>,
): { name: string; params: Record<string, unknown> } | null {
  const innerKeys = Object.keys(actionObj);
  // info 扫描所有键找合法 action 工具名（应对非 action 首键的情况）
  const validKey = innerKeys.find((k) => isValidAction(k));
  if (validKey) {
    return {
      name: validKey,
      params: coercePrimitiveParams(validKey, actionObj[validKey]),
    };
  }
  // info flat 格式 {type: 'click', elementIndex: 1}
  if (typeof actionObj.type === 'string' && isValidAction(actionObj.type)) {
    const rest: Record<string, unknown> = { ...actionObj };
    delete rest.type;
    return { name: actionObj.type as string, params: rest };
  }
  return null;
}

/**
 * 对齐 page-agent autoFixer normalizeResponse：
 * 1. 用 extractFirstJsonObject 从文本中提取合法 JSON（平衡括号匹配）
 * 2. 用 extractAction 识别动作格式
 * 3. 兜底 null（LLM 输出不符合可识别格式）
 */
// info F41: 动作名 → Zod schema 映射（selector 体系替代旧 elementIndex 体系）
// info 旧 DOM 动作（click/type/scroll/select/hover/press/get_element_detail）已迁移到 selector/#hashID 参数
const ACTION_SCHEMA_MAP: Record<string, z.ZodTypeAny> = {
  click: z.object({
    selector: z.string().describe('目标元素的 #hashID 或 CSS 选择器'),
    clickCount: z.number().optional(),
  }),
  type: z.object({
    selector: z.string().describe('目标元素的 #hashID 或 CSS 选择器'),
    text: z.string(),
    clearBefore: z.boolean().optional(),
  }),
  scroll: z.object({
    direction: z.enum(['up', 'down', 'left', 'right']).optional(),
    amount: z.number().optional(),
    selector: z.string().describe('滚动到指定元素的 #hashID').optional(),
  }),
  select: z.object({
    selector: z.string(),
    value: z.string(),
    label: z.string().optional(),
  }),
  hover: z.object({ selector: z.string() }),
  press: z.object({ key: z.string(), selector: z.string().optional() }),
  wait: z.object({ seconds: z.number().min(1).max(10).optional() }),
  get_element_detail: z.object({
    selector: z.string(),
    attribute: z.string().optional(),
  }),
  screenshot: z.object({ returnDataUrl: z.boolean().optional() }),
  read_content: z.object({ maxDepth: z.number().min(1).max(20).optional() }),
  // info ask_user / done 参数简单，用内联 schema 校验
  ask_user: z.object({ question: z.string() }),
  done: z.object({
    doneText: z.string().optional(),
    success: z.boolean().optional(),
  }),
  switch_tab: z.object({ tabId: z.string() }),
  open_tab: z.object({ url: z.string(), background: z.boolean().optional() }),
  close_tab: z.object({ tabId: z.string() }),
};

// info 动作参数校验（对齐 page-agent validateAction：用 Zod safeParse 做完整运行时校验）
// info 返回 null 表示校验通过，返回字符串表示错误信息
function validateActionParams(
  name: string,
  params: Record<string, unknown>,
): string | null {
  // info 不在映射中的动作（如 webSearch/webFetch/readFile 等 baseTools）跳过校验
  const schema = ACTION_SCHEMA_MAP[name];
  if (!schema) return null;
  const result = schema.safeParse(params);
  if (result.success) return null;
  // info 提取首个错误信息，避免过长
  const firstError = result.error.issues[0];
  if (!firstError) return `${name} 参数校验失败`;
  const path =
    firstError.path.length > 0 ? firstError.path.join('.') : '(root)';
  return `${name} 参数校验失败: ${path} — ${firstError.message}`;
}

// info 从模型输出文本中提取反思字段（对齐 page-agent AgentReflection 契约）
function extractReflection(text: string): {
  evaluation_previous_goal?: string;
  memory?: string;
  next_goal?: string;
} | null {
  if (!text) return null;
  const trimmed = text.trim();

  // info 尝试整体 JSON 解析
  const directObj = safeJsonParse(trimmed);
  if (directObj && typeof directObj === 'object') {
    const obj = directObj as Record<string, unknown>;
    if (
      typeof obj.evaluation_previous_goal === 'string' ||
      typeof obj.memory === 'string' ||
      typeof obj.next_goal === 'string'
    ) {
      return {
        evaluation_previous_goal:
          typeof obj.evaluation_previous_goal === 'string'
            ? obj.evaluation_previous_goal
            : undefined,
        memory: typeof obj.memory === 'string' ? obj.memory : undefined,
        next_goal:
          typeof obj.next_goal === 'string' ? obj.next_goal : undefined,
      };
    }
  }

  // info 从文本中提取 JSON 后解析
  const jsonStr = extractFirstJsonObject(trimmed);
  if (!jsonStr) return null;
  const parsed = safeJsonParse(jsonStr);
  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;
  if (
    typeof obj.evaluation_previous_goal !== 'string' &&
    typeof obj.memory !== 'string' &&
    typeof obj.next_goal !== 'string'
  ) {
    return null;
  }
  return {
    evaluation_previous_goal:
      typeof obj.evaluation_previous_goal === 'string'
        ? obj.evaluation_previous_goal
        : undefined,
    memory: typeof obj.memory === 'string' ? obj.memory : undefined,
    next_goal: typeof obj.next_goal === 'string' ? obj.next_goal : undefined,
  };
}

function normalizeResponse(
  text: string,
): { name: string; params: Record<string, unknown> } | null {
  if (!text) return null;

  // Step 1: 先尝试整体解析
  const trimmed = text.trim();
  const directObject = safeJsonParse(trimmed);
  if (directObject && typeof directObject === 'object') {
    const result = extractAction(directObject as Record<string, unknown>);
    if (result) return result;
  }

  // Step 2: 从文本中提取第一个合法 JSON
  const jsonStr = extractFirstJsonObject(text);
  if (!jsonStr) {
    aiLogger.warn(
      `[edge-agent] 无法从响应中提取 JSON: ${trimmed.slice(0, 300)}`,
    );
    return null;
  }

  const parsed = safeJsonParse(jsonStr);
  if (!parsed || typeof parsed !== 'object') return null;

  const result = extractAction(parsed as Record<string, unknown>);
  if (!result) {
    aiLogger.warn(
      `[edge-agent] JSON 解析成功但无法识别动作格式: ${jsonStr.slice(0, 300)}`,
    );
  }
  return result;
}

function isValidAction(name: string): boolean {
  if (!name) return false;
  if (
    [
      'wait',
      'done',
      'click',
      'type',
      'scroll',
      'select',
      'hover',
      'press',
      'screenshot',
      'get_element_detail',
      'read_content',
      'ask_user',
      'switch_tab',
      'open_tab',
      'close_tab',
      'webSearch',
      'webFetch',
      'takeScreenshot',
      'search',
      'fetch',
    ].includes(name)
  )
    return true;
  const toolName = mapActionToTool(name);
  return toolName in TOOL_DISPATCH;
}

function mapActionToTool(name: string): string {
  if (name === 'click') return 'page_click_element';
  if (name === 'type') return 'page_input_text';
  if (name === 'scroll') return 'page_scroll';
  if (name === 'select') return 'page_select_option';
  if (name === 'hover') return 'page_hover';
  if (name === 'press') return 'page_press_key';
  if (name === 'screenshot') return 'page_screenshot';
  if (name === 'get_element_detail') return 'page_get_element_detail';
  if (name === 'read_content') return 'page_read_content';
  if (name === 'switch_tab') return 'page_switch_tab';
  if (name === 'open_tab') return 'page_open_tab';
  if (name === 'close_tab') return 'page_close_tab';
  if (name === 'goto') return 'page_goto';
  if (name === 'search') return 'webSearch';
  if (name === 'fetch') return 'webFetch';
  return name;
}
