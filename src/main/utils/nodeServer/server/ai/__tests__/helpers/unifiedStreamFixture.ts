// info 统一流集成测试夹具 — 真实调用链（handler → dispatch → Provider → StreamManager → IpcWebContentsListener）
// info 边界策略：仅 LLM（agent.chat）mock 受控事件流；持久化用 MemoryBackend 隔离（design D8 修正：
// info SqliteBackend 走 BasicsModel/KnexDatabase，库路径不受测试控制，真实 SQLite 面由既有 SqliteBackend.test 覆盖）

import type { WebContents } from 'electron';
import {
  resetStreamManager,
  getStreamManager,
} from '../../../../../aiRuntime/core/stream';
import type { StreamManager } from '../../../../../aiRuntime/core/stream';
import {
  getSqliteBackend,
  resetSqliteBackend,
  MemoryBackend,
} from '../../../../../aiRuntime/core/session';
import {
  getEdgeAiAgent,
  resetEdgeAiAgent,
} from '../../../../../aiRuntime/agents/EdgeAiAgent';
import type { FeatureAgent } from '../../../../../aiRuntime/agents/shared/featureAgent';
import { getAiRuntimeCore } from '../../../../../aiRuntime/core/AiRuntimeCore';
import type { AiRuntimeStreamParams } from '../../../../../aiRuntime/core/types';
import type { PersistentMessage } from '../../../../../aiRuntime/core/session/types';
import * as resolveConfigModule from '../../../../../aiRuntime/core/resolveAIAssistantRuntimeConfig';
import { edgeSteerContinuationHandler } from '../../../../../aiRuntime/core/stream/context/edgeSteerContinuation';
import {
  handleUnifiedStreamChat,
  handleUnifiedAbort,
} from '../../unifiedStreamChat';
import type {
  UnifiedStreamChatRequest,
  UnifiedStreamChatResult,
} from '../../unifiedStreamChat';

// info IPC 发送载荷记录（channel + payload）
export interface SentIpcPayload {
  channel: string;
  payload: Record<string, unknown>;
}

// info 受控 LLM 轮脚本（扩展形态：text-delta 之外的 fullStream parts + 挂起门）
export interface LLMStreamTurn {
  // info 文本增量（逐条产出 text-delta part）
  deltas?: string[];
  // info 额外 fullStream parts（如 tool-approval-request，由 adaptChatStream 转换为事件）
  parts?: unknown[];
  // info 挂起门：parts 全部产出后等待（流保持打开，供 steer/abort 等时序控制）
  holdUntil?: Promise<void>;
}

// info 集成夹具
export interface UnifiedStreamFixture {
  // info 真实 StreamManager（reset 后新建）
  manager: StreamManager;
  // info MemoryBackend（agent sessionManager 实际写入目标）
  memory: MemoryBackend;
  // info mock WebContents 捕获的 IPC 发送载荷（chunk/done/error/paused）
  sentPayloads: SentIpcPayload[];
  // info 直调 handleUnifiedStreamChat（params + mockWebContents）
  handleOpen: (
    params: UnifiedStreamChatRequest,
  ) => Promise<UnifiedStreamChatResult>;
  // info 直调 handleUnifiedAbort
  handleAbort: (topicId: string) => Promise<{ data: { ok: boolean } }>;
  // info Edge agent 单例（真实 chat 循环：落库/上下文/done 广播全真实）
  agent: FeatureAgent;
  // info 必达取行（收窄 getMessage 可选契约）
  mustGetMessage: (messageId: string) => Promise<PersistentMessage | null>;
  // info 注入受控 LLM 文本脚本（每次 streamChat 调用按序消费一组 text-delta）
  setLLMScript: (script: (string[] | LLMStreamTurn)[]) => void;
  // info 捕获的 streamChat 调用参数（断言 userMessage/contextMessages/D8 过滤）
  capturedStreamParams: AiRuntimeStreamParams[];
  // info 等待宏任务（链式调度 microtask 排空）
  flushAsync: () => Promise<void>;
  // info 轮询等待条件成立
  waitForCondition: typeof waitForCondition;
  // info 清理（单例链重置 + spy 恢复）
  cleanup: () => void;
}

// info 构造 mock WebContents（捕获 send 载荷）
function createMockWebContents(sent: SentIpcPayload[]): WebContents {
  return {
    id: 1,
    isDestroyed: () => false,
    send: jest.fn((channel: string, payload: Record<string, unknown>) => {
      sent.push({ channel, payload });
    }),
  } as unknown as WebContents;
}

// info 等待宏任务排空（setTimeout 0 链式推进）
function flushAsync(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

// info 轮询等待条件成立（默认 2s 超时，50ms 间隔）
export async function waitForCondition(
  condition: () => boolean,
  timeoutMs = 2000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error('waitForCondition 超时');
    }
    await flushAsync();
  }
}

