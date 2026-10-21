// info 通用面板能力分组：浏览器引擎选择 + 电脑操作开关
// info 视觉沿用既有设计语言（分段控件取值镜像浏览器设置面板）

import { useCallback, useRef } from 'react';
import type { KeyboardEvent } from 'react';

import type {
	BrowserEngineMode,
	CapabilitySettings,
} from '../../../../../../../../shared/ide/capabilitySettings';
import { BROWSER_ENGINE_MODES } from '../../../../../../../../shared/ide/capabilitySettings';
import { useI18n } from '../../i18n/I18nContext';

/** 方向键到步进方向的映射（单选组模式：←/↑ 上一档，→/↓ 下一档） */
const ARROW_STEPS: Record<string, number> = {
	ArrowRight: 1,
	ArrowDown: 1,
	ArrowLeft: -1,
	ArrowUp: -1,
};

/** 面板属性 */
interface Props {
	/** 当前能力设置 */
	value: CapabilitySettings;
	/** 变更回调 */
	onChange: (next: CapabilitySettings) => void;
}

/** 通用面板能力分组 */
export function SettingsCapabilityPanel({ value, onChange }: Props) {
	const { t } = useI18n();

	/** 各档位按钮 DOM 引用（方向键切换后把焦点移到新选中项） */
	const radioRefs = useRef<Record<BrowserEngineMode, HTMLButtonElement | null>>({
		builtin: null,
		external: null,
	});

	/** 切换浏览器引擎 */
	const handleEngineChange = useCallback(
		(mode: BrowserEngineMode) => {
			onChange({ ...value, browserEngine: mode });
		},
		[onChange, value],
	);

	/** 切换电脑操作开关 */
	const handleComputerToggle = useCallback(() => {
		onChange({ ...value, computerEnabled: !value.computerEnabled });
	}, [onChange, value]);

	/** 绑定内置档位按钮引用 */
	const setBuiltinRef = useCallback((el: HTMLButtonElement | null) => {
		radioRefs.current.builtin = el;
	}, []);

	/** 绑定外置档位按钮引用 */
	const setExternalRef = useCallback((el: HTMLButtonElement | null) => {
		radioRefs.current.external = el;
	}, []);

	/** 单选组方向键：移动选中项并同步焦点（roving tabindex 契约） */
	const handleEngineKeyDown = useCallback(
		(event: KeyboardEvent<HTMLDivElement>) => {
			const step = ARROW_STEPS[event.key];
			if (step === undefined) {
				return;
			}
			event.preventDefault();
			const currentIndex = BROWSER_ENGINE_MODES.indexOf(value.browserEngine);
			const nextIndex =
				(currentIndex + step + BROWSER_ENGINE_MODES.length) %
				BROWSER_ENGINE_MODES.length;
			const nextMode = BROWSER_ENGINE_MODES[nextIndex];
			handleEngineChange(nextMode);
			radioRefs.current[nextMode]?.focus();
		},
		[handleEngineChange, value.browserEngine],
	);

	return (
		<div className="ref-settings-panel">
			<div className="ref-settings-field ref-settings-field--toggle">
				<span>{t('settings.general.browserEngine')}</span>
				<div
					className="ref-settings-segmented"
					role="radiogroup"
					aria-label={t('settings.general.browserEngine')}
					onKeyDown={handleEngineKeyDown}
				>
					<button
						type="button"
						role="radio"
						aria-checked={value.browserEngine === 'builtin'}
						tabIndex={value.browserEngine === 'builtin' ? 0 : -1}
						ref={setBuiltinRef}
						className={`ref-settings-segment ${
							value.browserEngine === 'builtin' ? 'is-selected' : ''
						}`}
						onClick={() => handleEngineChange('builtin')}
					>
						<span className="ref-settings-segment-title">
							{t('settings.general.browserEngineBuiltin')}
						</span>
						<span className="ref-settings-segment-desc">
							{t('settings.general.browserEngineBuiltinDesc')}
						</span>
					</button>
					<button
						type="button"
						role="radio"
						aria-checked={value.browserEngine === 'external'}
						tabIndex={value.browserEngine === 'external' ? 0 : -1}
						ref={setExternalRef}
						className={`ref-settings-segment ${
							value.browserEngine === 'external' ? 'is-selected' : ''
						}`}
						onClick={() => handleEngineChange('external')}
					>
						<span className="ref-settings-segment-title">
							{t('settings.general.browserEngineExternal')}
						</span>
						<span className="ref-settings-segment-desc">
							{t('settings.general.browserEngineExternalDesc')}
						</span>
					</button>
				</div>
				<p className="ref-settings-field-hint">{t('settings.general.browserEngineHint')}</p>
			</div>

			<div className="ref-settings-field ref-settings-field--toggle">
				<span>{t('settings.general.computerUse')}</span>
				<button
					type="button"
					className={`ref-settings-toggle ${value.computerEnabled ? 'is-on' : ''}`}
					role="switch"
					aria-checked={value.computerEnabled}
					aria-label={t('settings.general.computerUse')}
					onClick={handleComputerToggle}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
				<p className="ref-settings-field-hint">{t('settings.general.computerUseHint')}</p>
			</div>
		</div>
	);
}
