/**
 * ask 表单主进程设置读取：超时与系统通知开关。
 */
import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from './ideYunaSettingsStore';

/** ask 运行设置 */
export interface AskRuntimeSettings {
	/** 决策超时（毫秒；0=关闭） */
	timeoutMs: number;
	/** 是否发送系统通知 */
	notifyEnabled: boolean;
}

/** 归一化 ask 设置（纯函数，便于单测） */
export function normalizeAskSettings(agent: Record<string, unknown>): AskRuntimeSettings {
	const rawSeconds = Number(agent.askTimeoutSeconds ?? 0);
	const seconds = Number.isFinite(rawSeconds)
		? Math.min(3600, Math.max(0, Math.round(rawSeconds)))
		: 0;
	return {
		timeoutMs: seconds * 1000,
		notifyEnabled: agent.askNotifyEnabled !== false,
	};
}

/** 读取当前 ask 设置（设置快照 agent 域，兼容历史 agentCustomization） */
export function readAskSettings(): AskRuntimeSettings {
	try {
		const snapshot = getIdeYunaSettingsStore().get(
			StoreStorageKey.IdeYunaSettingsStore,
		) as Record<string, unknown> | undefined;
		const agent =
			snapshot && typeof snapshot === 'object'
				? (snapshot.agent ?? snapshot.agentCustomization)
				: undefined;
		if (!agent || typeof agent !== 'object' || Array.isArray(agent)) {
			return normalizeAskSettings({});
		}
		return normalizeAskSettings(agent as Record<string, unknown>);
	} catch {
		return normalizeAskSettings({});
	}
}
