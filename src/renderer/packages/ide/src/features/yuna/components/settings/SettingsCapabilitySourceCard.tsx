/**
 * 能力源卡片：折叠展示单个来源的规则/技能/钩子/MCP/命令，并支持整源启停。
 */
import { Switch } from 'antd';
import {
	CAPABILITY_KINDS,
	type CapabilityAvailabilityState,
	type CapabilityKind,
	type CapabilitySourceEntryState,
	type CapabilitySourceId,
} from '../../../../../../../../shared/ide/capabilitySources';
import { useI18n } from '../../i18n';

interface Props {
	/** 来源标识 */
	sourceId: CapabilitySourceId;
	/** 来源是否启用 */
	enabled: boolean;
	/** 来源条目（RPC 已按覆盖表过滤） */
	entries: CapabilitySourceEntryState[];
	/** 来源可用性状态 */
	state: CapabilityAvailabilityState;
	/** 卡片是否展开 */
	expanded: boolean;
	/** 切换折叠状态 */
	onToggleExpanded: (source: CapabilitySourceId) => void;
	/** 切换来源启停 */
	onToggleEnabled: (source: CapabilitySourceId, enabled: boolean) => void;
}

/** 能力源卡片 */
export function SettingsCapabilitySourceCard(props: Props) {
	const {
		sourceId,
		enabled,
		entries,
		state,
		expanded,
		onToggleExpanded,
		onToggleEnabled,
	} = props;
	const { t } = useI18n();
	/** 卡片状态提示（禁用/不可用/未探测/探测失败） */
	const hints: Array<{ text: string; failed: boolean }> = [];
	if (!enabled) {
		hints.push({ text: t('settings.capabilities.sourceDisabled'), failed: false });
	} else if (state === 'unavailable') {
		hints.push({ text: t('settings.capabilities.state.unavailableHint'), failed: false });
	} else if (state === 'unprobed') {
		hints.push({ text: t('settings.capabilities.state.unprobedHint'), failed: false });
	} else if (state === 'probe_failed') {
		hints.push({ text: t('settings.capabilities.state.probeFailedHint'), failed: true });
	}

	return (
		<div className="ref-settings-agent-card ref-capability-source-card">
			<div className="ref-capability-source-head">
				<button
					type="button"
					className="ref-capability-source-toggle"
					aria-expanded={expanded}
					onClick={() => onToggleExpanded(sourceId)}
				>
					<span className="ref-capability-source-toggle-row">
						<svg
							className={`ref-capability-source-chevron${expanded ? ' is-open' : ''}`}
							width="12"
							height="12"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
							aria-hidden
						>
							<path d="m9 6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
						</svg>
						<span className="ref-settings-agent-card-title">
							{t(`settings.capabilities.source.${sourceId}`)}
						</span>
					</span>
					<span className="ref-capability-source-meta">
						<span className="ref-capability-source-meta-item">
							{t('settings.capabilities.count', { count: entries.length })}
						</span>
						<span
							className={
								state === 'probe_failed'
									? 'ref-capability-source-meta-item ref-settings-field-hint--error'
									: 'ref-capability-source-meta-item'
							}
						>
							{t(`settings.capabilities.state.${state}`)}
						</span>
					</span>
				</button>
				<Switch
					checked={enabled}
					aria-label={t('settings.capabilities.sourceEnabled')}
					onChange={(next) => onToggleEnabled(sourceId, next)}
				/>
			</div>
			{hints.length > 0 ? (
				<div className="ref-capability-source-hints">
					{hints.map((hint) => (
						<p
							key={hint.text}
							className={
								hint.failed
									? 'ref-settings-field-hint ref-settings-field-hint--error'
									: 'ref-settings-field-hint'
							}
						>
							{hint.text}
						</p>
					))}
				</div>
			) : null}
			{expanded ? (
				<div className="ref-capability-source-body">
					{enabled && state === 'available' && entries.length === 0 ? (
						<p className="ref-settings-field-hint">{t('settings.capabilities.empty')}</p>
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
												<span className="ref-capability-entry-desc">{entry.description}</span>
											) : null}
										</li>
									))}
								</ul>
							</div>
						);
					})}
				</div>
			) : null}
		</div>
	);
}
