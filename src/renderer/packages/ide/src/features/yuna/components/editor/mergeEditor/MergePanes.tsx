import type { RefObject } from 'react';
import type { MergePaneLabels } from './types';

/** 合并编辑器栏位布局入参 */
interface MergePanesProps {
	/** 共同祖先编辑容器 */
	baseRef: RefObject<HTMLDivElement | null>;
	/** 当前侧编辑容器 */
	oursRef: RefObject<HTMLDivElement | null>;
	/** 传入侧编辑容器 */
	theirsRef: RefObject<HTMLDivElement | null>;
	/** 结果编辑容器 */
	resultRef: RefObject<HTMLDivElement | null>;
	/** 各栏标题 */
	labels: MergePaneLabels;
}

/** 三栏只读输入 + 单栏可编辑结果的布局 */
export const MergePanes: React.FC<MergePanesProps> = ({ baseRef, oursRef, theirsRef, resultRef, labels }) => (
	<div className="ref-scm-merge__body">
		<div className="ref-scm-merge__inputs">
			<div className="ref-scm-merge__pane">
				<div className="ref-scm-merge__paneTitle" title={labels.base}>
					{labels.base}
				</div>
				<div className="ref-scm-merge__editor" ref={baseRef} />
			</div>
			<div className="ref-scm-merge__pane">
				<div className="ref-scm-merge__paneTitle" title={labels.ours}>
					{labels.ours}
				</div>
				<div className="ref-scm-merge__editor" ref={oursRef} />
			</div>
			<div className="ref-scm-merge__pane">
				<div className="ref-scm-merge__paneTitle" title={labels.theirs}>
					{labels.theirs}
				</div>
				<div className="ref-scm-merge__editor" ref={theirsRef} />
			</div>
		</div>
		<div className="ref-scm-merge__result">
			<div className="ref-scm-merge__paneTitle ref-scm-merge__resultTitle">{labels.result}</div>
			<div className="ref-scm-merge__editor" ref={resultRef} data-testid="scm-merge-result" />
		</div>
	</div>
);
