/**
 * EditorTabsOverflowButton — 标签溢出下拉入口（更多标签按钮）。
 */
import { useI18nOptional } from '../../../../../../../agent-chat/src/i18n/I18nContext';

/** 溢出按钮入参 */
export type EditorTabsOverflowButtonProps = {
	/** 按钮点击（父级打开溢出菜单） */
	onClick: (anchor: { left: number; bottom: number }) => void;
};

/** 标签溢出下拉入口按钮 */
export function EditorTabsOverflowButton({ onClick }: EditorTabsOverflowButtonProps) {
	// i18n（Provider 外回退中文）
	const i18n = useI18nOptional();
	return (
		<div className="ref-editor-group-tabs-overflow">
			<button
				type="button"
				className="ref-editor-group-tabs-overflow-btn"
				title={i18n?.t('editor.moreTabsAria') ?? '更多标签'}
				aria-label={i18n?.t('editor.moreTabsAria') ?? '更多标签'}
				onClick={(e) => {
					const rect = e.currentTarget.getBoundingClientRect();
					onClick({ left: rect.left, bottom: rect.bottom });
				}}
			>
				<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
					<circle cx="3" cy="8" r="1.4" />
					<circle cx="8" cy="8" r="1.4" />
					<circle cx="13" cy="8" r="1.4" />
				</svg>
			</button>
		</div>
	);
}
