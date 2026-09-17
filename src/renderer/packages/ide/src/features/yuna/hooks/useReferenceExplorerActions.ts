import { useMemo, type Dispatch, type SetStateAction } from 'react';
import { readStoredWorkspaceLauncher } from '../components/shell/workspaceLaunchers';
import type { ShellLayoutMode } from '../components/shell/shellLayoutStorage';
import type { WorkspaceExplorerReadonlyActions } from '../components/sidebar/WorkspaceExplorer';
import type { TFunction } from '../i18n';
import { MAIN_ROOT_KEY, type YunaFolder } from '../utils/workspaceFolders';

export type UseReferenceExplorerActionsParams = {
	shell: NonNullable<Window['yunaShell']> | undefined;
	/** 多根 folder 列表（rootKey → 参考根绝对路径解析用） */
	folders: YunaFolder[];
	t: TFunction;
	/** 操作失败提示（与主树动作集共用 toast 通道） */
	notifyError: (msg: string) => void;
	appendEditorTerminal: (init?: { cwdRel?: string }) => Promise<void> | void;
	setLayoutMode: Dispatch<SetStateAction<ShellLayoutMode>>;
	setEditorTerminalVisible: (visible: boolean) => void;
};

/**
 * 参考项目树右键动作子集（在集成终端中打开 / 在外部编辑器中打开 / 复制相对路径）。
 *
 * 与主树动作集的关键差异：
 * - 终端 cwd 与外部编辑器 relPath 均解析为参考根下绝对路径
 *   （终端 resolveTerminalCwd 对绝对路径直通；openInExternalTool 沙箱仅接受主根内相对路径，
 *   绝对路径直通为主进程配套改动）
 * - 复制相对路径直接走 navigator.clipboard（参考根相对路径无主根沙箱语义）
 *
 * 仅当 shell 存在时返回非空对象；不提供任何写操作（重命名/删除/新建等）。
 */
export function useReferenceExplorerActions(
	params: UseReferenceExplorerActionsParams
): WorkspaceExplorerReadonlyActions | null {
	const { shell, folders, t, notifyError, appendEditorTerminal, setLayoutMode, setEditorTerminalVisible } =
		params;

	return useMemo((): WorkspaceExplorerReadonlyActions | null => {
		if (!shell) {
			return null;
		}
		/** 将参考根相对路径解析为该根下绝对路径（folder 未命中返回 null） */
		const joinAbsForRoot = (rel: string, rootKey?: string): string | null => {
			const key = (rootKey ?? '').trim();
			if (!key || key === MAIN_ROOT_KEY) {
				return null;
			}
			const folder = folders.find((f) => f.rootKey === key);
			if (!folder) {
				return null;
			}
			const root = folder.absPath.replace(/\\/g, '/').replace(/\/$/, '');
			const sub = rel.replace(/\\/g, '/').replace(/^\//, '');
			return sub ? `${root}/${sub}` : root;
		};
		return {
			openInTerminal: async (cwdRel, rootKey) => {
				setLayoutMode('editor');
				setEditorTerminalVisible(true);
				// info 参考根 cwd 解析为绝对路径后传入（主进程对绝对路径直通；解析失败回退原值）
				const absCwd = joinAbsForRoot(cwdRel, rootKey) ?? cwdRel;
				await appendEditorTerminal(absCwd !== '' ? { cwdRel: absCwd } : undefined);
			},
			openInExternalEditor: async (rel, rootKey) => {
				const abs = joinAbsForRoot(rel, rootKey);
				if (!abs) {
					return;
				}
				const r = (await shell.invoke('workspace:openInExternalTool', {
					tool: readStoredWorkspaceLauncher(),
					// info 绝对路径直通（主进程 resolveInRoot 拒绝绝对路径，参考根走直通分支）
					relPath: abs,
				})) as { ok?: boolean; error?: string };
				if (!r?.ok) {
					notifyError(r?.error ?? t('explorer.errOpenExternal'));
				}
			},
			copyRelativePath: async (rel) => {
				try {
					await navigator.clipboard.writeText(rel.replace(/\\/g, '/'));
				} catch {
					notifyError(t('explorer.errClipboard'));
				}
			},
		};
	}, [shell, folders, t, notifyError, appendEditorTerminal, setLayoutMode, setEditorTerminalVisible]);
}
