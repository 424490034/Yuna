/**
 * Harness composer 环境装配：从 settings:get 读取 composer 所需的设置子集
 * （agentCustomization / capabilitySettings / 模型条目与多模态/思考/更大上下文开关），随设置变更广播刷新
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
	DEFAULT_CAPABILITY_SETTINGS,
	normalizeCapabilitySettings,
	type CapabilitySettings,
} from '../../../../../../../shared/ide/capabilitySettings';
import {
	defaultAgentCustomization,
	type AgentCustomization,
} from '../../yuna/types/agentSettingsTypes';
import { coerceThinkingByModelId, type ThinkingLevel } from '../../yuna/types/ipcTypes';
import type { UserModelEntry } from '../../yuna/utils/modelCatalog';

/** settings:get 快照中 composer 关心的最小形状 */
interface SettingsSnapshot {
	/** agent 域（agentCustomization 原始形状） */
	agent?: Record<string, unknown> | undefined;
	/** capabilities 域（电脑操作/浏览器引擎开关） */
	capabilities?: Record<string, unknown> | undefined;
	/** models 域（模型条目 + 多模态/思考/更大上下文开关） */
	models?: {
		entries?: unknown;
		multimodalByModelId?: unknown;
		thinkingByModelId?: unknown;
		maxContextByModelId?: unknown;
	} | undefined;
}

/** 装配结果 */
export interface HarnessComposerEnv {
	/** 浮层控制器设置子集（空技能/模板时斜杠菜单相应分区为空） */
	composerSettings: {
		mergedAgentCustomization: AgentCustomization;
		promptTemplates: never[];
		capabilitySettings: CapabilitySettings;
	};
	/** 模型条目（图片上传门控） */
	modelEntries: UserModelEntry[];
	/** 模型 id → 多模态开关 */
	multimodalByModelId: Record<string, boolean>;
	/** 模型 id → 思考档位 */
	thinkingByModelId: Record<string, ThinkingLevel>;
	/** 模型 id → 更大上下文开关 */
	maxContextByModelId: Record<string, boolean>;
}

/** 把 models.entries 宽松归一为 UserModelEntry 列表 */
function normalizeModelEntries(raw: unknown): UserModelEntry[] {
	if (!Array.isArray(raw)) {
		return [];
	}
	const out: UserModelEntry[] = [];
	for (const item of raw) {
		if (!item || typeof item !== 'object') {
			continue;
		}
		const record = item as Record<string, unknown>;
		const id = typeof record.id === 'string' ? record.id : '';
		if (!id) {
			continue;
		}
		out.push({
			id,
			providerId: typeof record.providerId === 'string' ? record.providerId : '',
			displayName: typeof record.displayName === 'string' ? record.displayName : '',
			requestName: typeof record.requestName === 'string' ? record.requestName : '',
			...(typeof record.maxOutputTokens === 'number' ? { maxOutputTokens: record.maxOutputTokens } : {}),
			...(typeof record.contextWindowTokens === 'number' ? { contextWindowTokens: record.contextWindowTokens } : {}),
			...(record.supportsVision === true ? { supportsVision: true } : {}),
		});
	}
	return out;
}

/** 把 multimodalByModelId 宽松归一为布尔表 */
function normalizeMultimodal(raw: unknown): Record<string, boolean> {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return {};
	}
	const out: Record<string, boolean> = {};
	for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
		if (key && typeof value === 'boolean') {
			out[key] = value;
		}
	}
	return out;
}

/** 把 maxContextByModelId 宽松归一为布尔表（非法键丢弃，语义与多模态一致） */
function normalizeMaxContext(raw: unknown): Record<string, boolean> {
	return normalizeMultimodal(raw);
}

/** Harness composer 环境装配 hook */
export function useHarnessComposerEnv(): HarnessComposerEnv {
	/** 设置快照（首次读取完成前为空，按空缺省渲染） */
	const [snapshot, setSnapshot] = useState<SettingsSnapshot | null>(null);
	/** shell 引用（每次渲染读取，保持回调依赖稳定） */
	const shell = typeof window === 'undefined' ? undefined : window.yunaShell;

	/** 读取 settings:get 快照（失败保持现状，等待下次广播） */
	const load = useCallback(async () => {
		if (!shell) {
			return;
		}
		try {
			const st = (await shell.invoke('settings:get')) as SettingsSnapshot | undefined;
			setSnapshot(st ?? {});
		} catch {
			// info 读取失败保持现状：等待 subscribeSettingsChanged 广播重试
		}
	}, [shell]);

	// info 挂载读取一次；设置变更广播后重取（模型增删/能力开关即时跟随）
	useEffect(() => {
		void load();
		const unsubscribe = shell?.subscribeSettingsChanged?.(() => {
			void load();
		});
		return () => {
			unsubscribe?.();
		};
	}, [load, shell]);

	/** 浮层控制器设置子集（快照未就绪时按缺省渲染） */
	const composerSettings = useMemo(() => {
		const defs = defaultAgentCustomization();
		const ag = (snapshot?.agent ?? {}) as Partial<AgentCustomization>;
		const merged: AgentCustomization = {
			...defs,
			...ag,
			skills: Array.isArray(ag.skills) ? ag.skills : [],
			commands: Array.isArray(ag.commands) ? ag.commands : [],
		};
		return {
			mergedAgentCustomization: merged,
			promptTemplates: [] as never[],
			capabilitySettings: snapshot?.capabilities
				? normalizeCapabilitySettings(snapshot.capabilities)
				: DEFAULT_CAPABILITY_SETTINGS,
		};
	}, [snapshot]);

	/** 模型条目与多模态/思考/更大上下文开关 */
	const modelEntries = useMemo(() => normalizeModelEntries(snapshot?.models?.entries), [snapshot]);
	const multimodalByModelId = useMemo(
		() => normalizeMultimodal(snapshot?.models?.multimodalByModelId),
		[snapshot],
	);
	const thinkingByModelId = useMemo(
		() => coerceThinkingByModelId(snapshot?.models?.thinkingByModelId),
		[snapshot],
	);
	const maxContextByModelId = useMemo(
		() => normalizeMaxContext(snapshot?.models?.maxContextByModelId),
		[snapshot],
	);

	return useMemo(
		() => ({ composerSettings, modelEntries, multimodalByModelId, thinkingByModelId, maxContextByModelId }),
		[composerSettings, modelEntries, multimodalByModelId, thinkingByModelId, maxContextByModelId],
	);
}
