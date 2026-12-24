/**
 * 插件运行态（技能/命令/MCP/插件模型）加载与事件驱动刷新。
 * - 切换工作区时先清空旧项目贡献再加载；
 * - 同一工作区内的后台刷新保留现有快照，新数据返回后整体替换；
 * - 插件生命周期与 LLM 模型目录变更事件触发静默刷新，打开模型选择器不再拉取。
 */
import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import {
	EMPTY_PLUGIN_RUNTIME_STATE,
	type PluginModelEntryView,
	type PluginRuntimeState,
} from '../../../../../agent-chat/src/types/pluginRuntimeTypes';
import { scheduleIdleWorkspaceLoad } from '../utils/idleWorkspaceLoad';

/** 尚未加载过任何工作区时的哨兵 */
const UNSET_WORKSPACE = Symbol('unset-plugin-runtime-workspace');

/**
 * 插件模型条目宽进窄出（字段类型校验，非法条目丢弃；description 仅合法字符串保留）
 */
function coercePluginModelEntry(raw: unknown): PluginModelEntryView | null {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return null;
	}
	const entry = raw as Partial<PluginModelEntryView>;
	if (typeof entry.id !== 'string' || entry.id.length === 0) {
		return null;
	}
	if (
		typeof entry.provider !== 'string' ||
		typeof entry.providerName !== 'string' ||
		typeof entry.modelName !== 'string'
	) {
		return null;
	}
	return {
		id: entry.id,
		provider: entry.provider,
		providerName: entry.providerName,
		modelName: entry.modelName,
		...(typeof entry.description === 'string' ? { description: entry.description } : {}),
	};
}

/**
 * 归一化插件运行态 RPC 响应：错误对象或缺字段的降级响应一律回落空态
 */
function coercePluginRuntimeState(next: unknown): PluginRuntimeState {
	if (!next || typeof next !== 'object') {
		return EMPTY_PLUGIN_RUNTIME_STATE;
	}
	const raw = next as Partial<PluginRuntimeState> & { ok?: unknown };
	if (raw.ok === false) {
		return EMPTY_PLUGIN_RUNTIME_STATE;
	}
	return {
		plugins: Array.isArray(raw.plugins) ? raw.plugins : [],
		skills: Array.isArray(raw.skills) ? raw.skills : [],
		commands: Array.isArray(raw.commands) ? raw.commands : [],
		mcpServers: Array.isArray(raw.mcpServers) ? raw.mcpServers : [],
		// info 插件模型逐条目宽进窄出（非法条目丢弃），数组缺省 []
		models: Array.isArray(raw.models)
			? raw.models
					.map(coercePluginModelEntry)
					.filter((entry): entry is PluginModelEntryView => entry !== null)
			: [],
	};
}

/** hook 返回值 */
export interface UsePluginRuntimeStateResult {
	/** 聚合后的插件运行态（含插件模型） */
	pluginRuntimeState: PluginRuntimeState;
	/** 请求后台刷新（信号量递增，不清空当前快照） */
	refreshPluginRuntime: () => void;
}

/**
 * 插件运行态加载与事件订阅 hook
 */
export function usePluginRuntimeState(
	shell: NonNullable<Window['yunaShell']> | undefined,
	workspace?: string | null,
): UsePluginRuntimeStateResult {
	const [pluginRuntimeState, setPluginRuntimeState] = useState<PluginRuntimeState>(EMPTY_PLUGIN_RUNTIME_STATE);
	const [pluginRuntimeRefreshTicker, setPluginRuntimeRefreshTicker] = useState(0);
	/** 当前快照对应的加载来源工作区 */
	const loadedWorkspaceRef = useRef<string | null | undefined | typeof UNSET_WORKSPACE>(UNSET_WORKSPACE);
	const refreshPluginRuntime = useCallback(() => {
		setPluginRuntimeRefreshTicker((ticker) => ticker + 1);
	}, []);

	useEffect(() => {
		if (!shell) {
			setPluginRuntimeState(EMPTY_PLUGIN_RUNTIME_STATE);
			loadedWorkspaceRef.current = UNSET_WORKSPACE;
			return;
		}
		// info 仅工作区变化时清空旧项目贡献；同工作区的后台刷新保留快照，等待新数据整体替换
		if (loadedWorkspaceRef.current !== workspace) {
			setPluginRuntimeState(EMPTY_PLUGIN_RUNTIME_STATE);
		}
		loadedWorkspaceRef.current = workspace;
		let cancelled = false;
		const cancelIdle = scheduleIdleWorkspaceLoad(() => {
			void (async () => {
				try {
					const next = (await shell.invoke('plugins:getRuntimeState')) as PluginRuntimeState;
					if (cancelled) {
						return;
					}
					startTransition(() => {
						setPluginRuntimeState(coercePluginRuntimeState(next));
					});
				} catch {
					// info 后台刷新失败保留旧快照；工作区切换后的首次加载状态此前已清空
				}
			})();
		});
		return () => {
			cancelled = true;
			cancelIdle();
		};
	}, [shell, workspace, pluginRuntimeRefreshTicker]);

	useEffect(() => {
		if (!shell?.subscribePluginsChanged) {
			return;
		}
		return shell.subscribePluginsChanged(() => {
			refreshPluginRuntime();
		});
	}, [shell, refreshPluginRuntime]);

	useEffect(() => {
		if (!shell?.subscribePluginRuntimeChanged) {
			return;
		}
		return shell.subscribePluginRuntimeChanged(() => {
			refreshPluginRuntime();
		});
	}, [shell, refreshPluginRuntime]);

	return { pluginRuntimeState, refreshPluginRuntime };
}
