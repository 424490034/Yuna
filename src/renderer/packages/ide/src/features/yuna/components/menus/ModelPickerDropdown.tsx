import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Fragment } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n';
import { computeClampedPopoverLayout, type ClampedPopoverLayout } from '../../utils/anchorPopoverLayout';
import { PLUGIN_MODEL_GROUP, PLUGIN_RUNTIME_REFRESH_EVENT } from '../../utils/modelSelectorIndex';
import {
	normalizePluginNode as normalizePluginLabel,
	parsePluginModelRoute,
	usePluginModelLabelRenderers,
	type PluginSlotContext,
} from '../../extensions/pluginSlotRenderUtils';
import type { ThinkingLevel } from '../../types/ipcTypes';
import { THINKING_EFFORT_IDS } from '../../types/ipcTypes';
import type { ModelSpeedId } from '../../../../../../../../shared/ai/modelSpeedCapability';
import { MODEL_SPEED_IDS } from '../../../../../../../../shared/ai/modelSpeedCapability';
import { ThinkingLevelBadge } from '../common/ThinkingLevelBadge';
import { STANDARD_THINKING_EFFORTS } from '../../utils/thinkingBadgeGlyph';

export type ModelPickerItem = {
	id: string;
	label: string;
	description: string;
	subtitle?: string;
	/** 弱化展示：模型所属提供商名称 */
	providerLabel?: string;
	/** 分组标识：同组条目间不重复插入分组标题行（仅首个条目前插入） */
	group?: string;
};

const OPTIONS_PANEL_W = 276;

function IconGlobe({ className }: { className?: string }) {
	return (
		<svg className={className} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<circle cx="12" cy="12" r="10" />
			<path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
		</svg>
	);
}

