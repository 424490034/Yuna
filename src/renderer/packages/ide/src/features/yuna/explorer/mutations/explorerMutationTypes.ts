/**
 * explorerMutationTypes — 资源管理器写操作集的参数与公开签名。
 * 工厂拆分后由各子模块共享，对外签名与拆分前保持一致。
 */

import type { Dispatch, SetStateAction } from 'react';
import type { EditorTab } from '../../components/editor/EditorTabBar';
import type { EditorInlineDiffState } from '../../hooks/useEditorTabs';
import type { TFunction } from '../../i18n';
import type { YunaFolder } from '../../utils/workspaceFolders';
import type { ExplorerDeleteBatchResult } from '../deleteDetails';
import type { ExplorerReadonlyGlobs } from '../explorerReadonly';
import type { ExplorerClipboardItem, ExplorerImportOptions, ExplorerPasteResult } from '../types';
import type { IncrementalNamingMode } from '../../../../../../../../shared/ide/incrementalNaming';

/** 写操作集工厂参数 */
export type CreateExplorerMutationsParams = {
	shell: NonNullable<Window['yunaShell']>;
	t: TFunction;
	/** 本树所属根键（缺省主项目） */
	rootKey?: string;
	/** 多根 folder 列表（joinAbs 与 tab 消歧用） */
	folders: YunaFolder[];
	/** 主项目根绝对路径（主树 joinAbs 用） */
	workspace: string;
	/** 操作失败提示（与主树动作集共用 toast 通道） */
	notifyError: (msg: string) => void;
	/** 操作成功提示（导入/移动完成后的轻反馈，绿色 toast） */
	notifyInfo: (msg: string) => void;
	/** 重名增量命名策略（缺省 simple；禁用时重名直接报冲突） */
	incrementalNaming?: IncrementalNamingMode;
	/** 只读 glob 配置（files.readonlyInclude/readonlyExclude；写操作前门禁） */
	readonlyGlobs?: ExplorerReadonlyGlobs;

	// editor tabs 同步
	setOpenTabs: Dispatch<SetStateAction<EditorTab[]>>;
	activeTabId: string | null;
	setActiveTabId: (id: string | null) => void;
	filePath: string;
	setFilePath: (path: string) => void;
	setEditorValue: Dispatch<SetStateAction<string>>;
	// 内联 diff 按路径键控的状态更新（目录重命名/移动时同步其下子文件条目）
	setEditorInlineDiffByPath: Dispatch<SetStateAction<Record<string, EditorInlineDiffState>>>;

	refreshGit: () => void | Promise<unknown>;
};

/** 资源管理器写操作集（新建/重命名/粘贴/删除 + 打开标签同步） */
export type ExplorerMutations = {
	createEntry: (parentRel: string, name: string, kind: 'file' | 'dir') => Promise<boolean>;
	/** 导入仓外（操作系统）条目到目标目录：复制语义，重名自动增量命名；部分成功也返回 true */
	importEntries: (destDirRel: string, absPaths: string[], options?: ExplorerImportOptions) => Promise<boolean>;
	/** 仓内拖拽移动条目到目标目录：剪切粘贴语义（重名自动增量命名 + 打开标签路径同步） */
	moveEntries: (destDirRel: string, items: ExplorerClipboardItem[]) => Promise<boolean>;
	rename: (rel: string, isDir: boolean, nextName: string) => Promise<boolean>;
	/** 粘贴剪贴板条目：返回明细结果（ok/moved/copied/failed），部分成功也记录已完成部分的撤销 */
	pasteEntries: (
		destDirRel: string,
		mode: 'copy' | 'cut',
		items: ExplorerClipboardItem[],
		nameOverrides: Record<string, string>
	) => Promise<ExplorerPasteResult>;
	trashEntries: (rels: string[]) => Promise<boolean>;
	/** 移到回收站并返回逐项结果（降级永久删除时只重试失败项用） */
	trashEntriesDetailed: (rels: string[]) => Promise<ExplorerDeleteBatchResult>;
	deletePermanentEntries: (rels: string[]) => Promise<boolean>;
	/** 永久删除并返回逐项结果 */
	deletePermanentDetailed: (rels: string[]) => Promise<ExplorerDeleteBatchResult>;
	/** 相对路径 → 本根绝对路径 */
	joinAbs: (rel: string) => string;
	/** 相对路径只读判定（文件/目录；供原生粘贴等入口在发起写请求前复用） */
	isReadonlyRel: (rel: string, isDirectory?: boolean) => boolean;
};
