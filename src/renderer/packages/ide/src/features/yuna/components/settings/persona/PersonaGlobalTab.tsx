/**
 * 人设页「全局」Tab：人设库、启停、全局生效、工作区命中与总开关。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PersonaApplyScopes, PersonaSummary } from '../../../../../../../../../shared/ide/personaSettings';
import { useI18n } from '../../../i18n';
import { useAgentPersonas } from '../../../hooks/useAgentPersonas';
import { settingsOverlayConfirm } from '../SettingsOverlayShells';

/** 默认人设标识（与主进程一致） */
const DEFAULT_PERSONA_ID = 'default';

interface Props {
	/** yunaShell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 当前选中人设 */
	selectedId: string;
	/** 选择人设 */
	onSelect: (id: string) => void;
	/** 编辑人设 */
	onEdit: (id: string) => void;
	/** 外部变更令牌（配置页导入/转换后刷新列表） */
	refreshToken?: number;
	/** 变更后通知外层（刷新全局切换器与其它 Tab） */
	onChanged?: () => void;
}

/** 人设来源文案 */
function sourceKey(source: PersonaSummary['source']): string {
	return `persona.source.${source}`;
}

/**
 * 全局人设库面板
 */
export function PersonaGlobalTab({ shell, selectedId, onSelect, onEdit, refreshToken, onChanged }: Props) {
	const { t } = useI18n();
	const personas = useAgentPersonas(shell);
	const [busyId, setBusyId] = useState('');
	const [creating, setCreating] = useState(false);
	const [switching, setSwitching] = useState('');
	const registry = personas.registry;
	const list = useMemo(
		() =>
			(registry?.personas ?? []).filter(
				(item) => !item.libraryId && item.source !== 'card',
			),
		[registry],
	);

	// info 外部变更令牌变化时刷新列表
	const refresh = personas.refresh;
	useEffect(() => {
		if (refreshToken && refreshToken > 0) {
			void refresh();
		}
	}, [refreshToken, refresh]);

	// info 列表就绪后默认选中当前生效人设（库人设不进入主库列表）
	useEffect(() => {
		const selectedInList = selectedId ? list.some((item) => item.id === selectedId) : false;
		if (!selectedInList) {
			const fallback = list.find((item) => item.id === personas.effectivePersonaId) ?? list[0];
			onSelect(fallback?.id ?? '');
		}
	}, [selectedId, list, personas.effectivePersonaId, onSelect]);

	/** 创建人设（默认停用，创建后进入配置） */
	const handleCreate = useCallback(async (): Promise<void> => {
		if (creating) {
			return;
		}
		setCreating(true);
		try {
			const created = await personas.createPersona();
			if (created) {
				onSelect(created.id);
				onEdit(created.id);
			}
		} finally {
			setCreating(false);
		}
	}, [creating, onEdit, onSelect, personas]);

	/** 执行单行人设操作（带 loading 串行；成功后通知外层同步切换器） */
	const runRowAction = useCallback(
		async (id: string, action: () => Promise<boolean>): Promise<void> => {
			if (busyId) {
				return;
			}
			setBusyId(id);
			try {
				const ok = await action();
				if (ok) {
					onChanged?.();
				}
			} finally {
				setBusyId('');
			}
		},
		[busyId, onChanged],
	);

	/** 切换总开关 */
	const handleToggle = useCallback(
		async (key: 'stCompatEnabled', next: boolean): Promise<void> => {
			if (switching || !registry) {
				return;
			}
			setSwitching(key);
			try {
				await personas.setStCompat(next);
				onChanged?.();
			} finally {
				setSwitching('');
			}
		},
		[personas, registry, switching, onChanged],
	);

	/** 切换人设适用范围（任一勾选变化即落库） */
	const handleScopeToggle = useCallback(
		async (key: keyof PersonaApplyScopes, next: boolean): Promise<void> => {
			if (!registry) {
				return;
			}
			setSwitching(`scope-${key}`);
			try {
				await personas.setApplyScopes({
					...(registry.applyScopes ?? { ide: true, harness: true, runtimes: false }),
					[key]: next,
				});
				onChanged?.();
			} finally {
				setSwitching('');
			}
		},
		[personas, registry, onChanged],
	);

	return (
		<div className="ref-settings-panel ref-settings-panel--agent">
			<div className="ref-settings-agent-card ref-settings-agent-card--behavior">
				<div className="ref-settings-agent-card-title">{t('persona.globalTitle')}</div>
				<p className="ref-settings-agent-card-desc ref-settings-a-desc-block">
					{t('persona.globalDesc')}
				</p>

				<div className="ref-persona-toolbar">
					<button
						type="button"
						className="ref-settings-agent-new-btn ref-settings-agent-new-btn--emph"
						disabled={creating || !shell}
						onClick={() => void handleCreate()}
					>
						{creating ? t('persona.loading') : t('persona.create')}
					</button>
				</div>

				{personas.error ? <p className="ref-persona-error">{t('persona.loadFailed')}</p> : null}

				<div className="ref-persona-list">
					{list.length === 0 ? (
						<p className="ref-settings-agent-card-desc">{t('persona.listEmpty')}</p>
					) : (
						list.map((persona) => {
							const isActive = registry?.activePersonaId === persona.id;
							const isWorkspace = personas.matchedBy === 'workspace' && personas.effectivePersonaId === persona.id;
							const isDefault = persona.id === DEFAULT_PERSONA_ID;
							const rowBusy = busyId === persona.id;
							return (
								<div
									key={persona.id}
									className={`ref-mcp-server-row ${persona.enabled ? '' : 'ref-mcp-server-row--disabled'}`}
								>
									<div className="ref-mcp-server-head">
										<div className="ref-mcp-server-info">
											<div className="ref-mcp-server-name">{persona.name}</div>
											<div className="ref-persona-row-meta">
												<span className="ref-persona-badge">{t(sourceKey(persona.source))}</span>
												<span className={`ref-persona-badge ${persona.enabled ? '' : 'ref-persona-badge--disabled'}`}>
													{persona.enabled ? t('persona.enabled') : t('persona.disabled')}
												</span>
												{isActive ? (
													<span className="ref-persona-badge ref-persona-badge--active">{t('persona.active')}</span>
												) : null}
												{isWorkspace ? (
													<span className="ref-persona-badge ref-persona-badge--active">{t('persona.workspaceActive')}</span>
												) : null}
											</div>
										</div>
										<div className="ref-mcp-server-actions">
											<button
												type="button"
												className="ref-settings-agent-new-btn"
												disabled={rowBusy || isDefault}
												onClick={() =>
													void runRowAction(persona.id, () =>
														personas.setEnabled(persona.id, !persona.enabled),
													)
												}
											>
												{persona.enabled ? t('persona.disable') : t('persona.enable')}
											</button>
											<button
												type="button"
												className="ref-settings-agent-new-btn"
												disabled={rowBusy || !persona.enabled || isActive}
												onClick={() =>
													void runRowAction(persona.id, () => personas.setActive(persona.id))
												}
											>
												{t('persona.setActive')}
											</button>
											<button
												type="button"
												className="ref-settings-agent-new-btn"
												onClick={() => {
													onSelect(persona.id);
													onEdit(persona.id);
												}}
											>
												{t('persona.edit')}
											</button>
											<button
												type="button"
												className="ref-settings-agent-new-btn"
												disabled={rowBusy || isDefault}
												onClick={() => {
													// info 删除确认走设置页统一确认框，避免阻塞式 window.confirm 冻结渲染进程
													settingsOverlayConfirm({
														title: t('persona.deleteConfirm'),
														okText: t('persona.delete'),
														cancelText: t('common.cancel'),
														danger: true,
														onOk: () =>
															runRowAction(persona.id, () =>
																personas.deletePersona(persona.id),
															),
													});
												}}
											>
												{t('persona.delete')}
											</button>
										</div>
									</div>
								</div>
							);
						})
					)}
				</div>

				<div className="ref-settings-field ref-settings-field--toggle">
					<span>{t('persona.stCompat')}</span>
					<button
						type="button"
						className={`ref-settings-toggle ${registry?.stCompatEnabled ? 'is-on' : ''}`}
						role="switch"
						aria-checked={registry?.stCompatEnabled === true}
						disabled={switching === 'stCompatEnabled'}
						onClick={() => void handleToggle('stCompatEnabled', !registry?.stCompatEnabled)}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
					<p className="ref-settings-field-hint">{t('persona.stCompatHint')}</p>
				</div>

				{/* 适用范围：勾选哪些会话/运行时读取当前生效人设（默认 IDE 与 Harness 都适用） */}
				<div className="ref-settings-field ref-settings-field--toggle">
					<span>{t('persona.applyScopes')}</span>
					<div className="ref-persona-scope-row" role="group" aria-label={t('persona.applyScopes')}>
						{(
							[
								['ide', 'persona.applyScopeIde'],
								['harness', 'persona.applyScopeHarness'],
								['runtimes', 'persona.applyScopeRuntimes'],
							] as Array<[keyof PersonaApplyScopes, string]>
						).map(([key, labelKey]) => (
							<label key={key} className="ref-persona-scope-item">
								<input
									type="checkbox"
									checked={registry?.applyScopes?.[key] === true}
									disabled={switching === `scope-${key}`}
									onChange={(e) => void handleScopeToggle(key, e.target.checked)}
								/>
								<span>{t(labelKey)}</span>
							</label>
						))}
					</div>
					<p className="ref-settings-field-hint">{t('persona.applyScopesHint')}</p>
				</div>
			</div>
		</div>
	);
}