function IconCheck({ className }: { className?: string }) {
	return (
		<svg className={className} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
			<path d="M20 6L9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

type Props = {
	open: boolean;
	onClose: () => void;
	anchorRef: React.RefObject<HTMLElement | null>;
	items: ModelPickerItem[];
	selectedId: string;
	/** 点击某一模型行时切换当前对话模型 */
	onSelectModel: (id: string) => void;
	/** 在右栏底部「管理模型…」进入设置（非「编辑」按钮） */
	onNavigateToSettings: () => void;
	onAddModels: () => void;
	/** 按选择器 id（`auto` 或模型条目 id）读取/写入思考档位 */
	getThinkingLevel: (modelId: string) => ThinkingLevel;
	onThinkingLevelChange: (modelId: string, level: ThinkingLevel) => void;
	/** 按模型条目 id 读取"更大上下文"开关 */
	getMaxContext: (modelId: string) => boolean;
	/** 切换"更大上下文"开关（per-model 整表持久化由父组件处理） */
	onMaxContextChange: (modelId: string, on: boolean) => void;
	/** 按模型条目 id 读取「多模态模型」开关 */
	getMultimodal: (modelId: string) => boolean;
	/** 切换「多模态模型」开关（per-model 整表持久化由父组件处理） */
	onMultimodalChange: (modelId: string, on: boolean) => void;
	/** 按模型条目 id 读取速度档（undefined = 跟随全局服务等级设置） */
	getSpeed?: (modelId: string) => ModelSpeedId | undefined;
	/** 写入/清除速度档（undefined 表示回退「默认」） */
	onSpeedChange?: (modelId: string, speed: ModelSpeedId | undefined) => void;
	/** 按模型条目 id 读取可用速度（缺省=全允许；空数组=族不支持，仅「默认」可选） */
	supportedSpeedsByModelId?: Record<string, readonly ModelSpeedId[] | undefined>;
};

type MenuLayout = ClampedPopoverLayout & { minWidth: number; listMinW: number };

export function ModelPickerDropdown({
	open,
	onClose,
	anchorRef,
	items,
	selectedId,
	onSelectModel,
	onNavigateToSettings,
	onAddModels,
	getThinkingLevel,
	onThinkingLevelChange,
	getMaxContext,
	onMaxContextChange,
	getMultimodal,
	onMultimodalChange,
	getSpeed,
	onSpeedChange,
	supportedSpeedsByModelId,
}: Props) {
	const { t } = useI18n();
	const menuRef = useRef<HTMLDivElement>(null);
	// info 插件模型徽标（conversation.input.model.label 官方槽位 → chat.model.option.label）：
	//      按插件取注册的 inline 非交互徽标渲染器（官方 ModelSelect renderModelLabel 语义）
	const labelRenderersByPluginId = usePluginModelLabelRenderers();
	const [menuLayout, setMenuLayout] = useState<MenuLayout>({
		placement: 'below',
		left: 0,
		width: 300 + OPTIONS_PANEL_W,
		minWidth: 300 + OPTIONS_PANEL_W,
		listMinW: 300,
		top: 100,
		maxHeightPx: 400,
		minHeightPx: 160,
	});
	const [hoveredId, setHoveredId] = useState<string | null>(null);
	/** 点击「编辑」后展开右栏，并锁定为该条模型展示说明 */
	const [optsOpen, setOptsOpen] = useState(false);
	const [optsModelId, setOptsModelId] = useState<string | null>(null);
	const [rendered, setRendered] = useState(open);
	/** 底部快捷搜索框关键词（纯客户端过滤，大小写不敏感） */
	const [searchQuery, setSearchQuery] = useState('');
	/** 搜索过滤后的可见条目（按名称/提供商/说明/条目 id 匹配） */
	const visibleItems = useMemo(() => {
		const query = searchQuery.trim().toLowerCase();
		if (!query) {
			return items;
		}
		return items.filter(
			(item) =>
				item.label.toLowerCase().includes(query)
				|| (item.providerLabel ?? '').toLowerCase().includes(query)
				|| item.description.toLowerCase().includes(query)
				|| item.id.toLowerCase().includes(query),
		);
	}, [items, searchQuery]);

	const panelModelId = optsOpen ? (optsModelId ?? selectedId) : selectedId;
	const thinkingLevel = getThinkingLevel(panelModelId);
	const thinkingOn = thinkingLevel !== 'off';
	/** 更大上下文开关（per-model，缺省关闭） */
	const maxContextOn = getMaxContext(panelModelId);
	/** 多模态模型开关（per-model，缺省关闭） */
	const multimodalOn = getMultimodal(panelModelId);
	// info 速度档选择（per-model；undefined = 跟随全局服务等级设置）。
	// info 可选集合按条目能力过滤（缺省全允许）；「默认」恒可选（清除显式档）。
	const currentSpeed = getSpeed?.(panelModelId);
	const supportedSpeeds = supportedSpeedsByModelId?.[panelModelId];
	const speedOptions = MODEL_SPEED_IDS.filter(
		(id) => !supportedSpeeds || supportedSpeeds.includes(id),
	);

	useEffect(() => {
		if (open) {
			setRendered(true);
			setSearchQuery('');
			return;
		}
		if (!rendered) {
			return;
		}
		const id = window.setTimeout(() => setRendered(false), 120);
		return () => window.clearTimeout(id);
	}, [open, rendered]);

	// info 打开时请求刷新插件运行态：llm 目录变化不经过插件启停事件，按需拉取最新插件模型
	useEffect(() => {
		if (!open) {
			return;
		}
		window.dispatchEvent(new Event(PLUGIN_RUNTIME_REFRESH_EVENT));
	}, [open]);

	useEffect(() => {
		if (open || rendered) {
			return;
		}
		setOptsOpen(false);
		setOptsModelId(null);
	}, [open, rendered]);

	const computeLayout = useCallback(() => {
		const el = anchorRef.current;
		if (!el) {
			return;
		}
		const menu = menuRef.current;
		const r = el.getBoundingClientRect();
		const vw = window.innerWidth;
		const vh = window.innerHeight;
		const listMinW = Math.max(280, Math.ceil(r.width));
		const totalW = listMinW + (optsOpen ? OPTIONS_PANEL_W : 0);
		const estimate = Math.min(420, Math.max(160, visibleItems.length * 52 + 140));
		const natural =
			menu && menu.scrollHeight > 48 ? Math.max(menu.scrollHeight, estimate) : estimate;
		const L = computeClampedPopoverLayout(r, {
			viewportWidth: vw,
			viewportHeight: vh,
			menuWidth: totalW,
			contentHeight: natural,
		});
		setMenuLayout({ ...L, minWidth: totalW, listMinW });
	}, [anchorRef, visibleItems.length, optsOpen]);

	useLayoutEffect(() => {
		if (!open) {
			return;
		}
		computeLayout();
		const id0 = requestAnimationFrame(() => {
			computeLayout();
			requestAnimationFrame(() => computeLayout());
		});
		const menu = menuRef.current;
		const ro =
			menu && typeof ResizeObserver !== 'undefined'
				? new ResizeObserver(() => computeLayout())
				: null;
		if (menu && ro) {
			ro.observe(menu);
		}
		const onWin = () => computeLayout();
		window.addEventListener('resize', onWin);
		window.addEventListener('scroll', onWin, true);
		return () => {
			cancelAnimationFrame(id0);
			ro?.disconnect();
			window.removeEventListener('resize', onWin);
			window.removeEventListener('scroll', onWin, true);
		};
	}, [open, computeLayout, optsOpen]);

	useEffect(() => {
		if (!open) {
			return;
		}
		const onDoc = (e: MouseEvent) => {
			const tgt = e.target as Node;
			if (menuRef.current?.contains(tgt) || anchorRef.current?.contains(tgt)) {
				return;
			}
			onClose();
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				onClose();
			}
		};
		document.addEventListener('mousedown', onDoc);
		document.addEventListener('keydown', onKey);
		return () => {
			document.removeEventListener('mousedown', onDoc);
			document.removeEventListener('keydown', onKey);
		};
	}, [open, onClose, anchorRef]);

	if (!rendered) {
		return null;
	}

	const focusId = optsOpen && optsModelId ? optsModelId : hoveredId ?? selectedId;
	// 右栏聚焦项查找（hover 行时展示其说明；过滤后仅命中可见条目）
	const focusItem =
		visibleItems.find((i) => i.id === focusId) ??
		items.find((i) => i.id === selectedId);

	const setThinkingToggle = (modelId: string, on: boolean) => {
		const cur = getThinkingLevel(modelId);
		if (on) {
			// info off → on 恢复为缺省高强度（与全局缺省一致），已配置档位保持原值
			onThinkingLevelChange(modelId, cur === 'off' ? 'high' : cur);
		} else {
			onThinkingLevelChange(modelId, 'off');
		}
	};

	/** 渲染单个模型行（插件模型与内置模型同样可选择、编辑开关与思考档位） */
	const renderPickerRow = (m: ModelPickerItem) => {
		const isSel = selectedId === m.id;
		const rowThink = getThinkingLevel(m.id);
		// info 是否为插件模型行（可选可编辑；仅行内徽标沿用插件自定义 label 渲染）
		const isPluginItem = m.group === PLUGIN_MODEL_GROUP;
		return (
			<div
				key={m.id}
				role="option"
				aria-selected={isSel}
				tabIndex={0}
				className={`ref-model-dd-row ${isSel ? 'is-selected' : ''}${isPluginItem ? ' is-plugin' : ''}`}
				onMouseEnter={() => setHoveredId(m.id)}
				onKeyDown={(e) => {
					if (e.key === 'Enter' || e.key === ' ') {
						e.preventDefault();
						void onSelectModel(m.id);
						onClose();
					}
				}}
				onClick={() => {
					// info 插件模型可选中：经调用侧插件适配器路由（主进程 plm-* 分流）
					void onSelectModel(m.id);
					onClose();
				}}
			>
				<span className="ref-model-dd-globe" aria-hidden>
					<IconGlobe />
				</span>
				<span className="ref-model-dd-main">
					<span className="ref-model-dd-title-row">
						{isPluginItem && labelRenderersByPluginId.size > 0 ? (
							// info 官方让位语义（发行宿主注释原文：the host's own capsule disappears
							//      from the picker the moment this registers）：model.label 槽注册后
							//      宿主名胶囊消失，插件 label 渲染整行名（foreign 行回放宿主名+徽标）
							<span className="ref-model-dd-plugin-label-host">
								{[...labelRenderersByPluginId.values()].slice(0, 1).map((render, i) => (
									<span key={i}>
										{normalizePluginLabel(
											render(
												// info 官方 ModelLabelOwner 契约：provider/model/placement/selected；
												//      行 id 形如 plm-<provider>:<modelId>，就地解析回路由两段
												{
													threadId: null,
													workspaceRoot: null,
													activeWorkflowId: null,
													t,
													provider: { id: parsePluginModelRoute(m.id).provider, name: m.providerLabel ?? m.label },
													model: { id: parsePluginModelRoute(m.id).modelId, name: m.label },
													placement: 'option',
													selected: isSel,
												} as PluginSlotContext,
											),
										)}
									</span>
								))}
							</span>
						) : (
							<span className="ref-model-dd-label" title={m.label}>{m.label}</span>
						)}
						{isPluginItem ? null : (
							<ThinkingLevelBadge level={rowThink} supportedStandardEfforts={STANDARD_THINKING_EFFORTS} />
						)}
					</span>
					{m.providerLabel ? (
						<span className="ref-model-dd-provider-meta" title={m.providerLabel}>
							{m.providerLabel}
						</span>
					) : null}
					{m.subtitle ? <span className="ref-model-dd-sub">{m.subtitle}</span> : null}
				</span>
				<div className="ref-model-dd-trailing">
					<button
						type="button"
						className="ref-model-dd-edit"
						onClick={(e) => {
							e.preventDefault();
							e.stopPropagation();
							setOptsModelId(m.id);
							setOptsOpen(true);
						}}
					>
						{t('modelPicker.edit')}
					</button>
					{isSel ? (
						<span className="ref-model-dd-check" aria-hidden>
							<IconCheck />
						</span>
					) : null}
				</div>
			</div>
		);
	};

	/** 渲染模型行序列：首个插件模型行前插入「插件模型」分组标题 */
	const renderRows = () =>
		visibleItems.map((m, index) => {
			const showPluginGroupHeader =
				m.group === PLUGIN_MODEL_GROUP &&
				(index === 0 || visibleItems[index - 1]?.group !== PLUGIN_MODEL_GROUP);
			return (
				<Fragment key={m.id}>
					{showPluginGroupHeader ? (
						<div className="ref-model-dd-group" role="presentation">
							{t('modelPicker.groupPlugin')}
						</div>
					) : null}
					{renderPickerRow(m)}
				</Fragment>
			);
		});

	const node = (
		<div
			ref={menuRef}
			className={`ref-model-dd ref-model-dd--split ${optsOpen ? 'ref-model-dd--opts-open' : ''} ${menuLayout.placement === 'above' ? 'ref-model-dd--above' : ''} ${!open ? 'is-closing' : ''}`}
			style={{
				left: menuLayout.left,
				width: menuLayout.minWidth,
				minWidth: menuLayout.minWidth,
				top: menuLayout.placement === 'below' ? menuLayout.top : 'auto',
				bottom: menuLayout.placement === 'above' ? menuLayout.bottom : 'auto',
				maxHeight: menuLayout.maxHeightPx,
				minHeight: menuLayout.minHeightPx,
				display: 'flex',
				flexDirection: 'column',
				overflow: 'hidden',
			}}
			role="presentation"
		>
			<div className="ref-model-dd-split">
				<div
					className="ref-model-dd-col ref-model-dd-col--list"
					style={{ flexBasis: menuLayout.listMinW, maxWidth: menuLayout.listMinW }}
					onMouseLeave={() => setHoveredId(null)}
				>
					<div
						className="ref-model-dd-inner"
						role="listbox"
						aria-label={t('modelPicker.selectAria')}
					>
						{items.length === 0 ? (
							<div className="ref-model-dd-empty">
								<p className="ref-model-dd-empty-text">{t('modelPicker.emptyHint')}</p>
							</div>
						) : null}
						{items.length > 0 && visibleItems.length === 0 ? (
							<div className="ref-model-dd-empty">
								<p className="ref-model-dd-empty-text">{t('modelPicker.searchEmpty')}</p>
							</div>
						) : null}
						{renderRows()}
					</div>
					<div className="ref-model-dd-sep" role="separator" />
					<button type="button" className="ref-model-dd-add" onClick={() => { onAddModels(); onClose(); }}>
						{t('modelPicker.addModels')}
					</button>
					{/* 底部快捷搜索框：固定在列表滚动区之外的最底部，输入即时过滤，Enter 选中首个可见项 */}
					<div className="ref-model-dd-search">
						<input
							type="text"
							className="ref-model-dd-search-input"
							value={searchQuery}
							placeholder={t('modelPicker.searchPlaceholder')}
							aria-label={t('modelPicker.searchPlaceholder')}
							autoFocus
							onChange={(e) => setSearchQuery(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === 'Enter') {
									e.preventDefault();
									const first = visibleItems[0];
									if (first) {
										void onSelectModel(first.id);
										onClose();
									}
								}
							}}
						/>
					</div>
				</div>

				{optsOpen ? (
					<>
						<div className="ref-model-dd-col-divider" aria-hidden />

						<aside
							className="ref-model-dd-col ref-model-dd-col--opts"
							aria-label={t('thinking.panelAria')}
							onMouseDown={(e) => e.stopPropagation()}
						>
							<button
								type="button"
								className="ref-model-opts-collapse"
								onClick={() => {
									setOptsOpen(false);
									setOptsModelId(null);
								}}
							>
								<svg className="ref-model-opts-collapse-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
									<path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
								</svg>
								{t('thinking.collapsePanel')}
							</button>

							<div className="ref-model-opts-focus">
								<span className="ref-model-opts-focus-name">{focusItem?.label ?? '—'}</span>
								<p className="ref-model-opts-focus-desc">{focusItem?.description ?? ''}</p>
							</div>

							<p className="ref-model-opts-hint">{t('thinking.panelHint')}</p>

							<div className="ref-model-opts-section">{t('thinking.section.options')}</div>
							<div className="ref-model-opts-toggle-row">
								<span className="ref-model-opts-toggle-label">{t('thinking.toggleLabel')}</span>
								<button
									type="button"
									className={`ref-model-opts-switch ${thinkingOn ? 'is-on' : ''}`}
									role="switch"
									aria-checked={thinkingOn}
									onClick={() => setThinkingToggle(panelModelId, !thinkingOn)}
								>
									<span className="ref-model-opts-switch-knob" />
								</button>
							</div>

							<div className="ref-model-opts-section">{t('thinking.section.effort')}</div>
							<div className={`ref-model-opts-effort-tags ${!thinkingOn ? 'is-disabled' : ''}`}>
								{THINKING_EFFORT_IDS.map((id) => {
									const active = thinkingOn && thinkingLevel === id;
									return (
										<button
											key={id}
											type="button"
											className={`ref-model-opts-effort-tag ${active ? 'is-active' : ''}`}
											disabled={!thinkingOn}
											onClick={() => onThinkingLevelChange(panelModelId, id)}
										>
											{t(`thinking.effort.${id}`)}
										</button>
									);
								})}
							</div>

							{getSpeed && onSpeedChange ? (
								<>
									<div className="ref-model-opts-section">{t('modelPicker.speedSection')}</div>
									<div className="ref-model-opts-effort-tags">
										<button
											type="button"
											className={`ref-model-opts-effort-tag ${!currentSpeed ? 'is-active' : ''}`}
											onClick={() => onSpeedChange(panelModelId, undefined)}
										>
											{t('modelPicker.speedDefault')}
										</button>
										{speedOptions.map((id) => {
											const active = currentSpeed === id;
											return (
												<button
													key={id}
													type="button"
													className={`ref-model-opts-effort-tag ${active ? 'is-active' : ''}`}
													onClick={() => onSpeedChange(panelModelId, id)}
												>
													{t(`modelPicker.speed.${id}`)}
												</button>
											);
										})}
									</div>
								</>
							) : null}

							<div className="ref-model-opts-switchblock">
								<div className="ref-model-opts-switchblock-row">
									<span className="ref-model-opts-switchblock-label">
										{t('modelPicker.multimodalTitle')}
									</span>
									<button
										type="button"
										className={`ref-model-opts-switch ${multimodalOn ? 'is-on' : ''}`}
										role="switch"
										aria-checked={multimodalOn}
										onClick={() => onMultimodalChange(panelModelId, !multimodalOn)}
									>
										<span className="ref-model-opts-switch-knob" />
									</button>
								</div>
								<p className="ref-model-opts-switchblock-desc">{t('modelPicker.multimodalDesc')}</p>
							</div>

							<div className="ref-model-opts-switchblock">
								<div className="ref-model-opts-switchblock-row">
									<span className="ref-model-opts-switchblock-label">
										{t('modelPicker.maxContextTitle')}
									</span>
									<button
										type="button"
										className={`ref-model-opts-switch ${maxContextOn ? 'is-on' : ''}`}
										role="switch"
										aria-checked={maxContextOn}
										onClick={() => onMaxContextChange(panelModelId, !maxContextOn)}
									>
										<span className="ref-model-opts-switch-knob" />
									</button>
								</div>
								<p className="ref-model-opts-switchblock-desc">{t('modelPicker.maxContextDesc')}</p>
							</div>

							<button
								type="button"
								className="ref-model-opts-settings-foot"
								onClick={() => {
									onNavigateToSettings();
									onClose();
								}}
							>
								{t('modelPicker.manageInSettings')}
							</button>
						</aside>
					</>
				) : null}
			</div>
		</div>
	);

	return createPortal(node, document.body);
}
