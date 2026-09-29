/**
 * SCM 视图顶部进度条：任一「需要显示进度」的 Git 操作进行中时，
 * 在视图标题栏下方渲染 indeterminate 左右扫动条；全部结束后延迟 300ms 收起，
 * 避免连续暂存多个文件时进度条高频闪烁。
 */
import { useEffect, useState } from 'react';
import { hasVisibleProgress, useGitCommandLog } from '../../hooks/useGitCommandLog';

/** 进度结束后的收起延迟（ms），留出短暂的可感知反馈 */
const HIDE_DEBOUNCE_MS = 300;

/** SCM 进度条组件：无进行中操作时渲染空占位（不占布局高度） */
export const ScmProgressBar: React.FC = () => {
	const { runningByRoot } = useGitCommandLog();
	const active = hasVisibleProgress(runningByRoot);
	// info 结束侧防抖：进行中立即显示，结束后延迟收起
	const [visible, setVisible] = useState(false);

	useEffect(() => {
		if (active) {
			setVisible(true);
			return;
		}
		if (!visible) {
			return;
		}
		const timer = window.setTimeout(() => setVisible(false), HIDE_DEBOUNCE_MS);
		return () => window.clearTimeout(timer);
	}, [active, visible]);

	if (!visible) {
		return null;
	}

	return (
		<div className="ref-scm-progress" role="progressbar" aria-busy="true" data-testid="scm-progress-bar">
			<div className="ref-scm-progress__indeterminate" />
		</div>
	);
};
