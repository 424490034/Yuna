/**
 * 线程模型覆盖清理纯逻辑（便于单测）。
 *
 * 设置侧删减模型/平台提供商变更后，指向已删除或已禁用模型的会话级覆盖（thread.modelId）
 * 会永久悬挂：选择器悬空高亮、胶囊退化为裸 id、发送链继续使用失效模型。
 * 本模块按「有效模型 id 全集」批量清理失效覆盖，与渲染层的失效回落（UI 兜底）配套。
 */

/** 线程的最小形状（仅覆盖字段子集，解耦导入） */
export interface ThreadModelOverrideLike {
	/** 线程 id */
	id: string;
	/** 线程级模型覆盖（可选；空值视为未覆盖） */
	modelId?: string;
}

/**
 * 批量清除指向失效模型的会话覆盖（原地修改，返回是否有变更）。
 * @param threads 线程列表（原地清理）
 * @param validIds 有效模型 id 全集（本地条目 + 平台条目；trim 后比对）
 */
export function pruneStaleThreadModelOverrides(
	threads: ThreadModelOverrideLike[],
	validIds: unknown[],
): boolean {
	const validSet = new Set(
		(Array.isArray(validIds) ? validIds : [])
			.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
			.map((id) => id.trim()),
	);
	let changed = false;
	for (const thread of threads) {
		if (!thread.modelId || validSet.has(thread.modelId)) {
			continue;
		}
		// info 平台（ocm-）/插件（plm-）条目不落本地模型列表：不在这轮 validIds 内属预期，豁免清理
		if (thread.modelId.startsWith('ocm-') || thread.modelId.startsWith('plm-')) {
			continue;
		}
		delete thread.modelId;
		changed = true;
	}
	return changed;
}
