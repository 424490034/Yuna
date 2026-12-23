import { skillInvocationWire, slashCommandWire, type ComposerLineRange, type ComposerSegment } from '../../utils/composerSegments';
import { FileTypeIcon, isRasterImageRelPath } from '../common/fileTypeIcons';

function fileBasename(path: string): string {
	const n = path.replace(/\\/g, '/');
	return n.split('/').pop() || n;
}

/** 行范围展示文案：单行 `27`，跨行 `27-36` */
function formatLineRange(range: ComposerLineRange): string {
	return range.startLine === range.endLine
		? String(range.startLine)
		: `${range.startLine}-${range.endLine}`;
}

/** 文件段行范围快照（1-based 闭区间；缺省为整文件引用） */
function segmentLineRange(s: Extract<ComposerSegment, { kind: 'file' }>): ComposerLineRange | undefined {
	return s.startLine != null ? { startLine: s.startLine, endLine: s.endLine ?? s.startLine } : undefined;
}

type Props = {
	segments: ComposerSegment[];
	/** 点击文件 chip 时（需 stopPropagation 避免触发外层「编辑整条」）；带行范围时跳到起始行 */
	onFileClick: (relPath: string, lineRange?: ComposerLineRange) => void;
	/** 点击粘贴附件 chip 时（预览浮层展示全文；缺省不响应） */
	onPasteClick?: (name: string, text: string, lines: number) => void;
};

/**
 * 已发送用户消息的只读展示：与输入框内 chip 样式一致，可点击打开文件。
 */
export function UserMessageRich({ segments, onFileClick, onPasteClick }: Props) {
	return (
		<div className="ref-msg-user-rich">
			{segments.map((s) => {
				if (s.kind === 'text') {
					return (
						<span key={s.id} className="ref-msg-user-rich-text">
							{s.text}
						</span>
					);
				}
				if (s.kind === 'command') {
					return (
						<span
							key={s.id}
							className="ref-inline-slash-chip ref-inline-slash-chip--readonly"
							aria-hidden
						>
							<span className="ref-inline-slash-chip-label">{slashCommandWire(s.command)}</span>
						</span>
					);
				}
				if (s.kind === 'skill') {
					return (
						<span
							key={s.id}
							className="ref-inline-skill-chip ref-inline-skill-chip--readonly"
							title={s.name ? `${s.name} · ${skillInvocationWire(s.slug)}` : skillInvocationWire(s.slug)}
							aria-hidden
						>
							<span className="ref-inline-skill-chip-label">{s.name || skillInvocationWire(s.slug)}</span>
						</span>
					);
				}
				if (s.kind === 'knowledge_base') {
					return (
						<span
							key={s.id}
							className="ref-inline-kb-base-chip ref-inline-kb-base-chip--readonly"
							title={s.name}
							aria-hidden
						>
							<span className="ref-inline-kb-chip-ico" aria-hidden>
								<svg
									className="ref-inline-kb-chip-svg"
									width="16"
									height="16"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									strokeWidth="1.8"
									strokeLinecap="round"
									strokeLinejoin="round"
								>
									<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
									<path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
								</svg>
							</span>
							<span className="ref-inline-kb-chip-label">{s.name}</span>
						</span>
					);
				}
				if (s.kind === 'knowledge_item') {
					return (
						<span
							key={s.id}
							className="ref-inline-kb-item-chip ref-inline-kb-item-chip--readonly"
							title={s.name}
							aria-hidden
						>
							<span className="ref-inline-kb-chip-ico" aria-hidden>
								<FileTypeIcon fileName={s.name} isDirectory={false} className="ref-inline-kb-chip-svg" />
							</span>
							<span className="ref-inline-kb-chip-label">{s.name}</span>
						</span>
					);
				}
				if (s.kind === 'model_mention') {
					const modelName = s.name?.trim() || s.selector;
					return (
						<span
							key={s.id}
							className="ref-inline-model-chip ref-inline-model-chip--readonly"
							title={`${modelName} · @model:${s.selector}`}
							aria-hidden
						>
							<span className="ref-inline-model-chip-ico" aria-hidden>
								<svg
									className="ref-inline-model-chip-svg"
									width="16"
									height="16"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									strokeWidth="1.8"
									strokeLinecap="round"
									strokeLinejoin="round"
								>
									<rect x="6" y="6" width="12" height="12" rx="2" />
									<path d="M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2" />
								</svg>
							</span>
							<span className="ref-inline-model-chip-label">{modelName}</span>
						</span>
					);
				}
				if (s.kind === 'paste') {
					const openPaste = () => onPasteClick?.(s.name, s.text, s.lines);
					return (
						<span
							key={s.id}
							role="button"
							tabIndex={0}
							className="ref-inline-paste-chip ref-inline-paste-chip--readonly"
							title={`${s.name} · ${s.lines === 1 ? '1 行' : `${s.lines} 行`}`}
							onClick={(e) => {
								e.preventDefault();
								e.stopPropagation();
								openPaste();
							}}
							onKeyDown={(e) => {
								if (e.key === 'Enter' || e.key === ' ') {
									e.preventDefault();
									e.stopPropagation();
									openPaste();
								}
							}}
						>
							<span className="ref-inline-paste-chip-ico" aria-hidden>
								<svg
									className="ref-inline-paste-chip-svg"
									width="16"
									height="16"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									strokeWidth="1.8"
									strokeLinecap="round"
									strokeLinejoin="round"
								>
									<rect x="8" y="2" width="8" height="4" rx="1" />
									<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
								</svg>
							</span>
							<span className="ref-inline-paste-chip-label">{s.name}</span>
							<span className="ref-inline-paste-chip-lines">
								{s.lines === 1 ? '1 行' : `${s.lines} 行`}
							</span>
						</span>
					);
				}
				if (s.kind !== 'file') {
					return null;
				}
				// info 行范围快照（编辑器选区添加）：展示 `:27-36` 后缀并随点击传入（跳起始行）
				const lineRange = segmentLineRange(s);
				// info 展示文案覆盖优先（终端快照标签），缺省展示文件名
				const chipLabel = s.label ?? fileBasename(s.path);
				const openFile = () => onFileClick(s.path, lineRange);
				return (
					<span
						key={s.id}
						role="button"
						tabIndex={0}
						className={[
							'ref-inline-file-chip',
							'ref-inline-file-chip--readonly',
							s.isDirectory ? 'ref-inline-file-chip--dir' : '',
							isRasterImageRelPath(s.path) ? 'ref-inline-file-chip--image' : '',
						]
							.filter(Boolean)
							.join(' ')}
						title={s.label ? s.label : lineRange ? `${s.path}:${formatLineRange(lineRange)}` : s.path}
						onClick={(e) => {
							e.preventDefault();
							e.stopPropagation();
							openFile();
						}}
						onKeyDown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								e.stopPropagation();
								openFile();
							}
						}}
					>
						<span className="ref-inline-file-chip-ico" aria-hidden>
							<FileTypeIcon fileName={fileBasename(s.path)} isDirectory={s.isDirectory === true} className="ref-inline-file-chip-svg" />
						</span>
						<span className="ref-inline-file-chip-name">{chipLabel}</span>
						{lineRange ? (
							<span className="ref-inline-file-chip-range">{`:${formatLineRange(lineRange)}`}</span>
						) : null}
					</span>
				);
			})}
		</div>
	);
}
