/**
 * 会话围栏代码块头部：语言标签、行号/换行开关与一键复制。
 */
import {
	useCallback,
	useEffect,
	useMemo,
	useReducer,
	useRef,
	useState,
	type ReactNode,
} from 'react';
import { useI18n } from '../../i18n';
import {
	buildCodeLines,
	isCodeCopyDisabled,
	normalizeCodeLanguage,
	reduceCodeCopyState,
	resolveCodeCopyLabelKey,
	type CodeCopyEvent,
	type CodeCopyState,
} from '../../utils/chatCodeBlockCore';
import { LineNumbersIcon, WordWrapIcon } from './ChatCodeFenceIcons';
import { useCodeGutterAlignment } from './hooks/useCodeGutterAlignment';

/** 复制结果提示停留时长（毫秒） */
const COPY_RESET_DELAY_MS = 2000;

/** 代码块头部属性 */
interface ChatCodeFenceProps {
	/** 原始围栏语言标识 */
	lang: string;
	/** 围栏纯文本，用于写入剪贴板 */
	code: string;
	/** 代码块 pre 节点 */
	children: ReactNode;
}

/** 复制动作 */
interface CopyAction {
	/** 状态迁移事件 */
	type: CodeCopyEvent;
}

/**
 * 将复制事件交给纯状态机处理。
 * @param state 当前状态
 * @param action 复制动作
 * @returns 迁移后的状态
 */
function copyReducer(state: CodeCopyState, action: CopyAction): CodeCopyState {
	return reduceCodeCopyState(state, action.type);
}

/**
 * 围栏代码块容器：顶部语言标签、行号/换行开关与复制按钮，内部承载原始 pre。
 * @param props 代码块属性
 * @returns 带头部的代码块
 */
export function ChatCodeFence({ lang, code, children }: ChatCodeFenceProps) {
	const { t } = useI18n();
	const [copyState, dispatch] = useReducer(copyReducer, 'idle');
	const resetTimerRef = useRef<number | null>(null);
	// 代码滚动区与行号容器：折行后按逻辑行实测高度匹配行号
	const scrollRef = useRef<HTMLDivElement>(null);
	const gutterRef = useRef<HTMLDivElement>(null);
	// 行号默认关闭，按代码块本地保存
	const [showLineNumbers, setShowLineNumbers] = useState(false);
	// 自动换行默认开启，按代码块本地保存
	const [wrapLines, setWrapLines] = useState(true);

	// 语言标签：无法识别时回退通用代码标签
	const languageLabel = normalizeCodeLanguage(lang) || t('agent.codeBlock.genericLanguage');

	// 仅按原始代码计算行号列表，切换开关不重建高亮内容
	const codeLines = useMemo(() => buildCodeLines(code), [code]);

	// 切换行号显示
	const handleToggleLineNumbers = useCallback(() => {
		setShowLineNumbers((value) => !value);
	}, []);

	// 切换自动换行
	const handleToggleWrap = useCallback(() => {
		setWrapLines((value) => !value);
	}, []);

	// 清理复制结果定时器
	const clearResetTimer = useCallback(() => {
		if (resetTimerRef.current !== null) {
			window.clearTimeout(resetTimerRef.current);
			resetTimerRef.current = null;
		}
	}, []);

	// 卸载时清理定时器，避免异步回调更新已卸载组件
	useEffect(() => clearResetTimer, [clearResetTimer]);

	// 折行后按逻辑行实测高度匹配行号，折行片段共享同一行号
	useCodeGutterAlignment({
		scrollRef,
		gutterRef,
		enabled: showLineNumbers,
		wrapLines,
		code,
		lineCount: codeLines.length,
	});

	// 复制结束后短暂展示结果再复位
	const scheduleReset = useCallback(() => {
		clearResetTimer();
		resetTimerRef.current = window.setTimeout(() => {
			resetTimerRef.current = null;
			dispatch({ type: 'reset' });
		}, COPY_RESET_DELAY_MS);
	}, [clearResetTimer]);

	// 点击复制：进行中直接忽略，避免重复写入剪贴板
	const handleCopy = useCallback(() => {
		if (isCodeCopyDisabled(copyState)) {
			return;
		}
		const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
		if (!clipboard?.writeText) {
			dispatch({ type: 'failure' });
			scheduleReset();
			return;
		}
		dispatch({ type: 'start' });
		void clipboard.writeText(code).then(
			() => {
				dispatch({ type: 'success' });
				scheduleReset();
			},
			() => {
				dispatch({ type: 'failure' });
				scheduleReset();
			},
		);
	}, [code, copyState, scheduleReset]);

	// 复制按钮当前文案与禁用态
	const copyLabel = t(resolveCodeCopyLabelKey(copyState));
	const copyDisabled = isCodeCopyDisabled(copyState);

	// 行号与换行开关文案
	const lineNumbersLabel = t('agent.codeBlock.lineNumbers');
	const wrapLabel = t('agent.codeBlock.wrap');

	// 容器状态类：控制行号列显隐与换行/横向滚动行为
	const blockClassName = [
		'ref-md-code-block',
		showLineNumbers ? 'is-line-numbers' : '',
		wrapLines ? 'is-wrap' : 'is-nowrap',
	]
		.filter(Boolean)
		.join(' ');

	return (
		<div className={blockClassName}>
			<div className="ref-md-code-head">
				<span className="ref-md-code-lang" title={t('agent.codeBlock.languageLabel')}>
					{languageLabel}
				</span>
				<div className="ref-md-code-actions">
					<button
						type="button"
						className="ref-md-code-toggle"
						title={lineNumbersLabel}
						aria-label={lineNumbersLabel}
						aria-pressed={showLineNumbers}
						onClick={handleToggleLineNumbers}
					>
						<LineNumbersIcon />
					</button>
					<button
						type="button"
						className="ref-md-code-toggle"
						title={wrapLabel}
						aria-label={wrapLabel}
						aria-pressed={wrapLines}
						onClick={handleToggleWrap}
					>
						<WordWrapIcon />
					</button>
					<button
						type="button"
						className="ref-md-code-copy"
						title={copyLabel}
						aria-label={copyLabel}
						disabled={copyDisabled}
						onClick={handleCopy}
					>
						{copyLabel}
					</button>
				</div>
			</div>
			<div className="ref-md-code-body">
				{showLineNumbers ? (
					<div className="ref-md-code-gutter" aria-hidden ref={gutterRef}>
						{codeLines.map((_line, index) => (
							<span key={`line-${index}`} className="ref-md-code-line-no">
								{index + 1}
							</span>
						))}
					</div>
				) : null}
				<div className="ref-md-code-scroll" ref={scrollRef}>
					{children}
				</div>
			</div>
		</div>
	);
}
