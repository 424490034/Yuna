import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import type { AppLocale } from '../../i18n';
import type {
	AgentCommand,
	AgentCustomization,
	AgentItemOrigin,
	AgentMemoryScope,
	AgentRule,
	AgentSubagent,
} from '../../types/agentSettingsTypes';
import { createAutoReplyLanguageRule } from '../../utils/autoReplyLanguageRule';
import {
	defaultAgentCustomization,
	isPluginImportedCommand,
} from '../../types/agentSettingsTypes';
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
import { SettingsAgentItemDrawer, type AgentItemEditorState } from './SettingsAgentItemDrawer';
import { settingsOverlayConfirm } from './SettingsOverlayShells';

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

	/** 条目编辑抽屉状态（null 表示关闭） */
	const [editor, setEditor] = useState<AgentItemEditorState | null>(null);
	/** 清除输入历史的按钮反馈（2.5s 复位） */
	const [historyCleared, setHistoryCleared] = useState(false);

	const patch = useCallback(
		(p: Partial<AgentCustomization>) => {
			onChange({ ...v, ...p });
		},
		[v, onChange]
	);

	// ─── Rules ────────────────────────────────────────────
	/** 打开新增规则抽屉（草稿先在抽屉内暂存，确认后才写入） */
	const openCreateRule = () => {
		if (!canAddProjectItem) return;
		setEditor({
			kind: 'rule',
			mode: 'create',
			draft: {
				id: newId(),
				name: '新规则',
				content: '',
				scope: 'always',
				enabled: true,
				origin: originForNewItem(),
			},
		});
	};
	/** 打开编辑规则抽屉 */
	const openEditRule = (rule: AgentRule) => {
		setEditor({ kind: 'rule', mode: 'edit', draft: { ...rule } });
	};
	const updateRule = (id: string, p: Partial<AgentRule>) => {
		patch({ rules: rules.map((x) => (x.id === id ? { ...x, ...p } : x)) });
	};
	const removeRule = (id: string) => {
		patch({ rules: rules.filter((x) => x.id !== id) });
	};
	const rulesDrag = useDragReorder(rules, (next) => patch({ rules: next }));

	// ─── Subagents ────────────────────────────────────────
	/** 打开新增子代理抽屉（草稿暂存，确认后写入） */
	const openCreateSub = () => {
		if (!canAddProjectItem) return;
		setEditor({
			kind: 'subagent',
			mode: 'create',
			draft: {
				id: newId(),
				name: '新 Subagent',
				description: '',
				instructions: '',
				enabled: true,
				origin: originForNewItem(),
			},
		});
	};
	/** 打开编辑子代理抽屉 */
	const openEditSub = (subagent: AgentSubagent) => {
		setEditor({ kind: 'subagent', mode: 'edit', draft: { ...subagent } });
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
	/** 打开新增命令抽屉（草稿暂存，确认后写入） */
	const openCreateCmd = () => {
		setEditor({
			kind: 'command',
			mode: 'create',
			draft: {
				id: newId(),
				name: '新命令',
				slash: 'cmd',
				body: '{{args}}',
				description: '',
			},
		});
	};
	/** 打开编辑命令抽屉 */
	const openEditCmd = (command: AgentCommand) => {
		setEditor({ kind: 'command', mode: 'edit', draft: { ...command } });
	};
	const updateCmd = (id: string, p: Partial<AgentCommand>) => {
		patch({
			commands: [...editableCommands.map((x) => (x.id === id ? { ...x, ...p } : x)), ...pluginCommands],
		});
	};
	const removeCmd = (id: string) => {
		patch({ commands: [...editableCommands.filter((x) => x.id !== id), ...pluginCommands] });
	};
	/** 删除规则前二次确认（避免误删用户配置） */
	const requestRemoveRule = (rule: AgentRule) => {
		settingsOverlayConfirm({
			title: t('common.confirmDelete'),
			content: rule.name,
			okText: t('common.delete'),
			cancelText: t('common.cancel'),
			danger: true,
			onOk: () => removeRule(rule.id),
		});
	};
	/** 删除子代理前二次确认 */
	const requestRemoveSub = (subagent: AgentSubagent) => {
		settingsOverlayConfirm({
			title: t('common.confirmDelete'),
			content: subagent.name,
			okText: t('common.delete'),
			cancelText: t('common.cancel'),
			danger: true,
			onOk: () => removeSub(subagent.id),
		});
	};
	/** 删除命令前二次确认 */
	const requestRemoveCmd = (command: AgentCommand) => {
		settingsOverlayConfirm({
			title: t('common.confirmDelete'),
			content: command.name,
			okText: t('common.delete'),
			cancelText: t('common.cancel'),
			danger: true,
			onOk: () => removeCmd(command.id),
		});
	};
	const cmdsDrag = useDragReorder(editableCommands, (next) => patch({ commands: [...next, ...pluginCommands] }));

	/** 抽屉草稿变更：编辑既有条目时即时落盘，新增仅更新草稿 */
	const handleEditorDraftChange = (next: AgentItemEditorState) => {
		setEditor(next);
		if (next.mode !== 'edit') {
			return;
		}
		if (next.kind === 'rule') {
			updateRule(next.draft.id, next.draft);
		} else if (next.kind === 'subagent') {
			updateSub(next.draft.id, next.draft);
		} else {
			updateCmd(next.draft.id, next.draft);
		}
	};

	/** 抽屉确认：新增条目写入列表，编辑条目直接关闭 */
	const handleEditorSubmit = () => {
		if (!editor) {
			return;
		}
		if (editor.mode === 'create') {
			if (editor.kind === 'rule') {
				patch({ rules: [...rules, editor.draft] });
			} else if (editor.kind === 'subagent') {
				patch({ subagents: [...subagents, editor.draft] });
			} else {
				patch({ commands: [...editableCommands, editor.draft, ...pluginCommands] });
			}
		}
		setEditor(null);
	};

	/** 关闭抽屉（新增草稿直接丢弃） */
	const handleEditorClose = () => {
		setEditor(null);
	};

	/** 清空输入历史前二次确认（清空后给出短反馈） */
	const requestClearInputHistory = () => {
		settingsOverlayConfirm({
			title: t('agentSettings.clearInputHistory'),
			content: t('agentSettings.clearInputHistoryHint'),
			okText: t('common.confirm'),
			cancelText: t('common.cancel'),
			danger: true,
			onOk: () => {
				clearComposerInputHistoryStore();
				setHistoryCleared(true);
				window.setTimeout(() => setHistoryCleared(false), 2500);
			},
		});
	};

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
						onClick={openCreateRule}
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
								<textarea
									rows={Math.min(10, Math.max(3, autoReplyLanguageRule.content.split('\n').length))}
									value={autoReplyLanguageRule.content}
									readOnly
								/>
							</label>
						</li>
					</ul>
				) : null}
				<ul className="ref-settings-agent-list">
					{rules.filter((r) => itemMatchesLibraryFilter(r, libraryFilter)).map((r) => {
						const scopeLabel =
							r.scope === 'always'
								? t('agentSettings.scopeAlways')
								: r.scope === 'glob'
									? t('agentSettings.scopeGlob')
									: t('agentSettings.scopeManual');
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
										readOnly
										aria-label={t('agentSettings.ruleNameAria')}
									/>
									<button
										type="button"
										className="ref-settings-agent-new-btn"
										onClick={() => openEditRule(r)}
									>
										{t('common.edit')}
									</button>
									<button type="button" className="ref-settings-agent-remove" onClick={() => requestRemoveRule(r)}>
										{t('settings.removeModel')}
									</button>
								</div>
								<p className="ref-settings-agent-card-desc">
									{(r.origin ?? 'user') === 'project' ? `${t('agentSettings.originProject')} · ` : `${t('agentSettings.originUser')} · `}
									{scopeLabel}
									{r.scope === 'glob' && r.globPattern ? ` · ${r.globPattern}` : ''}
								</p>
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
						onClick={openCreateSub}
						disabled={!canAddProjectItem}
						title={!canAddProjectItem ? t('agentSettings.needWorkspaceForProject') : undefined}
					>
						+ {t('agentSettings.new')}
					</button>
				</div>
				<p className="ref-settings-agent-section-desc">{t('agentSettings.subagentsDesc')}</p>
				<ul className="ref-settings-agent-list">
					{subagents.filter((s) => itemMatchesLibraryFilter(s, libraryFilter)).map((s) => {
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
										readOnly
										aria-label={t('agentSettings.subNameAria')}
									/>
									<button
										type="button"
										className="ref-settings-agent-new-btn"
										onClick={() => openEditSub(s)}
									>
										{t('common.edit')}
									</button>
									<button type="button" className="ref-settings-agent-remove" onClick={() => requestRemoveSub(s)}>
										{t('settings.removeModel')}
									</button>
								</div>
								{s.description.trim() ? (
									<p className="ref-settings-agent-card-desc">{s.description}</p>
								) : null}
							</li>
						);
					})}
				</ul>
				{subagents.length === 0 ? (
					<div className="ref-settings-agent-empty-block">
						<p>{t('agentSettings.subEmpty')}</p>
						<button type="button" className="ref-settings-agent-empty-cta" onClick={openCreateSub} disabled={!canAddProjectItem}>
							{t('agentSettings.newSub')}
						</button>
					</div>
				) : subagents.filter((s) => itemMatchesLibraryFilter(s, libraryFilter)).length === 0 ? (
					<div className="ref-settings-agent-empty-block">
						<p>{t('agentSettings.subEmptyFiltered')}</p>
						<button type="button" className="ref-settings-agent-empty-cta" onClick={openCreateSub} disabled={!canAddProjectItem}>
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
					<button type="button" className="ref-settings-agent-new-btn" onClick={openCreateCmd}>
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
					<details className="ref-settings-provider-details ref-settings-a-details-gap">
						<summary className="ref-settings-provider-summary">
							<span className="ref-settings-provider-summary-chev" aria-hidden />
							<span className="ref-settings-provider-summary-text">{t('agentSettings.pluginCommandsTitle')}</span>
							<span className="ref-settings-provider-summary-tag">{String(pluginCommands.length)}</span>
						</summary>
						<ul className="ref-settings-agent-skill-disk-list ref-settings-a-list-top14">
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
									<BadgeLike text={`/${c.slash}`} />
									<input
										className="ref-settings-agent-item-name"
										value={c.name}
										readOnly
										aria-label={t('agentSettings.cmdNameAria')}
									/>
									<button
										type="button"
										className="ref-settings-agent-new-btn"
										onClick={() => openEditCmd(c)}
									>
										{t('common.edit')}
									</button>
									<button type="button" className="ref-settings-agent-remove" onClick={() => requestRemoveCmd(c)}>
										{t('settings.removeModel')}
									</button>
								</div>
								{c.description?.trim() ? (
									<p className="ref-settings-agent-card-desc">{c.description}</p>
								) : null}
							</li>
						);
					})}
				</ul>
				{commands.length === 0 ? (
					<div className="ref-settings-agent-empty-block">
						<p>{t('agentSettings.cmdEmpty')}</p>
						<button type="button" className="ref-settings-agent-empty-cta" onClick={openCreateCmd}>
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
								onClick={requestClearInputHistory}
							>
								{historyCleared ? t('agentSettings.historyCleared') : t('agentSettings.clearInputHistory')}
							</button>
						</div>
					</div>
				</div>
			</section>

			{/* 条目编辑抽屉：规则 / 子代理 / 命令共用 */}
			<SettingsAgentItemDrawer
				state={editor}
				workspaceOpen={workspaceOpen}
				memoryOptions={subagentMemoryOptions}
				onDraftChange={handleEditorDraftChange}
				onSubmit={handleEditorSubmit}
				onClose={handleEditorClose}
			/>
		</div>
	);
}
