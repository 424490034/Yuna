/**
 * grep 单行渲染：匹配行强调、上下文行 dim，并保留行号/跨度/着色能力。
 */
import type { GrepDisplayLine } from '../../utils/grepResultGrouping';

/** 组件参数 */
interface Props {
	/** 所属文件路径 */
	filePath: string;
	/** 展示行 */
	line: GrepDisplayLine;
	/** 该匹配行的 Monaco 着色 HTML（无则回落纯文本） */
	highlightedHtml?: string | null;
	/** 点击行号打开编辑器并定位 */
	onOpenFile?: (relPath: string, revealLine?: number) => void;
}

/** grep 单行 */
export function AgentGrepLineRow({ filePath, line, highlightedHtml, onOpenFile }: Props) {
	// info 不连续分隔只保留省略语义
	if (line.kind === 'gap') {
		return (
			<div className="ref-result-card-line ref-grep-line ref-grep-line--gap" aria-hidden>
				…
			</div>
		);
	}
	/** 行号定位标题 */
	const lineTitle = `${filePath}:${line.lineNo}`;
	return (
		<div className={`ref-result-card-line ref-grep-line ref-grep-line--${line.kind}`}>
			<span className="ref-grep-line-marker" aria-hidden>
				{line.kind === 'match' ? '*' : ' '}
			</span>
			{onOpenFile && filePath ? (
				<button
					type="button"
					className="ref-grep-line-no"
					title={lineTitle}
					onClick={() => onOpenFile!(filePath, line.lineNo)}
				>
					{line.lineNo}
				</button>
			) : (
				<span className="ref-grep-line-no">{line.lineNo}</span>
			)}
			<span className="ref-grep-line-bar" aria-hidden>
				│
			</span>
			{highlightedHtml ? (
				<code
					className="ref-grep-line-text"
					dangerouslySetInnerHTML={{ __html: highlightedHtml }}
				/>
			) : (
				<code className="ref-grep-line-text">{line.text}</code>
			)}
			{line.span > 0 ? <span className="ref-grep-line-span"> (+{line.span})</span> : null}
		</div>
	);
}