// info 创建集成夹具
export async function createUnifiedStreamFixture(): Promise<UnifiedStreamFixture> {
  // info 重置单例链（StreamManager/SqliteBackend/Edge agent），保证测试隔离
  resetStreamManager();
  resetSqliteBackend();
  resetEdgeAiAgent();

  const memory = new MemoryBackend();
  // info 拦截 getSqliteBackend：agent 工厂创建 sessionManager 时注入 MemoryBackend
  // info 经 requireActual 拿 CJS exports 对象（可变属性），spyOn 替换后模块间调用全部走 spy
  const sessionModule = jest.requireActual(
    '../../../../../aiRuntime/core/session',
  ) as {
    getSqliteBackend: typeof getSqliteBackend;
  };
  const backendSpy = jest
    .spyOn(sessionModule, 'getSqliteBackend')
    // info MemoryBackend 满足 PersistenceBackend 语义；BasicsModel 专属方法集成链不触达
    .mockReturnValue(memory as unknown as ReturnType<typeof getSqliteBackend>);

  const sentPayloads: SentIpcPayload[] = [];
  const mockWebContents = createMockWebContents(sentPayloads);

  const agent = getEdgeAiAgent();

  const manager = getStreamManager();
  // info reset 后重挂 Edge steer 延续 handler（registerEdgeSteerContinuation 的
  // info registered 幂等标记不感知 resetStreamManager，新实例会缺 handler 丢弃 steer 链）
  manager.setSteerContinuationHandler(edgeSteerContinuationHandler);

  // info LLM 边界 mock：替换 AiRuntimeCore 单例的 streamChat（chat 循环保持真实）
  // info 每次调用按序消费一组文本脚本（text-delta 流），并捕获调用参数供断言
  const core = getAiRuntimeCore();
  const capturedStreamParams: AiRuntimeStreamParams[] = [];
  const streamChatSpy = jest.spyOn(core, 'streamChat');
  // info 防御：resolveRuntimeConfig 不读真实 openclaw.json（better-sqlite3 在 jest 下 DLOPEN 失败）
  // info 返回带 capabilities 的最小配置（chat 循环读取 .capabilities）
  jest.spyOn(core, 'resolveRuntimeConfig').mockResolvedValue({
    capabilities: {},
  } as never);
  // info 防御：D9 模型快照触发的账户配置解析（同样不读真实 openclaw.json）
  jest
    .spyOn(resolveConfigModule, 'resolveRuntimeConfigForAccount')
    .mockResolvedValue({ capabilities: {} } as never);
  // info 防御：自动命名流（chat 完成后异步触发 core.generate → 真实网络调用风险）
  jest
    .spyOn(core, 'generate')
    .mockResolvedValue({ text: '测试标题' } as never);

  // info 注入受控 LLM 脚本（string[] 简写为 { deltas } 轮）
  function setLLMScript(script: (string[] | LLMStreamTurn)[]): void {
    streamChatSpy.mockReset();
    capturedStreamParams.length = 0;
    // info 构造受控 streamChat 返回（fullStream 产 text-delta/额外 parts + collectResult 汇总）
    function makeResult(turn: LLMStreamTurn): {
      streamResult: { fullStream: AsyncIterable<unknown> };
      collectResult: () => Promise<{
        text: string;
        toolCalls: never[];
        finishReason: 'stop';
      }>;
    } {
      const deltas = turn.deltas ?? [];
      return {
        streamResult: {
          fullStream: (async function* () {
            for (const delta of deltas) {
              yield { type: 'text-delta', delta };
            }
            for (const part of turn.parts ?? []) {
              yield part;
            }
            // info 挂起门：流保持打开直到测试侧释放（steer/abort 时序控制）
            if (turn.holdUntil) {
              await turn.holdUntil;
            }
          })(),
        },
        collectResult: async () => ({
          text: deltas.join(''),
          toolCalls: [],
          finishReason: 'stop',
        }),
      };
    }
    for (const item of script) {
      const turn: LLMStreamTurn = Array.isArray(item) ? { deltas: item } : item;
      streamChatSpy.mockImplementationOnce(async (params) => {
        capturedStreamParams.push(params);
        return makeResult(turn) as unknown as Awaited<
          ReturnType<typeof core.streamChat>
        >;
      });
    }
    // info 脚本耗尽后回退：干净空回复
    streamChatSpy.mockImplementation(async (params) => {
      capturedStreamParams.push(params);
      return makeResult({}) as unknown as Awaited<
        ReturnType<typeof core.streamChat>
      >;
    });
  }

  return {
    manager,
    memory,
    sentPayloads,
    handleOpen: (params) => handleUnifiedStreamChat(params, mockWebContents),
    mustGetMessage: async (messageId) => {
      const getMessage = agent.getMessage;
      if (!getMessage) {
        throw new Error('agent 未实现 getMessage');
      }
      return getMessage.call(agent, messageId);
    },
    handleAbort: (topicId) => handleUnifiedAbort(topicId),
    agent,
    setLLMScript,
    capturedStreamParams,
    flushAsync: () => flushAsync(),
    waitForCondition,
    cleanup: () => {
      streamChatSpy.mockRestore();
      backendSpy.mockRestore();
      jest.restoreAllMocks();
      // info 卸载 steer 延续 handler，避免泄漏到其他套件
      getStreamManager().setSteerContinuationHandler(null);
      resetStreamManager();
      resetSqliteBackend();
      resetEdgeAiAgent();
    },
  };
}

// info 断言辅助：提取指定 channel 的全部 IPC 载荷
export function payloadsOf(
  sent: SentIpcPayload[],
  channel: string,
): Array<Record<string, unknown>> {
  return sent.filter((entry) => entry.channel === channel).map((e) => e.payload);
}

// info IPC 通道常量（与 IpcWebContentsListener 一致）
export const IPC_CHANNELS = {
  chunk: 'edge-ai-stream:chunk',
  done: 'edge-ai-stream:done',
  error: 'edge-ai-stream:error',
} as const;
