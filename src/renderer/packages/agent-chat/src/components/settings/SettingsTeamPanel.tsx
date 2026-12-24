import { useEffect, useMemo, useState } from 'react';
import type { TeamExpertConfig, TeamRoleType, TeamSettings, TeamSource } from '../../types/agentSettingsTypes';
import type { BuiltinTeamCatalogPayload, BuiltinTeamExpertSummary } from '../../types/teamBuiltinCatalogTypes';
import type { UserModelEntry, UserLlmProvider } from '../../utils/modelCatalog';
import { providerDisplayLabel } from '../../utils/modelCatalog';
import { useI18n } from '../../i18n';
import { buildDefaultCustomTeamExperts, getTeamSourceDefaults, inferTeamSource } from '../../utils/teamPresetCatalog';
import { VoidSelect } from '../common/VoidSelect';
import { SettingsOverlayDrawer, settingsOverlayConfirm } from './SettingsOverlayShells';

type Props = {
	value: TeamSettings;
	onChange: (next: TeamSettings) => void;
	modelEntries: UserModelEntry[];
	modelProviders?: UserLlmProvider[];
};

/** 角色编辑目标：计划/交付审查员或自定义角色 */
type RoleEditorTarget = 'planReviewer' | 'deliveryReviewer' | 'custom';

/** 角色编辑抽屉状态 */
interface RoleEditorState {
	/** 编辑目标 */
	target: RoleEditorTarget;
	/** 草稿（未保存前不写回父级） */
	draft: TeamExpertConfig;
	/** 是否为新建角色 */
	isNew: boolean;
}

const ROLE_IDS: TeamRoleType[] = ['team_lead', 'frontend', 'backend', 'qa', 'reviewer', 'custom'];
// info 内置目录回退占位（仅展示用；真实路径由主进程 team:getBuiltinCatalog 返回，回退值不携带本机路径）
const FALLBACK_BUILTIN_REPO_PATH = 'built-in';

function newRole(): TeamExpertConfig {
	const id =
		typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
			? crypto.randomUUID()
			: `team-${Date.now()}`;
	return {
		id,
		name: '',
		roleType: 'custom',
		assignmentKey: `specialist_${Date.now()}`,
		systemPrompt: 'You are a specialist engineer. Complete assigned tasks with clear output.',
		enabled: true,
		allowedTools: [],
	};
}

function defaultPlanReviewerPrompt() {
	return [
		'You are reviewing a proposed team plan before any specialist executes.',
		'Judge role fit, task granularity, acceptance criteria clarity, and dependency sanity.',
		'Do not review implementation quality yet because no implementation exists.',
		'Surface ambiguity, missing scope, and blockers directly and concisely.',
	].join('\n');
}

function defaultDeliveryReviewerPrompt() {
	return [
		'You are reviewing completed specialist outputs for correctness, regressions, and delivery quality.',
		'Judge whether the delivered work satisfies the user goal and whether important gaps remain.',
		'Be concrete about blockers, risks, and missing verification.',
	].join('\n');
}

function newReviewer(kind: 'plan' | 'delivery'): TeamExpertConfig {
	return {
		id: `team-${kind}-reviewer`,
		name: kind === 'plan' ? 'Plan Reviewer' : 'Delivery Reviewer',
		roleType: 'reviewer',
		assignmentKey: 'reviewer',
		systemPrompt: kind === 'plan' ? defaultPlanReviewerPrompt() : defaultDeliveryReviewerPrompt(),
		enabled: true,
		allowedTools: ['Read', 'Glob', 'Grep', 'LSP'],
	};
}

function builtinRoleLabel(role: BuiltinTeamExpertSummary, t: ReturnType<typeof useI18n>['t']): string {
	return t(`settings.team.role.${role.roleType}`) || role.roleType;
}

function modelDisplayText(
	modelId: string | undefined,
	modelEntries: UserModelEntry[],
	modelProviders: UserLlmProvider[]
): string | undefined {
	const normalizedModelId = String(modelId ?? '').trim();
	if (!normalizedModelId) {
		return undefined;
	}
	const model = modelEntries.find((entry) => entry.id === normalizedModelId);
	if (!model) {
		return normalizedModelId;
	}
	const providerName = providerDisplayLabel(model.providerId, modelProviders);
	const modelName = (model.displayName ?? '').trim() || model.requestName || model.id;
	return providerName ? `${modelName} (${providerName})` : modelName;
}

