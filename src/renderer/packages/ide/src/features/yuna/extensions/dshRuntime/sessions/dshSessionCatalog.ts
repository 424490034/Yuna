/** 把 IDE 原生线程目录投影为 DSH sessions 的宿主目录。 */
import type { ThreadInfo } from '../../../../../../../agent-chat/src/types/threadTypes';
import type { DshIdeSessionCatalog } from '../../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshSessionScopeTypes';

/** 仅为真实线程建立目录项，不伪造 IDE 未提供的 cwd。 */
export function createDshIdeSessionCatalog(
  threads: readonly Pick<ThreadInfo, 'id' | 'title' | 'updatedAt' | 'hasUserMessages' | 'isAwaitingReply' | 'dshAgentPreset' | 'turnStatus'>[],
  currentId?: string,
  workspace?: string,
  workspaceBySessionId?: ReadonlyMap<string, string>,
  projectionValuesBySessionId?: ReadonlyMap<string, Readonly<Record<string, unknown>>>,
): DshIdeSessionCatalog {
  return {
    entries: threads.map((thread) => {
      const cwd = workspaceBySessionId?.get(thread.id) ?? workspace;
      const projectionValues = {
        ...(thread.dshAgentPreset ? { agentPreset: thread.dshAgentPreset } : {}),
        ...(projectionValuesBySessionId?.get(thread.id) ?? {}),
      };
      return {
        id: thread.id,
        title: thread.title,
        updatedAt: thread.updatedAt,
        blank: thread.hasUserMessages !== true,
        running: thread.isAwaitingReply === true,
        ...(cwd ? { cwd } : {}),
        ...(Object.keys(projectionValues).length > 0 ? { projectionValues } : {}),
        ...(thread.turnStatus ? { turnStatus: thread.turnStatus } : {}),
      };
    }),
    ...(currentId === undefined || currentId.length === 0 ? {} : { currentId }),
  };
}
