/**
 * 思考正文视图切换按钮：仅图标 + title / aria-label。
 * 节流与状态由 useThinkingProseView 统一负责。
 */
import { useCallback } from 'react';
import { useI18n } from '../../i18n';

/** 入参 */
interface Props {
	/** 当前是否仅显示 prose */
	proseOnly: boolean;
	/** 切换回调 */
	onToggle: () => void;
}

/**
 * 渲染思考视图切换按钮。
 * @param props 当前模式与切换回调
 * @returns 纯图标切换按钮
 */
export function ThinkingProseToggle({ proseOnly, onToggle }: Props) {
	const { t } = useI18n();
	// info 当前模式对应的操作文案
	const label = proseOnly ? t('thought.proseOnly.showFull') : t('thought.proseOnly.showProse');
	// info 点击后交给上层 hook，由其做节流与状态切换
	const handleClick = useCallback(() => {
		onToggle();
	}, [onToggle]);
	return (
		<button
			type="button"
			className="ref-thinking-prose-toggle"
			title={label}
			aria-label={label}
			aria-pressed={!proseOnly}
			onClick={handleClick}
		>
			{proseOnly ? (
				<svg
					viewBox="0 0 16 16"
					fill="none"
					stroke="currentColor"
					strokeWidth="1.5"
					strokeLinecap="round"
					strokeLinejoin="round"
					aria-hidden
				>
					<path d="M6 4l-3 4 3 4M10 4l3 4-3 4" />
				</svg>
			) : (
				<svg
					viewBox="0 0 16 16"
					fill="none"
					stroke="currentColor"
					strokeWidth="1.5"
					strokeLinecap="round"
					strokeLinejoin="round"
					aria-hidden
				>
					<path d="M3 4h10M3 8h10M3 12h6" />
				</svg>
			)}
		</button>
	);
}
