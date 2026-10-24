import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import type { AppLocale } from '../../i18n';
import type {
	AgentCommand,
	AgentCustomization,
	AgentItemOrigin,
	AgentMemoryScope,
	AgentRule,
	AgentRuleScope,
	AgentSubagent,
} from '../../types/agentSettingsTypes';
import { createAutoReplyLanguageRule } from '../../utils/autoReplyLanguageRule';
import {
	defaultAgentCustomization,
	isPluginImportedCommand,
} from '../../types/agentSettingsTypes';
import { VoidSelect } from '../common/VoidSelect';
import { buildSlashCommandListRows } from '../../utils/composerSlashCommands';
import { clearComposerInputHistoryStore } from '../../hooks/useComposerInputHistory';
import {
	BadgeLike,
	IconChevDown,
	IconDrag,
	IconInfo,
	SLASH_HELP_COLLAPSED_ITEMS,
	itemMatchesLibraryFilter,
	newId,
	useDragReorder,
	type AgentLibraryFilter,
} from './agentSettingsShared';

type Props = {
	value: AgentCustomization;
	onChange: (next: AgentCustomization) => void;
	locale: AppLocale;
	workspaceOpen: boolean;
};

export function SettingsAgentPanel({
	value,
	onChange,
	locale,
	workspaceOpen,
}: Props) {
	const { t } = useI18n();

	// 合并默认值后的 Agent 配置，缓存避免每次渲染生成新对象
	const v = useMemo(() => ({ ...defaultAgentCustomization(), ...value }), [value]);
	const rules = v.rules ?? [];
	const subagents = v.subagents ?? [];

	// 缓存命令列表，避免空数组每次渲染重建导致下游 useMemo 依赖变化
	const commands = useMemo(() => v.commands ?? [], [v]);
	const autoReplyLanguageRule = useMemo(() => createAutoReplyLanguageRule(locale, locale), [locale]);

	const [libraryFilter, setLibraryFilter] = useState<AgentLibraryFilter>('all');
	const reorderEnabled = libraryFilter === 'all';

	const originForNewItem = (): AgentItemOrigin => {
		if (libraryFilter === 'project') return 'project';
		return 'user';
	};

	const canAddProjectItem = libraryFilter !== 'project' || workspaceOpen;

	/** 折叠状态 */
	const [collapsedRules, setCollapsedRules] = useState<Set<string>>(new Set());
	const [collapsedSubs, setCollapsedSubs] = useState<Set<string>>(new Set());
	const [collapsedCmds, setCollapsedCmds] = useState<Set<string>>(new Set());
	/** 清除输入历史的按钮反馈（2.5s 复位） */
	const [historyCleared, setHistoryCleared] = useState(false);

	const toggleCollapse = (set: Set<string>, setter: React.Dispatch<React.SetStateAction<Set<string>>>, id: string) => {
		const next = new Set(set);
		if (next.has(id)) {
			next.delete(id);
		} else {
			next.add(id);
		}
		setter(next);
	};

	const patch = useCallback(
		(p: Partial<AgentCustomization>) => {
			onChange({ ...v, ...p });
		},
		[v, onChange]
	);

	// ─── Rules ────────────────────────────────────────────
	const addRule = () => {
		if (!canAddProjectItem) return;
		const r: AgentRule = {
			id: newId(),
			name: '新规则',
			content: '',
			scope: 'always',
			enabled: true,
			origin: originForNewItem(),
		};
		patch({ rules: [...rules, r] });
	};
	const updateRule = (id: string, p: Partial<AgentRule>) => {
		patch({ rules: rules.map((x) => (x.id === id ? { ...x, ...p } : x)) });
	};
	const removeRule = (id: string) => {
		patch({ rules: rules.filter((x) => x.id !== id) });
	};
	const rulesDrag = useDragReorder(rules, (next) => patch({ rules: next }));

	// ─── Subagents ────────────────────────────────────────
	const addSub = () => {
		if (!canAddProjectItem) return;
		const s: AgentSubagent = {
			id: newId(),
			name: '新 Subagent',
			description: '',
			instructions: '',
			enabled: true,
			origin: originForNewItem(),
		};
		patch({ subagents: [...subagents, s] });
	};
	const updateSub = (id: string, p: Partial<AgentSubagent>) => {
		patch({ subagents: subagents.map((x) => (x.id === id ? { ...x, ...p } : x)) });
	};
	const removeSub = (id: string) => {
		patch({ subagents: subagents.filter((x) => x.id !== id) });
	};
	const subsDrag = useDragReorder(subagents, (next) => patch({ subagents: next }));
	const subagentMemoryOptions: Array<{ value: AgentMemoryScope | 'none'; label: string }> = [
		{ value: 'none', label: t('agentSettings.subMemoryNone') },
		{ value: 'user', label: t('agentSettings.subMemoryUser') },
		{ value: 'project', label: t('agentSettings.subMemoryProject') },
		{ value: 'local', label: t('agentSettings.subMemoryLocal') },
	];
	const getSubagentMemoryLabel = (scope?: AgentMemoryScope): string | null => {
		if (!scope) return null;
		return subagentMemoryOptions.find((opt) => opt.value === scope)?.label ?? scope;
	};

	// ─── Commands ─────────────────────────────────────────
	const pluginCommands = commands.filter((command) => isPluginImportedCommand(command));
	const editableCommands = commands.filter((command) => !isPluginImportedCommand(command));
	const addCmd = () => {
		const c: AgentCommand = {
			id: newId(),
			name: '新命令',
			slash: 'cmd',
			body: '{{args}}',
			description: '',
		};
		patch({ commands: [...editableCommands, c, ...pluginCommands] });
	};
	const updateCmd = (id: string, p: Partial<AgentCommand>) => {
		patch({
			commands: [...editableCommands.map((x) => (x.id === id ? { ...x, ...p } : x)), ...pluginCommands],
		});
	};
	const removeCmd = (id: string) => {
		patch({ commands: [...editableCommands.filter((x) => x.id !== id), ...pluginCommands] });
	};
	const cmdsDrag = useDragReorder(editableCommands, (next) => patch({ commands: [...next, ...pluginCommands] }));
	const slashCmdHelpRows = useMemo(() => buildSlashCommandListRows(commands, t), [commands, t]);
	const [slashHelpExpanded, setSlashHelpExpanded] = useState(false);
	const slashHelpListRef = useRef<HTMLUListElement | null>(null);
	const [slashHelpHeights, setSlashHelpHeights] = useState({ collapsed: 0, expanded: 0 });
	const shouldCollapseSlashHelp = slashCmdHelpRows.length > SLASH_HELP_COLLAPSED_ITEMS;

	useLayoutEffect(() => {
		if (!shouldCollapseSlashHelp && slashHelpExpanded) {
			setSlashHelpExpanded(false);
		}
	}, [shouldCollapseSlashHelp, slashHelpExpanded]);

	useLayoutEffect(() => {
		const listEl = slashHelpListRef.current;
		if (!listEl) {
			return;
		}

		let frame = 0;
		const measure = () => {
			const items = Array.from(listEl.children) as HTMLElement[];
			const expanded = Math.ceil(listEl.scrollHeight);
			let collapsed = expanded;
			if (shouldCollapseSlashHelp && items.length > 0) {
				const lastVisibleIndex = Math.min(SLASH_HELP_COLLAPSED_ITEMS, items.length) - 1;
				const lastVisibleItem = items[lastVisibleIndex];
				if (lastVisibleItem) {
					collapsed = Math.ceil(lastVisibleItem.offsetTop + lastVisibleItem.offsetHeight);
				}
			}
			setSlashHelpHeights((prev) =>
				prev.collapsed === collapsed && prev.expanded === expanded ? prev : { collapsed, expanded }
			);
		};
		const scheduleMeasure = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(measure);
		};

		scheduleMeasure();

		const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleMeasure) : null;
		resizeObserver?.observe(listEl);
		window.addEventListener('resize', scheduleMeasure);

		return () => {
			cancelAnimationFrame(frame);
			resizeObserver?.disconnect();
			window.removeEventListener('resize', scheduleMeasure);
		};
	}, [shouldCollapseSlashHelp, slashCmdHelpRows]);

	const slashHelpVisibleHeight =
		shouldCollapseSlashHelp && slashHelpHeights.expanded > 0
			? slashHelpExpanded
				? slashHelpHeights.expanded
				: slashHelpHeights.collapsed
			: null;
	const hiddenSlashCount = Math.max(0, slashCmdHelpRows.length - SLASH_HELP_COLLAPSED_ITEMS);

	const renderOriginBadge = (origin?: AgentItemOrigin) => {
		const o = origin ?? 'user';
		return (
			<span
				className={`ref-settings-agent-origin-badge ${o === 'project' ? 'ref-settings-agent-origin-badge--project' : 'ref-settings-agent-origin-badge--user'}`}
			>
				{o === 'project' ? t('agentSettings.originProject') : t('agentSettings.originUser')}
			</span>
		);
	};

	return (
		<div className="ref-settings-panel ref-settings-panel--agent">
			<p className="ref-settings-lead ref-settings-agent-lead">{t('agentSettings.leadCursor')}</p>
			<div className="ref-settings-agent-scope-pills" role="tablist" aria-label={t('agentSettings.scopeFilterAria')}>
				{(['all', 'user', 'project'] as const).map((key) => (
					<button
						key={key}
						type="button"
						role="tab"
						aria-selected={libraryFilter === key}
						className={`ref-settings-agent-scope-pill ${libraryFilter === key ? 'is-active' : ''}`}
						onClick={() => setLibraryFilter(key)}
					>
						{key === 'all' ? t('agentSettings.scopeFilterAll') : null}
						{key === 'user' ? t('agentSettings.scopeFilterUser') : null}
						{key === 'project' ? t('agentSettings.scopeFilterProject') : null}
					</button>
				))}
			</div>

			{/* ─── Rules ─── */}
			<section className="ref-settings-agent-section" aria-labelledby="agent-rules-h">
				<div className="ref-settings-agent-section-head">
					<h2 id="agent-rules-h" className="ref-settings-agent-section-title">
						{t('agentSettings.rulesTitle')}
						<span className="ref-settings-agent-info-ico" title={t('agentSettings.rulesInfo')}>
							<IconInfo />
						</span>
					</h2>
					<button
						type="button"
						className="ref-settings-agent-new-btn"
						onClick={addRule}
						disabled={!canAddProjectItem}
						title={!canAddProjectItem ? t('agentSettings.needWorkspaceForProject') : undefined}
					>
						+ {t('agentSettings.new')}
					</button>
				</div>
				<p className="ref-settings-agent-section-desc">{t('agentSettings.rulesDesc')}</p>
				{libraryFilter !== 'project' ? (
					<ul className="ref-settings-agent-list">
						<li className="ref-settings-agent-item">
							<div className="ref-settings-agent-item-head">
								<span className="ref-settings-agent-drag-handle" aria-hidden>
									<IconDrag />
								</span>
								<button
									type="button"
									className="ref-settings-toggle ref-settings-toggle--sm is-on"
									role="switch"
									aria-checked="true"
									disabled
									title={t('agentSettings.autoLanguageRuleBadge')}
								>
									<span className="ref-settings-toggle-knob" />
								</button>
								<span className="ref-settings-agent-origin-badge ref-settings-agent-origin-badge--user">
									{t('agentSettings.autoLanguageRuleBadge')}
								</span>
								<input
									className="ref-settings-agent-item-name"
									value={autoReplyLanguageRule.name}
									readOnly
									aria-label={t('agentSettings.ruleNameAria')}
								/>
							</div>
							<div className="ref-settings-field ref-settings-field--compact">
								<p className="ref-settings-proxy-hint ref-settings-field-footnote">
									{t('agentSettings.autoLanguageRuleHint')}
								</p>
							</div>
							<label className="ref-settings-field ref-settings-field--compact">
								<span>{t('agentSettings.ruleBody')}</span>
								<textarea rows={3} value={autoReplyLanguageRule.content} readOnly />
							</label>
						</li>
					</ul>
				) : null}
				<ul className="ref-settings-agent-list">
					{rules.filter((r) => itemMatchesLibraryFilter(r, libraryFilter)).map((r) => {
						const collapsed = collapsedRules.has(r.id);
						return (
							<li
								key={r.id}
								className={`ref-settings-agent-item ${rulesDrag.dragId === r.id ? 'is-dragging' : ''}`}
								draggable={reorderEnabled}
								onDragStart={(e) => rulesDrag.onDragStart(e, r.id)}
								onDragOver={rulesDrag.onDragOver}
								onDrop={(e) => rulesDrag.onDrop(e, r.id)}
								onDragEnd={rulesDrag.onDragEnd}
							>
								<div className="ref-settings-agent-item-head">
									<span className="ref-settings-agent-drag-handle" aria-hidden>
										<IconDrag />
									</span>
									<button
										type="button"
										className={`ref-settings-toggle ref-settings-toggle--sm ${r.enabled ? 'is-on' : ''}`}
										role="switch"
										aria-checked={r.enabled}
										title={r.enabled ? t('settings.enabled') : t('settings.disabled')}
										onClick={() => updateRule(r.id, { enabled: !r.enabled })}
									>
										<span className="ref-settings-toggle-knob" />
									</button>
									{renderOriginBadge(r.origin)}
									<input
										className="ref-settings-agent-item-name"
										value={r.name}
										onChange={(e) => updateRule(r.id, { name: e.target.value })}
										aria-label={t('agentSettings.ruleNameAria')}
									/>
									<button
										type="button"
										className={`ref-settings-agent-collapse ${collapsed ? 'is-collapsed' : ''}`}
										onClick={() => toggleCollapse(collapsedRules, setCollapsedRules, r.id)}
										aria-label={collapsed ? 'Expand' : 'Collapse'}
									>
										<IconChevDown />
									</button>
									<button type="button" className="ref-settings-agent-remove" onClick={() => removeRule(r.id)}>
										{t('settings.removeModel')}
									</button>
								</div>
								{!collapsed && (
									<>
										<label className="ref-settings-field ref-settings-field--compact">
											<span>{t('agentSettings.itemScopeStorage')}</span>
											<VoidSelect
												value={r.origin ?? 'user'}
												onChange={(v) => updateRule(r.id, { origin: v as AgentItemOrigin })}
												options={[
													{ value: 'user', label: t('agentSettings.originUser') },
													{ value: 'project', label: t('agentSettings.originProject'), disabled: !workspaceOpen },
												]}
											/>
										</label>
										<label className="ref-settings-field ref-settings-field--compact">
											<span>{t('agentSettings.scope')}</span>
											<VoidSelect
												value={r.scope}
												onChange={(v) => updateRule(r.id, { scope: v as AgentRuleScope })}
												options={[
													{ value: 'always', label: t('agentSettings.scopeAlways') },
													{ value: 'glob', label: t('agentSettings.scopeGlob') },
													{ value: 'manual', label: t('agentSettings.scopeManual') },
												]}
											/>
										</label>
										{r.scope === 'glob' ? (
											<label className="ref-settings-field ref-settings-field--compact">
												<span>{t('agentSettings.globPattern')}</span>
												<input
													value={r.globPattern ?? ''}
													onChange={(e) => updateRule(r.id, { globPattern: e.target.value })}
													placeholder="**/*.tsx"
												/>
											</label>
										) : null}
										<label className="ref-settings-field ref-settings-field--compact">
											<span>{t('agentSettings.ruleBody')}</span>
											<textarea
												rows={4}
												value={r.content}
												onChange={(e) => updateRule(r.id, { content: e.target.value })}
												placeholder={t('agentSettings.ruleBodyPh')}
											/>
										</label>
									</>
								)}
							</li>
						);
					})}
				</ul>
				{rules.length === 0 ? (
					<p className="ref-settings-agent-empty">{t('agentSettings.rulesEmpty')}</p>
				) : rules.filter((r) => itemMatchesLibraryFilter(r, libraryFilter)).length === 0 ? (
					<p className="ref-settings-agent-empty">{t('agentSettings.rulesEmptyFiltered')}</p>
				) : null}
			</section>

			{/* ─── Subagents ─── */}
			<section className="ref-settings-agent-section" aria-labelledby="agent-subs-h">
				<div className="ref-settings-agent-section-head">
					<h2 id="agent-subs-h" className="ref-settings-agent-section-title">
						{t('agentSettings.subagentsTitle')}
						<span className="ref-settings-agent-info-ico" title={t('agentSettings.subagentsInfo')}>
							<IconInfo />
						</span>
					</h2>
					<button
						type="button"
						className="ref-settings-agent-new-btn"
						onClick={addSub}
						disabled={!canAddProjectItem}
						title={!canAddProjectItem ? t('agentSettings.needWorkspaceForProject') : undefined}
					>
						+ {t('agentSettings.new')}
					</button>
				</div>
				<p className="ref-settings-agent-section-desc">{t('agentSettings.subagentsDesc')}</p>
				<ul className="ref-settings-agent-list">
					{subagents.filter((s) => itemMatchesLibraryFilter(s, libraryFilter)).map((s) => {
						const collapsed = collapsedSubs.has(s.id);
						const memoryLabel = getSubagentMemoryLabel(s.memoryScope);
						return (
							<li
								key={s.id}
								className={`ref-settings-agent-item ${subsDrag.dragId === s.id ? 'is-dragging' : ''}`}
								draggable={reorderEnabled}
								onDragStart={(e) => subsDrag.onDragStart(e, s.id)}
								onDragOver={subsDrag.onDragOver}
								onDrop={(e) => subsDrag.onDrop(e, s.id)}
								onDragEnd={subsDrag.onDragEnd}
							>
								<div className="ref-settings-agent-item-head">
									<span className="ref-settings-agent-drag-handle" aria-hidden>
										<IconDrag />
									</span>
									<button
										type="button"
										className={`ref-settings-toggle ref-settings-toggle--sm ${s.enabled !== false ? 'is-on' : ''}`}
										role="switch"
										aria-checked={s.enabled !== false}
										title={s.enabled !== false ? t('settings.enabled') : t('settings.disabled')}
										onClick={() => updateSub(s.id, { enabled: s.enabled === false ? true : false })}
									>
										<span className="ref-settings-toggle-knob" />
									</button>
									{renderOriginBadge(s.origin)}
									{memoryLabel ? (
										<span
											className="ref-settings-agent-memory-badge"
											title={`${t('agentSettings.subMemoryScope')}: ${memoryLabel}`}
										>
											{memoryLabel}
										</span>
									) : null}
									<input
										className="ref-settings-agent-item-name"
										value={s.name}
										onChange={(e) => updateSub(s.id, { name: e.target.value })}
										aria-label={t('agentSettings.subNameAria')}
									/>
									<button
										type="button"
										className={`ref-settings-agent-collapse ${collapsed ? 'is-collapsed' : ''}`}
										onClick={() => toggleCollapse(collapsedSubs, setCollapsedSubs, s.id)}
										aria-label={collapsed ? 'Expand' : 'Collapse'}
									>
										<IconChevDown />
									</button>
									<button type="button" className="ref-settings-agent-remove" onClick={() => removeSub(s.id)}>
										{t('settings.removeModel')}
									</button>
								</div>
								{!collapsed && (
									<>
										<label className="ref-settings-field ref-settings-field--compact">
											<span>{t('agentSettings.itemScopeStorage')}</span>
											<VoidSelect
												value={s.origin ?? 'user'}
												onChange={(v) => updateSub(s.id, { origin: v as AgentItemOrigin })}
												options={[
													{ value: 'user', label: t('agentSettings.originUser') },
													{ value: 'project', label: t('agentSettings.originProject'), disabled: !workspaceOpen },
												]}
											/>
										</label>
										<label className="ref-settings-field ref-settings-field--compact">
											<span>{t('agentSettings.subDesc')}</span>
											<input
												value={s.description}
												onChange={(e) => updateSub(s.id, { description: e.target.value })}
												placeholder={t('agentSettings.subDescPh')}
											/>
										</label>
										<label className="ref-settings-field ref-settings-field--compact">
											<span>{t('agentSettings.subMemoryScope')}</span>
											<VoidSelect
												value={s.memoryScope ?? 'none'}
												onChange={(v) =>
													updateSub(s.id, {
														memoryScope: v === 'none' ? undefined : (v as AgentMemoryScope),
													})
												}
												options={subagentMemoryOptions}
											/>
											<small className="ref-settings-field-hint">{t('agentSettings.subMemoryScopeHint')}</small>
										</label>
										<label className="ref-settings-field ref-settings-field--compact">
											<span>{t('agentSettings.subInstr')}</span>
											<textarea
												rows={5}
												value={s.instructions}
												onChange={(e) => updateSub(s.id, { instructions: e.target.value })}
												placeholder={t('agentSettings.subInstrPh')}
											/>
										</label>
									</>
								)}
							</li>
						);
					})}
				</ul>
				{subagents.length === 0 ? (
					<div className="ref-settings-agent-empty-block">
						<p>{t('agentSettings.subEmpty')}</p>
						<button type="button" className="ref-settings-agent-empty-cta" onClick={addSub} disabled={!canAddProjectItem}>
							{t('agentSettings.newSub')}
						</button>
					</div>
				) : subagents.filter((s) => itemMatchesLibraryFilter(s, libraryFilter)).length === 0 ? (
					<div className="ref-settings-agent-empty-block">
						<p>{t('agentSettings.subEmptyFiltered')}</p>
						<button type="button" className="ref-settings-agent-empty-cta" onClick={addSub} disabled={!canAddProjectItem}>
							{t('agentSettings.newSub')}
						</button>
					</div>
				) : null}
			</section>

			{/* ─── Commands ─── */}
			<section className="ref-settings-agent-section" aria-labelledby="agent-cmd-h">
				<div className="ref-settings-agent-section-head">
					<h2 id="agent-cmd-h" className="ref-settings-agent-section-title">
						{t('agentSettings.cmdTitle')}
						<span className="ref-settings-agent-info-ico" title={t('agentSettings.cmdInfo')}>
							<IconInfo />
						</span>
					</h2>
					<button type="button" className="ref-settings-agent-new-btn" onClick={addCmd}>
						+ {t('agentSettings.new')}
					</button>
				</div>
				<p className="ref-settings-agent-section-desc">{t('agentSettings.cmdDesc')}</p>
				<div className="ref-settings-agent-slash-help" aria-label={t('agentSettings.cmdSlashListAria')}>
					<h3 className="ref-settings-agent-subheading">{t('agentSettings.cmdSlashListTitle')}</h3>
					<div
						className={`ref-settings-agent-slash-help-list-shell ${shouldCollapseSlashHelp ? (slashHelpExpanded ? 'is-expanded' : 'is-collapsed') : 'is-static'}`}
						style={slashHelpVisibleHeight ? { maxHeight: `${slashHelpVisibleHeight}px` } : undefined}
					>
						<ul id="ref-settings-agent-slash-help-list" ref={slashHelpListRef} className="ref-settings-agent-slash-help-list">
							{slashCmdHelpRows.map((row, i) => (
								<li key={`${row.label}-${i}`} className="ref-settings-agent-slash-help-item">
									<div className="ref-settings-agent-slash-help-row">
										<code className="ref-settings-agent-slash-help-code">{row.label}</code>
										<span
											className={`ref-settings-agent-slash-help-badge ${row.source !== 'builtin' ? 'ref-settings-agent-slash-help-badge--user' : ''}`}
										>
											{row.source === 'builtin'
												? t('slashCmd.helpBuiltin')
												: row.source === 'plugin'
													? t('slashCmd.helpPlugin')
													: t('slashCmd.helpUser')}
										</span>
									</div>
									{row.description ? (
										<p className="ref-settings-agent-slash-help-desc">{row.description}</p>
									) : null}
								</li>
							))}
						</ul>
					</div>
					{shouldCollapseSlashHelp ? (
						<div className="ref-settings-agent-slash-help-actions">
							<button
								type="button"
								className={`ref-settings-agent-slash-help-toggle ${slashHelpExpanded ? 'is-expanded' : ''}`}
								onClick={() => setSlashHelpExpanded((prev) => !prev)}
								aria-expanded={slashHelpExpanded}
								aria-controls="ref-settings-agent-slash-help-list"
							>
								<span>
									{slashHelpExpanded
										? t('agentSettings.cmdSlashListCollapse')
										: t('agentSettings.cmdSlashListExpand', { count: String(hiddenSlashCount) })}
								</span>
								<IconChevDown className="ref-settings-agent-slash-help-toggle-ico" />
							</button>
						</div>
					) : null}
				</div>
				{pluginCommands.length > 0 ? (
					<details className="ref-settings-provider-details" style={{ marginBottom: 14 }}>
						<summary className="ref-settings-provider-summary">
							<span className="ref-settings-provider-summary-chev" aria-hidden />
							<span className="ref-settings-provider-summary-text">{t('agentSettings.pluginCommandsTitle')}</span>
							<span className="ref-settings-provider-summary-tag">{String(pluginCommands.length)}</span>
						</summary>
						<ul className="ref-settings-agent-skill-disk-list" style={{ marginTop: 14 }}>
							{pluginCommands.map((c) => (
								<li key={c.id} className="ref-settings-agent-skill-disk-card">
									<div className="ref-settings-agent-skill-disk-main">
										<div className="ref-settings-plugins-badge-row">
											<BadgeLike text={c.pluginSourceName ?? t('settings.nav.plugins')} />
											<BadgeLike text={`/${c.slash}`} />
										</div>
										<div className="ref-settings-agent-skill-disk-title">{c.name}</div>
										<div className="ref-settings-agent-skill-disk-desc">
											{c.description || t('agentSettings.pluginCommandFallbackDesc')}
										</div>
										{c.pluginSourceRelPath ? (
											<div className="ref-settings-agent-skill-disk-path" title={c.pluginSourceRelPath}>
												{c.pluginSourceRelPath}
											</div>
										) : null}
									</div>
								</li>
							))}
						</ul>
					</details>
				) : null}
				<ul className="ref-settings-agent-list">
					{editableCommands.map((c) => {
						const collapsed = collapsedCmds.has(c.id);
						return (
							<li
								key={c.id}
								className={`ref-settings-agent-item ${cmdsDrag.dragId === c.id ? 'is-dragging' : ''}`}
								draggable
								onDragStart={(e) => cmdsDrag.onDragStart(e, c.id)}
								onDragOver={cmdsDrag.onDragOver}
								onDrop={(e) => cmdsDrag.onDrop(e, c.id)}
								onDragEnd={cmdsDrag.onDragEnd}
							>
								<div className="ref-settings-agent-item-head">
									<span className="ref-settings-agent-drag-handle" aria-hidden>
										<IconDrag />
									</span>
									<input
										className="ref-settings-agent-item-name"
										value={c.name}
										onChange={(e) => updateCmd(c.id, { name: e.target.value })}
										aria-label={t('agentSettings.cmdNameAria')}
									/>
									<button
										type="button"
										className={`ref-settings-agent-collapse ${collapsed ? 'is-collapsed' : ''}`}
										onClick={() => toggleCollapse(collapsedCmds, setCollapsedCmds, c.id)}
										aria-label={collapsed ? 'Expand' : 'Collapse'}
									>
										<IconChevDown />
									</button>
									<button type="button" className="ref-settings-agent-remove" onClick={() => removeCmd(c.id)}>
										{t('settings.removeModel')}
									</button>
								</div>
								{!collapsed && (
									<>
										<label className="ref-settings-field ref-settings-field--compact">
											<span>{t('agentSettings.slashLabel')}</span>
											<input
												value={c.slash}
												onChange={(e) => updateCmd(c.id, { slash: e.target.value.replace(/^\//, '') })}
												placeholder="plan"
											/>
										</label>
										<label className="ref-settings-field ref-settings-field--compact">
											<span>{t('agentSettings.cmdDescField')}</span>
											<input
												value={c.description ?? ''}
												onChange={(e) => updateCmd(c.id, { description: e.target.value })}
												placeholder={t('agentSettings.cmdDescFieldPh')}
												autoComplete="off"
											/>
										</label>
										<label className="ref-settings-field ref-settings-field--compact">
											<span>{t('agentSettings.cmdTemplate')}</span>
											<textarea
												rows={4}
												value={c.body}
												onChange={(e) => updateCmd(c.id, { body: e.target.value })}
												placeholder={t('agentSettings.cmdTemplatePh')}
											/>
										</label>
									</>
								)}
							</li>
						);
					})}
				</ul>
				{commands.length === 0 ? (
					<div className="ref-settings-agent-empty-block">
						<p>{t('agentSettings.cmdEmpty')}</p>
						<button type="button" className="ref-settings-agent-empty-cta" onClick={addCmd}>
							{t('agentSettings.newCmd')}
						</button>
					</div>
				) : null}
			</section>

			{/* ─── 数据管理 ─── */}
			<section className="ref-settings-agent-section" aria-labelledby="agent-data-h">
				<div className="ref-settings-agent-section-head">
					<h2 id="agent-data-h" className="ref-settings-agent-section-title">
						{t('agentSettings.dataTitle')}
					</h2>
				</div>
				<p className="ref-settings-agent-section-desc">{t('agentSettings.clearInputHistoryHint')}</p>
				<div className="ref-settings-agent-list">
					<div className="ref-settings-agent-item">
						<div className="ref-settings-agent-item-head">
							<span className="ref-settings-agent-item-name">{t('agentSettings.clearInputHistory')}</span>
							<button
								type="button"
								className="ref-settings-agent-new-btn"
								onClick={() => {
									clearComposerInputHistoryStore();
									setHistoryCleared(true);
									window.setTimeout(() => setHistoryCleared(false), 2500);
								}}
							>
								{historyCleared ? t('agentSettings.historyCleared') : t('agentSettings.clearInputHistory')}
							</button>
						</div>
					</div>
				</div>
			</section>
		</div>
	);
}
