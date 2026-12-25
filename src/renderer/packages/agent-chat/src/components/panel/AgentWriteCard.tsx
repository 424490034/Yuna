/**
 * write 工具结果专用卡：文件路径 + 行数 + 可执行徽标，行号源码与图元围栏折叠。
 *
 * 源码复用 read 结果卡的行号/语法高亮渲染；图元文件（svg/mermaid/3D）另加受控围栏。
 */
import { lazy, memo, Suspense, useCallback, useMemo, useRef, useState } from 'react';
import type { ActivityResultLine } from '../../utils/agentChatSegments';
import { useI18n, type TFunction } from '../../i18n';
import { FileTypeIcon } from '../common/fileTypeIcons';
import {
	FIGURE_PREVIEW_LINES,
	countWriteLines,
	detectFigureFence,
	isBinaryWriteContent,
	isExecutableWriteResult,
} from '../../utils/writeResultFigure';

/** 图元展开/折叠的防重复触发间隔（毫秒） */
const TOGGLE_GUARD_MS = 150;

// info read 结果卡懒加载：静态导入会把 agentResultMonaco → extHostBoot → monaco 重包闭包带入工具卡依赖图
const AgentResultCard = lazy(() =>
	import('./AgentResultCard').then((mod) => ({ default: mod.AgentResultCard }))
);
// info 模块级预热：与 ChatMarkdown 同理，避免流式期间 Suspense 边界长时间挂起
void import('./AgentResultCard');

type Props = {
	/** 写入文件路径（真实 args） */
	path: string;
	/** 写入内容（真实 args.content） */
	content: string;
	/** 工具结果文本（真实 result，用于可执行与错误文案） */
	result?: string;
	/** 工具是否成功（false 为失败态） */
	success?: boolean;
	/** 点击文件路径打开文件 */
	onOpenFile?: (path: string) => void;
};

/** 取路径末段作为文件名 */
function basename(path: string): string {
	const index = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
	return index >= 0 ? path.slice(index + 1) : path;
}

/** 按行号生成 read 结果行，复用 read 卡的行号与高亮渲染 */
function buildSourceLines(content: string): ActivityResultLine[] {
	return content
		.replace(/\r\n?/g, '\n')
		.split('\n')
		.map((text, index) => ({ text, lineNo: index + 1, matchText: text }));
}

/** 行数文案（单复数走不同 key） */
function lineCountLabel(t: TFunction, count: number): string {
	return t(count === 1 ? 'agent.write.lineCountOne' : 'agent.write.lineCount', { count });
}

export const AgentWriteCard = memo(function AgentWriteCard({
	path,
	content,
	result,
	success,
	onOpenFile,
}: Props) {
	const { t } = useI18n();
	/** 展示用路径：去除首尾空白 */
	const displayPath = path.trim();
	/** 文件名：路径为空时回退完整路径 */
	const name = basename(displayPath) || displayPath;
	/** 是否失败态 */
	const isFailure = success === false;
	/** 内容是否为空 */
	const isEmpty = content.trim().length === 0;
	/** 内容是否为二进制 */
	const isBinary = useMemo(() => isBinaryWriteContent(content), [content]);
	/** 写入行数 */
	const lineCount = useMemo(() => countWriteLines(content), [content]);
	/** 是否真实可执行（仅由结果文本声明，失败态不给徽标） */
	const executable = useMemo(
		() => !isFailure && isExecutableWriteResult(result),
		[isFailure, result]
	);
	/** 应渲染的图元围栏语言；失败/二进制/空内容不参与 */
	const figureLang = useMemo(
		() => (isFailure || isBinary || isEmpty ? undefined : detectFigureFence(displayPath, content)),
		[content, displayPath, isFailure, isBinary, isEmpty]
	);
	/** read 结果行：失败/二进制/空内容不产出 */
	const sourceLines = useMemo(
		() => (isFailure || isBinary || isEmpty ? [] : buildSourceLines(content)),
		[content, isFailure, isBinary, isEmpty]
	);
	/** 图元原文行 */
	const figureLines = useMemo(
		() => (figureLang ? content.replace(/\r\n?/g, '\n').split('\n') : []),
		[content, figureLang]
	);
	/** 图元是否展开 */
	const [figureExpanded, setFigureExpanded] = useState(false);
	/** 上次切换时间戳：短时间重复点击直接忽略 */
	const lastToggleRef = useRef(0);
	const handleToggleFigure = useCallback(() => {
		const now = Date.now();
		if (now - lastToggleRef.current < TOGGLE_GUARD_MS) {
			return;
		}
		lastToggleRef.current = now;
		setFigureExpanded((value) => !value);
	}, []);
	/** 路径是否可点击（有回调且有路径） */
	const canOpen = Boolean(onOpenFile) && displayPath.length > 0;
	const handleOpenFile = useCallback(() => {
		if (canOpen) {
			onOpenFile?.(displayPath);
		}
	}, [canOpen, displayPath, onOpenFile]);
	/** 折叠隐藏的图元行数 */
	const figureHidden = Math.max(0, figureLines.length - FIGURE_PREVIEW_LINES);
	/** 当前可见图元行 */
	const visibleFigureLines = figureExpanded
		? figureLines
		: figureLines.slice(0, FIGURE_PREVIEW_LINES);

	return (
		<div className="ref-write-card">
			<div className="ref-write-head">
				<button
					type="button"
					className="ref-write-path"
					title={displayPath || name}
					disabled={!canOpen}
					onClick={handleOpenFile}
				>
					<FileTypeIcon fileName={name} isDirectory={false} className="ref-write-icon" />
					<span className="ref-write-path-text">{displayPath || name}</span>
				</button>
				{lineCount > 0 ? (
					<span className="ref-write-meta">{lineCountLabel(t, lineCount)}</span>
				) : null}
				{executable ? (
					<span
						className="ref-write-badge ref-write-badge--exec"
						title={t('agent.write.executable')}
					>
						{t('agent.write.executable')}
					</span>
				) : null}
			</div>
			{isFailure ? (
				<div className="ref-write-note ref-write-note--error">
					{result?.trim() || t('agent.write.error')}
				</div>
			) : isBinary ? (
				<div className="ref-write-note">{t('agent.write.binary')}</div>
			) : isEmpty ? (
				<div className="ref-write-note">{t('agent.write.empty')}</div>
			) : (
				<>
					{figureLang ? (
						<div className="ref-write-figure">
							<div className="ref-write-figure-head">
								<span className="ref-write-figure-lang">{figureLang}</span>
								{figureHidden > 0 ? (
									<button
										type="button"
										className="ref-write-figure-toggle"
										aria-expanded={figureExpanded}
										onClick={handleToggleFigure}
									>
										{figureExpanded
											? t('agent.write.figureCollapse')
											: t('agent.write.figureExpand', { count: figureHidden })}
									</button>
								) : null}
							</div>
							<div className="ref-write-figure-code">
								{visibleFigureLines.map((line, index) => (
									<div key={`figure-${index}`} className="ref-write-figure-line">
										{line || ' '}
									</div>
								))}
							</div>
						</div>
					) : null}
					<Suspense fallback={null}>
						<AgentResultCard lines={sourceLines} kind="read" readSourcePath={displayPath} />
					</Suspense>
				</>
			)}
		</div>
	);
});
