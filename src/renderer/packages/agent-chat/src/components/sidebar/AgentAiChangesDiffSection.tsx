import { memo, useMemo } from 'react';
import { DiffEditor } from '@monaco-editor/react';
import { languageFromPath, PLAINTEXT_LANGUAGE } from '../../vendor/renderer/packages/ide/src/utils/languageFromExt';
import { splitUnifiedDiffToSides } from '../../utils/agentDiffSides';
import type { FileChangeSummary } from '../../utils/agentChatSegments';
import { useAppShellChromeTheme } from '../shell/appShellContexts';

/** diff 段高度上限（超出后编辑器内部滚动） */
const DIFF_VIEW_MAX_HEIGHT_PX = 460;
/** diff 段高度下限 */
const DIFF_VIEW_MIN_HEIGHT_PX = 72;
/** 单行近似高度（与 monaco 默认行高匹配） */
const DIFF_LINE_HEIGHT_PX = 19;

/** diff 视图设置（双栏/单栏/忽略空白/自动换行；持久化在面板容器） */
export type AgentAiChangesDiffSettings = {
	/** 双栏（side-by-side）/ 单栏（inline） */
	renderSideBySide: boolean;
	/** 忽略空白字符（monaco ignoreTrimWhitespace） */
	ignoreTrimWhitespace: boolean;
	/** 自动换行（monaco wordWrap on/off） */
	wordWrap: boolean;
};

/** 单文件 diff 段：段头由容器渲染，这里只负责 Monaco DiffEditor 正文 */
export const AgentAiChangesDiffSection = memo(function AgentAiChangesDiffSection({
	change,
	diffText,
	collapsed,
	diffSettings,
	emptyLabel,
}: {
	/** 该文件的改动摘要（含行级统计与对话解析 diff 兜底） */
	change: FileChangeSummary;
	/** 权威 diff 文本（git diffPreview；空串时回退解析 diff） */
	diffText: string;
	/** 是否折叠（折叠时不挂载 DiffEditor，控制 Monaco 实例数量） */
	collapsed: boolean;
	/** diff 视图设置 */
	diffSettings: AgentAiChangesDiffSettings;
	/** 无 diff 内容时的占位文案（宿主注入，组件内不做硬编码文案） */
	emptyLabel: string;
}) {
	// info diff 编辑器主题跟随应用外观（亮暗方案 + 用户自定义预设），与主编辑器同口径
	const { monacoChromeTheme } = useAppShellChromeTheme();
	// info git diff 为空（untracked/无 diff 权限）时回退对话解析出的合成 diff
	const effectiveDiff = diffText.trim() ? diffText : (change.diff ?? '');

	const sides = useMemo(() => splitUnifiedDiffToSides(effectiveDiff), [effectiveDiff]);
	const hasSides = sides.original.length > 0 || sides.modified.length > 0;

	/** 依较大侧行数估算编辑器高度（钳制到上下限，超出走内部滚动） */
	const editorHeight = useMemo(() => {
		const lineCount = Math.max(
			sides.original.split('\n').length,
			sides.modified.split('\n').length
		);
		return Math.min(
			DIFF_VIEW_MAX_HEIGHT_PX,
			Math.max(DIFF_VIEW_MIN_HEIGHT_PX, lineCount * DIFF_LINE_HEIGHT_PX + 12)
		);
	}, [sides]);

	const language = languageFromPath(change.path) ?? PLAINTEXT_LANGUAGE;

	if (collapsed) {
		return null;
	}

	return (
		<div className="ref-aic-diff-body">
			{hasSides ? (
				<DiffEditor
					// info diff 内容变化时强制重建，避免 monaco 复用旧模型导致内容滞留
					key={`${change.path}:${effectiveDiff.length}`}
					height={editorHeight}
					original={sides.original}
					modified={sides.modified}
					language={language}
					theme={monacoChromeTheme}
					options={{
						readOnly: true,
						renderSideBySide: diffSettings.renderSideBySide,
						ignoreTrimWhitespace: diffSettings.ignoreTrimWhitespace,
						wordWrap: diffSettings.wordWrap ? 'on' : 'off',
						originalEditable: false,
						minimap: { enabled: false },
						scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
						lineNumbersMinChars: 3,
					}}
				/>
			) : (
				<div className="ref-aic-diff-empty">{emptyLabel}</div>
			)}
		</div>
	);
});
