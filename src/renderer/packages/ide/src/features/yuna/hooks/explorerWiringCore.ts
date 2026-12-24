/** explorerWiringCore — 资源管理器接线用纯函数集合（分组映射/导入只读门禁/命令清单） */

import type { TFunction } from '../../../../../agent-chat/src/i18n';
import type { OpenEditorsGroup } from '../../../../../agent-chat/src/explorer/openEditorsCore';
import { isReadonlyByGlobs } from '../../../../../agent-chat/src/explorer/explorerReadonly';
import { MAIN_ROOT_KEY } from '../../../../../agent-chat/src/utils/workspaceFolders';
import {
	resolveExplorerCommandEnabled,
	type ExplorerCommandGateInput,
	type ExplorerQuickCommand,
} from '../components/common/explorerQuickCommands';
import type { AgentConversationFileOpenOptions } from '../../../../../agent-chat/src/hooks/useFileOperations';

/** 打开标签选项（与文件操作链路保持一致） */
export type OpenFileInTabOptions = {
	/** 后台打开（不切换活动标签） */
	background?: boolean;
	/** 归属根键 */
	rootKey?: string;
	/** 保留预注入的内联 diff */
	preserveInlineDiff?: boolean;
	/** 提交 diff 视图右侧版本内容 */
	modifiedContent?: string;
	/** 显式落组 */
	targetGroupId?: string;
	/** 定位起始列 */
	revealColumn?: number;
	/** 定位结束列 */
	revealEndColumn?: number;
	/** 启动恢复保持布局 */
	skipLayoutFlip?: boolean;
} & AgentConversationFileOpenOptions;

/** 打开标签函数签名 */
export type OpenFileInTab = (
	rel: string,
	revealLine?: number,
	revealEndLine?: number,
	options?: OpenFileInTabOptions,
) => Promise<void> | void;

/** 导入目标只读判定入参 */
export type ExplorerImportReadonlyInput = {
	/** 目标所属根键 */
	rootKey: string;
	/** 根内相对路径（空串表示根自身） */
	rel: string;
	/** 参考根是否可编辑（false 时参考根整体只读） */
	referencesEditable?: boolean;
	/** 只读命中 glob */
	include?: readonly string[];
	/** 只读豁免 glob */
	exclude?: readonly string[];
};

/**
 * 判定资源管理器导入目标是否只读（系统剪贴板导入门禁）。
 * 参考根不可编辑时整体只读；其余按只读 glob 判定，根自身不置只读。
 */
export function resolveExplorerImportReadonly(input: ExplorerImportReadonlyInput): boolean {
	if (input.rootKey !== MAIN_ROOT_KEY && input.referencesEditable === false) {
		return true;
	}
	if (input.rel === '') {
		return false;
	}
	return isReadonlyByGlobs(input.rel, true, {
		include: input.include ?? [],
		exclude: input.exclude ?? [],
	});
}

/** 编辑器分组最小形状（只需组标识与组内标签序列） */
export type OpenEditorGroupLike = {
	/** 组标识 */
	id: string;
	/** 组内标签 id 序列 */
	tabIds: readonly string[];
};

/**
 * 构造 Open Editors 分组数据（单组时返回 undefined 保持平铺视图）。
 */
export function buildOpenEditorGroups(
	groups: readonly OpenEditorGroupLike[],
	t: TFunction,
): readonly OpenEditorsGroup[] | undefined {
	if (groups.length <= 1) {
		return undefined;
	}
	return groups.map((group, index) => ({
		groupId: group.id,
		label: t('explorer.openEditorsGroupLabel', { n: String(index + 1) }),
		tabIds: group.tabIds,
	}));
}

/** 命令清单构造回调集合（run 内部保留各自门禁防御） */
export type ExplorerQuickCommandHandlers = {
	/** 新建文件 */
	newFile: () => void;
	/** 新建文件夹 */
	newFolder: () => void;
	/** 刷新资源管理器与 Git 徽标 */
	refresh: () => void;
	/** 折叠全部 */
	collapseAll: () => void;
	/** 在资源管理器显示活动文件 */
	revealActiveFile: () => void;
	/** 复制活动文件绝对路径 */
	copyActivePath: () => void;
	/** 复制活动文件相对路径 */
	copyActiveRelativePath: () => void;
	/** 与已选中项比较 */
	compareWithSelected: () => void;
};

/**
 * 构造命令面板的资源管理器命令清单（无工作区时返回空清单隐藏整组）。
 * 可用性统一复用门控纯函数，保证 8 条命令的启停语义与测试口径一致。
 */
export function buildExplorerQuickCommands(
	input: ExplorerCommandGateInput,
	handlers: ExplorerQuickCommandHandlers,
	t: TFunction,
): readonly ExplorerQuickCommand[] {
	const gate = resolveExplorerCommandEnabled(input);
	if (!gate.visible) {
		return [];
	}
	return [
		{
			id: 'explorer.newFile',
			label: t('explorer.command.newFile'),
			enabled: gate.enabled['explorer.newFile'],
			run: handlers.newFile,
		},
		{
			id: 'explorer.newFolder',
			label: t('explorer.command.newFolder'),
			enabled: gate.enabled['explorer.newFolder'],
			run: handlers.newFolder,
		},
		{
			id: 'explorer.refresh',
			label: t('explorer.command.refresh'),
			enabled: gate.enabled['explorer.refresh'],
			run: handlers.refresh,
		},
		{
			id: 'explorer.collapseAll',
			label: t('explorer.command.collapseAll'),
			enabled: gate.enabled['explorer.collapseAll'],
			run: handlers.collapseAll,
		},
		{
			id: 'explorer.revealActiveFile',
			label: t('explorer.command.revealActiveFile'),
			enabled: gate.enabled['explorer.revealActiveFile'],
			run: handlers.revealActiveFile,
		},
		{
			id: 'explorer.copyActivePath',
			label: t('explorer.command.copyActivePath'),
			enabled: gate.enabled['explorer.copyActivePath'],
			run: handlers.copyActivePath,
		},
		{
			id: 'explorer.copyActiveRelativePath',
			label: t('explorer.command.copyActiveRelativePath'),
			enabled: gate.enabled['explorer.copyActiveRelativePath'],
			run: handlers.copyActiveRelativePath,
		},
		{
			id: 'explorer.compareWithSelected',
			label: t('explorer.command.compareWithSelected'),
			enabled: gate.enabled['explorer.compareWithSelected'],
			run: handlers.compareWithSelected,
		},
	];
}
