/**
 * ask 表单行内文本渲染：保留 code/strong/em 样式与换行。
 */
import type { FormSpan } from '../../../../../../../../shared/ide/askForm/types';

type AskFormSpansProps = {
	/** 行内片段 */
	spans: FormSpan[];
};

/** 渲染行内片段 */
export function AskFormSpans({ spans }: AskFormSpansProps) {
	return (
		<>
			{spans.map((span, index) => (
				<span
					key={`${index}-${span.text.slice(0, 8)}`}
					className={span.style ? `ref-ask-span ref-ask-span--${span.style}` : 'ref-ask-span'}
				>
					{span.text}
				</span>
			))}
		</>
	);
}
