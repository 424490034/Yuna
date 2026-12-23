/**
 * SCM 引用比较弹窗 — 经 git:diffRefs 读取两个引用间的统一差异并只读展示。
 *
 * 供 Graph 提交比较与 Repositories 引用比较共用。
 */

import { useEffect, useMemo, useState } from 'react';
import { ConfigProvider } from 'antd';
import { useI18n } from '../../../../i18n';
import { EditorThemeModal } from '../../../common/editorThemeModal.styles';
import type { GraphShell } from '../graph/types';

/** 弹窗按钮配置：关闭双汉字自动插入空格 */
const MODAL_BUTTON_CONFIG = { autoInsertSpace: false };

/** 比较目标 */
export interface ScmRefCompareTarget {
	/** 基引用 */
	base: string;
	/** 目标引用 */
	target: string;
	/** 仓库根标识 */
	rootKey: string;
}

/** 比较弹窗属性 */
export interface ScmRefCompareModalProps {
	/** shell 调用入口 */
	shell: GraphShell | undefined;
	/** 比较目标（null = 关闭） */
	target: ScmRefCompareTarget | null;
	/** 关闭 */
	onClose(): void;
}

/** diff 渲染行上限（防超大差异撑爆 DOM） */
const MAX_DIFF_LINES = 4000;

/** 单行 diff 样式类（按行前缀归类） */
function lineClassName(line: string): string {
	if (line.startsWith('@@')) {
		return 'ref-git-diff-line is-hunk';
	}
	if (
		line.startsWith('diff ') ||
		line.startsWith('index ') ||
		line.startsWith('--- ') ||
		line.startsWith('+++ ')
	) {
		return 'ref-git-diff-line is-meta';
	}
	if (line.startsWith('+')) {
		return 'ref-git-diff-line is-add';
	}
	if (line.startsWith('-')) {
		return 'ref-git-diff-line is-del';
	}
	return 'ref-git-diff-line';
}

/** SCM 引用比较弹窗 */
export function ScmRefCompareModal({ shell, target, onClose }: ScmRefCompareModalProps) {
	const { t } = useI18n();
	// 统一差异文本
	const [diff, setDiff] = useState('');
	// 是否二进制差异
	const [binary, setBinary] = useState(false);
	// 加载中
	const [loading, setLoading] = useState(false);
	// 错误文案
	const [error, setError] = useState('');

	// 目标变化或打开时拉取差异
	useEffect(() => {
		if (!target || !shell) {
			setDiff('');
			setBinary(false);
			setError('');
			return;
		}
		let cancelled = false;
		setLoading(true);
		setDiff('');
		setBinary(false);
		setError('');
		void (async () => {
			try {
				const r = (await shell.invoke(
					'git:diffRefs',
					{ base: target.base, target: target.target },
					target.rootKey,
				)) as { ok?: boolean; diff?: string; isBinary?: boolean; error?: string };
				if (cancelled) {
					return;
				}
				if (r?.ok === false) {
					setError(r.error || t('scm.errAction'));
					return;
				}
				setDiff(r?.diff ?? '');
				setBinary(r?.isBinary === true);
			} catch {
				if (!cancelled) {
					setError(t('scm.errAction'));
				}
			} finally {
				if (!cancelled) {
					setLoading(false);
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [target, shell, t]);

	// 差异行（截断超限部分）
	const lines = useMemo(() => (diff ? diff.split('\n').slice(0, MAX_DIFF_LINES) : []), [diff]);

	return (
		<ConfigProvider button={MODAL_BUTTON_CONFIG}>
			<EditorThemeModal
				open={target !== null}
				title={target ? `${target.base} ↔ ${target.target}` : ''}
				footer={null}
				width={920}
				zIndex={12000}
				destroyOnHidden
				onCancel={onClose}
			>
				<div className="ref-scmv-compare">
					{loading ? <div className="ref-scmv-compare-hint">{t('common.loading')}</div> : null}
					{!loading && error ? <div className="ref-scmv-compare-hint">{error}</div> : null}
					{!loading && !error && binary ? (
						<div className="ref-scmv-compare-hint">{t('app.gitBinary')}</div>
					) : null}
					{!loading && !error && !binary && lines.length === 0 ? (
						<div className="ref-scmv-compare-hint">{t('app.gitNoPreview')}</div>
					) : null}
					{!loading && !error && !binary
						? lines.map((line, index) => (
								<div key={index} className={lineClassName(line)}>
									{line || '\u00a0'}
								</div>
							))
						: null}
				</div>
			</EditorThemeModal>
		</ConfigProvider>
	);
}
