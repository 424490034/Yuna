// 轮次操作栏：按注入的动作项渲染图标按钮，图标随 currentColor 着色
import type { ReactNode } from 'react';
import type { ChatTurnAction, ChatTurnActionId } from './types';

/** 轮次操作栏属性 */
export interface TurnActionsProps {
	/** 动作项列表 */
	items: ChatTurnAction[];
	/** 执行动作回调 */
	onRun: (action: ChatTurnActionId) => void;
	/** 工具栏无障碍名称 */
	ariaLabel: string;
	/** 追加类名 */
	className?: string;
	/** 是否持续展示（如动作进行中） */
	active?: boolean;
}

/** 复制图标 */
function IconCopy(): ReactNode {
	return (
		<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden>
			<rect x="5" y="5" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
			<path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5" stroke="currentColor" strokeWidth="1.3" />
		</svg>
	);
}

/** 重试图标 */
function IconRetry(): ReactNode {
	return (
		<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden>
			<path d="M3 8a5 5 0 1 1 1.8 3.85" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
			<path d="M3 4.5V8h3.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 编辑图标 */
function IconEdit(): ReactNode {
	return (
		<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden>
			<path d="M10.5 2.5l3 3L6 13H3v-3l7.5-7.5z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
		</svg>
	);
}

/** 继续图标 */
function IconContinue(): ReactNode {
	return (
		<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden>
			<path d="M5 3.5l7 4.5-7 4.5v-9z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
		</svg>
	);
}

/** 回退图标 */
function IconRewind(): ReactNode {
	return (
		<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden>
			<path d="M3 8a5 5 0 1 0 1.46-3.54" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
			<path d="M3 3v3h3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
			<path d="M8 5.5V8l1.8 1.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 动作到图标的映射 */
const ACTION_ICONS: Record<ChatTurnActionId, () => ReactNode> = {
	copy: IconCopy,
	retry: IconRetry,
	edit: IconEdit,
	continue: IconContinue,
	rewind: IconRewind,
};

/** 轮次操作栏组件 */
export function TurnActions({ items, onRun, ariaLabel, className, active = false }: TurnActionsProps) {
	// 无动作时不渲染占位，避免空白悬浮条
	if (items.length === 0) {
		return null;
	}
	const rootClass = `ref-turn-actions yuna-chat-turn-actions${active ? ' is-active' : ''}${className ? ` ${className}` : ''}`;
	return (
		<div className={rootClass} role="toolbar" aria-label={ariaLabel}>
			{items.map((item) => {
				const Icon = ACTION_ICONS[item.id];
				return (
					<button
						key={item.id}
						type="button"
						className="ref-turn-actions__btn"
						data-turn-action={item.id}
						title={item.label}
						aria-label={item.label}
						disabled={item.enabled === false}
						onClick={() => onRun(item.id)}
					>
						<Icon />
					</button>
				);
			})}
		</div>
	);
}
