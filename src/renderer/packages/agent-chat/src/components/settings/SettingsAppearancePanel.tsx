import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { AppColorMode, ThemeTransitionOrigin } from '../../utils/colorMode';
import {
	APPEARANCE_THEME_PRESETS,
	APPLE_UI_FONT_STACK,
	JETBRAINS_CODE_FONT_STACK,
	MONOSPACE_CODE_FONT_STACK,
	SFMONO_CODE_FONT_STACK,
	applyThemePresetToAppearance,
	resolveAppearanceChromeColorVars,
	defaultAppearanceSettingsForScheme,
	inferThemePresetIdForScheme,
	isAppearanceFactoryDefault,
	type AppAppearanceSettings,
	type CodeFontPresetId,
	type ThemePresetId,
	type UiFontPresetId,
} from '../../utils/appearanceSettings';
import { useI18n } from '../../i18n';
import { getYunaRootPopupContainer } from '../../utils/yunaPopupContainer';
import { VoidSelect } from '../common/VoidSelect';
import { useSettingsOverlayEscape } from './settingsOverlayStack';
import { settingsOverlayConfirm } from './SettingsOverlayShells';
import {
	readBootAnimPreference,
	writeBootAnimPreference,
	type BootAnimPreference,
} from '../../utils/bootAnimRunner';
import { BOOT_ANIMATIONS, findBootAnimation } from '../../bootAnims/registry';
import type { BootAnimationMode, BootVideoAnimationDefinition } from '../../bootAnims/types';

/** shell 最小接口（避免引入完整 shell 类型依赖） */
type ShellLike = { invoke: (channel: string, payload?: unknown) => Promise<unknown> } | null;

/** 保存并广播开机动画偏好：本地缓存（下次启动读取）+ settings:set ui 域（跨窗口落盘） */
function persistBootAnim(pref: BootAnimPreference, shell: ShellLike): void {
	writeBootAnimPreference(pref);
	void shell?.invoke('settings:set', { ui: { bootAnimation: { ...pref } } }).catch(() => {
		/* 落盘失败不影响本地缓存 */
	});
}

