/**
 * SCM 储藏查看 hook：经 git:stashShow 取储藏差异并驱动只读弹窗。
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import type { TFunction } from '../../../../i18n';
import type { ScmDiffTextModalProps } from '../compare/ScmDiffTextModal';

/** 最小 shell 调用接口（便于测试注入） */
export interface ScmStashViewShell {
	invoke(channel: string, ...args: unknown[]): Promise<unknown>;
}

/** 储藏查看 hook 入参 */
export interface UseScmStashViewParams {
	/** shell 调用入口（空 = 不请求） */
	shell: ScmStashViewShell | undefined;
	/** 仓库根标识（多根透传） */
	rootKey: string;
	/** 国际化函数 */
	t: TFunction;
}

/** 储藏查看目标 */
export interface ScmStashViewTarget {
	/** 储藏序号 */
	index: number;
	/** 储藏消息（标题展示用） */
	message: string;
}

/** 储藏查看结果 */
export interface ScmStashView {
	/** 当前查看目标（null = 弹窗关闭） */
	target: ScmStashViewTarget | null;
	/** 请求进行中（行级 loading 与防重复触发） */
	loading: boolean;
	/** 打开指定储藏的差异内容 */
	openStash(target: ScmStashViewTarget): void;
	/** 关闭弹窗并作废进行中的请求 */
	closeStash(): void;
	/** 弹窗属性（直接展开到组件） */
	modal: ScmDiffTextModalProps;
}

/** 储藏差异响应形状 */
interface StashShowResponse {
	ok?: boolean;
	diff?: string;
	error?: string;
}

/** SCM 储藏查看 hook */
export function useScmStashView(params: UseScmStashViewParams): ScmStashView {
	const { shell, rootKey, t } = params;
	// 当前查看目标（null = 弹窗关闭）
	const [target, setTarget] = useState<ScmStashViewTarget | null>(null);
	// 差异文本
	const [diff, setDiff] = useState('');
	// 空态或错误提示
	const [hint, setHint] = useState('');
	// 是否加载中
	const [loading, setLoading] = useState(false);
	// 请求序号（丢弃过期响应并拦截请求期间的重复触发）
	const requestSeq = useRef(0);

	/** 关闭弹窗并作废进行中的请求 */
	const closeStash = useCallback(() => {
		requestSeq.current += 1;
		setTarget(null);
		setDiff('');
		setHint('');
		setLoading(false);
	}, []);

	/** 打开指定储藏的差异内容 */
	const openStash = useCallback(
		(next: ScmStashViewTarget) => {
			if (!shell || loading) {
				return;
			}
			const seq = ++requestSeq.current;
			setTarget(next);
			setDiff('');
			setHint('');
			setLoading(true);
			void (async () => {
				try {
					const r = (await shell.invoke('git:stashShow', { index: next.index }, rootKey)) as StashShowResponse;
					if (seq !== requestSeq.current) {
						return;
					}
					if (r?.ok === false) {
						setHint(r.error || t('scm.errAction'));
						return;
					}
					// info 空差异按提示处理，不弹空白内容
					setDiff(typeof r?.diff === 'string' ? r.diff : '');
					if (!r?.diff) {
						setHint(t('scm.stashViewEmpty'));
					}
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
		[shell, rootKey, t, loading],
	);

	/** 弹窗属性（标题含储藏序号与消息） */
	const modal = useMemo<ScmDiffTextModalProps>(
		() => ({
			open: target !== null,
			title: target ? t('scm.stashViewTitle', { index: target.index, message: target.message }) : '',
			diff,
			loading,
			hint,
			onClose: closeStash,
		}),
		[target, t, diff, loading, hint, closeStash],
	);

	return { target, loading, openStash, closeStash, modal };
}