function builtinModelSourceText(params: {
	overrideModelId?: string;
	globalModelLabel?: string;
	t: ReturnType<typeof useI18n>['t'];
}): string {
	if (params.overrideModelId?.trim()) {
		return params.t('settings.team.builtinModelSource.override');
	}
	if (params.globalModelLabel?.trim()) {
		return params.t('settings.team.builtinModelSource.global');
	}
	return params.t('settings.team.builtinModelSource.session');
}

export function SettingsTeamPanel({ value, onChange, modelEntries, modelProviders = [] }: Props) {
	const { t } = useI18n();
	const teamSource = inferTeamSource(value);
	const experts = Array.isArray(value.experts) ? value.experts : [];
	const customRoleList = experts;
	// info 角色编辑抽屉状态（统一承载审查员与自定义角色编辑）
	const [roleEditor, setRoleEditor] = useState<RoleEditorState | null>(null);
	const [builtinCatalog, setBuiltinCatalog] = useState<BuiltinTeamCatalogPayload | null>(null);

	useEffect(() => {
		let cancelled = false;
		const shell = window.yunaShell;
		if (!shell) {
			setBuiltinCatalog({
				ok: false,
				repoPath: FALLBACK_BUILTIN_REPO_PATH,
				experts: [],
				error: 'Yuna shell is unavailable.',
				loadedAt: Date.now(),
			});
			return () => {
				cancelled = true;
			};
		}
		void shell
			.invoke('team:getBuiltinCatalog')
			.then((payload) => {
				if (cancelled) {
					return;
				}
				if (
					payload &&
					typeof payload === 'object' &&
					Array.isArray((payload as BuiltinTeamCatalogPayload).experts)
				) {
					setBuiltinCatalog(payload as BuiltinTeamCatalogPayload);
					return;
				}
				setBuiltinCatalog({
					ok: false,
					repoPath: FALLBACK_BUILTIN_REPO_PATH,
					experts: [],
					error: 'Unexpected built-in team response.',
					loadedAt: Date.now(),
				});
			})
			.catch((error) => {
				if (cancelled) {
					return;
				}
				setBuiltinCatalog({
					ok: false,
					repoPath: FALLBACK_BUILTIN_REPO_PATH,
					experts: [],
					error: error instanceof Error ? error.message : String(error),
					loadedAt: Date.now(),
				});
			});
		return () => {
			cancelled = true;
		};
	}, []);

	// 内置专家目录列表，缓存避免空数组每次渲染重建
	const builtinExperts = useMemo(() => builtinCatalog?.experts ?? [], [builtinCatalog]);
	const builtinLeader = builtinExperts.find((expert) => expert.roleType === 'team_lead') ?? null;
	const builtinGlobalModelId = value.builtinGlobalModelId?.trim() ?? '';

	// 内置专家模型覆盖表，缓存避免空对象每次渲染重建
	const builtinExpertModelOverrides = useMemo(() => value.builtinExpertModelOverrides ?? {}, [value]);
	const activeRoles = teamSource === 'builtin' ? builtinExperts : customRoleList;

	const modelOptions = useMemo(
		() =>
			modelEntries.map((model) => ({
				id: model.id,
				label: (model.displayName ?? '').trim() || model.requestName || model.id,
			})),
		[modelEntries]
	);
	const roleOptions = useMemo(
		() =>
			ROLE_IDS.map((roleId) => ({
				value: roleId,
				label: t(`settings.team.role.${roleId}`),
			})),
		[t]
	);
	const teamModelOptions = useMemo(
		() => [{ value: '', label: '—' }, ...modelOptions.map((item) => ({ value: item.id, label: item.label }))],
		[modelOptions]
	);
	const builtinGlobalModelLabel = useMemo(
		() => modelDisplayText(builtinGlobalModelId, modelEntries, modelProviders),
		[builtinGlobalModelId, modelEntries, modelProviders]
	);
	const builtinGlobalModelOptions = useMemo(
		() => [
			{ value: '', label: t('settings.team.builtinModelInheritSession') },
			...modelOptions.map((item) => ({ value: item.id, label: item.label })),
		],
		[modelOptions, t]
	);
	const builtinRoleFallbackLabel = useMemo(
		() =>
			builtinGlobalModelLabel
				? builtinGlobalModelLabel
				: t('settings.team.builtinModelInheritSession'),
		[builtinGlobalModelLabel, t]
	);
	const builtinRoleModelOptions = useMemo(
		() => [{ value: '', label: builtinRoleFallbackLabel }, ...modelOptions.map((item) => ({ value: item.id, label: item.label }))],
		[builtinRoleFallbackLabel, modelOptions]
	);
	const builtinOverrideCount = useMemo(
		() => builtinExperts.filter((role) => String(builtinExpertModelOverrides[role.id] ?? '').trim()).length,
		[builtinExpertModelOverrides, builtinExperts]
	);
	const builtinInheritedCount = Math.max(0, builtinExperts.length - builtinOverrideCount);
	const switchTeamSource = (nextSource: TeamSource) => {
		if (nextSource === teamSource) {
			return;
		}
		setRoleEditor(null);
		onChange({
			...value,
			source: nextSource,
			useDefaults: nextSource === 'builtin',
			experts:
				nextSource === 'custom'
					? experts.length > 0
						? experts.map((expert) => ({ ...expert }))
						: buildDefaultCustomTeamExperts()
					: experts.map((expert) => ({ ...expert })),
			...getTeamSourceDefaults(nextSource),
		});
	};

	const setNamedReviewer = (key: 'planReviewer' | 'deliveryReviewer', next: TeamExpertConfig | null) => {
		onChange({
			...value,
			[key]: next,
		});
	};

	const setBuiltinGlobalModel = (nextModelId: string) => {
		onChange({
			...value,
			builtinGlobalModelId: nextModelId || undefined,
		});
	};

	const setBuiltinRoleModel = (expertId: string, nextModelId: string) => {
		const nextOverrides = { ...(value.builtinExpertModelOverrides ?? {}) };
		if (nextModelId) {
			nextOverrides[expertId] = nextModelId;
		} else {
			delete nextOverrides[expertId];
		}
		onChange({
			...value,
			builtinExpertModelOverrides: Object.keys(nextOverrides).length > 0 ? nextOverrides : undefined,
		});
	};

	// 打开自定义角色编辑抽屉（新建或编辑）
	const openRoleEditor = (role: TeamExpertConfig, isNew: boolean) => {
		setRoleEditor({ target: 'custom', draft: { ...role }, isNew });
	};

	// 打开计划/交付审查员编辑抽屉
	const openReviewerEditor = (key: 'planReviewer' | 'deliveryReviewer', kind: 'plan' | 'delivery') => {
		const current = value[key] ?? newReviewer(kind);
		setRoleEditor({ target: key, draft: { ...current }, isNew: !value[key] });
	};

	// 更新抽屉内的角色草稿
	const patchRoleDraft = (patch: Partial<TeamExpertConfig>) => {
		setRoleEditor((prev) => (prev ? { ...prev, draft: { ...prev.draft, ...patch } } : prev));
	};

	// 关闭角色编辑抽屉（丢弃草稿）
	const closeRoleEditor = () => {
		setRoleEditor(null);
	};

	// 保存角色编辑抽屉：审查员写回对应字段，自定义角色插入或更新专家列表
	const saveRoleEditor = () => {
		if (!roleEditor) {
			return;
		}
		const { target, draft } = roleEditor;
		if (target === 'custom') {
			const isExisting = customRoleList.some((role) => role.id === draft.id);
			const nextExperts = isExisting
				? customRoleList.map((role) => (role.id === draft.id ? draft : role))
				: [...customRoleList, draft];
			onChange({
				...value,
				source: 'custom',
				useDefaults: false,
				experts: nextExperts,
			});
		} else {
			setNamedReviewer(target, draft);
		}
		setRoleEditor(null);
	};

	// 删除自定义角色（二次确认，避免误删已持久化的角色配置）
	const removeRole = (id: string) => {
		settingsOverlayConfirm({
			title: t('settings.team.removeRole'),
			content: t('common.confirmDelete'),
			okText: t('common.delete'),
			cancelText: t('common.cancel'),
			danger: true,
			onOk: () => {
				onChange({
					...value,
					source: 'custom',
					useDefaults: false,
					experts: customRoleList.filter((role) => role.id !== id),
				});
				setRoleEditor((prev) => (prev?.draft.id === id ? null : prev));
			},
		});
	};

	return (
		<div className="ref-settings-panel ref-settings-panel--team">
			<p className="ref-settings-lead">{t('settings.team.lead')}</p>
			<div className="ref-settings-team-shell">
				<section className="ref-settings-team-hero">
					<div>
						<div className="ref-settings-team-kicker">{t('settings.title.team')}</div>
						<h3 className="ref-settings-team-title">{t('settings.team.sourcesTitle')}</h3>
						<p className="ref-settings-team-subtitle">{t('settings.team.sourcesLead')}</p>
					</div>
					<div className="ref-settings-team-stats">
						<div className="ref-settings-team-stat">
							<span className="ref-settings-team-stat-label">{t('settings.team.activeSource')}</span>
							<strong>{t(`settings.team.source.${teamSource}`)}</strong>
						</div>
						<div className="ref-settings-team-stat">
							<span className="ref-settings-team-stat-label">{t('settings.team.availableRoles')}</span>
							<strong>{String(activeRoles.length)}</strong>
						</div>
					</div>
				</section>

				<section className="ref-settings-team-presets">
					{(['builtin', 'custom'] as TeamSource[]).map((source) => {
						const selected = teamSource === source;
						const roleCount = source === 'builtin' ? builtinExperts.length : customRoleList.length;
						return (
							<button
								key={source}
								type="button"
								className={`ref-settings-team-preset-card ${selected ? 'is-active' : ''}`}
								onClick={() => switchTeamSource(source)}
							>
								<div className="ref-settings-team-preset-head">
									<strong>{t(`settings.team.source.${source}`)}</strong>
									<span>{roleCount} roles</span>
								</div>
								<p>{t(`settings.team.source.${source}.description`)}</p>
							</button>
						);
					})}
				</section>
			</div>

			{teamSource === 'builtin' ? (
				<section className="ref-settings-team-section">
					<div className="ref-settings-team-shell ref-settings-team-shell--builtin">
						<div className="ref-settings-team-section-head">
							<div>
								<h3 className="ref-settings-team-section-title">{t('settings.team.builtinRosterTitle')}</h3>
								<p className="ref-settings-proxy-hint ref-settings-a-hint-tight">
									{builtinLeader
										? t('settings.team.builtinLeaderHint', { leader: builtinLeader.name })
										: t('settings.team.builtinLeaderFallback')}
								</p>
							</div>
							<div className="ref-settings-team-stat ref-settings-team-stat--repo">
								<span className="ref-settings-team-stat-label">{t('settings.team.builtinPath')}</span>
								<strong className="ref-settings-a-repo-path">
									{builtinCatalog?.repoPath ?? FALLBACK_BUILTIN_REPO_PATH}
								</strong>
							</div>
						</div>

						{builtinCatalog == null ? (
							<p className="ref-settings-proxy-hint">{t('settings.team.builtinLoading')}</p>
						) : null}

						{builtinCatalog?.ok === false ? (
							<p className="ref-settings-proxy-hint">
								{t('settings.team.builtinLoadError', { error: builtinCatalog.error })}
							</p>
						) : null}

						<div className="ref-settings-team-policy">
							<div className="ref-settings-team-policy-main">
								<div className="ref-settings-team-kicker">{t('settings.team.builtinModelsTitle')}</div>
								<h4 className="ref-settings-team-policy-title">{t('settings.team.builtinPolicyTitle')}</h4>
								<p className="ref-settings-team-policy-copy">{t('settings.team.builtinPolicyLead')}</p>
								<label className="ref-settings-field ref-settings-field--compact">
									<span>{t('settings.team.builtinGlobalModel')}</span>
									<VoidSelect
										variant="compact"
										ariaLabel={t('settings.team.builtinGlobalModel')}
										value={builtinGlobalModelId}
										onChange={(selected) => setBuiltinGlobalModel(selected || '')}
										options={builtinGlobalModelOptions}
									/>
								</label>
								<p className="ref-settings-team-policy-hint">{t('settings.team.builtinGlobalModelHint')}</p>
							</div>
							<div className="ref-settings-team-policy-side">
								<div className="ref-settings-team-policy-fact">
									<span>{t('settings.team.builtinGlobalModel')}</span>
									<strong>{builtinGlobalModelLabel ?? t('settings.team.builtinModelInheritSession')}</strong>
								</div>
								<div className="ref-settings-team-policy-pills">
									<span className="ref-settings-team-info-pill">
										{t('settings.team.builtinOverrideCount', { count: String(builtinOverrideCount) })}
									</span>
									<span className="ref-settings-team-info-pill">
										{t('settings.team.builtinInheritCount', { count: String(builtinInheritedCount) })}
									</span>
								</div>
								<p className="ref-settings-team-policy-hint">{t('settings.team.builtinRoleModelHint')}</p>
							</div>
						</div>

						<div className="ref-settings-team-section-head ref-settings-team-section-head--tight">
							<div>
								<h4 className="ref-settings-team-section-subtitle">{t('settings.team.builtinRoleOverridesTitle')}</h4>
								<p className="ref-settings-proxy-hint ref-settings-a-hint-tight4">
									{t('settings.team.builtinRoleOverridesLead')}
								</p>
							</div>
						</div>

						<div className="ref-settings-team-badges ref-settings-team-badges--builtin">
							{builtinExperts.map((role) => {
								const overrideModelId = builtinExpertModelOverrides[role.id] ?? '';
								const overrideModelLabel = modelDisplayText(overrideModelId, modelEntries, modelProviders);
								const effectiveModelText = overrideModelLabel ?? builtinGlobalModelLabel ?? t('settings.team.builtinModelInheritSession');
								const modelSourceText = builtinModelSourceText({
									overrideModelId,
									globalModelLabel: builtinGlobalModelLabel,
									t,
								});
								return (
									<article key={role.id} className="ref-settings-team-badge ref-settings-team-badge--builtin">
										<div className="ref-settings-team-badge-header">
											<h4 className="ref-settings-team-badge-name">{role.name}</h4>
											<span className="ref-settings-team-badge-role">{builtinRoleLabel(role, t)}</span>
										</div>
										<p className="ref-settings-team-badge-summary">{role.summary || role.assignmentKey}</p>
										<div className="ref-settings-team-badge-meta">
											<code className="ref-settings-team-badge-key">{role.assignmentKey}</code>
											<span className="ref-settings-team-badge-path">{role.sourceRelPath}</span>
										</div>
										<div className="ref-settings-team-model-card">
											<div className="ref-settings-team-model-card-head">
												<span className="ref-settings-team-model-card-label">
													{t('settings.team.builtinEffectiveModelLabel')}
												</span>
												<span className="ref-settings-team-model-source">{modelSourceText}</span>
											</div>
											<div className="ref-settings-team-model-card-value">{effectiveModelText}</div>
											<label className="ref-settings-field ref-settings-field--compact">
												<span>{t('settings.team.builtinRoleModel')}</span>
												<VoidSelect
													variant="compact"
													ariaLabel={`${role.name} ${t('settings.team.builtinRoleModel')}`}
													value={overrideModelId}
													onChange={(selected) => setBuiltinRoleModel(role.id, selected || '')}
													options={builtinRoleModelOptions}
												/>
											</label>
										</div>
									</article>
								);
							})}
						</div>
					</div>
				</section>
			) : (
				<>
					{customRoleList.length === 0 ? <p className="ref-settings-proxy-hint">{t('settings.team.empty')}</p> : null}
					<div className="ref-settings-team-badges">
						{customRoleList.map((role) => {
							const modelText = modelDisplayText(role.preferredModelId, modelEntries, modelProviders) ?? '—';

							return (
								<button
									key={role.id}
									type="button"
									className="ref-settings-team-badge"
									onClick={() => openRoleEditor(role, false)}
								>
									<div className="ref-settings-team-badge-header">
										<h4 className="ref-settings-team-badge-name">{role.name || t('settings.team.untitledRole')}</h4>
										<span className="ref-settings-team-badge-role">
											{t(`settings.team.role.${role.roleType}`) || role.roleType}
										</span>
									</div>
									<div className="ref-settings-team-badge-model">
										<svg
											width="14"
											height="14"
											viewBox="0 0 24 24"
											fill="none"
											stroke="currentColor"
											strokeWidth="2"
											strokeLinecap="round"
											strokeLinejoin="round"
										>
											<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path>
											<polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline>
											<line x1="12" y1="22.08" x2="12" y2="12"></line>
										</svg>
										<span className="ref-settings-a-model-ellipsis">{modelText}</span>
									</div>
									{!role.enabled && (
										<div className="ref-settings-a-disabled-mask">
											Disabled
										</div>
									)}
								</button>
							);
						})}
						<button
							type="button"
							className="ref-settings-team-badge is-add"
							onClick={() => openRoleEditor(newRole(), true)}
						>
							+ {t('settings.team.addRole')}
						</button>
					</div>
				</>
			)}

			<section className="ref-settings-team-section">
				<h3 className="ref-settings-team-section-title ref-settings-a-team-title-gap">{t('settings.team.reviewersTitle')}</h3>
				<div className="ref-settings-a-team-grid">
					{([
						{
							key: 'planReviewer' as const,
							kind: 'plan' as const,
							label: t('settings.team.planReviewer'),
							hint: t('settings.team.planReviewerHint'),
							value: value.planReviewer,
						},
						{
							key: 'deliveryReviewer' as const,
							kind: 'delivery' as const,
							label: t('settings.team.deliveryReviewer'),
							hint: t('settings.team.deliveryReviewerHint'),
							value: value.deliveryReviewer,
						},
					]).map((reviewerConfig) => (
						<div key={reviewerConfig.key} className="ref-settings-team-shell ref-settings-a-team-shell-pad">
							<div
								className={`ref-settings-a-team-head${
									reviewerConfig.value ? ' ref-settings-a-team-head-gap' : ''
								}`}
							>
								<div>
									<strong>{reviewerConfig.label}</strong>
									<p className="ref-settings-proxy-hint ref-settings-a-hint-tight">
										{reviewerConfig.value ? reviewerConfig.hint : t('settings.team.reviewerFallbackHint')}
									</p>
								</div>
								<label className="ref-settings-team-inline-check">
									<input
										type="checkbox"
										checked={Boolean(reviewerConfig.value)}
										onChange={(event) =>
											setNamedReviewer(
												reviewerConfig.key,
												event.target.checked ? reviewerConfig.value ?? newReviewer(reviewerConfig.kind) : null
											)
										}
									/>
									<span>{t('settings.team.customReviewerToggle')}</span>
								</label>
							</div>
							{reviewerConfig.value ? (
								<>
									{/* info 审查员摘要：编辑入口统一打开角色编辑抽屉 */}
									<div className="ref-settings-team-role-grid ref-settings-a-team-grid-gap">
										<div className="ref-settings-field ref-settings-field--compact">
											<span>{t('settings.team.roleName')}</span>
											<strong className="ref-settings-a-model-ellipsis">
												{reviewerConfig.value.name || t('settings.team.untitledRole')}
											</strong>
										</div>
										<div className="ref-settings-field ref-settings-field--compact">
											<span>{t('settings.team.model')}</span>
											<strong className="ref-settings-a-model-ellipsis">
												{modelDisplayText(
													reviewerConfig.value.preferredModelId,
													modelEntries,
													modelProviders
												) ?? '—'}
											</strong>
										</div>
										<div className="ref-settings-field ref-settings-field--compact ref-settings-a-span-all">
											<span>{t('settings.team.toolsCsv')}</span>
											<strong className="ref-settings-a-model-ellipsis">
												{(reviewerConfig.value.allowedTools ?? []).join(', ') || '—'}
											</strong>
										</div>
									</div>
									<div className="ref-settings-a-team-actions-right">
										<button
											type="button"
											className="ref-settings-add-model"
											onClick={() => openReviewerEditor(reviewerConfig.key, reviewerConfig.kind)}
										>
											{t('common.edit')}
										</button>
									</div>
								</>
							) : null}
						</div>
					))}
				</div>
			</section>

			{/* info 统一角色编辑抽屉：计划/交付审查员与自定义角色共用一套表单 */}
			<SettingsOverlayDrawer
				open={roleEditor !== null}
				width={520}
				title={roleEditor?.draft.name || t('settings.team.untitledRole')}
				onClose={closeRoleEditor}
				footer={
					roleEditor ? (
						<div className="ref-settings-a-team-actions">
							{roleEditor.target === 'custom' && !roleEditor.isNew ? (
								<button
									type="button"
									className="ref-settings-remove-model"
									onClick={() => removeRole(roleEditor.draft.id)}
								>
									{t('settings.team.removeRole')}
								</button>
							) : (
								<span />
							)}
							<div className="ref-settings-a-team-actions-right">
								<button type="button" className="ref-settings-remove-model" onClick={closeRoleEditor}>
									{t('common.cancel')}
								</button>
								<button type="button" className="ref-settings-add-model" onClick={saveRoleEditor}>
									{t('common.save')}
								</button>
							</div>
						</div>
					) : null
				}
			>
				{roleEditor ? (
					<>
						{roleEditor.target === 'custom' ? (
							<div className="ref-settings-team-role-head ref-settings-a-team-role-block">
								<div>
									<p>{roleEditor.draft.assignmentKey || roleEditor.draft.roleType}</p>
								</div>
								<label className="ref-settings-team-inline-check">
									<input
										type="checkbox"
										checked={roleEditor.draft.enabled !== false}
										onChange={(event) => patchRoleDraft({ enabled: event.target.checked })}
									/>
									<span>{t('settings.team.enabled')}</span>
								</label>
							</div>
						) : null}

						<div className="ref-settings-team-role-grid ref-settings-a-team-grid-gap">
							<label className="ref-settings-field ref-settings-field--compact">
								<span>{t('settings.team.roleName')}</span>
								<input
									value={roleEditor.draft.name}
									placeholder={t('settings.team.untitledRole')}
									onChange={(event) => patchRoleDraft({ name: event.target.value })}
								/>
							</label>
							{roleEditor.target === 'custom' ? (
								<label className="ref-settings-field ref-settings-field--compact">
									<span>{t('settings.team.roleType')}</span>
									<VoidSelect
										variant="compact"
										ariaLabel={t('settings.team.roleType')}
										value={roleEditor.draft.roleType}
										onChange={(nextValue) => patchRoleDraft({ roleType: nextValue as TeamRoleType })}
										options={roleOptions}
									/>
								</label>
							) : null}
							{roleEditor.target === 'custom' ? (
								<label className="ref-settings-field ref-settings-field--compact">
									<span>{t('settings.team.assignmentKey')}</span>
									<input
										value={roleEditor.draft.assignmentKey ?? ''}
										onChange={(event) => patchRoleDraft({ assignmentKey: event.target.value })}
									/>
								</label>
							) : null}
							<label className="ref-settings-field ref-settings-field--compact">
								<span>{t('settings.team.model')}</span>
								<VoidSelect
									variant="compact"
									ariaLabel={t('settings.team.model')}
									value={roleEditor.draft.preferredModelId ?? ''}
									onChange={(nextValue) => patchRoleDraft({ preferredModelId: nextValue || undefined })}
									options={teamSource === 'builtin' ? builtinRoleModelOptions : teamModelOptions}
								/>
							</label>
							<label className="ref-settings-field ref-settings-field--compact ref-settings-a-span-all">
								<span>{t('settings.team.toolsCsv')}</span>
								<input
									value={(roleEditor.draft.allowedTools ?? []).join(', ')}
									onChange={(event) =>
										patchRoleDraft({
											allowedTools: event.target.value
												.split(',')
												.map((item) => item.trim())
												.filter(Boolean),
										})
									}
								/>
							</label>
						</div>

						<label className="ref-settings-field">
							<span>{t('settings.team.prompt')}</span>
							<textarea
								className="ref-settings-models-search ref-settings-a-prompt-editor"
								value={roleEditor.draft.systemPrompt}
								onChange={(event) => patchRoleDraft({ systemPrompt: event.target.value })}
							/>
						</label>
					</>
				) : null}
			</SettingsOverlayDrawer>
		</div>
	);
}
