/**
 * SCM 单文件只读差异弹窗：接收已取回的统一差异文本并逐行着色展示。
 */

import { useMemo } from 'react';
import { useI18n } from '../../../../i18n';
import { EditorThemeModal } from '../../../common/editorThemeModal.styles';

/** 差异弹窗属性 */
export interface ScmDiffTextModalProps {
	/** 是否打开 */
	open: boolean;
	/** 标题（通常为文件路径） */
	title: string;
	/** 统一差异文本 */
	diff: string;
	/** 是否加载中 */
	loading: boolean;
	/** 空态或错误提示（缺省按无差异处理） */
	hint?: string;
	/** 关闭 */
	onClose(): void;
}

/** diff 渲染行上限（防超大差异撑爆 DOM） */
const MAX_DIFF_LINES = 4000;

/** 按行前缀分类样式（新增 / 删除 / hunk / 元信息） */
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

/** SCM 单文件只读差异弹窗 */
export function ScmDiffTextModal({ open, title, diff, loading, hint, onClose }: ScmDiffTextModalProps) {
	const { t } = useI18n();
	// 差异行（截断超限部分）
	const lines = useMemo(() => (diff ? diff.split('\n').slice(0, MAX_DIFF_LINES) : []), [diff]);
	// 空态提示（调用方未提供时展示通用无预览文案）
	const emptyHint = hint ?? t('app.gitNoPreview');

	return (
		<EditorThemeModal
			open={open}
			title={title}
			footer={null}
			width={920}
			zIndex={12000}
			destroyOnHidden
			onCancel={onClose}
		>
			<div className="ref-scmv-compare">
				{loading ? <div className="ref-scmv-compare-hint">{t('common.loading')}</div> : null}
				{!loading && lines.length === 0 ? <div className="ref-scmv-compare-hint">{emptyHint}</div> : null}
				{!loading
					? lines.map((line, index) => (
							<div key={index} className={lineClassName(line)}>
								{line || '\u00a0'}
							</div>
						))
					: null}
			</div>
		</EditorThemeModal>
	);
}
