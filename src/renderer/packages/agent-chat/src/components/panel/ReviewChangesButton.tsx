/** 助手消息「审阅改动」开关按钮（纯图标，位于朗读按钮右侧） */

import { useI18n } from '../../i18n';

interface Props {
	/** 当前会话是否正在展示更改改动 */
	visible: boolean;
	/** 点击切换会话级开关 */
	onToggle: () => void;
	/** 内联模式：作为消息操作栏内的图标按钮渲染 */
	inline?: boolean;
}

/** 文件差异图标（展示/隐藏共用，激活态由外层类名着色） */
function DiffIcon() {
	return (
		<svg viewBox="0 0 16 16" role="presentation" focusable="false">
			<path
				d="M4 2.5h5.2l2.8 2.8V13a.5.5 0 0 1-.5.5H4a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5Z"
				fill="none"
				stroke="currentColor"
				strokeWidth="1.1"
				strokeLinejoin="round"
			/>
			<path d="M9 2.7V5.5h2.8" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
			<path d="M5.4 8h2.2M6.5 6.9v2.2M8.8 11h2" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
		</svg>
	);
}

/** 助手消息「审阅改动」开关按钮：仅展示图标，文字仅供无障碍读屏 */
export function ReviewChangesButton({ visible, onToggle, inline = false }: Props) {
	const { t } = useI18n();
	const label = visible ? t('agent.review.toggleHide') : t('agent.review.toggleShow');
	const button = (
		<button
			type="button"
			className={
				inline
					? `ref-turn-actions__btn${visible ? ' is-playing' : ''}`
					: `ref-speak-btn ref-speak-btn--icon${visible ? ' is-playing' : ''}`
			}
			title={label}
			aria-label={label}
			aria-pressed={visible}
			onClick={onToggle}
		>
			<span className={inline ? 'ref-turn-actions__icon' : 'ref-speak-icon'} aria-hidden="true">
				<DiffIcon />
			</span>
		</button>
	);

	if (inline) {
		return button;
	}

	return (
		<div className={`ref-speak-bar ref-speak-bar--review${visible ? ' is-active' : ''}`}>
			{button}
		</div>
	);
}
