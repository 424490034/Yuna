/**
 * 会话围栏代码块头部：语言标签与一键复制。
 */
import { useCallback, useEffect, useReducer, useRef, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import {
	isCodeCopyDisabled,
	normalizeCodeLanguage,
	reduceCodeCopyState,
	resolveCodeCopyLabelKey,
	type CodeCopyEvent,
	type CodeCopyState,
} from '../../utils/chatCodeBlockCore';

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
 * 围栏代码块容器：顶部语言标签与复制按钮，内部承载原始 pre。
 * @param props 代码块属性
 * @returns 带头部的代码块
 */
export function ChatCodeFence({ lang, code, children }: ChatCodeFenceProps) {
	const { t } = useI18n();
	const [copyState, dispatch] = useReducer(copyReducer, 'idle');
	const resetTimerRef = useRef<number | null>(null);

	// 语言标签：无法识别时回退通用代码标签
	const languageLabel = normalizeCodeLanguage(lang) || t('agent.codeBlock.genericLanguage');

	// 清理复制结果定时器
	const clearResetTimer = useCallback(() => {
		if (resetTimerRef.current !== null) {
			window.clearTimeout(resetTimerRef.current);
			resetTimerRef.current = null;
		}
	}, []);

	// 卸载时清理定时器，避免异步回调更新已卸载组件
	useEffect(() => clearResetTimer, [clearResetTimer]);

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

	return (
		<div className="ref-md-code-block">
			<div className="ref-md-code-head">
				<span className="ref-md-code-lang" title={t('agent.codeBlock.languageLabel')}>
					{languageLabel}
				</span>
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
			{children}
		</div>
	);
}
