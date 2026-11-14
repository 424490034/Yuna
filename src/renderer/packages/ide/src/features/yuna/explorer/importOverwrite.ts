/**
 * importOverwrite — 覆盖导入的确认白名单读取（权威类型见 types.ExplorerImportOptions）：
 * 覆盖意图通过 overwriteNames 追加传递，只有确认弹窗中展示过的冲突条目名才允许替换既有文件。
 */

import type { ExplorerImportOptions } from './types';

/**
 * 读取覆盖白名单（缺省空数组，表示不覆盖任何既有条目）。
 * @param options 导入选项
 */
export function readOverwriteNames(options: ExplorerImportOptions | undefined): string[] {
	const names = options?.overwriteNames;
	if (!Array.isArray(names)) {
		return [];
	}
	return names.filter((name): name is string => typeof name === 'string' && name.trim() !== '');
}
