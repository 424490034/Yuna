/**
 * explorerFsRefreshTargets — 文件监听变更路径 → 受影响目录集合（纯函数）。
 *
 * 语义（与 watcher 广播的 paths 相对路径同口径，正斜杠）：
 * - 每条变更路径产出其完整前缀链（含路径本身；explorer 消费侧按 dir+loaded 过滤，文件项自然剔除）；
 * - 目录变更取其自身与父目录链；
 * - 根 rel='' 恒包含（根行徽标/排序兜底）；
 * - 空串/纯斜杠段跳过；反斜杠归一为正斜杠。
 */

/** 受影响目录目标（rootKey + rel，与 explorer 模型节点键同形） */
export type ExplorerRefreshTarget = { rootKey: string; rel: string };

/**
 * 变更相对路径集合折算为受影响目录清单（去重，根恒在首位）。
 * @param rootKey 归属根键
 * @param paths 变更相对路径（watcher 广播口径）
 * @returns 定向重拉目标清单
 */
export function dirsAffectedByPaths(rootKey: string, paths: readonly string[]): ExplorerRefreshTarget[] {
	/** 去重集合（rootKey + rel） */
	const seen = new Set<string>();
	/** 受影响目录清单 */
	const targets: ExplorerRefreshTarget[] = [];
	/** 写入去重目标 */
	const push = (rel: string): void => {
		const key = `${rootKey}\u0000${rel}`;
		if (seen.has(key)) {
			return;
		}
		seen.add(key);
		targets.push({ rootKey, rel });
	};
	push('');
	for (const raw of paths) {
		// info 规范化正斜杠并去除首尾斜杠（watcher 在 Windows 下可能带反斜杠）
		const rel = raw.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
		if (!rel) {
			continue;
		}
		/** 逐级父目录链（含目录自身） */
		const segments = rel.split('/');
		for (let i = 1; i <= segments.length; i += 1) {
			push(segments.slice(0, i).join('/'));
		}
	}
	return targets;
}
