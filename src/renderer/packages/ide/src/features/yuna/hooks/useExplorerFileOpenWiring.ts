/** useExplorerFileOpenWiring — 资源管理器文件打开接线（布局分流 + 参考根前缀解析 + 展示名映射） */

import { useCallback, useMemo } from 'react';
import type { ShellLayoutMode } from '../../../../../agent-chat/src/components/shell/shellLayoutStorage';
import type { AgentConversationFileOpenOptions } from '../../../../../agent-chat/src/hooks/useFileOperations';
import type { ComposerLineRange } from '../../../../../agent-chat/src/utils/composerSegments';
import { MAIN_ROOT_KEY, type YunaFolder } from '../../../../../agent-chat/src/utils/workspaceFolders';
import type { OpenFileInTab } from './explorerWiringCore';

/** 打开文件接线入参 */
export type UseExplorerFileOpenWiringParams = {
	/** 当前布局模式 */
	layoutMode: ShellLayoutMode;
	/** 打开标签 */
	openFileInTab: OpenFileInTab;
	/** agent 布局侧栏文件预览开启器 */
	openAgentSidebarFilePreview: (
		rel: string,
		revealLine?: number,
		revealEndLine?: number,
		options?: AgentConversationFileOpenOptions,
	) => Promise<void> | void;
	/** 主项目展示名 */
	workspaceBasename: string;
	/** 多根 folder 清单 */
	folders: YunaFolder[];
};

/** 打开文件接线返回值 */
export type ExplorerFileOpenWiringResult = {
	/** 资源管理器/快捷面板打开文件 */
	onExplorerOpenFile: (
		rawRel: string,
		revealLine?: number,
		revealEndLine?: number,
		options?: AgentConversationFileOpenOptions,
	) => Promise<void>;
	/** 打开参考项目内文件 */
	onExplorerReferenceOpenFile: (rel: string, rootKey: string, opts?: { pinned?: boolean }) => void;
	/** composer @ 菜单打开文件回调 */
	composerExplorerOpenRel: (rel: string, lineRange?: ComposerLineRange) => void;
	/** composer 文件 chip 预览回调 */
	onAtMentionFileChipPreview: (relPath: string, lineRange?: ComposerLineRange) => void;
	/** 多根展示名 */
	rootNameOf: (rootKey: string) => string;
	/** 参考项目展示名映射 */
	referenceNames: Record<string, string>;
};

/** 资源管理器文件打开接线 */
export function useExplorerFileOpenWiring({
	layoutMode,
	openFileInTab,
	openAgentSidebarFilePreview,
	workspaceBasename,
	folders,
}: UseExplorerFileOpenWiringParams): ExplorerFileOpenWiringResult {
	/** 资源管理器/快捷面板打开文件（按布局分流；参考项目结果带 rootKey 前缀） */
	const onExplorerOpenFile = useCallback(
		async (
			rawRel: string,
			revealLine?: number,
			revealEndLine?: number,
			options?: AgentConversationFileOpenOptions,
		) => {
			const sepIndex = rawRel.indexOf('::');
			if (sepIndex > 0) {
				const rootKey = rawRel.slice(0, sepIndex);
				const rel = rawRel.slice(sepIndex + 2);
				await openFileInTab(rel, revealLine, revealEndLine, { ...options, rootKey });
				return;
			}
			if (layoutMode === 'agent') {
				await openAgentSidebarFilePreview(rawRel, revealLine, revealEndLine, options);
				return;
			}
			await openFileInTab(rawRel, revealLine, revealEndLine, options);
		},
		[layoutMode, openAgentSidebarFilePreview, openFileInTab],
	);

	/** 打开参考项目内文件（编辑器 tab 携带 rootKey） */
	const onExplorerReferenceOpenFile = useCallback(
		(rel: string, rootKey: string, opts?: { pinned?: boolean }) => {
			void openFileInTab(rel, undefined, undefined, { rootKey, forcePinned: opts?.pinned === true });
		},
		[openFileInTab],
	);

	/** composer @ 菜单打开文件回调 */
	const composerExplorerOpenRel = useCallback(
		(rel: string, lineRange?: ComposerLineRange) => {
			void onExplorerOpenFile(rel, lineRange?.startLine, lineRange?.endLine);
		},
		[onExplorerOpenFile],
	);

	/** composer 文件 chip 预览回调 */
	const onAtMentionFileChipPreview = useCallback(
		(relPath: string, lineRange?: ComposerLineRange) => {
			void onExplorerOpenFile(relPath, lineRange?.startLine, lineRange?.endLine);
		},
		[onExplorerOpenFile],
	);

	/** 多根展示名（rootKey → basename） */
	const rootNameOf = useCallback(
		(rootKey: string) => {
			if (rootKey === MAIN_ROOT_KEY) {
				return workspaceBasename;
			}
			return folders.find((f) => f.rootKey === rootKey)?.name ?? rootKey;
		},
		[workspaceBasename, folders],
	);

	/** 参考项目展示名映射 */
	const referenceNames = useMemo(() => {
		const map: Record<string, string> = {};
		for (const f of folders) {
			if (f.kind === 'reference') {
				map[f.rootKey] = f.name;
			}
		}
		return map;
	}, [folders]);

	return useMemo(
		() => ({
			onExplorerOpenFile,
			onExplorerReferenceOpenFile,
			composerExplorerOpenRel,
			onAtMentionFileChipPreview,
			rootNameOf,
			referenceNames,
		}),
		[
			onExplorerOpenFile,
			onExplorerReferenceOpenFile,
			composerExplorerOpenRel,
			onAtMentionFileChipPreview,
			rootNameOf,
			referenceNames,
		],
	);
}
