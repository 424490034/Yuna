/**
 * SCM「与工作区比较」hook：按文件取工作区差异并驱动只读弹窗。
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import type { TFunction } from '../../../../i18n';
import type { ScmDiffTextModalProps } from './ScmDiffTextModal';

/** 最小 shell 调用接口（便于测试注入） */
export interface ScmCompareShell {
	invoke(channel: string, ...args: unknown[]): Promise<unknown>;
}

/** 比较 hook 入参 */
export interface UseScmCompareWithWorkspaceParams {
	/** shell 调用入口（空 = 不请求） */
	shell: ScmCompareShell | undefined;
	/** 仓库根键（main / 参考根） */
	rootKey: string;
	/** 国际化函数 */
	t: TFunction;
}

/** 比较 hook 结果 */
export interface ScmCompareWithWorkspace {
	/** 打开指定路径的工作区差异 */
	openCompare(rel: string): void;
	/** 关闭弹窗 */
	closeCompare(): void;
	/** 弹窗属性（直接展开到组件） */
	modal: ScmDiffTextModalProps;
}

/** 工作区差异响应形状 */
interface DiffWorktreeResponse {
	ok?: boolean;
	diff?: string;
	isBinary?: boolean;
	error?: string;
}

/** SCM「与工作区比较」hook */
export function useScmCompareWithWorkspace(params: UseScmCompareWithWorkspaceParams): ScmCompareWithWorkspace {
	const { shell, rootKey, t } = params;
	// 当前比较目标（null = 弹窗关闭）
	const [target, setTarget] = useState<string | null>(null);
	// 差异文本
	const [diff, setDiff] = useState('');
	// 空态或错误提示
	const [hint, setHint] = useState('');
	// 是否加载中
	const [loading, setLoading] = useState(false);
	// 请求序号（丢弃过期响应）
	const requestSeq = useRef(0);

	/** 关闭弹窗并作废进行中的请求 */
	const closeCompare = useCallback(() => {
		requestSeq.current += 1;
		setTarget(null);
		setDiff('');
		setHint('');
		setLoading(false);
	}, []);

	/** 打开指定路径的工作区差异 */
	const openCompare = useCallback(
		(rel: string) => {
			if (!shell) {
				return;
			}
			const seq = ++requestSeq.current;
			setTarget(rel);
			setDiff('');
			setHint('');
			setLoading(true);
			void (async () => {
				try {
					const r = (await shell.invoke('git:diffWorktree', { rel }, rootKey)) as DiffWorktreeResponse;
					if (seq !== requestSeq.current) {
						return;
					}
					if (r?.ok === false) {
						setHint(r.error || t('scm.errAction'));
						return;
					}
					if (r?.isBinary === true) {
						setHint(t('app.gitBinary'));
						return;
					}
					setDiff(typeof r?.diff === 'string' ? r.diff : '');
				} catch {
					if (seq === requestSeq.current) {
						setHint(t('scm.errAction'));
					}
				} finally {
					if (seq === requestSeq.current) {
						setLoading(false);
					}
				}
			})();
		},
		[shell, rootKey, t]
	);

	/** 弹窗属性（目标路径拼接比较标题） */
	const modal = useMemo<ScmDiffTextModalProps>(
		() => ({
			open: target !== null,
			title: target ? `${target} · ${t('scm.action.compareWithWorkspace')}` : '',
			diff,
			loading,
			hint,
			onClose: closeCompare,
		}),
		[target, t, diff, loading, hint, closeCompare]
	);

	return { openCompare, closeCompare, modal };
}
