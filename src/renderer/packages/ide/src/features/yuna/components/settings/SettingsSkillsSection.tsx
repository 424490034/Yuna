/**
 * 技能设置区：技能模板/导入/市场、来源分组与编辑入口。
 *
 * 与「规则」「子代理」「命令」区解耦，供智能体设置页与生态页技能 Tab 共用。
 */

import { useCallback, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import type { AgentCustomization, AgentItemOrigin, AgentSkill } from '../../types/agentSettingsTypes';
import {
	isAnyDiskImportedSkill,
	isGlobalDiskImportedSkill,
	isPlatformInheritedSkill,
	isPluginImportedSkill,
	isWorkspaceDiskImportedSkill,
} from '../../types/agentSettingsTypes';
import { VoidSelect } from '../common/VoidSelect';
import { SkillMarketView } from './SkillMarketView';
import {
	BadgeLike,
	IconChevDown,
	IconDrag,
	IconInfo,
	IconTrash,
	itemMatchesLibraryFilter,
	newId,
	useDragReorder,
	type AgentLibraryFilter,
} from './agentSettingsShared';

/** Skill 快速模板 */
export type SkillTemplate = {
	/** 模板 id */
	id: string;
	/** 展示名 */
	name: string;
	/** slug */
	slug: string;
	/** 说明 */
	description: string;
	/** 正文 */
	content: string;
};

/** 内置技能模板 */
export const SKILL_TEMPLATES: SkillTemplate[] = [
	{
		id: 'review-pr',
		name: 'Review PR',
		slug: 'review-pr',
		description: 'Review a pull request by analyzing diff, checking style, and providing feedback.',
		content: `## Review Pull Request

1. Read the PR description and linked issues
2. Run git diff to see all changes
3. For each changed file:
   - Check code style and formatting
   - Look for potential bugs or edge cases
   - Verify test coverage
   - Check for security issues
4. Provide a summary with:
   - Overall assessment (approve / request changes / comment)
   - Key findings (positive and negative)
   - Specific suggestions with line references
   - Action items for the author`,
	},
	{
		id: 'write-tests',
		name: 'Write Tests',
		slug: 'write-tests',
		description: 'Generate comprehensive test cases for the given code or feature.',
		content: `## Write Tests

1. Read the target file(s) to understand the code
2. Identify the public API surface (functions, classes, methods)
3. For each public unit:
   - Write happy path tests
   - Write edge case tests (null, empty, boundary values)
   - Write error case tests (exceptions, invalid inputs)
4. Use the existing test framework and conventions in the project
5. Ensure tests are independent and can run in any order
6. Add descriptive test names that explain the scenario`,
	},
	{
		id: 'refactor',
		name: 'Refactor',
		slug: 'refactor',
		description: 'Refactor code to improve readability, performance, and maintainability.',
		content: `## Refactor Code

1. Read the target file(s) carefully
2. Identify code smells:
   - Long functions / classes
   - Duplicate code
   - Deep nesting
   - Magic numbers / strings
   - Tight coupling
3. Apply appropriate refactorings:
   - Extract functions / methods
   - Rename for clarity
   - Simplify conditionals
   - Remove dead code
4. Ensure all existing tests still pass
5. Do NOT change behavior — only structure`,
	},
	{
		id: 'commit-message',
		name: 'Commit Message',
		slug: 'commit',
		description: 'Generate a conventional commit message from staged changes.',
		content: `## Generate Commit Message

1. Run git diff --staged to see the changes
2. Analyze the scope and intent of the changes
3. Write a commit message following conventional commits format:
   - type(scope): subject
   - Optional body explaining why and how
   - Optional footer for breaking changes or issue references
4. Types: feat, fix, docs, style, refactor, test, chore, perf, ci
5. Keep the subject line under 72 characters
6. Use imperative mood in the subject`,
	},
];

/** 技能区入参 */
export interface SettingsSkillsSectionProps {
	/** 当前智能体配置 */
	value: AgentCustomization;
	/** 配置变更回调 */
	onChange: (next: AgentCustomization) => void;
	/** 工作区是否打开（项目级新建门禁） */
	workspaceOpen: boolean;
	/** 库来源筛选 */
	libraryFilter: AgentLibraryFilter;
	/** 当前筛选下是否可新建项目级条目 */
	canAddProjectItem: boolean;
	/** 新条目来源推导 */
	originForNewItem: () => AgentItemOrigin;
	/** 新建技能入口 */
	onOpenSkillCreator?: () => void | Promise<void>;
	/** 打开磁盘技能文件 */
	onOpenWorkspaceSkillFile?: (relPath: string) => void | Promise<void>;
	/** 删除磁盘技能目录 */
	onDeleteWorkspaceSkillDisk?: (skillMdRelPath: string, origin: 'user' | 'project') => Promise<boolean>;
	/** 重新扫描磁盘技能 */
	onRefreshDiskSkills?: () => void;
	/** 市场安装后刷新继承技能 */
	onRefreshGlobalSkills?: () => void;
	/** 平台 shell */
	shell: NonNullable<Window['yunaShell']> | null;
}

/**
 * 技能设置区
 */
export function SettingsSkillsSection(props: SettingsSkillsSectionProps) {
	const {
		value,
		onChange,
		workspaceOpen,
		libraryFilter,
		canAddProjectItem,
		originForNewItem,
		onOpenSkillCreator,
		onOpenWorkspaceSkillFile,
		onDeleteWorkspaceSkillDisk,
		onRefreshDiskSkills,
		onRefreshGlobalSkills,
		shell,
	} = props;
	const { t } = useI18n();
	const v = useMemo(() => value, [value]);
	const skills = useMemo(() => v.skills ?? [], [v]);
	const [collapsedSkills, setCollapsedSkills] = useState<Set<string>>(new Set());
	const [diskSkillDeletingId, setDiskSkillDeletingId] = useState<string | null>(null);
	const [importOpen, setImportOpen] = useState(false);
	const [importText, setImportText] = useState('');
	const [importError, setImportError] = useState<string | null>(null);
	const [marketOpen, setMarketOpen] = useState(false);
	const reorderEnabled = libraryFilter === 'all';

	/** 写回配置（保持未涉及字段不变） */
	const patch = useCallback(
		(p: Partial<AgentCustomization>) => {
			onChange({ ...v, ...p });
		},
		[v, onChange],
	);

	const pluginSkills = skills.filter((s) => isPluginImportedSkill(s));
	const diskSkillsAll = skills.filter((s) => isAnyDiskImportedSkill(s));
	const inheritedSkillsAll = skills.filter((s) => isPlatformInheritedSkill(s));
	const editableSkills = skills.filter(
		(s) => !isAnyDiskImportedSkill(s) && !isPluginImportedSkill(s) && !isPlatformInheritedSkill(s),
	);
	const inheritedSlugs = useMemo(
		() => skills.filter((s) => isPlatformInheritedSkill(s)).map((s) => s.slug).filter((slug) => slug.length > 0),
		[skills],
	);
	const skillsDrag = useDragReorder(editableSkills, (nextEditable) =>
		patch({ skills: [...inheritedSkillsAll, ...pluginSkills, ...diskSkillsAll, ...nextEditable] }),
	);

	/** 折叠切换 */
	const toggleCollapse = (id: string) => {
		const next = new Set(collapsedSkills);
		if (next.has(id)) {
			next.delete(id);
		} else {
			next.add(id);
		}
		setCollapsedSkills(next);
	};

	/** 编辑可写技能 */
	const updateSkill = (id: string, p: Partial<AgentSkill>) => {
		const cur = skills.find((x) => x.id === id);
		if (cur && (isWorkspaceDiskImportedSkill(cur) || isPluginImportedSkill(cur) || isPlatformInheritedSkill(cur))) return;
		const nextEditable = editableSkills.map((x) => (x.id === id ? { ...x, ...p } : x));
		patch({ skills: [...inheritedSkillsAll, ...pluginSkills, ...diskSkillsAll, ...nextEditable] });
	};

	/** 删除可写技能 */
	const removeSkill = (id: string) => {
		const cur = skills.find((x) => x.id === id);
		if (cur && (isWorkspaceDiskImportedSkill(cur) || isPluginImportedSkill(cur) || isPlatformInheritedSkill(cur))) return;
		patch({ skills: [...inheritedSkillsAll, ...pluginSkills, ...diskSkillsAll, ...editableSkills.filter((x) => x.id !== id)] });
	};

	/** 磁盘技能启停覆盖 */
	const toggleDiskSkill = (s: AgentSkill) => {
		const overrides = { ...(v.diskSkillEnabledOverrides ?? {}) };
		const slug = s.slug.trim().toLowerCase();
		overrides[slug] = s.enabled === false;
		patch({ diskSkillEnabledOverrides: overrides });
	};

	/** 继承技能 IDE 级启停覆盖 */
	const toggleInheritedSkill = (s: AgentSkill) => {
		const overrides = { ...(v.inheritedSkillOverrides ?? {}) };
		const slug = s.slug.trim().toLowerCase();
		overrides[slug] = s.enabled === false;
		patch({ inheritedSkillOverrides: overrides });
	};

	/** 从模板新建技能 */
	const addSkillFromTemplate = (template: SkillTemplate) => {
		if (!canAddProjectItem) return;
		const skill: AgentSkill = {
			id: newId(),
			name: template.name,
			slug: template.slug,
			description: template.description,
			content: template.content,
			enabled: true,
			origin: originForNewItem(),
		};
		patch({ skills: [...skills, skill] });
	};

	/** 从 SKILL.md 文本导入技能 */
	const importSkillFromMarkdown = (markdown: string): boolean => {
		const trimmed = markdown.trim();
		if (!trimmed.startsWith('---')) return false;
		const end = trimmed.indexOf('\n---', 3);
		if (end < 0) return false;
		const yaml = trimmed.slice(3, end).trim();
		const body = trimmed.slice(end + 4).trim();
		const meta: Record<string, string> = {};
		for (const line of yaml.split('\n')) {
			const m = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
			if (m) meta[m[1]] = (m[2] ?? '').replace(/^["']|["']$/g, '').trim();
		}
		const slug = (meta.slug ?? meta.name ?? 'unnamed').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
		if (!slug) return false;
		const skill: AgentSkill = {
			id: newId(),
			name: meta.name || slug,
			slug,
			description: meta.description || '',
			content: body,
			enabled: true,
			origin: originForNewItem(),
		};
		patch({ skills: [...skills, skill] });
		return true;
	};

	/** 删除磁盘技能目录 */
	const deleteDiskSkill = async (s: AgentSkill) => {
		const rel = s.skillSourceRelPath;
		if (!rel || !onDeleteWorkspaceSkillDisk) return;
		if (!window.confirm(t('agentSettings.skillDiskDeleteConfirm', { path: rel }))) return;
		setDiskSkillDeletingId(s.id);
		try {
			const origin: AgentItemOrigin = s.id.startsWith('global-skill-') ? 'user' : 'project';
			const ok = await onDeleteWorkspaceSkillDisk(rel, origin);
			if (!ok) window.alert(t('agentSettings.skillDiskDeleteFailed'));
		} finally {
			setDiskSkillDeletingId(null);
		}
	};

	/** 打开磁盘技能文件 */
	const onDiskCardOpenClick = (rel: string) => {
		if (onOpenWorkspaceSkillFile) void onOpenWorkspaceSkillFile(rel);
	};

	/** 来源徽标 */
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

	const pluginFiltered = pluginSkills.filter((s) => itemMatchesLibraryFilter(s, libraryFilter));
	const diskFiltered = diskSkillsAll.filter((s) => itemMatchesLibraryFilter(s, libraryFilter));
	const inheritedFiltered = inheritedSkillsAll.filter((s) => itemMatchesLibraryFilter(s, libraryFilter));
	const editableFiltered = editableSkills.filter((s) => itemMatchesLibraryFilter(s, libraryFilter));
	const visibleSkillCount = inheritedFiltered.length + pluginFiltered.length + diskFiltered.length + editableFiltered.length;

	return (
		<section className="ref-settings-agent-section" aria-labelledby="agent-skills-h">
			<div className="ref-settings-agent-section-head ref-settings-agent-section-head--wrap">
				<h2 id="agent-skills-h" className="ref-settings-agent-section-title">
					{t('agentSettings.skillsTitle')}
					<span className="ref-settings-agent-info-ico" title={t('agentSettings.skillsInfo')}>
						<IconInfo />
					</span>
				</h2>
				<div className="ref-settings-agent-head-actions">
					<div className="ref-settings-agent-template-dropdown">
						<button type="button" className="ref-settings-agent-new-btn ref-settings-agent-new-btn--secondary" title="From template">
							{t('agentSettings.skillsTemplate')}
						</button>
						<div className="ref-settings-agent-template-menu">
							{SKILL_TEMPLATES.map((tmpl) => (
								<button
									key={tmpl.id}
									type="button"
									onClick={() => addSkillFromTemplate(tmpl)}
									className="ref-settings-agent-template-item"
								>
									<div className="ref-settings-agent-template-name">{tmpl.name}</div>
									<div className="ref-settings-agent-template-desc">{tmpl.description}</div>
								</button>
							))}
						</div>
					</div>
					<button
						type="button"
						className="ref-settings-agent-new-btn ref-settings-agent-new-btn--secondary"
						onClick={() => {
							setMarketOpen((mv) => !mv);
							setImportOpen(false);
						}}
					>
						{t('agentSettings.skillsMarket')}
					</button>
					<button
						type="button"
						className="ref-settings-agent-new-btn ref-settings-agent-new-btn--secondary"
						onClick={() => {
							setImportOpen((v) => !v);
							setMarketOpen(false);
							setImportError(null);
						}}
					>
						{t('agentSettings.skillsImport')}
					</button>
					{onRefreshDiskSkills ? (
						<button
							type="button"
							className="ref-settings-agent-new-btn ref-settings-agent-new-btn--secondary"
							onClick={() => onRefreshDiskSkills()}
							title={t('agentSettings.skillsRefreshTitle') || 'Rescan disk skills'}
						>
							<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ marginRight: 4 }}><path d="M23 4v6h-6M1 20v-6h6" strokeLinecap="round" strokeLinejoin="round"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" strokeLinecap="round" strokeLinejoin="round"/></svg>
							{t('agentSettings.skillsRefresh')}
						</button>
					) : null}
					{onOpenSkillCreator ? (
						<button type="button" className="ref-settings-agent-new-btn" onClick={() => void onOpenSkillCreator()}>
							{t('agentSettings.skillsNew')}
						</button>
					) : null}
				</div>
			</div>
			<p className="ref-settings-agent-section-desc">{t('agentSettings.skillsDesc')}</p>
			{marketOpen && (
				<SkillMarketView shell={shell} installedSlugs={inheritedSlugs} onInstalled={() => onRefreshGlobalSkills?.()} />
			)}
			{importOpen && (
				<div className="ref-settings-agent-import-box">
					<label className="ref-settings-field">
						<span>{t('agentSettings.skillsImportPrompt')}</span>
						<textarea
							rows={6}
							value={importText}
							onChange={(e) => {
								setImportText(e.target.value);
								setImportError(null);
							}}
							placeholder="---\nname: My Skill\nslug: my-skill\ndescription: ...\n---\n\n## Steps\n1. ..."
						/>
					</label>
					{importError ? <p className="ref-settings-agent-import-error">{importError}</p> : null}
					<div className="ref-settings-agent-import-actions">
						<button
							type="button"
							className="ref-settings-agent-new-btn"
							onClick={() => {
								if (importSkillFromMarkdown(importText)) {
									setImportOpen(false);
									setImportText('');
									setImportError(null);
								} else {
									setImportError(t('agentSettings.skillsImportError') || 'Failed to parse SKILL.md, please check format');
								}
							}}
						>
							{t('common.confirm')}
						</button>
						<button
							type="button"
							className="ref-settings-agent-new-btn ref-settings-agent-new-btn--secondary"
							onClick={() => {
								setImportOpen(false);
								setImportText('');
								setImportError(null);
							}}
						>
							{t('common.cancel')}
						</button>
					</div>
				</div>
			)}
			{inheritedFiltered.length > 0 ? (
				<details className="ref-settings-provider-details" style={{ marginBottom: 14 }}>
					<summary className="ref-settings-provider-summary">
						<span className="ref-settings-provider-summary-chev" aria-hidden />
						<span className="ref-settings-provider-summary-text">{t('agentSettings.inheritedSkillsTitle')}</span>
						<span className="ref-settings-provider-summary-tag">{String(inheritedFiltered.length)}</span>
					</summary>
					<ul className="ref-settings-agent-skill-disk-list" style={{ marginTop: 14 }}>
						{inheritedFiltered.map((s) => {
							const enabled = s.enabled !== false;
							return (
								<li key={s.id} className="ref-settings-agent-skill-disk-card">
									<div className="ref-settings-agent-skill-disk-main">
										<div className="ref-settings-plugins-badge-row">
											<BadgeLike text={t('agentSettings.inheritedSkillsBadge')} />
											<BadgeLike text={`./${s.slug}`} />
										</div>
										<div className="ref-settings-agent-skill-disk-title">{s.name}</div>
										<div className="ref-settings-agent-skill-disk-desc">{s.description}</div>
										<div className="ref-settings-agent-skill-disk-path">{t('agentSettings.inheritedSkillsPathHint')}</div>
									</div>
									<div className="ref-settings-agent-skill-disk-actions">
										<button
											type="button"
											className={`ref-settings-toggle ref-settings-toggle--sm ${enabled ? 'is-on' : ''}`}
											role="switch"
											aria-checked={enabled}
											title={enabled ? t('settings.enabled') : t('settings.disabled')}
											onClick={() => toggleInheritedSkill(s)}
										>
											<span className="ref-settings-toggle-knob" />
										</button>
									</div>
								</li>
							);
						})}
					</ul>
				</details>
			) : null}
			{pluginFiltered.length > 0 ? (
				<details className="ref-settings-provider-details" style={{ marginBottom: 14 }}>
					<summary className="ref-settings-provider-summary">
						<span className="ref-settings-provider-summary-chev" aria-hidden />
						<span className="ref-settings-provider-summary-text">{t('agentSettings.pluginSkillsTitle')}</span>
						<span className="ref-settings-provider-summary-tag">{String(pluginFiltered.length)}</span>
					</summary>
					<ul className="ref-settings-agent-skill-disk-list" style={{ marginTop: 14 }}>
						{pluginFiltered.map((s) => (
							<li key={s.id} className="ref-settings-agent-skill-disk-card">
								<div className="ref-settings-agent-skill-disk-main">
									<div className="ref-settings-plugins-badge-row">
										<BadgeLike text={s.pluginSourceName ?? t('settings.nav.plugins')} />
										<BadgeLike text={`./${s.slug}`} />
									</div>
									<div className="ref-settings-agent-skill-disk-title">{s.name}</div>
									<div className="ref-settings-agent-skill-disk-desc">{s.description}</div>
									{s.pluginSourceRelPath ? (
										<div className="ref-settings-agent-skill-disk-path" title={s.pluginSourceRelPath}>
											{s.pluginSourceRelPath}
										</div>
									) : null}
								</div>
							</li>
						))}
					</ul>
				</details>
			) : null}
			{diskFiltered.length > 0 ? (
				<ul className="ref-settings-agent-skill-disk-list">
					{diskFiltered.map((s) => {
						const rel = s.skillSourceRelPath;
						const busy = diskSkillDeletingId === s.id;
						const canOpen = !!onOpenWorkspaceSkillFile && !!rel;
						const enabled = s.enabled !== false;
						return (
							<li key={s.id} className="ref-settings-agent-skill-disk-card">
								<button
									type="button"
									className={`ref-settings-agent-skill-disk-main ${canOpen ? 'is-clickable' : ''}`}
									disabled={!canOpen || busy}
									onClick={() => rel && onDiskCardOpenClick(rel)}
									aria-label={t('agentSettings.skillDiskOpenAria', { name: s.name })}
								>
									<div className="ref-settings-agent-skill-disk-title">
										{s.name}
										{isGlobalDiskImportedSkill(s) ? (
											<span className="ref-settings-agent-origin-badge ref-settings-agent-origin-badge--user">
												{t('agentSettings.originUser')}
											</span>
										) : (
											<span className="ref-settings-agent-origin-badge ref-settings-agent-origin-badge--project">
												{t('agentSettings.originProject')}
											</span>
										)}
									</div>
									<div className="ref-settings-agent-skill-disk-desc">{s.description}</div>
									<div className="ref-settings-agent-skill-disk-path" title={rel ?? (isGlobalDiskImportedSkill(s) ? '~/.claude/skills/' : '')}>
										{rel ?? (isGlobalDiskImportedSkill(s) ? '~/.claude/skills/' : '')}
									</div>
								</button>
								<div className="ref-settings-agent-skill-disk-actions">
									<button
										type="button"
										className={`ref-settings-toggle ref-settings-toggle--sm ${enabled ? 'is-on' : ''}`}
										role="switch"
										aria-checked={enabled}
										title={enabled ? t('settings.enabled') : t('settings.disabled')}
										onClick={() => toggleDiskSkill(s)}
									>
										<span className="ref-settings-toggle-knob" />
									</button>
									<button
										type="button"
										className="ref-settings-agent-skill-disk-trash"
										disabled={busy || !onDeleteWorkspaceSkillDisk}
										title={t('agentSettings.skillDiskDeleteTitle')}
										aria-label={t('agentSettings.skillDiskDeleteTitle')}
										onClick={() => void deleteDiskSkill(s)}
									>
										<IconTrash />
									</button>
								</div>
							</li>
						);
					})}
				</ul>
			) : null}
			{editableFiltered.length > 0 ? (
				<ul className="ref-settings-agent-list">
					{editableFiltered.map((s) => {
						const collapsed = collapsedSkills.has(s.id);
						const rowDraggable = reorderEnabled;
						return (
							<li
								key={s.id}
								className={`ref-settings-agent-item ${skillsDrag.dragId === s.id ? 'is-dragging' : ''}`}
								draggable={rowDraggable}
								onDragStart={(e) => rowDraggable && skillsDrag.onDragStart(e, s.id)}
								onDragOver={skillsDrag.onDragOver}
								onDrop={(e) => skillsDrag.onDrop(e, s.id)}
								onDragEnd={skillsDrag.onDragEnd}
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
										onClick={() => updateSkill(s.id, { enabled: s.enabled === false })}
									>
										<span className="ref-settings-toggle-knob" />
									</button>
									{renderOriginBadge(s.origin)}
									<input
										className="ref-settings-agent-item-name"
										value={s.name}
										onChange={(e) => updateSkill(s.id, { name: e.target.value })}
										aria-label={t('agentSettings.skillNameAria')}
									/>
									<button
										type="button"
										className={`ref-settings-agent-collapse ${collapsed ? 'is-collapsed' : ''}`}
										onClick={() => toggleCollapse(s.id)}
										aria-label={collapsed ? 'Expand' : 'Collapse'}
									>
										<IconChevDown />
									</button>
									<button type="button" className="ref-settings-agent-remove" onClick={() => removeSkill(s.id)}>
										{t('settings.removeModel')}
									</button>
								</div>
								{!collapsed && (
									<>
										<label className="ref-settings-field ref-settings-field--compact">
											<span>{t('agentSettings.itemScopeStorage')}</span>
											<VoidSelect
												value={s.origin ?? 'user'}
												onChange={(next) => updateSkill(s.id, { origin: next as AgentItemOrigin })}
												options={[
													{ value: 'user', label: t('agentSettings.originUser') },
													{ value: 'project', label: t('agentSettings.originProject'), disabled: !workspaceOpen },
												]}
											/>
										</label>
										<label className="ref-settings-field ref-settings-field--compact">
											<span>{t('agentSettings.slugLabel')}</span>
											<input
												value={s.slug}
												onChange={(e) => updateSkill(s.id, { slug: e.target.value.replace(/^\.\//, '') })}
												placeholder="review"
											/>
										</label>
										<label className="ref-settings-field ref-settings-field--compact">
											<span>{t('agentSettings.skillIntro')}</span>
											<input
												value={s.description}
												onChange={(e) => updateSkill(s.id, { description: e.target.value })}
												placeholder={t('agentSettings.skillIntroPh')}
											/>
										</label>
										<label className="ref-settings-field ref-settings-field--compact">
											<span>{t('agentSettings.skillBody')}</span>
											<textarea
												rows={5}
												value={s.content}
												onChange={(e) => updateSkill(s.id, { content: e.target.value })}
												placeholder={t('agentSettings.skillBodyPh')}
											/>
										</label>
									</>
								)}
							</li>
						);
					})}
				</ul>
			) : null}
			{visibleSkillCount === 0 && skills.length === 0 ? null : visibleSkillCount === 0 ? (
				<p className="ref-settings-agent-empty">{t('agentSettings.skillsEmptyFiltered')}</p>
			) : null}
			{skills.length === 0 ? (
				<div className="ref-settings-agent-empty-block">
					<p>{t('agentSettings.skillsEmpty')}</p>
					{onOpenSkillCreator ? (
						<div className="ref-settings-agent-empty-actions">
							<button type="button" className="ref-settings-agent-empty-cta" onClick={() => void onOpenSkillCreator()}>
								{t('agentSettings.skillsNew')}
							</button>
						</div>
					) : null}
				</div>
			) : skills.filter((s) => itemMatchesLibraryFilter(s, libraryFilter)).length === 0 ? (
				<div className="ref-settings-agent-empty-block">
					<p>{t('agentSettings.skillsEmptyFiltered')}</p>
					{onOpenSkillCreator ? (
						<div className="ref-settings-agent-empty-actions">
							<button type="button" className="ref-settings-agent-empty-cta" onClick={() => void onOpenSkillCreator()}>
								{t('agentSettings.skillsNew')}
							</button>
						</div>
					) : null}
				</div>
			) : null}
		</section>
	);
}
