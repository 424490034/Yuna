/**
 * explorerTypes — 资源管理器树/菜单/动作共享类型（纯类型，无运行时依赖）。
 */

import type { YunaFolder } from '../../utils/workspaceFolders';

/** 树条目（fs:listDir 产出） */
export type DirEntry = { name: string; isDirectory: boolean; rel: string };

/** 单目录列表数据（entries + 主进程 listDir 截断标记） */
export type DirListData = { entries: DirEntry[]; truncated: boolean; total: number };

/** 剪贴板条目（剪切/复制携带的文件项） */
export type ExplorerClipboardItem = { rel: string; isDir: boolean };

/** 资源管理器剪贴板状态（主树与参考树共享；mode 决定粘贴语义） */
export type ExplorerClipboardState = {
	mode: 'copy' | 'cut';
	items: ExplorerClipboardItem[];
	rootKey: string;
} | null;

/** 右键菜单对应的主进程 / 应用层能力（主树与参考树动作集完全一致） */
export type WorkspaceExplorerActions = {
	openToSide: (rel: string) => void;
	openInBrowser: (rel: string) => void;
	openWithDefault: (rel: string) => void;
	revealInOs: (rel: string) => void;
	/** 传入作为 PTY 工作目录的相对路径（文件则为所在目录）；rootKey 由树实例透传 */
	openInTerminal: (cwdRel: string, rootKey?: string) => void;
	/** 在外部编辑器中打开（绝对路径直通主进程 openInExternalTool） */
	openInExternalEditor: (rel: string, rootKey?: string) => void | Promise<void>;
	/** 在目录内创建条目（支持 `a/b/c` 多级路径；kind=file 时尾段为文件名） */
	createEntry: (parentRel: string, name: string, kind: 'file' | 'dir') => Promise<boolean>;
	/** 添加文件/文件夹到对话（isDir=true 时目录段以 tag 形式展示） */
	addToChat: (rel: string, isDir?: boolean) => void;
	addToNewChat: (rel: string, isDir?: boolean) => void;
	/** 粘贴剪贴板条目到目标目录（mode=copy 复制 / cut 移动；nameOverrides 承载重名增量命名结果） */
	pasteEntries: (
		destDirRel: string,
		mode: 'copy' | 'cut',
		items: ExplorerClipboardItem[],
		nameOverrides: Record<string, string>,
	) => Promise<boolean>;
	/** 导入仓外（操作系统）文件/文件夹到目标目录：复制语义，重名自动增量命名；成功/部分成功返回 true */
	importEntries: (destDirRel: string, absPaths: string[]) => Promise<boolean>;
	/** 仓内拖拽移动条目到目标目录：剪切粘贴语义（重名自动增量命名），成功返回 true */
	moveEntries: (destDirRel: string, items: ExplorerClipboardItem[]) => Promise<boolean>;
	copyAbsolutePath: (rel: string) => void;
	copyRelativePath: (rel: string) => void;
	/** 重命名条目：nextName 为已 trim 的新名称，成功返回 true（失败经错误提示反馈后可重试） */
	rename: (rel: string, isDirectory: boolean, nextName: string) => Promise<boolean>;
	/** 删除条目（移到回收站；多选批量），成功返回 true */
	trashEntries: (rels: string[]) => Promise<boolean>;
	/** 永久删除条目（不可恢复；多选批量），成功返回 true */
	deletePermanentEntries: (rels: string[]) => Promise<boolean>;
};

/** inline 输入状态机（新建文件/新建文件夹/重命名共用同一输入行） */
export type ExplorerInlineEdit =
	| { kind: 'new-file' | 'new-dir'; parentRel: string }
	| { kind: 'rename'; rel: string; isDir: boolean; initial: string }
	| null;

/** 资源管理器树实例对外暴露的命令（标题栏按钮经 ref 调用） */
export type WorkspaceExplorerHandle = {
	/** 在树根目录打开新建条目 inline 输入（kind 决定文件/文件夹） */
	beginCreate: (kind: 'file' | 'dir') => void;
	/** 折叠全部已展开目录 */
	collapseAll: () => void;
};

/** 侧栏搜索结果条目 */
export type ExplorerSearchResult = { rel: string; fileName: string; dir: string };

/** Find in Folder 范围（rootKey 定位根，dirRel 为目录相对路径） */
export type ExplorerFindScope = { rootKey: string; dirRel: string } | null;

/** 导出 folder 类型（树组件 props 用） */
export type { YunaFolder };
