// info 通用面板「外部调用」分组：浏览器引擎（两档单选卡）+ 电脑操作（开关卡）
// info 视觉沿用模型提供商分组：分组标题 + 卡片列表，卡片共用同一套边框 / 圆角 / 底色令牌

import { useCallback, useRef } from 'react';
import type { KeyboardEvent } from 'react';

import type {
	BrowserEngineMode,
	CapabilitySettings,
} from '../../../../../../../../shared/ide/capabilitySettings';
import { BROWSER_ENGINE_MODES } from '../../../../../../../../shared/ide/capabilitySettings';
import { useI18n } from '../../i18n/I18nContext';
import { CapabilityRadioCard, CapabilityToggleCard } from './CapabilityOptionCard';

/** 方向键到步进方向的映射（单选组模式：←/↑ 上一档，→/↓ 下一档） */
const ARROW_STEPS: Record<string, number> = {
	ArrowRight: 1,
	ArrowDown: 1,
	ArrowLeft: -1,
	ArrowUp: -1,
};

/** 分组标题 DOM id（供 section 的 aria-labelledby 引用） */
const GROUP_TITLE_ID = 'settings-external-calls-title';

/** 面板属性 */
interface Props {
	/** 当前能力设置 */
	value: CapabilitySettings;
	/** 变更回调 */
	onChange: (next: CapabilitySettings) => void;
}

/** 分组图标：跳出 IDE 的外部调用箭头 */
function IconExternalCall({ className }: { className?: string }) {
	return (
		<svg
			className={className}
			width="16"
			height="16"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.8"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden
		>
			<path d="M14 4h6v6" />
			<path d="M20 4l-8.5 8.5" />
			<path d="M19 14v4.5A1.5 1.5 0 0 1 17.5 20h-11A1.5 1.5 0 0 1 5 18.5v-11A1.5 1.5 0 0 1 6.5 6H11" />
		</svg>
	);
}

/** 浏览器引擎档位图标：浏览器窗 + 页面内容（stroke 跟随容器 color 令牌切换主题） */
function IconBrowserEngine() {
	return (
		<svg
			width="20"
			height="20"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.5"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden
		>
			<rect x="3" y="4.5" width="18" height="15" rx="2.5" />
			<path d="M3 9h18" />
			<path d="M5.6 6.75h.01M8.2 6.75h.01" />
			<circle cx="12" cy="14.25" r="2.75" />
			<path d="M9.25 14.25h5.5" />
			<path d="M12 11.5c.95 1.75.95 3.75 0 5.5M12 11.5c-.95 1.75-.95 3.75 0 5.5" />
		</svg>
	);
}

/** 电脑操作档位图标：桌面显示器（stroke 跟随容器 color 令牌切换主题） */
function IconComputerDesktop() {
	return (
		<svg
			width="20"
			height="20"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.5"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden
		>
			<rect x="2.5" y="4" width="19" height="12.5" rx="2" />
			<path d="M12 16.5V20" />
			<path d="M8.5 20h7" />
		</svg>
	);
}

/** 通用面板「外部调用」分组 */
export function SettingsCapabilityPanel({ value, onChange }: Props) {
	const { t } = useI18n();

	/** 各档位卡片 DOM 引用（方向键切换后把焦点移到新选中项） */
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

	/** 绑定内置档位卡片引用 */
	const setBuiltinRef = useCallback((el: HTMLButtonElement | null) => {
		radioRefs.current.builtin = el;
	}, []);

	/** 绑定外置档位卡片引用 */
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
			<section className="ref-settings-capability-group" aria-labelledby={GROUP_TITLE_ID}>
				<div className="ref-settings-provider-group-head">
					<div className="ref-settings-provider-group-title-wrap">
						<span className="ref-settings-capability-group-icon" aria-hidden>
							<IconExternalCall className="ref-settings-capability-group-glyph" />
						</span>
						<h3 className="ref-settings-provider-group-title" id={GROUP_TITLE_ID}>
							{t('settings.general.externalCalls')}
						</h3>
					</div>
				</div>
				<p className="ref-settings-capability-group-desc">
					{t('settings.general.externalCallsDesc')}
				</p>

				<div className="ref-settings-capability-block">
					<div className="ref-settings-capability-block-head">
						<h4 className="ref-settings-capability-block-title">
							{t('settings.general.externalCallsBrowser')}
						</h4>
					</div>
					<div
						className="ref-settings-capability-list"
						role="radiogroup"
						aria-label={t('settings.general.browserEngine')}
						onKeyDown={handleEngineKeyDown}
					>
						<CapabilityRadioCard
							icon={<IconBrowserEngine />}
							title={t('settings.general.browserEngineBuiltin')}
							description={t('settings.general.browserEngineBuiltinDesc')}
							selected={value.browserEngine === 'builtin'}
							tabIndex={value.browserEngine === 'builtin' ? 0 : -1}
							buttonRef={setBuiltinRef}
							onSelect={() => handleEngineChange('builtin')}
						/>
						<CapabilityRadioCard
							icon={<IconBrowserEngine />}
							title={t('settings.general.browserEngineExternal')}
							description={t('settings.general.browserEngineExternalDesc')}
							selected={value.browserEngine === 'external'}
							tabIndex={value.browserEngine === 'external' ? 0 : -1}
							buttonRef={setExternalRef}
							onSelect={() => handleEngineChange('external')}
						/>
					</div>
					<p className="ref-settings-field-hint">
						{t('settings.general.browserEngineHint')}
					</p>
				</div>

				<div className="ref-settings-capability-block">
					<CapabilityToggleCard
						icon={<IconComputerDesktop />}
						title={t('settings.general.externalCallsComputer')}
						description={t('settings.general.computerUseHint')}
						selected={value.computerEnabled}
						ariaLabel={t('settings.general.computerUse')}
						onToggle={handleComputerToggle}
					/>
				</div>
			</section>
		</div>
	);
}
