/**
 * 会话内容字号字段：把 DSH 主题插件的正文字号并进 Yuna「外观」Tab，并沿用 Yuna 的控件样式。
 */
import { useCallback, type KeyboardEvent, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import {
	DSH_CONTENT_FONT_SIZE_MAX,
	DSH_CONTENT_FONT_SIZE_MIN,
	useDshContentFontSize,
	type DshContentFontSizeShell,
} from '../../hooks/useDshContentFontSize';
import { ThemeField } from './AppearanceThemeField';

/** 会话内容字号字段属性 */
interface SessionContentFontSizeFieldProps {
	/** 平台 shell（配置表单经其读写） */
	shell: DshContentFontSizeShell;
}

/** 会话内容字号字段 */
export function SessionContentFontSizeField({ shell }: SessionContentFontSizeFieldProps): ReactNode {
	/** 国际化文案 */
	const { t } = useI18n();
	/** 字号读写状态 */
	const { draft, ready, saving, failed, onChangeDraft, commit, revert } = useDshContentFontSize(shell);
	/** 保存中与配置未就绪时禁止继续编辑 */
	const disabled = !ready || saving;

	/** 回车提交 / Esc 放弃 */
	const handleKeyDown = useCallback(
		(event: KeyboardEvent<HTMLInputElement>): void => {
			if (event.key === 'Enter') {
				event.preventDefault();
				commit();
				return;
			}
			if (event.key === 'Escape') {
				event.preventDefault();
				revert();
			}
		},
		[commit, revert],
	);

	return (
		<ThemeField
			label={t('settings.appearance.contentFontSize')}
			description={t('settings.appearance.contentFontSizeDesc')}
		>
			<div className="ref-appearance-number-control">
				<input
					type="number"
					min={DSH_CONTENT_FONT_SIZE_MIN}
					max={DSH_CONTENT_FONT_SIZE_MAX}
					step={1}
					value={draft}
					disabled={disabled}
					aria-label={t('settings.appearance.contentFontSize')}
					aria-busy={saving}
					aria-invalid={failed}
					onChange={(event) => onChangeDraft(event.target.value)}
					onBlur={commit}
					onKeyDown={handleKeyDown}
				/>
				<span>px</span>
				{saving ? (
					<span className="ref-appearance-content-font-status" role="status">
						{t('settings.appearance.contentFontSizeSaving')}
					</span>
				) : null}
				{failed ? (
					<span className="ref-appearance-content-font-status is-error" role="alert">
						{t('settings.appearance.contentFontSizeSaveFailed')}
					</span>
				) : null}
			</div>
		</ThemeField>
	);
}
