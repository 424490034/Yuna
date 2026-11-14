/**
 * explorerRevealTarget — 编辑器激活文件 → 资源管理器联动定位目标计算（纯函数）。
 *
 * 只在「autoReveal 开启 + 激活 tab 有路径 + 归属已知且可达根（主根/参考根）」时产出
 * {rootKey, rel}；外部文件（ext）、git 虚拟文档（git-error）、失联根与空 folders 一律
 * 返回 null（未命中路径 → 保持资源管理器现状不联动）。
 */

import type { YunaFolder } from '../utils/workspaceFolders';
import { MAIN_ROOT_KEY } from '../utils/workspaceFolders';
import { DEFAULT_AUTO_REVEAL_EXCLUDE, isPathOrAncestorExcluded } from '../../../../../../../shared/ide/explorerGlob';

/** 活动编辑器 tab 的最小形状（只需归属根与相对路径） */
export type ActiveEditorTabLike = {
	/** 归属根键（缺省视为主根） */
	rootKey?: string;
	/** 根内相对路径（可能带首尾空白或反斜杠） */
	filePath: string;
};

/** 联动定位目标（rootKey 供多根树定位到对应根；rel 为归一化相对路径） */
export type ExplorerRevealTarget = { rootKey: string; rel: string };

/**
 * 计算编辑器激活文件在资源管理器的联动定位目标。
 * @param p 参数（autoReveal 开关 / 活动 tab / 当前工作区 folder 清单）
 * @returns 命中已知可达根时返回 {rootKey, rel}，否则 null
 */
export function resolveExplorerRevealTarget(p: {
	/** 资源管理器自动定位开关（explorer.autoReveal；兼容历史布尔值） */
	autoReveal: boolean | 'off' | 'on' | 'focusNoScroll';
	/** 自动定位排除（explorer.autoRevealExclude；缺省用默认值） */
	autoRevealExclude?: readonly string[];
	/** 激活编辑器 tab（无激活 tab 传 null/undefined） */
	activeTab: ActiveEditorTabLike | null | undefined;
	/** 当前工作区 folder 清单（主根 + 参考根；未就绪时为空数组） */
	folders: readonly YunaFolder[];
}): ExplorerRevealTarget | null {
	// info 开关关闭不联动（三态模式 off 与历史 false 同义）
	if (p.autoReveal === false || p.autoReveal === 'off') {
		return null;
	}
	// info 无激活 tab 不联动
	if (!p.activeTab) {
		return null;
	}
	// info 路径归一：去首尾空白 + 反斜杠转正斜杠；空路径不联动
	const rel = p.activeTab.filePath.trim().replace(/\\/g, '/');
	if (!rel) {
		return null;
	}
	// info 归属根缺省视为主根
	const rootKey = p.activeTab.rootKey || MAIN_ROOT_KEY;
	// info 未命中已知可达根（ext 外部文件 / git-error 虚拟文档 / 失联根 / folders 未就绪）不联动
	const folder = p.folders.find((f) => f.rootKey === rootKey);
	if (!folder || folder.exists === false) {
		return null;
	}
	// info 排除规则（自身或祖先命中则不联动；缺省 node_modules/bower_components）
	const exclude = p.autoRevealExclude ?? DEFAULT_AUTO_REVEAL_EXCLUDE;
	if (isPathOrAncestorExcluded(rel, exclude)) {
		return null;
	}
	return { rootKey, rel };
}
