/** DSH Host actionCards 服务桥：客户端用户动作走官方 kind handler，缺失时交由宿主日志兜底。 */

import { getRootCtx } from '../cordisRuntime';
import { getDshAgentFacade } from './dshSessionCompat';

interface OfficialActionCardsLike {
  act: (
    agent: unknown,
    cardId: string,
    verb: string,
    payload?: Record<string, unknown>,
  ) => Promise<unknown>;
}

/** 读取 cordis root 中官方 interaction/action-cards 提供的服务。 */
export function readOfficialActionCards(): OfficialActionCardsLike | undefined {
  const ctx = getRootCtx() as unknown as {
    get?: (name: string) => unknown;
    actionCards?: unknown;
  } | undefined;
  if (!ctx) return undefined;
  let candidate: unknown;
  try {
    candidate = typeof ctx.get === 'function' ? ctx.get('actionCards') : ctx.actionCards;
  } catch {
    candidate = ctx.actionCards;
  }
  if (!candidate || typeof candidate !== 'object') return undefined;
  return typeof (candidate as { act?: unknown }).act === 'function'
    ? candidate as OfficialActionCardsLike
    : undefined;
}

/**
 * 调官方 actionCards.act；返回 undefined 仅表示官方服务未挂载，调用错误继续上抛。
 */
export async function actDshActionCardThroughOfficialService(input: {
  readonly threadId: string;
  readonly cardId: string;
  readonly verb: string;
  readonly payload?: Record<string, unknown>;
}): Promise<unknown | undefined> {
  const service = readOfficialActionCards();
  if (!service) return undefined;
  const agent = getDshAgentFacade(input.threadId);
  return await service.act(agent, input.cardId, input.verb, input.payload);
}

/**
 * 官方 Remote `actionCards.act` 的 wire 首参是 SessionId；在通用 remoteCall 中把
 * 它水合为当前 IDE 会话的 Agent 门面，避免直接透传字符串导致 not-live-root。
 */
export async function hydrateDshRemoteCallArgs(
  namespace: string,
  method: string,
  args: readonly unknown[],
  service?: unknown,
): Promise<unknown[]> {
  if (namespace === 'actionCards' && method === 'act' && typeof args[0] === 'string') {
    return [getDshAgentFacade(args[0]), ...args.slice(1)];
  }
  if (
    namespace === 'workspaceFiles'
    && typeof args[0] === 'string'
    && service
    && typeof (service as { scopeOf?: unknown }).scopeOf === 'function'
  ) {
    const signal = args.find((candidate): candidate is AbortSignal => candidate instanceof AbortSignal);
    const scopeOf = (service as {
      scopeOf(sessionId: string, signal?: AbortSignal): Promise<unknown>;
    }).scopeOf.bind(service);
    const scope = await scopeOf(args[0], signal);
    if (!scope) throw new Error(`workspace file scope is unavailable for session ${args[0]}`);
    return [scope, ...args.slice(1)];
  }
  return [...args];
}
