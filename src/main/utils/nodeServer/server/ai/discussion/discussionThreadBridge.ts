// info 语音讨论线程桥：讨论会话作为主对话 agent 线程的「语音壳」（dsh-voice-mode 模式）
// info 职责：chat:send 派发 + 线程事件订阅归约（delta→TTS 切句 / tool_call→agent-working / done→字幕入流）
// info 真相源是主对话线程（消息历史/工具执行/上下文管理全部复用主对话 agent 能力），本桥只做事件观察与语音输出
// info chatRpc 经动态导入接线（避免 jest node 环境拖入 Electron 重依赖链；生产惰性加载零提前成本）
import { randomUUID } from 'node:crypto';
import type {
  DiscussionDepth,
  DiscussionEvent,
} from '../../../../../../shared/ide/discussionSettings';
import { subscribeIdeChatThreadEvents } from '../../../../aiRuntime/ide/chat/ideChatThreadEventBus';
import type { DiscussionTtsQueue } from './ttsQueue';

/** chat:send 动作派发函数形状（与 runChatRpcAction 同签名，测试可注入 mock） */
export type ChatRpcActionRunner = (
  action: string,
  args: unknown[],
  yunaWinId: string,
) => Promise<unknown>;

/** 生产动作派发：动态 import chatRpc（jest node 环境下若被调用会拖入 Electron 链，测试一律注入 mock 不走此路径） */
async function defaultRunAction(action: string, args: unknown[], yunaWinId: string): Promise<unknown> {
  const mod = (await import('../../ideAsync/chatRpc')) as { runChatRpcAction: ChatRpcActionRunner };
  return mod.runChatRpcAction(action, args, yunaWinId);
}

/** 线程桥可注入依赖（测试 mock runAction/subscribe 或注入同步伪桥） */
export interface DiscussionThreadBridgeDeps {
  /** chat RPC 动作派发（默认动态导入 runChatRpcAction） */
  runAction?: ChatRpcActionRunner;
  /** 线程事件订阅（默认 subscribeIdeChatThreadEvents） */
  subscribe?: typeof subscribeIdeChatThreadEvents;
  /** TTS 队列工厂（每会话一个；句入队即合成） */
  createTtsQueue?: (publish: (evt: DiscussionEvent) => void) => DiscussionTtsQueue;
  /** 同步伪桥工厂（测试专用：注入后跳过异步建桥直接回填，规避 handleSegment 早于桥就绪的时序） */
  createBridgeSync?: (yunaWinId: string, depth: DiscussionDepth) => DiscussionThreadBridge;
}

/** 主对话线程事件载荷（语音壳消费的最小形状，宽松解析） */
export interface IdeChatThreadEventShape {
  type?: string;
  threadId?: string;
  text?: string;
  name?: string;
  message?: string;
}

/** 讨论轮次观察回调集（桥归约线程事件后回调会话核心） */
export interface DiscussionTurnObserver {
  /** 正文增量（喂字幕流 + TTS 切句） */
  onDelta: (turnId: string, delta: string) => void;
  /** 工具调用开始（agent-working 状态反馈，toolBeep 等价物） */
  onToolUse: (toolName: string) => void;
  /** 回合完成（fullText 为聚合正文；empty 表示无正文产出） */
  onDone: (fullText: string) => void;
  /** 回合错误 */
  onError: (message: string) => void;
}

/** 生成的讨论线程桥实例 */
export interface DiscussionThreadBridge {
  /** 主对话线程 id */
  threadId: string;
  /** 发送用户轮（口语化语境前缀随消息携带；返回聚合正文） */
  sendTurn: (text: string, observer: DiscussionTurnObserver) => Promise<string>;
  /** 发送收敛轮（Brief 提取 prompt；返回最终回复全文） */
  sendConverge: (prompt: string, observer: DiscussionTurnObserver) => Promise<string>;
  /** 取消当前线程回合（打断/收敛中止） */
  abort: () => Promise<void>;
  /** 释放（取消线程事件订阅） */
  dispose: () => void;
}

/** 讨论语境前缀（首条消息携带，随历史进入模型上下文；不污染全局设置） */
export function buildDiscussionContextPrefix(depth: DiscussionDepth): string {
  const depthGuide =
    depth === 1 ? '少追问，尽早给出总结。' : depth === 3 ? '多角度推演，主动质疑风险。' : '追问与总结并重。';
  return `[语音讨论·口语化模式] 本会话通过语音进行，回复要求：全程口语化短句；不用 Markdown 与列表；单轮不超过 150 字；${depthGuide}`;
}

