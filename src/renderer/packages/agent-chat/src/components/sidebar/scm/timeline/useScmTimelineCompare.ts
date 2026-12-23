/**
 * 文件历史比较弹窗数据 hook：git:diffRefs({base: hash, target: 'HEAD', rel}) 驱动只读差异弹窗。
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import type { TFunction } from '../../../../i18n/types';
import type { ScmDiffTextModalProps } from '../compare/ScmDiffTextModal';
import type { TimelineShell } from './types';

/** git:diffRefs 响应形状（仅取本 hook 所需字段） */
interface DiffRefsResponse {
	ok?: boolean;
	diff?: string;
	isBinary?: boolean;
	error?: string;
}

/** 比较 hook 入参 */
export interface UseScmTimelineCompareParams {
	/** shell 调用入口（空 = 不请求） */
	shell: TimelineShell | undefined;
	/** 仓库根键 */
	rootKey: string;
	/** 目标文件（工作区相对路径） */
	rel: string;
	/** 国际化函数 */
	t: TFunction;
}

/** 比较 hook 结果 */
export interface ScmTimelineCompare {
	/** 打开指定提交与 HEAD 的比较弹窗 */
	openCompare(hash: string): void;
	/** 关闭弹窗 */
	closeCompare(): void;
	/** 弹窗属性（直接展开到组件） */
	modal: ScmDiffTextModalProps;
}

/** 文件历史比较弹窗 hook */
export function useScmTimelineCompare(params: UseScmTimelineCompareParams): ScmTimelineCompare {
	const { shell, rootKey, rel, t } = params;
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

	/** 打开指定提交与 HEAD 的比较弹窗 */
	const openCompare = useCallback(
		(hash: string) => {
			if (!shell) {
				return;
			}
			const seq = ++requestSeq.current;
			setTarget(hash);
			setDiff('');
			setHint('');
			setLoading(true);
			void (async () => {
				try {
					const r = (await shell.invoke('git:diffRefs', { base: hash, target: 'HEAD', rel }, rootKey)) as DiffRefsResponse;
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
		[shell, rootKey, rel, t],
	);

	/** 弹窗属性（标题携带文件路径与比较语义） */
	const modal = useMemo<ScmDiffTextModalProps>(
		() => ({
			open: target !== null,
			title: target ? `${rel} · ${t('scm.timeline.compareWithHead')}` : '',
			diff,
			loading,
			hint,
			onClose: closeCompare,
		}),
		[target, rel, t, diff, loading, hint, closeCompare],
	);

	return { openCompare, closeCompare, modal };
}
