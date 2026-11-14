/**
 * explorerCompareAction — 资源管理器「与选中项比较」打开链路（纯工厂）：
 * 读两文件内容后注入内联 diff 状态（A=original 左侧，B=modifiedContent 右侧），
 * 走提交画布 diff 的现成编辑器 tab 通道（preserveInlineDiff + modifiedContent）呈现只读对比。
 */

import { normalizeWorkspaceRelPath } from '../utils/agentFileChangesFromGit';
import type { EditorInlineDiffState } from './useEditorTabs';
import { MAIN_ROOT_KEY } from '../utils/workspaceFolders';

/** 打开 diff 所需的最小 shell 通道（invoke 子集，避免整壳依赖） */
export type CompareShell = {
	/** RPC 调用（fs:readFile） */
	invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
};

/** 比较动作依赖（shell + diff 状态写入 + 打开 tab） */
export type ExplorerCompareActionDeps = {
	shell: CompareShell;
	/** 内联 diff 状态写入（键 = 归一化 rel，与消费端 activeEditorInlineDiff 一致） */
	setEditorInlineDiffByPath: (updater: (prev: Record<string, EditorInlineDiffState>) => Record<string, EditorInlineDiffState>) => void;
	/** 打开编辑器 tab（opts.rootKey 携带归属根） */
	openFileInTab: (rel: string, revealLine?: number, revealEndLine?: number, opts?: { rootKey?: string; preserveInlineDiff?: boolean; modifiedContent?: string }) => Promise<void> | void;
};

/** fs:readFile 响应形状 */
type ReadFileResp = { ok?: boolean; content?: string; error?: string };

/**
 * 读取单文件文本（主进程拒绝二进制/超大文件时返回空串，与 git diff 通道占位语义一致）。
 * @param shell RPC 壳
 * @param rel 相对路径
 * @param rootKey 归属根键
 */
async function readFileText(shell: CompareShell, rel: string, rootKey: string): Promise<string> {
	const r = (await shell.invoke('fs:readFile', rel, { rootKey })) as ReadFileResp;
	return r?.ok && typeof r.content === 'string' ? r.content : '';
}

/**
 * 构造「与选中项比较」动作：A（暂存基线）为 diff 左侧，B（当前文件）为右侧。
 * @param deps 动作依赖
 */
export function createExplorerCompareAction(deps: ExplorerCompareActionDeps) {
	return async (a: { relPath: string; rootKey: string }, b: { relPath: string; rootKey: string }) => {
		const [original, modified] = await Promise.all([readFileText(deps.shell, a.relPath, a.rootKey), readFileText(deps.shell, b.relPath, b.rootKey)]);
		// diff 键与消费端一致取归一化 B 侧路径（SCM/提交 diff 同键空间）
		const normalizedRel = normalizeWorkspaceRelPath(b.relPath);
		deps.setEditorInlineDiffByPath((prev) => ({
			...prev,
			[normalizedRel]: {
				filePath: normalizedRel,
				originalContent: original,
				diff: '',
				reviewMode: 'readonly',
				modifiedContent: modified,
			},
		}));
		// preserveInlineDiff：加载流程保留预注入的双版本 diff；modifiedContent：缓冲同步为 B 内容保证 tab 与 diff 右侧一致
		await deps.openFileInTab(normalizedRel, undefined, undefined, {
			rootKey: b.rootKey && b.rootKey !== MAIN_ROOT_KEY ? b.rootKey : undefined,
			preserveInlineDiff: true,
			modifiedContent: modified,
		});
	};
}
