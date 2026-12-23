/**
 * 技能设置区：技能模板、来源分组与编辑入口。
 *
 * 与「规则」「子代理」「命令」区解耦，供智能体设置页与生态页技能 Tab 共用。
 * 可写技能以摘要列表展示，新建/模板/编辑统一进入设置页抽屉；市场与本地导入入口在设置 → 市场页。
 */

import { useCallback, useMemo, useState } from 'react';
import { Button } from 'antd';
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
import { settingsOverlayConfirm, SettingsOverlayDrawer } from './SettingsOverlayShells';
import {
	BadgeLike,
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

/** 技能编辑器状态：create=新建（含模板预填），edit=编辑既有可写技能 */
type SkillEditorState =
	| { mode: 'create'; draft: AgentSkill }
	| { mode: 'edit'; id: string; draft: AgentSkill }
	| null;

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
		onOpenSkillCreator: _onOpenSkillCreator,
		onOpenWorkspaceSkillFile,
		onDeleteWorkspaceSkillDisk,
		onRefreshDiskSkills,
		onRefreshGlobalSkills: _onRefreshGlobalSkills,
	} = props;
	const { t } = useI18n();
	const v = useMemo(() => value, [value]);
	const skills = useMemo(() => v.skills ?? [], [v]);
	const [skillEditor, setSkillEditor] = useState<SkillEditorState>(null);
	const [diskSkillDeletingId, setDiskSkillDeletingId] = useState<string | null>(null);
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
	const skillsDrag = useDragReorder(editableSkills, (nextEditable) =>
		patch({ skills: [...inheritedSkillsAll, ...pluginSkills, ...diskSkillsAll, ...nextEditable] }),
	);

	/** 打开新建技能抽屉（可携带模板预填） */
	const openCreateSkill = useCallback(
		(template?: SkillTemplate) => {
			if (!canAddProjectItem) return;
			setSkillEditor({
				mode: 'create',
				draft: {
					id: newId(),
					name: template?.name ?? '',
					slug: template?.slug ?? '',
					description: template?.description ?? '',
					content: template?.content ?? '',
					enabled: true,
					origin: originForNewItem(),
				},
			});
		},
		[canAddProjectItem, originForNewItem],
	);

	/** 打开编辑抽屉（仅可写技能） */
	const openEditSkill = useCallback((s: AgentSkill) => {
		setSkillEditor({ mode: 'edit', id: s.id, draft: { ...s } });
	}, []);

	/** 更新编辑草稿 */
	const updateSkillDraft = useCallback((patchSkill: Partial<AgentSkill>) => {
		setSkillEditor((current) => {
			if (!current) return current;
			if (current.mode === 'create') {
				return { ...current, draft: { ...current.draft, ...patchSkill } };
			}
			return { ...current, draft: { ...current.draft, ...patchSkill } };
		});
	}, []);

	/** 关闭技能抽屉 */
	const closeSkillEditor = useCallback(() => setSkillEditor(null), []);

	/** 保存草稿：新建追加，编辑原位覆盖并落盘 */
	const saveSkillEditor = useCallback(() => {
		if (!skillEditor) return;
		const draft: AgentSkill = {
			...skillEditor.draft,
			name: skillEditor.draft.name.trim(),
			slug: skillEditor.draft.slug.trim().replace(/^\.\//, ''),
		};
		if (!draft.name || !draft.slug) return;
		if (skillEditor.mode === 'create') {
			patch({ skills: [...skills, draft] });
		} else {
			const nextEditable = editableSkills.map((item) =>
				item.id === skillEditor.id ? { ...item, ...draft } : item,
			);
			patch({ skills: [...inheritedSkillsAll, ...pluginSkills, ...diskSkillsAll, ...nextEditable] });
		}
		setSkillEditor(null);
	}, [diskSkillsAll, editableSkills, inheritedSkillsAll, patch, pluginSkills, skillEditor, skills]);

	/** 编辑可写技能 */
	const updateSkill = (id: string, p: Partial<AgentSkill>) => {
		const cur = skills.find((x) => x.id === id);
		if (cur && (isWorkspaceDiskImportedSkill(cur) || isPluginImportedSkill(cur) || isPlatformInheritedSkill(cur))) return;
		const nextEditable = editableSkills.map((x) => (x.id === id ? { ...x, ...p } : x));
		patch({ skills: [...inheritedSkillsAll, ...pluginSkills, ...diskSkillsAll, ...nextEditable] });
	};

	/** 删除可写技能（内部执行，确认由调用方完成） */
	const removeSkill = (id: string) => {
		const cur = skills.find((x) => x.id === id);
		if (cur && (isWorkspaceDiskImportedSkill(cur) || isPluginImportedSkill(cur) || isPlatformInheritedSkill(cur))) return;
		patch({ skills: [...inheritedSkillsAll, ...pluginSkills, ...diskSkillsAll, ...editableSkills.filter((x) => x.id !== id)] });
	};

	/** 删除可写技能：先统一确认再落盘 */
	const requestRemoveSkill = (s: AgentSkill) => {
		settingsOverlayConfirm({
			title: `${t('settings.removeModel')} · ${s.name}`,
			content: s.slug ? `./${s.slug}` : undefined,
			okText: t('common.delete'),
			cancelText: t('common.cancel'),
			danger: true,
			onOk: () => removeSkill(s.id),
		});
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

	/** 从模板新建技能：预填同一抽屉，确认后再落盘 */
	const addSkillFromTemplate = (template: SkillTemplate) => {
		openCreateSkill(template);
	};

	/** 删除磁盘技能目录：统一确认框，确认后执行删除并回显失败 */
	const deleteDiskSkill = (s: AgentSkill) => {
		const rel = s.skillSourceRelPath;
		if (!rel || !onDeleteWorkspaceSkillDisk) return;
		settingsOverlayConfirm({
			title: t('agentSettings.skillDiskDeleteTitle'),
			content: t('agentSettings.skillDiskDeleteConfirm', { path: rel }),
			okText: t('common.delete'),
			cancelText: t('common.cancel'),
			danger: true,
			onOk: async () => {
				setDiskSkillDeletingId(s.id);
				try {
					const origin: AgentItemOrigin = s.id.startsWith('global-skill-') ? 'user' : 'project';
					const ok = await onDeleteWorkspaceSkillDisk(rel, origin);
					if (!ok) {
						settingsOverlayConfirm({
							title: t('agentSettings.skillDiskDeleteFailed'),
							okText: t('common.confirm'),
							cancelText: t('common.cancel'),
						});
					}
				} finally {
					setDiskSkillDeletingId(null);
				}
			},
		});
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
					{onRefreshDiskSkills ? (
						<button
							type="button"
							className="ref-settings-agent-new-btn ref-settings-agent-new-btn--secondary"
							onClick={() => onRefreshDiskSkills()}
							title={t('agentSettings.skillsRefreshTitle') || 'Rescan disk skills'}
						>
							<svg className="ref-settings-b1a-icon-gap-right" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M23 4v6h-6M1 20v-6h6" strokeLinecap="round" strokeLinejoin="round"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" strokeLinecap="round" strokeLinejoin="round"/></svg>
							{t('agentSettings.skillsRefresh')}
						</button>
					) : null}
					<button
						type="button"
						className="ref-settings-agent-new-btn"
						onClick={() => openCreateSkill()}
						disabled={!canAddProjectItem}
					>
						{t('agentSettings.skillsNew')}
					</button>
				</div>
			</div>
			<p className="ref-settings-agent-section-desc">{t('agentSettings.skillsDesc')}</p>
			{inheritedFiltered.length > 0 ? (
				<details className="ref-settings-provider-details ref-settings-b1a-details-gap">
					<summary className="ref-settings-provider-summary">
						<span className="ref-settings-provider-summary-chev" aria-hidden />
						<span className="ref-settings-provider-summary-text">{t('agentSettings.inheritedSkillsTitle')}</span>
						<span className="ref-settings-provider-summary-tag">{String(inheritedFiltered.length)}</span>
					</summary>
					<ul className="ref-settings-agent-skill-disk-list ref-settings-b1a-list-gap-top">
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
				<details className="ref-settings-provider-details ref-settings-b1a-details-gap">
					<summary className="ref-settings-provider-summary">
						<span className="ref-settings-provider-summary-chev" aria-hidden />
						<span className="ref-settings-provider-summary-text">{t('agentSettings.pluginSkillsTitle')}</span>
						<span className="ref-settings-provider-summary-tag">{String(pluginFiltered.length)}</span>
					</summary>
					<ul className="ref-settings-agent-skill-disk-list ref-settings-b1a-list-gap-top">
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
									<div className="ref-settings-plugins-root-copy">
										<div className="ref-settings-agent-skill-disk-title">
											{s.name}
											{renderOriginBadge(s.origin)}
										</div>
										<div className="ref-settings-agent-skill-disk-desc">{s.description}</div>
										<div className="ref-settings-agent-skill-disk-path">./{s.slug}</div>
									</div>
									<button
										type="button"
										className="ref-settings-agent-new-btn ref-settings-agent-new-btn--secondary"
										onClick={() => openEditSkill(s)}
									>
										{t('common.edit')}
									</button>
									<button
										type="button"
										className="ref-settings-agent-remove"
										onClick={() => requestRemoveSkill(s)}
									>
										{t('settings.removeModel')}
									</button>
								</div>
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
					<div className="ref-settings-agent-empty-actions">
						<button
							type="button"
							className="ref-settings-agent-empty-cta"
							onClick={() => openCreateSkill()}
							disabled={!canAddProjectItem}
						>
							{t('agentSettings.skillsNew')}
						</button>
					</div>
				</div>
			) : skills.filter((s) => itemMatchesLibraryFilter(s, libraryFilter)).length === 0 ? (
				<div className="ref-settings-agent-empty-block">
					<p>{t('agentSettings.skillsEmptyFiltered')}</p>
					<div className="ref-settings-agent-empty-actions">
						<button
							type="button"
							className="ref-settings-agent-empty-cta"
							onClick={() => openCreateSkill()}
							disabled={!canAddProjectItem}
						>
							{t('agentSettings.skillsNew')}
						</button>
					</div>
				</div>
			) : null}
			<SettingsOverlayDrawer
				open={skillEditor != null}
				title={
					skillEditor && skillEditor.mode === 'edit'
						? `${t('common.edit')} · ${skillEditor.draft.name}`
						: t('agentSettings.newSkill')
				}
				width={560}
				onClose={closeSkillEditor}
				footer={
					<div className="ref-settings-agent-head-actions">
						<Button onClick={closeSkillEditor}>{t('common.cancel')}</Button>
						<Button
							type="primary"
							onClick={saveSkillEditor}
							disabled={!skillEditor?.draft.name.trim() || !skillEditor?.draft.slug.trim()}
						>
							{t('common.save')}
						</Button>
					</div>
				}
			>
				{skillEditor ? (
					<>
						<label className="ref-settings-field">
							<span>{t('agentSettings.skillNameAria')}</span>
							<input
								value={skillEditor.draft.name}
								onChange={(event) => updateSkillDraft({ name: event.target.value })}
								placeholder={t('agentSettings.skillNameAria')}
							/>
						</label>
						<label className="ref-settings-field">
							<span>{t('agentSettings.slugLabel')}</span>
							<input
								value={skillEditor.draft.slug}
								onChange={(event) =>
									updateSkillDraft({ slug: event.target.value.replace(/^\.\//, '') })
								}
								placeholder="review"
							/>
						</label>
						<label className="ref-settings-field">
							<span>{t('agentSettings.itemScopeStorage')}</span>
							<VoidSelect
								value={skillEditor.draft.origin ?? 'user'}
								onChange={(next) => updateSkillDraft({ origin: next as AgentItemOrigin })}
								options={[
									{ value: 'user', label: t('agentSettings.originUser') },
									{ value: 'project', label: t('agentSettings.originProject'), disabled: !workspaceOpen },
								]}
							/>
						</label>
						<label className="ref-settings-field">
							<span>{t('agentSettings.skillIntro')}</span>
							<input
								value={skillEditor.draft.description}
								onChange={(event) => updateSkillDraft({ description: event.target.value })}
								placeholder={t('agentSettings.skillIntroPh')}
							/>
						</label>
						<label className="ref-settings-field">
							<span>{t('agentSettings.skillBody')}</span>
							<textarea
								rows={8}
								value={skillEditor.draft.content}
								onChange={(event) => updateSkillDraft({ content: event.target.value })}
								placeholder={t('agentSettings.skillBodyPh')}
							/>
						</label>
					</>
				) : null}
			</SettingsOverlayDrawer>
		</section>
	);
}
