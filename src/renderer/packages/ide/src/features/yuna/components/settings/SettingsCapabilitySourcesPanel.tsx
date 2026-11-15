/**
 * 能力源面板：按来源折叠展示规则/技能/钩子/MCP/命令，并支持整源启停。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from 'antd';
import type { AgentCustomization } from '../../types/agentSettingsTypes';
import {
	CAPABILITY_SOURCE_IDS,
	isCapabilitySourceEnabled,
	normalizeCapabilitySourceOverrides,
	type CapabilityAvailabilityState,
	type CapabilitySourceGroup,
	type CapabilitySourceId,
} from '../../../../../../../../shared/ide/capabilitySources';
import { useEcosystemRpc } from '../../apis/ecosystem';
import { useI18n } from '../../i18n';
import { SettingsCapabilitySourceCard } from './SettingsCapabilitySourceCard';

type Props = {
	/** 当前智能体配置 */
	value: AgentCustomization;
	/** 配置变更 */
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
	/** 已展开的来源卡片（默认全部折叠） */
	const [expandedSources, setExpandedSources] = useState<ReadonlySet<CapabilitySourceId>>(
		() => new Set<CapabilitySourceId>(),
	);

	/** 当前覆盖表 */
	const overrides = useMemo(
		() => normalizeCapabilitySourceOverrides(value.capabilitySourceOverrides),
		[value.capabilitySourceOverrides],
	);

	/** 覆盖表版本键：仅在启停实际变化时触发快照重拉 */
	const overridesKey = useMemo(
		() =>
			CAPABILITY_SOURCE_IDS.map(
				(source) => `${source}:${isCapabilitySourceEnabled(overrides, source) ? 1 : 0}`,
			).join('|'),
		[overrides],
	);

	/** 最新覆盖表（重拉时读取，避免以覆盖表对象作为回调依赖） */
	const overridesRef = useRef(overrides);
	overridesRef.current = overrides;

	/** 加载能力源快照（带上当前覆盖表，启停后立即按新状态取数） */
	const refresh = useCallback(async () => {
		setActionError(null);
		try {
			const response = await call('getState', {
				capabilitySourceOverrides: overridesRef.current,
			});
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
	}, [refresh, overridesKey]);

	/** 每个来源的条目（RPC 已按覆盖表过滤掉禁用来源） */
	const groups = useMemo<CapabilitySourceGroup[]>(
		() => data?.capabilitySources?.groups ?? [],
		[data],
	);

	/** 各来源可用性四态（旧快照缺失时按启停兜底推断） */
	const availability = useMemo(() => data?.capabilitySources?.availability, [data]);

	/** 切换来源启停 */
	const toggleSource = useCallback(
		(source: CapabilitySourceGroup['source'], enabled: boolean) => {
			onChange(withSourceEnabled(value, source, enabled));
		},
		[onChange, value],
	);

	/** 切换来源卡片折叠状态 */
	const toggleExpanded = useCallback((source: CapabilitySourceId) => {
		setExpandedSources((prev) => {
			const next = new Set(prev);
			if (next.has(source)) {
				next.delete(source);
			} else {
				next.add(source);
			}
			return next;
		});
	}, []);

	const errorText =
		actionError ?? (error instanceof Error ? error.message : error ? String(error) : null);

	return (
		<div className="ref-settings-panel">
			<section className="ref-settings-section ref-settings-section--flush">
				<div className="ref-settings-provider-group-head">
					<p className="ref-settings-capability-group-desc">{t('settings.capabilities.lead')}</p>
					<Button size="small" loading={loading} onClick={() => void refresh()}>
						{t('settings.capabilities.refresh')}
					</Button>
				</div>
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
						const state: CapabilityAvailabilityState =
							availability?.[sourceId] ?? (enabled ? 'unprobed' : 'unavailable');
						return (
							<SettingsCapabilitySourceCard
								key={sourceId}
								sourceId={sourceId}
								enabled={enabled}
								entries={group?.entries ?? []}
								state={state}
								expanded={expandedSources.has(sourceId)}
								onToggleExpanded={toggleExpanded}
								onToggleEnabled={toggleSource}
							/>
						);
					})}
				</div>
			</section>
		</div>
	);
}