/** 图标：播放（预览按钮用） */
function IconPlay({ className }: { className?: string }) {
	return (
		<svg className={className} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<polygon points="6 3 20 12 6 21 6 3" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/**
 * 开机动画设置区（多动画兼容：选项从注册表 BOOT_ANIMATIONS 生成，新增动画自动出现在此处）
 * 配置面按动画 kind 动态渲染：canvas → 播放模式选择；video → 片库列表 + 逐条预览
 */
function BootAnimationSection({ shell }: { shell: ShellLike }) {
	const { t } = useI18n();
	// info 偏好状态（初值读本地缓存；注册表回收的 animId 在 select 中回落「关闭」语义显示）
	const [pref, setPref] = useState<BootAnimPreference>(() => readBootAnimPreference());
	// info 当前预览动画的回收句柄（切换/重复预览先收旧的，防叠加）
	const previewDisposerRef = useRef<(() => void) | null>(null);

	// info 设置区卸载时回收仍在播的预览
	useEffect(() => {
		return () => {
			previewDisposerRef.current?.();
			previewDisposerRef.current = null;
		};
	}, []);

	/** 启动预览：先收掉当前预览再挂新动画（预览中可直接切换，无按钮锁死期） */
	const startPreview = useCallback((animId: string, mode: BootAnimationMode, clipId?: string) => {
		previewDisposerRef.current?.();
		previewDisposerRef.current = null;
		void import('../../utils/bootAnimRunner').then(({ mountBootAnimation }) => {
			previewDisposerRef.current = mountBootAnimation({ disabled: false, animId, mode, clipId });
		});
	}, []);

	// info 当前选中动画的定义（决定动态配置面）
	const definition = useMemo(() => findBootAnimation(pref.disabled ? '' : pref.animId), [pref.animId, pref.disabled]);
	// info 视频类动画定义（kind=video 时渲染片库）
	const videoDef = useMemo(
		() => (definition?.kind === 'video' ? (definition as BootVideoAnimationDefinition) : null),
		[definition]
	);

	/** 更新偏好并持久化（本地缓存 + ui 域落盘） */
	const update = useCallback(
		(next: BootAnimPreference) => {
			setPref(next);
			persistBootAnim(next, shell);
		},
		[shell]
	);

	/** 切换动画选择（'off' 表示禁用） */
	const handleSelectAnim = useCallback(
		(nextId: string) => {
			update({ ...pref, disabled: nextId === 'off', animId: nextId === 'off' ? pref.animId : nextId });
		},
		[pref, update]
	);

	/** 切换运行模式 */
	const handleSelectMode = useCallback(
		(nextMode: string) => {
			update({ ...pref, mode: (nextMode === 'full' ? 'full' : 'simple') as BootAnimationMode });
		},
		[pref, update]
	);

	/** 预览当前选中动画（动态 import runner，避免主包预加载动画代码） */
	const handlePreview = useCallback(() => {
		startPreview(pref.animId, pref.mode, pref.clipId);
	}, [pref, startPreview]);

	/** 动画选项（'off' + 注册表全部动画） */
	const animOptions = useMemo(
		() => [
			{ value: 'off', label: t('settings.appearance.bootAnim.off') },
			...BOOT_ANIMATIONS.map((a) => ({ value: a.id, label: t(`settings.appearance.bootAnim.anim.${a.id}`) })),
		],
		[t]
	);

	/** 模式选项（simple/full） */
	const modeOptions = useMemo(
		() => [
			{ value: 'simple', label: t('settings.appearance.bootAnim.mode.simple') },
			{ value: 'full', label: t('settings.appearance.bootAnim.mode.full') },
		],
		[t]
	);

	/** 预览指定片源（不改变选择；预览中可立即切换/重播其他片源） */
	const handlePreviewClip = useCallback(
		(clipId: string) => {
			startPreview('deepseek', 'simple', clipId);
		},
		[startPreview]
	);

	/** 切换片源选择 */
	const handleSelectClip = useCallback(
		(clipId: string) => {
			update({ ...pref, clipId });
		},
		[pref, update]
	);

	/** 切换播放方式（cover 铺满裁边 / contain 完整显示留黑边） */
	const handleSelectFit = useCallback(
		(nextFit: 'cover' | 'contain') => {
			update({ ...pref, fitMode: nextFit });
		},
		[pref, update]
	);

	/** 当前生效的片源 id（未选/未知回落默认片源） */
	const effectiveClipId = useMemo(() => {
		if (!videoDef) return null;
		const found = pref.clipId ? videoDef.clips.some((c) => c.id === pref.clipId) : false;
		return found ? pref.clipId : videoDef.defaultClipId;
	}, [videoDef, pref.clipId]);

	return (
		<section className="ref-settings-agent-section" aria-labelledby="appearance-boot-anim-heading">
			<div className="ref-appearance-subcard">
				<ThemeField label={t('settings.appearance.bootAnim.title')} description={t('settings.appearance.bootAnim.desc')}>
					<VoidSelect
						ariaLabel={t('settings.appearance.bootAnim.title')}
						value={pref.disabled ? 'off' : pref.animId}
						onChange={handleSelectAnim}
						options={animOptions}
						variant="compact"
					/>
				</ThemeField>
				{/* info 播放模式仅 canvas 类动画需要（视频动画无 simple/full 之分） */}
				{!videoDef ? (
					<ThemeField label={t('settings.appearance.bootAnim.modeTitle')} description={t('settings.appearance.bootAnim.modeDesc')}>
						<VoidSelect
							ariaLabel={t('settings.appearance.bootAnim.modeTitle')}
							value={pref.mode}
							onChange={handleSelectMode}
							options={modeOptions}
							variant="compact"
							disabled={pref.disabled}
						/>
					</ThemeField>
				) : null}
				{/* info 视频类动画：片库列表（选择 + 逐条预览），替代通用预览按钮 */}
				{videoDef ? (
					<ThemeField
						label={t('settings.appearance.bootAnim.clipTitle')}
						description={t('settings.appearance.bootAnim.clipDesc')}
					>
						<div className="ref-appearance-clip-list">
							{videoDef.clips.map((clip) => {
								const isCurrent = clip.id === effectiveClipId;
								return (
									<div
										key={clip.id}
										className={`ref-appearance-clip-item${isCurrent ? ' is-current' : ''}`}
									>
										<span className="ref-appearance-clip-name">{t(`settings.appearance.bootAnim.clip.${clip.id}`)}</span>
										<button
											type="button"
											className="ref-appearance-toolbar-btn"
											onClick={() => handlePreviewClip(clip.id)}
											title={t('settings.appearance.bootAnim.clipPreviewTitle')}
										>
											<IconPlay />
											{t('settings.appearance.bootAnim.clipPreview')}
										</button>
										<button
											type="button"
											className={`ref-settings-toggle ${isCurrent ? 'is-on' : ''}`}
											role="switch"
											aria-checked={isCurrent}
											aria-label={t('settings.appearance.bootAnim.clipSelectAria')}
											onClick={() => {
												if (!isCurrent) handleSelectClip(clip.id);
											}}
										>
											<span className="ref-settings-toggle-knob" />
										</button>
									</div>
								);
							})}
						</div>
					</ThemeField>
				) : null}
				{/* info 播放方式切换：仅视频类动画显示（cover 铺满无黑边 / contain 完整显示留黑边），下次播放生效 */}
				{videoDef ? (
					<ThemeField
						label={t('settings.appearance.bootAnim.fitTitle')}
						description={t('settings.appearance.bootAnim.fitDesc')}
					>
						<div className="ref-appearance-seg" role="group" aria-label={t('settings.appearance.bootAnim.fitTitle')}>
							<button
								type="button"
								className={`ref-appearance-seg-btn${(pref.fitMode ?? 'cover') === 'cover' ? ' is-active' : ''}`}
								onClick={() => handleSelectFit('cover')}
								aria-pressed={(pref.fitMode ?? 'cover') === 'cover'}
							>
								{t('settings.appearance.bootAnim.fitCover')}
							</button>
							<button
								type="button"
								className={`ref-appearance-seg-btn${pref.fitMode === 'contain' ? ' is-active' : ''}`}
								onClick={() => handleSelectFit('contain')}
								aria-pressed={pref.fitMode === 'contain'}
							>
								{t('settings.appearance.bootAnim.fitContain')}
							</button>
						</div>
					</ThemeField>
				) : null}
				{/* info 通用预览按钮仅 canvas 类动画显示（视频类用片库逐条预览） */}
				{!videoDef ? (
					<ThemeField label={t('settings.appearance.bootAnim.previewTitle')} description={t('settings.appearance.bootAnim.previewDesc')}>
						<button
							type="button"
							className="ref-appearance-toolbar-btn"
							onClick={handlePreview}
							disabled={pref.disabled}
						>
							<IconPlay />
							{t('settings.appearance.bootAnim.preview')}
						</button>
					</ThemeField>
				) : null}
			</div>
		</section>
	);
}

function IconSun({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<circle cx="12" cy="12" r="4" />
			<path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" strokeLinecap="round" />
		</svg>
	);
}

function IconMoon({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

function IconMonitor({ className }: { className?: string }) {
	return (
		<svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<rect x="2" y="3" width="20" height="14" rx="2" />
			<path d="M8 21h8M12 17v4" strokeLinecap="round" />
		</svg>
	);
}

function IconRotateCcw({ className }: { className?: string }) {
	return (
		<svg className={className} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M3 12a9 9 0 1 0 3-7.1" strokeLinecap="round" strokeLinejoin="round" />
			<path d="M3 4v4h4" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

type Props = {
	value: AppColorMode;
	onChange: (next: AppColorMode, origin?: ThemeTransitionOrigin) => void | Promise<void>;
	/** 当前有效亮/暗（含「跟随系统」解析结果），用于恢复默认配色与内置 CSS 匹配 */
	effectiveColorScheme: 'light' | 'dark';
	appearance: AppAppearanceSettings;
	onChangeAppearance: (next: AppAppearanceSettings) => void | Promise<void>;
	/** shell（开机动画偏好经 settings:set ui 域落盘；缺省时仅写本地缓存） */
	shell?: ShellLike;
};

function ThemeField({
	label,
	description,
	children,
}: {
	label: string;
	description?: string;
	children: ReactNode;
}) {
	return (
		<div className="ref-appearance-theme-row">
			<div className="ref-appearance-theme-row-copy">
				<div className="ref-appearance-theme-row-label">{label}</div>
				{description ? <p className="ref-appearance-theme-row-desc">{description}</p> : null}
			</div>
			<div className="ref-appearance-theme-row-control">{children}</div>
		</div>
	);
}

/** 预设项类型（ThemePresetPicker 数据源） */
type ThemePresetOption = {
	id: ThemePresetId;
	label: string;
	light: { backgroundColor: string; foregroundColor: string; accentColor: string };
	dark: { backgroundColor: string; foregroundColor: string; accentColor: string };
};

/** 预设双色预览块（浅/暗并排） */
function PresetPreviewPair({ preset }: { preset: ThemePresetOption }) {
	return (
		<span className="ref-appearance-preset-previews" aria-hidden>
			<span
				className="ref-appearance-preset-mini"
				style={
					{
						'--preset-bg': preset.light.backgroundColor,
						'--preset-fg': preset.light.foregroundColor,
						'--preset-accent': preset.light.accentColor,
					} as CSSProperties
				}
			/>
			<span
				className="ref-appearance-preset-mini"
				style={
					{
						'--preset-bg': preset.dark.backgroundColor,
						'--preset-fg': preset.dark.foregroundColor,
						'--preset-accent': preset.dark.accentColor,
					} as CSSProperties
				}
			/>
		</span>
	);
}

/**
 * 主题预设选择器：触发卡片显示当前选中预设，点击弹出 at-menu 风格浮框，
 * 浮框内预设纵向滚动，当前选中项边框高亮（点外/Esc 关闭）
 */
function ThemePresetPicker({
	themePresets,
	selectedId,
	onSelect,
	ariaLabel,
}: {
	themePresets: ThemePresetOption[];
	selectedId: AppAppearanceSettings['themePresetId'];
	onSelect: (presetId: ThemePresetId) => void;
	ariaLabel: string;
}) {
	const [open, setOpen] = useState(false);
	const anchorRef = useRef<HTMLButtonElement | null>(null);
	const popoverRef = useRef<HTMLDivElement | null>(null);
	const [pos, setPos] = useState<{ left: number; top: number; width: number } | null>(null);

	// info Esc 经设置页弹层栈统一关闭（只关最上层）
	useSettingsOverlayEscape(open, () => setOpen(false));

	/** 当前选中预设（custom 兜底显示第一个，浮框内无高亮项） */
	const selected = useMemo(
		() => themePresets.find((p) => p.id === selectedId) ?? null,
		[themePresets, selectedId]
	);

	/** 浮框定位：锚点下方展开，越界翻转+视口夹取 */
	const updatePos = useCallback(() => {
		const anchor = anchorRef.current;
		if (!anchor) {
			return;
		}
		const r = anchor.getBoundingClientRect();
		const width = Math.max(r.width, 240);
		const margin = 12;
		const maxH = Math.min(Math.round(window.innerHeight * 0.45), 464);
		let left = r.left;
		if (left + width > window.innerWidth - margin) {
			left = Math.max(margin, window.innerWidth - margin - width);
		}
		const below = r.bottom + 8 + maxH <= window.innerHeight - margin;
		const top = below ? r.bottom + 8 : Math.max(margin, r.top - 8 - maxH);
		setPos({ left, top, width });
	}, []);

	useLayoutEffect(() => {
		if (open) {
			updatePos();
		}
	}, [open, updatePos]);

	useEffect(() => {
		if (!open) {
			return;
		}
		const onDocMouseDown = (e: MouseEvent) => {
			const target = e.target as Node;
			if (anchorRef.current?.contains(target) || popoverRef.current?.contains(target)) {
				return;
			}
			setOpen(false);
		};
		document.addEventListener('mousedown', onDocMouseDown);
		window.addEventListener('resize', updatePos);
		window.addEventListener('scroll', updatePos, true);
		return () => {
			document.removeEventListener('mousedown', onDocMouseDown);
			window.removeEventListener('resize', updatePos);
			window.removeEventListener('scroll', updatePos, true);
		};
	}, [open, updatePos]);

	/** 打开时滚动到选中项 */
	useEffect(() => {
		if (!open) {
			return;
		}
		const raf = requestAnimationFrame(() => {
			popoverRef.current
				?.querySelector('.ref-appearance-preset-opt.is-selected')
				?.scrollIntoView({ block: 'center' });
		});
		return () => cancelAnimationFrame(raf);
	}, [open]);

	return (
		<>
			<button
				ref={anchorRef}
				type="button"
				className={`ref-appearance-preset-trigger${open ? ' is-open' : ''}`}
				onClick={() => setOpen((v) => !v)}
				aria-haspopup="listbox"
				aria-expanded={open}
				aria-label={ariaLabel}
			>
				{selected ? (
					<>
						<PresetPreviewPair preset={selected} />
						<span className="ref-appearance-preset-trigger-name">{selected.label}</span>
					</>
				) : (
					<span className="ref-appearance-preset-trigger-name">
						{selectedId === 'custom' ? 'Custom' : themePresets[0]?.label ?? ''}
					</span>
				)}
				<svg className="ref-appearance-preset-trigger-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
					<path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
				</svg>
			</button>
			{open && pos
				? createPortal(
						<div
							ref={popoverRef}
							className="ref-appearance-preset-pop"
							role="listbox"
							aria-label={ariaLabel}
							style={{ position: 'fixed', left: pos.left, top: pos.top, width: pos.width }}
						>
							{themePresets.map((preset) => {
								const isSelected = preset.id === selectedId;
								return (
									<button
										key={preset.id}
										type="button"
										role="option"
										aria-selected={isSelected}
										className={`ref-appearance-preset-opt${isSelected ? ' is-selected' : ''}`}
										onClick={() => {
											onSelect(preset.id);
											setOpen(false);
										}}
									>
										<PresetPreviewPair preset={preset} />
										<span className="ref-appearance-preset-opt-name">{preset.label}</span>
									</button>
								);
							})}
						</div>,
						getYunaRootPopupContainer()
					)
				: null}
		</>
	);
}

function clamp(n: number, min: number, max: number) {
	return Math.min(Math.max(n, min), max);
}

function normalizeHexInput(value: string, fallback: string): string {
	const s = value.trim();
	if (/^#[0-9a-fA-F]{6}$/.test(s)) {
		return s.toUpperCase();
	}
	if (/^#[0-9a-fA-F]{3}$/.test(s)) {
		return (`#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`).toUpperCase();
	}
	return fallback;
}

export function SettingsAppearancePanel({ value, onChange, effectiveColorScheme, appearance, onChangeAppearance, shell = null }: Props) {
	const { t } = useI18n();
	const modes: { id: AppColorMode; label: string; icon: ReactNode }[] = [
		{ id: 'light', label: t('settings.appearance.light'), icon: <IconSun className="ref-appearance-seg-ico" /> },
		{ id: 'dark', label: t('settings.appearance.dark'), icon: <IconMoon className="ref-appearance-seg-ico" /> },
		{ id: 'system', label: t('settings.appearance.system'), icon: <IconMonitor className="ref-appearance-seg-ico" /> },
	];
	const uiFonts: { id: UiFontPresetId; label: string; stack: string }[] = [
		{ id: 'apple', label: t('settings.appearance.font.apple'), stack: APPLE_UI_FONT_STACK },
		{ id: 'inter', label: t('settings.appearance.font.inter'), stack: 'Inter, system-ui, sans-serif' },
		{ id: 'segoe', label: t('settings.appearance.font.segoe'), stack: 'Segoe UI, system-ui, sans-serif' },
	];
	const codeFonts: { id: CodeFontPresetId; label: string; stack: string }[] = [
		{ id: 'sfmono', label: t('settings.appearance.codeFont.sfmono'), stack: SFMONO_CODE_FONT_STACK },
		{ id: 'monospace', label: t('settings.appearance.codeFont.monospace'), stack: MONOSPACE_CODE_FONT_STACK },
		{ id: 'jetbrains', label: t('settings.appearance.codeFont.jetbrains'), stack: JETBRAINS_CODE_FONT_STACK },
	];
	const appliedPreviewStyle = useMemo(
		() => resolveAppearanceChromeColorVars(appearance, effectiveColorScheme) as CSSProperties,
		[appearance, effectiveColorScheme]
	);
	const themePresets = useMemo(
		() =>
			(Object.keys(APPEARANCE_THEME_PRESETS) as ThemePresetId[]).map((id) => ({
				id,
				label: t(`settings.appearance.preset.${id}`),
				light: APPEARANCE_THEME_PRESETS[id].light,
				dark: APPEARANCE_THEME_PRESETS[id].dark,
			})),
		[t]
	);

	const patch = (partial: Partial<AppAppearanceSettings>) => {
		void onChangeAppearance({ ...appearance, ...partial });
	};

	const patchChrome = (
		partial: Partial<Pick<AppAppearanceSettings, 'accentColor' | 'backgroundColor' | 'foregroundColor' | 'contrast' | 'translucentSidebar'>>
	) => {
		const next = { ...appearance, ...partial };
		void onChangeAppearance({
			...next,
			themePresetId: inferThemePresetIdForScheme(next, effectiveColorScheme),
		});
	};

	const handleColorChange = (key: 'accentColor' | 'backgroundColor' | 'foregroundColor', next: string) => {
		patchChrome({ [key]: normalizeHexInput(next, appearance[key]) } as Partial<AppAppearanceSettings>);
	};

	/** 恢复默认外观：先二次确认，确认后再重置 */
	const handleResetFactoryDefaults = () => {
		settingsOverlayConfirm({
			title: t('settings.appearance.resetDefaults'),
			content: t('settings.appearance.resetDefaultsTitle'),
			danger: true,
			onOk: () => {
				void onChangeAppearance(defaultAppearanceSettingsForScheme(effectiveColorScheme));
			},
		});
	};

	return (
		<div className="ref-settings-panel ref-settings-panel--appearance">
			<p className="ref-appearance-lead">{t('settings.appearance.lead')}</p>

			<section className="ref-settings-agent-section" aria-labelledby="appearance-theme-heading">
				<h2 id="appearance-theme-heading" className="ref-settings-agent-section-title">
					{t('settings.appearance.themeTitle')}
				</h2>
				<p className="ref-settings-agent-section-desc">{t('settings.appearance.themeDesc')}</p>
				<div className="ref-appearance-shell-card">
					<div className="ref-appearance-shell-card-top">
						<div className="ref-appearance-seg" role="group" aria-label={t('settings.appearance.ariaGroup')}>
							{modes.map((m) => (
								<button
									key={m.id}
									type="button"
									className={`ref-appearance-seg-btn${value === m.id ? ' is-active' : ''}`}
									onClick={(event) => void onChange(m.id, { x: event.clientX, y: event.clientY })}
									aria-pressed={value === m.id}
								>
									{m.icon}
									{m.label}
								</button>
							))}
						</div>
					</div>

					<div className="ref-appearance-code-preview" aria-hidden>
						<div className="ref-appearance-code-preview-scope" style={appliedPreviewStyle}>
							<div className="ref-appearance-code-pane ref-appearance-code-pane--after">
								<div className="ref-appearance-code-gutter">
									<span>1</span>
									<span className="is-cool">2</span>
									<span className="is-cool">3</span>
									<span>4</span>
								</div>
								<div className="ref-appearance-code-content">
									<div><span className="token-key">surface</span>: <span className="token-string">&quot;sidebar-elevated&quot;</span>,</div>
									<div><span className="token-key">accent</span>: <span className="token-string">&quot;{appearance.accentColor}&quot;</span>,</div>
									<div><span className="token-key">contrast</span>: <span className="token-number">{appearance.contrast}</span></div>
								</div>
							</div>
						</div>
					</div>

					<div className="ref-appearance-theme-editor">
						<div className="ref-appearance-theme-editor-head">
							<div>
								<h3 className="ref-appearance-theme-editor-title">{t('settings.appearance.themeEditorTitle')}</h3>
								<p className="ref-appearance-theme-editor-desc">{t('settings.appearance.themeEditorDesc')}</p>
							</div>
							<div className="ref-appearance-theme-editor-actions">
								<button
									type="button"
									className="ref-appearance-toolbar-btn"
									onClick={handleResetFactoryDefaults}
									disabled={isAppearanceFactoryDefault(appearance, effectiveColorScheme)}
									title={t('settings.appearance.resetDefaultsTitle')}
									aria-label={t('settings.appearance.resetDefaultsTitle')}
								>
									<IconRotateCcw />
									{t('settings.appearance.resetDefaults')}
								</button>
							</div>
						</div>

						<ThemeField
							label={t('settings.appearance.themePreset')}
							description={t('settings.appearance.themePresetDesc')}
						>
							<ThemePresetPicker
								themePresets={themePresets}
								selectedId={appearance.themePresetId}
								onSelect={(presetId) =>
									void onChangeAppearance(applyThemePresetToAppearance(appearance, presetId, effectiveColorScheme))
								}
								ariaLabel={t('settings.appearance.themePreset')}
							/>
						</ThemeField>
						<ThemeField label={t('settings.appearance.accent')}>
							<div className="ref-appearance-color-control">
								<input type="color" value={appearance.accentColor} onChange={(e) => handleColorChange('accentColor', e.target.value)} />
								<input type="text" value={appearance.accentColor} onChange={(e) => handleColorChange('accentColor', e.target.value)} />
							</div>
						</ThemeField>
						<ThemeField label={t('settings.appearance.background')}>
							<div className="ref-appearance-color-control">
								<input type="color" value={appearance.backgroundColor} onChange={(e) => handleColorChange('backgroundColor', e.target.value)} />
								<input type="text" value={appearance.backgroundColor} onChange={(e) => handleColorChange('backgroundColor', e.target.value)} />
							</div>
						</ThemeField>
						<ThemeField label={t('settings.appearance.foreground')}>
							<div className="ref-appearance-color-control">
								<input type="color" value={appearance.foregroundColor} onChange={(e) => handleColorChange('foregroundColor', e.target.value)} />
								<input type="text" value={appearance.foregroundColor} onChange={(e) => handleColorChange('foregroundColor', e.target.value)} />
							</div>
						</ThemeField>
						<ThemeField label={t('settings.appearance.fontTitle')}>
							<div className="ref-appearance-select-stack">
								<VoidSelect
									ariaLabel={t('settings.appearance.fontTitle')}
									value={appearance.uiFontPreset}
									onChange={(next) => patch({ uiFontPreset: next as UiFontPresetId })}
									options={uiFonts.map((font) => ({ value: font.id, label: font.label }))}
									variant="compact"
								/>
								<span className="ref-appearance-inline-code">{uiFonts.find((item) => item.id === appearance.uiFontPreset)?.stack}</span>
							</div>
						</ThemeField>
						<ThemeField label={t('settings.appearance.codeFontTitle')}>
							<div className="ref-appearance-select-stack">
								<VoidSelect
									ariaLabel={t('settings.appearance.codeFontTitle')}
									value={appearance.codeFontPreset}
									onChange={(next) => patch({ codeFontPreset: next as CodeFontPresetId })}
									options={codeFonts.map((font) => ({ value: font.id, label: font.label }))}
									variant="compact"
								/>
								<span className="ref-appearance-inline-code">{codeFonts.find((item) => item.id === appearance.codeFontPreset)?.stack}</span>
							</div>
						</ThemeField>
						<ThemeField label={t('settings.appearance.translucentSidebar')}>
							<button
								type="button"
								className={`ref-settings-toggle ${appearance.translucentSidebar ? 'is-on' : ''}`}
								role="switch"
								aria-checked={appearance.translucentSidebar}
								onClick={() => patchChrome({ translucentSidebar: !appearance.translucentSidebar })}
							>
								<span className="ref-settings-toggle-knob" />
							</button>
						</ThemeField>
						<ThemeField label={t('settings.appearance.contrast')}>
							<div className="ref-appearance-range-wrap">
								<input
									type="range"
									min={0}
									max={100}
									value={appearance.contrast}
									onChange={(e) => patchChrome({ contrast: clamp(Number(e.target.value), 0, 100) })}
								/>
								<span>{appearance.contrast}</span>
							</div>
						</ThemeField>
					</div>
				</div>
			</section>

			<BootAnimationSection shell={shell} />

			<section className="ref-settings-agent-section" aria-labelledby="appearance-pointer-heading">
				<div className="ref-appearance-subcard">
					<ThemeField
						label={t('settings.appearance.pointerCursorTitle')}
						description={t('settings.appearance.pointerCursorDesc')}
					>
						<button
							type="button"
							className={`ref-settings-toggle ${appearance.usePointerCursors ? 'is-on' : ''}`}
							role="switch"
							aria-checked={appearance.usePointerCursors}
							onClick={() => patch({ usePointerCursors: !appearance.usePointerCursors })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</ThemeField>
				</div>
			</section>

			<section className="ref-settings-agent-section" aria-labelledby="appearance-size-heading">
				<div className="ref-appearance-subcard">
					<ThemeField
						label={t('settings.appearance.uiFontSize')}
						description={t('settings.appearance.uiFontSizeDesc')}
					>
						<div className="ref-appearance-number-control">
							<input
								type="number"
								min={11}
								max={18}
								value={appearance.uiFontSize}
								onChange={(e) => patch({ uiFontSize: clamp(Number(e.target.value) || appearance.uiFontSize, 11, 18) })}
							/>
							<span>px</span>
						</div>
					</ThemeField>
					<ThemeField
						label={t('settings.appearance.codeFontSize')}
						description={t('settings.appearance.codeFontSizeDesc')}
					>
						<div className="ref-appearance-number-control">
							<input
								type="number"
								min={11}
								max={18}
								value={appearance.codeFontSize}
								onChange={(e) => patch({ codeFontSize: clamp(Number(e.target.value) || appearance.codeFontSize, 11, 18) })}
							/>
							<span>px</span>
						</div>
					</ThemeField>
				</div>
			</section>
		</div>
	);
}
