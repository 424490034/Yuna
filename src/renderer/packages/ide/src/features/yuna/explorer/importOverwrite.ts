/**
 * importOverwrite — 覆盖导入的确认白名单载体。
 *
 * 公开导入选项保持原签名；覆盖意图通过 overwriteNames 追加传递，
 * 只有确认弹窗中展示过的冲突条目名才允许替换既有文件。
 */

import type { ExplorerImportOptions } from './types';

/** 带覆盖白名单的导入选项 */
export type ExplorerImportOptionsWithOverwrite = ExplorerImportOptions & {
	/** 确认允许覆盖的条目名（未列入者仍走增量命名/跳过） */
	overwriteNames?: readonly string[];
};

/**
 * 读取覆盖白名单（缺省空数组，表示不覆盖任何既有条目）。
 * @param options 导入选项
 */
export function readOverwriteNames(options: ExplorerImportOptions | undefined): string[] {
	/** 扩展视图（公开类型不含该字段） */
	const extended = options as ExplorerImportOptionsWithOverwrite | undefined;
	const names = extended?.overwriteNames;
	if (!Array.isArray(names)) {
		return [];
	}
	return names.filter((name): name is string => typeof name === 'string' && name.trim() !== '');
}
