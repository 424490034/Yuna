/** useExplorerReferenceWiring — 参考项目增删/绑定接线（toast 统一反馈 + 只读徽标刷新） */

import { useCallback, useMemo } from 'react';
import { useAppShellGitActions, useAppShellWorkspace } from '../../../../../agent-chat/src/components/shell/appShellContexts';
import type { TFunction } from '../../../../../agent-chat/src/i18n';

/** 桌面壳 API 类型 */
type Shell = NonNullable<Window['yunaShell']>;

/** 参考项目接线入参 */
export type UseExplorerReferenceWiringParams = {
	/** 桌面壳 API */
	shell: Shell | undefined;
	/** 文案函数 */
	t: TFunction;
	/** 轻提示通道 */
	showTransientToast: (ok: boolean, text: string) => void;
};

/** 参考项目接线返回值 */
export type ExplorerReferenceWiringResult = {
	/** 参考项目增删请求进行中 */
	referenceActionBusy: boolean;
	/** 添加参考项目 */
	onAddReferenceFolder: (absPath: string) => Promise<boolean>;
	/** 移除参考项目 */
	onRemoveReferenceFolder: (rootKey: string) => Promise<boolean>;
	/** 为指定工作区绑定参考项目 */
	onBindReferenceForWorkspace: (mainPath: string) => Promise<void>;
	/** 移除当前工作区的参考项目 */
	onRemoveReferenceForWorkspace: (rootKey: string) => void;
	/** 刷新指定参考根的只读 git 徽标 */
	refreshReferenceStatus: (rootKey: string) => void;
};

/** 参考项目增删/绑定接线 */
export function useExplorerReferenceWiring({
	shell,
	t,
	showTransientToast,
}: UseExplorerReferenceWiringParams): ExplorerReferenceWiringResult {
	const { addReferenceFolder, removeReferenceFolder, referenceActionBusy } = useAppShellWorkspace();
	const { refreshReferenceStatus, clearReferenceStatus } = useAppShellGitActions();

	/** 参考项目错误码 → 提示文案 */
	const mapReferenceError = useCallback(
		(code?: string): string => {
			switch (code) {
				case 'already-referenced':
					return t('app.referenceErrAlready');
				case 'nested-with-main':
				case 'nested-with-reference':
				case 'same-as-main':
					return t('app.referenceErrNested');
				case 'not-a-directory':
					return t('app.referenceErrNotDir');
				case 'path-not-found':
					return t('app.referenceErrNotFound');
				case 'invalid-path':
					return t('app.referenceErrInvalidPath');
				default:
					return code ?? t('app.referenceErrUnknown');
			}
		},
		[t],
	);

	/** 添加参考项目入口（供侧栏拖拽与「+」按钮调用） */
	const onAddReferenceFolder = useCallback(
		async (absPath: string): Promise<boolean> => {
			const r = await addReferenceFolder(absPath);
			if (r.ok) {
				const name = absPath.replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? absPath;
				showTransientToast(true, t('app.referenceAddSuccess', { name }));
				const key = absPath.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
				void refreshReferenceStatus(key);
				return true;
			}
			showTransientToast(
				false,
				t('app.referenceAddFailed', { reason: mapReferenceError(r.error) }),
			);
			return false;
		},
		[addReferenceFolder, mapReferenceError, showTransientToast, t, refreshReferenceStatus],
	);

	/** 移除参考项目入口 */
	const onRemoveReferenceFolder = useCallback(
		async (rootKey: string): Promise<boolean> => {
			const r = await removeReferenceFolder(rootKey);
			if (r.ok) {
				showTransientToast(true, t('app.referenceRemoveSuccess'));
				clearReferenceStatus(rootKey);
			} else {
				showTransientToast(
					false,
					t('app.referenceRemoveFailed', { reason: mapReferenceError(r.error) }),
				);
			}
			return r.ok;
		},
		[removeReferenceFolder, mapReferenceError, showTransientToast, t, clearReferenceStatus],
	);

	/** 为指定工作区绑定参考项目（弹目录选择框） */
	const onBindReferenceForWorkspace = useCallback(
		async (mainPath: string): Promise<void> => {
			if (!shell) {
				return;
			}
			const picked = (await shell.invoke('workspace:pickDirectory')) as {
				ok?: boolean;
				canceled?: boolean;
				path?: string;
			};
			if (!picked.ok || !picked.path) {
				return;
			}
			const r = await addReferenceFolder(picked.path, mainPath);
			if (r.ok) {
				const name = picked.path.replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? picked.path;
				showTransientToast(true, t('app.referenceAddSuccess', { name }));
			} else {
				showTransientToast(
					false,
					t('app.referenceAddFailed', { reason: mapReferenceError(r.error) }),
				);
			}
		},
		[shell, showTransientToast, t, addReferenceFolder, mapReferenceError],
	);

	/** 移除当前工作区的参考项目 */
	const onRemoveReferenceForWorkspace = useCallback(
		(rootKey: string): void => {
			void onRemoveReferenceFolder(rootKey);
		},
		[onRemoveReferenceFolder],
	);

	return useMemo(
		() => ({
			referenceActionBusy,
			onAddReferenceFolder,
			onRemoveReferenceFolder,
			onBindReferenceForWorkspace,
			onRemoveReferenceForWorkspace,
			refreshReferenceStatus,
		}),
		[
			referenceActionBusy,
			onAddReferenceFolder,
			onRemoveReferenceFolder,
			onBindReferenceForWorkspace,
			onRemoveReferenceForWorkspace,
			refreshReferenceStatus,
		],
	);
}
