/**
 * 能力源面板：按来源列出规则/技能/钩子/MCP/命令，并支持整源启停。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Switch } from 'antd';
import type { AgentCustomization } from '../../types/agentSettingsTypes';
import {
	CAPABILITY_KINDS,
	CAPABILITY_SOURCE_IDS,
	isCapabilitySourceEnabled,
	normalizeCapabilitySourceOverrides,
	type CapabilityKind,
	type CapabilitySourceGroup,
} from '../../../../../../../../shared/ide/capabilitySources';
import { useEcosystemRpc } from '../../apis/ecosystem';
import { useI18n } from '../../i18n';

type Props = {
	value: AgentCustomization;
	onChange: (next: AgentCustomization) => void;
};

/** 生成某来源的启停覆盖 */
function withSourceEnabled(
	value: AgentCustomization,
	source: CapabilitySourceGroup['source'],
	enabled: boolean,
): AgentCustomization {
	const current = normalizeCapabilitySourceOverrides(value.capabilitySourceOverrides);
	return {
		...value,
		capabilitySourceOverrides: { ...current, [source]: enabled },
	};
}

/** 能力源面板 */
export function SettingsCapabilitySourcesPanel({ value, onChange }: Props) {
	const { t } = useI18n();
	const { data, loading, error, call } = useEcosystemRpc();
	const [actionError, setActionError] = useState<string | null>(null);

	/** 加载能力源快照 */
	const refresh = useCallback(async () => {
		setActionError(null);
		try {
			const response = await call('getState');
			if (response.ok === false) {
				setActionError(response.error ?? t('settings.capabilities.failed', { reason: '' }));
			}
		} catch (reason) {
			setActionError(
				t('settings.capabilities.failed', {
					reason: reason instanceof Error ? reason.message : String(reason),
				}),
			);
		}
	}, [call, t]);

	useEffect(() => {
		void refresh();
	}, [refresh]);

	/** 当前覆盖表 */
	const overrides = useMemo(
		() => normalizeCapabilitySourceOverrides(value.capabilitySourceOverrides),
		[value.capabilitySourceOverrides],
	);

	/** 每个来源的条目（RPC 已按覆盖表过滤掉禁用来源） */
	const groups = useMemo<CapabilitySourceGroup[]>(
		() => data?.capabilitySources?.groups ?? [],
		[data],
	);

	/** 切换来源启停 */
	const toggleSource = useCallback(
		(source: CapabilitySourceGroup['source'], enabled: boolean) => {
			onChange(withSourceEnabled(value, source, enabled));
		},
		[onChange, value],
	);

	const errorText =
		actionError ??
		(error instanceof Error ? error.message : error ? String(error) : null);

	return (
		<div className="ref-settings-panel">
			<section className="ref-settings-section">
				<div className="ref-settings-provider-group-head">
					<div className="ref-settings-provider-group-title-wrap">
						<h3 className="ref-settings-provider-group-title">
							{t('settings.title.capabilities')}
						</h3>
					</div>
					<Button size="small" loading={loading} onClick={() => void refresh()}>
						{t('settings.capabilities.refresh')}
					</Button>
				</div>
				<p className="ref-settings-capability-group-desc">
					{t('settings.capabilities.lead')}
				</p>
				{errorText ? (
					<p className="ref-settings-field-hint ref-settings-field-hint--error" role="alert">
						{errorText}
					</p>
				) : null}
				{loading && groups.length === 0 ? (
					<p className="ref-settings-field-hint">{t('settings.capabilities.loading')}</p>
				) : null}
				<div className="ref-capability-source-list">
					{CAPABILITY_SOURCE_IDS.map((sourceId) => {
						const group = groups.find((item) => item.source === sourceId);
						const enabled = isCapabilitySourceEnabled(overrides, sourceId);
						const entries = group?.entries ?? [];
						return (
							<div key={sourceId} className="ref-settings-agent-card ref-capability-source-card">
								<div className="ref-capability-source-head">
									<div className="ref-capability-source-title">
										<span className="ref-settings-agent-card-title">
											{t(`settings.capabilities.source.${sourceId}`)}
										</span>
										<span className="ref-settings-field-hint">
											{t('settings.capabilities.count', { count: entries.length })}
										</span>
									</div>
									<Switch
										checked={enabled}
										aria-label={t('settings.capabilities.sourceEnabled')}
										onChange={(next) => toggleSource(sourceId, next)}
									/>
								</div>
								{enabled ? null : (
									<p className="ref-settings-field-hint">
										{t('settings.capabilities.sourceDisabled')}
									</p>
								)}
								{enabled && entries.length === 0 ? (
									<p className="ref-settings-field-hint">
										{t('settings.capabilities.empty')}
									</p>
								) : null}
								{CAPABILITY_KINDS.map((kind: CapabilityKind) => {
									const kindEntries = entries.filter((entry) => entry.kind === kind);
									if (kindEntries.length === 0) {
										return null;
									}
									return (
										<div key={`${sourceId}:${kind}`} className="ref-capability-kind-block">
											<div className="ref-capability-kind-title">
												{t(`settings.capabilities.kind.${kind}`)}
											</div>
											<ul className="ref-capability-entry-list">
												{kindEntries.map((entry) => (
													<li
														key={`${sourceId}:${kind}:${entry.name}:${entry.path ?? ''}`}
														className="ref-capability-entry"
														title={entry.path ?? entry.name}
													>
														<span className="ref-capability-entry-name">{entry.name}</span>
														{entry.description ? (
															<span className="ref-capability-entry-desc">
																{entry.description}
															</span>
														) : null}
													</li>
												))}
											</ul>
										</div>
									);
								})}
							</div>
						);
					})}
				</div>
			</section>
		</div>
	);
}
