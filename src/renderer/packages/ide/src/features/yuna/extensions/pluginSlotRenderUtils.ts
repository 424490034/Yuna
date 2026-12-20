/**
 * pluginSlotRenderUtils — 插件槽位渲染共用工具（渲染层）。
 *
 * 聚合三个消费面（模型选择器行内徽标 / 触发胶囊徽标 / 设置分区图标）共享的：
 *   - 渲染结果归一（同 PluginSlotOutlet 口径）
 *   - 插件模型条目 id（`plm-<provider>:<modelId>`）路由解析
 *   - 模型 label 槽渲染器订阅（官方 conversation.input.model.label → chat.model.option.label）
 */
import { useMemo, useSyncExternalStore, type ReactNode } from 'react';

import {
	isRenderablePluginSlotRegistration,
	pluginSlotRegistry,
	type PluginSlotContext,
} from './pluginSlotsCore';

export type { PluginSlotContext };

/** 渲染结果归一（null/boolean/非法形态渲染为空，防插件缺陷炸宿主） */
export function normalizePluginNode(rendered: unknown): ReactNode {
	if (rendered === null || rendered === undefined || typeof rendered === 'boolean') {
		return null;
	}
	if (typeof rendered === 'string' || typeof rendered === 'number') {
		return rendered;
	}
	if (typeof rendered === 'object') {
		return rendered as ReactNode;
	}
	return null;
}

/** 解析插件模型条目 id（`plm-<provider>:<modelId>`）为路由两段（形态不符回落空段） */
export function parsePluginModelRoute(entryId: string): { provider: string; modelId: string } {
	const rest = entryId.startsWith('plm-') ? entryId.slice(4) : '';
	const separator = rest.indexOf(':');
	if (separator <= 0 || separator === rest.length - 1) {
		return { provider: '', modelId: '' };
	}
	return { provider: rest.slice(0, separator), modelId: rest.slice(separator + 1) };
}

/**
 * 订阅模型 label 槽渲染器（按插件去重，注册表变更自动刷新）
 *
 * 官方 ui-model-selection 契约：conversation.input.model.label 是 single/keyed 槽，
 * 每插件取首条渲染器（同插件多 provider seat 由插件组件按 owner.provider.id 自过滤）。
 *
 * @returns pluginId → 渲染器映射
 */
export function usePluginModelLabelRenderers(): Map<
	string,
	(context: PluginSlotContext) => unknown
> {
	const version = useSyncExternalStore(
		pluginSlotRegistry.subscribe,
		pluginSlotRegistry.getVersion,
		pluginSlotRegistry.getVersion,
	);
	return useMemo(() => {
		void version;
		const map = new Map<string, (context: PluginSlotContext) => unknown>();
		for (const entry of pluginSlotRegistry.list('chat.model.option.label')) {
			if (isRenderablePluginSlotRegistration(entry) && !map.has(entry.pluginId)) {
				map.set(entry.pluginId, entry.renderer);
			}
		}
		return map;
	}, [version]);
}