/** 运行一个被观察的轮次：先挂订阅 → chat:send → 等待 done/error → 返回聚合正文 */
export async function createThreadBridge(
  yunaWinId: string,
  depth: DiscussionDepth,
  deps?: DiscussionThreadBridgeDeps,
): Promise<DiscussionThreadBridge> {
  const runAction = deps?.runAction ?? defaultRunAction;
  const subscribe = deps?.subscribe ?? subscribeIdeChatThreadEvents;
  // info 新建主对话线程：createScoped 必带 scopeRoot（归属当前窗口工作区身份；不切换窗口焦点线程）。
  // info 窗口根解析与 chatRpc 同口径（readIdeIdentityForWindow 含 untitled/file 形态身份键，优先于裸根）；
  // info 窗口未挂工作区（blank 窗口，解析为空）回退全局快照根——语音讨论不应因空工作区窗口不可用
  let scopeRoot = '';
  try {
    const roots = await import('../../ideAsync/workspaceWindowRoots');
    const identity = roots.readIdeIdentityForWindow(yunaWinId);
    const root = roots.readIdeRootForWindow(yunaWinId);
    if (identity || root) {
      scopeRoot = identity ?? root ?? '';
    } else {
      const snapshot = await import('../../ideAsync/workspaceSnapshot');
      scopeRoot = snapshot.readIdeWorkspaceRoot() ?? '';
    }
  } catch {
    // info 解析失败（测试环境）置空：createScoped 将报 invalid-scope-root，由上层 thread-bridge-failed 兜底
  }
  const created = (await runAction('threads:createScoped', [scopeRoot], yunaWinId)) as { ok: boolean; id?: string };
  if (!created.ok || !created.id) {
    throw new Error('thread-create-failed');
  }
  const threadId = created.id;
  return {
    threadId,
    /** 发送用户轮：派发 chat:send 并挂事件观察（resolve 于 done/error） */
    sendTurn: (text, observer) => runObservedTurn(runAction, subscribe, yunaWinId, threadId, text, observer),
    /** 发送收敛轮：同通道，prompt 由调用方组装 */
    sendConverge: (prompt, observer) => runObservedTurn(runAction, subscribe, yunaWinId, threadId, prompt, observer),
    /** 取消当前线程回合 */
    abort: async () => {
      await runAction('chat:abort', [threadId], yunaWinId);
    },
    /** 释放订阅 */
    dispose: () => {
      // info 订阅在 runObservedTurn 内按轮挂载、轮末自清，无跨轮持久订阅
    },
  };
}

/** 被观察轮次结算超时（毫秒）：done/error 事件丢失（订阅断线等）时兜底拒绝，防止回合挂死 */
const OBSERVED_TURN_TIMEOUT_MS = 120000;

/** 运行一个被观察的轮次：先挂订阅 → chat:send → 等待 done/error → resolve 聚合正文（error 时 reject） */
function runObservedTurn(
  runAction: NonNullable<DiscussionThreadBridgeDeps['runAction']>,
  subscribe: NonNullable<DiscussionThreadBridgeDeps['subscribe']>,
  yunaWinId: string,
  threadId: string,
  text: string,
  observer: DiscussionTurnObserver,
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let unsubscribe: (() => void) | null = null;
    /** 正文聚合（done 事件的 text 优先，delta 累计兜底） */
    let fullText = '';
    /** 结算守卫（resolve/reject 只走一次） */
    let finished = false;
    const settle = (fn: () => void): void => {
      if (finished) {
        return;
      }
      finished = true;
      unsubscribe?.();
      clearTimeout(timeoutTimer);
      fn();
    };
    // info 兜底超时：done/error 迟迟不到（断线/事件丢失）时按错误结算，防回合挂死
    const timeoutTimer = setTimeout(() => {
      settle(() => {
        observer.onError('agent-turn-timeout');
        reject(new Error('agent-turn-timeout'));
      });
    }, OBSERVED_TURN_TIMEOUT_MS);
    unsubscribe = subscribe(threadId, (payload) => {
      const evt = (payload ?? {}) as IdeChatThreadEventShape;
      if (evt.threadId && evt.threadId !== threadId) {
        return;
      }
      if (finished) {
        return;
      }
      if (evt.type === 'delta' && typeof evt.text === 'string') {
        fullText += evt.text;
        observer.onDelta(`obs-${randomUUID().slice(0, 8)}`, evt.text);
        return;
      }
      if (evt.type === 'tool_call' && typeof evt.name === 'string') {
        observer.onToolUse(evt.name);
        return;
      }
      if (evt.type === 'tool_result' && typeof evt.name === 'string') {
        return;
      }
      if (evt.type === 'done') {
        // info done 事件的 text 为主线程落库正文（含 ttsr 改写）；为空回落 delta 累计
        const finalText = typeof evt.text === 'string' && evt.text.length > 0 ? evt.text : fullText;
        settle(() => {
          observer.onDone(finalText);
          resolve(finalText);
        });
        return;
      }
      if (evt.type === 'error') {
        settle(() => {
          observer.onError(typeof evt.message === 'string' ? evt.message : 'agent-error');
          reject(new Error(typeof evt.message === 'string' ? evt.message : 'agent-error'));
        });
      }
    });
    void runAction('chat:send', [{ threadId, text }], yunaWinId).then((resp: unknown) => {
      const r = (resp ?? {}) as { ok?: boolean; error?: string };
      if (!r.ok) {
        settle(() => reject(new Error(r.error ?? 'chat-send-failed')));
      }
    }).catch((err: unknown) => {
      settle(() => reject(err instanceof Error ? err : new Error(String(err))));
    });
  });
}
