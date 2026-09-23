/**
 * agentBehaviorSettingsCore — agent 行为档位读写共享核
 *
 * IDE 设置面板（settings:agentBehaviorGet/Set）与 public 公共路由（技能自主修改）
 * 共用同一读写链路：当前值 + 补丁合并 → 归一 → IdeYunaSettingsStore 快照落盘 → 广播刷新。
 * 部分补丁语义：仅覆盖请求中显式提供的字段，未提供字段保留现值。
 */
import type { AgentBehavior } from '../../../aiRuntime/ide/prompts/agentBehaviorCore';
import {
  normalizeAgentBehavior,
  readAgentBehavior,
} from '../../../aiRuntime/ide/prompts/agentBehaviorCore';
import { aiLogger } from '../../../logger';

/** 通知依赖（测试可注入替身，避免拖入窗口广播链） */
export type NotifyDeps = {
  notifyPromptCatalogChanged: () => Promise<void>;
};

/** 默认通知实现：清线程级上下文快照缓存 + 向全部 yuna 窗口广播（与设置面板保存一致） */
export const defaultNotifyDeps: NotifyDeps = {
  notifyPromptCatalogChanged: async () => {
    try {
      const { clearThreadWorkspaceContextCache } = await import(
        '../../../aiRuntime/ide/chat/ideChatService'
      );
      clearThreadWorkspaceContextCache();
    } catch {
      /* 缓存失效失败不阻塞保存 */
    }
    try {
      const { broadcastToYunaWindows } = await import(
        '../../../routerWin/ide/yunaAppWindow'
      );
      broadcastToYunaWindows('ide-chat:event', {
        type: 'prompt_catalog_updated',
      });
    } catch {
      /* 广播失败不阻塞保存 */
    }
  },
};

/** 读当前行为档位（磁盘直读；未配置返回默认档 default/gated/空自定义） */
export async function readAgentBehaviorState(): Promise<AgentBehavior> {
  return readAgentBehavior();
}

/**
 * 合并写入行为档位：现值 + 补丁（仅显式字段覆盖）→ 归一 → 落盘 → 通知
 * @param rawPatch 部分补丁对象（四字段均可选；非法值归一回落默认/置空）
 * @param deps 通知依赖（默认真实广播）
 */
export async function writeAgentBehaviorState(
  rawPatch: unknown,
  deps: NotifyDeps = defaultNotifyDeps,
): Promise<{ ok: true; behavior: AgentBehavior }> {
  const current = readAgentBehavior();
  const rec =
    rawPatch && typeof rawPatch === 'object' && !Array.isArray(rawPatch)
      ? (rawPatch as Record<string, unknown>)
      : {};
  // info 部分补丁合并：仅显式提供的字段覆盖现值，避免单字段调用抹掉其他配置
  const merged = {
    personality:
      rec.personality !== undefined ? rec.personality : current.personality,
    delegationBias:
      rec.delegationBias !== undefined
        ? rec.delegationBias
        : current.delegationBias,
    customIdentity:
      rec.customIdentity !== undefined
        ? rec.customIdentity
        : current.customIdentity,
    customPersona:
      rec.customPersona !== undefined
        ? rec.customPersona
        : current.customPersona,
    agentName: rec.agentName !== undefined ? rec.agentName : current.agentName,
    userNickname:
      rec.userNickname !== undefined ? rec.userNickname : current.userNickname,
    personalityNote:
      rec.personalityNote !== undefined
        ? rec.personalityNote
        : current.personalityNote,
  };
  const behavior = normalizeAgentBehavior(merged);
  const { settingsStore } = await import('./settingsRpc');
  const { StoreStorageKey } = await import('../../../../consts');
  const snapshot =
    (settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as Record<
      string,
      unknown
    > | undefined) ?? {};
  settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
    ...snapshot,
    agentBehavior: behavior,
  });
  await deps.notifyPromptCatalogChanged();
  aiLogger.info(
    `[agent-behavior] 行为档位已更新: personality=${behavior.personality} delegationBias=${behavior.delegationBias}`,
  );
  return { ok: true, behavior };
}

/**
 * 提示词覆盖变更联动：清空线程级上下文快照缓存 + 向全部 yuna 窗口广播
 * prompt_catalog_updated（各窗口感知后刷新面板/新轮生效）
 */
export async function notifyPromptCatalogChanged(): Promise<void> {
  await defaultNotifyDeps.notifyPromptCatalogChanged();
}
