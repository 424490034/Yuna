import { useMemo } from 'react';
import { useI18n } from '../../i18n';
import type { TFunction } from '../../i18n';
import type {
	PerfWatchdogDimensionView,
	PerfWatchdogMetricView,
	PerfWatchdogSnapshotView,
} from '../../types/perfWatchdogTypes';
import {
	MAX_DIMENSION_ROWS,
	METRIC_LABEL_KEYS,
	formatMetricValue,
	formatTime,
	isSampleSufficient,
	meterLevel,
	usageRatio,
} from '../../utils/perfDiagnosticsFormat';

/** 单行指标展示 */
function MetricRow({
	row,
	label,
	isDimension,
	t,
}: {
	row: PerfWatchdogMetricView | PerfWatchdogDimensionView;
	label: string;
	isDimension: boolean;
	t: TFunction;
}) {
	const level = meterLevel(row);
	// info 小样本（P95 不足 20 个）只显示「观察中」，不直接当成可靠告警
	const sampleSufficient = isSampleSufficient(row);
	const statusClass = !sampleSufficient ? 'is-observing' : row.exceeded ? 'is-alert' : 'is-ok';
	const statusText = !sampleSufficient
		? t('settings.diagnostics.perfStatusObserving')
		: row.exceeded
			? t('settings.diagnostics.perfStatusAlert')
			: t('settings.diagnostics.perfStatusOk');
	return (
		<tr>
			<td>
				<span className={`ref-settings-perf-name${isDimension ? ' is-dimension' : ''}`}>
					{label}
				</span>
			</td>
			<td>{row.mode === 'p95' ? 'P95' : t('settings.diagnostics.perfModeLatest')}</td>
			<td className="ref-settings-usage-mono">{formatMetricValue(row.p95, row.unit)}</td>
			<td className="ref-settings-usage-mono">{formatMetricValue(row.latest, row.unit)}</td>
			<td className="ref-settings-usage-mono">{formatMetricValue(row.limit, row.unit)}</td>
			<td
				className="ref-settings-usage-mono"
				title={
					row.lastSampleAt
						? t('settings.diagnostics.perfLastSampleAt', { time: formatTime(row.lastSampleAt) })
						: undefined
				}
			>
				{row.count}
			</td>
			<td className="ref-settings-usage-mono">{row.slowSampleCount ?? 0}</td>
			<td className="ref-settings-usage-mono">{row.suppressed}</td>
			<td>
				<span className={`ref-settings-perf-status ${statusClass}`}>
					{statusText}
				</span>
			</td>
			<td>
				<span className="ref-settings-perf-meter" aria-hidden="true">
					<span className={`ref-settings-perf-meter-fill is-lv${level}`} />
				</span>
			</td>
		</tr>
	);
}

/** 指标表格（总览 + 分维） */
function PerfMetricTable({
	overview,
	dimensions,
	t,
}: {
	overview: PerfWatchdogMetricView[];
	dimensions: PerfWatchdogDimensionView[];
	t: TFunction;
}) {
	return (
		<div className="ref-settings-usage-table-wrap">
			<table className="ref-settings-usage-table ref-settings-perf-table">
				<thead>
					<tr>
						<th>{t('settings.diagnostics.perfColumnMetric')}</th>
						<th>{t('settings.diagnostics.perfColumnMode')}</th>
						<th>{t('settings.diagnostics.perfColumnP95')}</th>
						<th>{t('settings.diagnostics.perfColumnLatest')}</th>
						<th>{t('settings.diagnostics.perfColumnThreshold')}</th>
						<th>{t('settings.diagnostics.perfColumnSamples')}</th>
						<th>{t('settings.diagnostics.perfColumnSlow')}</th>
						<th>{t('settings.diagnostics.perfColumnSuppressed')}</th>
						<th>{t('settings.diagnostics.perfColumnStatus')}</th>
						<th>{t('settings.diagnostics.perfColumnMeter')}</th>
					</tr>
				</thead>
				<tbody>
					<tr className="ref-settings-perf-group">
						<th colSpan={10}>{t('settings.diagnostics.perfOverviewTitle')}</th>
					</tr>
					{overview.map((row) => (
						<MetricRow
							key={row.metric}
							row={row}
							isDimension={false}
							label={
								METRIC_LABEL_KEYS[row.metric]
									? t(METRIC_LABEL_KEYS[row.metric])
									: row.metric
							}
							t={t}
						/>
					))}
					{dimensions.length > 0 ? (
						<>
							<tr className="ref-settings-perf-group">
								<th colSpan={10}>{t('settings.diagnostics.perfDimensionsTitle')}</th>
							</tr>
							{dimensions.map((row) => (
								<MetricRow
									key={row.dimension}
									row={row}
									isDimension
									label={row.dimension}
									t={t}
								/>
							))}
						</>
					) : null}
				</tbody>
			</table>
		</div>
	);
}

/** 最近告警列表 */
function PerfRecentAlerts({ snapshot }: { snapshot: PerfWatchdogSnapshotView }) {
	const { t } = useI18n();
	if (snapshot.recentAlerts.length === 0) {
		return (
			<>
				<h3 className="ref-settings-perf-subtitle">
					{t('settings.diagnostics.perfRecentAlertsTitle')}
				</h3>
				<p className="ref-settings-usage-muted">{t('settings.diagnostics.perfNoAlerts')}</p>
			</>
		);
	}
	return (
		<>
			<h3 className="ref-settings-perf-subtitle">
				{t('settings.diagnostics.perfRecentAlertsTitle')}
			</h3>
			<ul className="ref-settings-perf-alerts">
				{snapshot.recentAlerts.map((alert, index) => (
					<li
						key={`${alert.at}-${alert.metric}-${alert.dimension ?? ''}-${index}`}
						className={alert.severity === 'critical' ? 'is-critical' : 'is-warn'}
					>
						<span className="ref-settings-perf-alert-time">{formatTime(alert.at)}</span>
						<span className="ref-settings-perf-alert-text">{alert.message}</span>
					</li>
				))}
			</ul>
		</>
	);
}

/** 冷却期内的抑制明细（次数、时间、对象可查） */
function PerfRecentSuppressions({ snapshot }: { snapshot: PerfWatchdogSnapshotView }) {
	const { t } = useI18n();
	const items = snapshot.recentSuppressions ?? [];
	if (items.length === 0) {
		return (
			<>
				<h3 className="ref-settings-perf-subtitle">
					{t('settings.diagnostics.perfRecentSuppressionsTitle')}
				</h3>
				<p className="ref-settings-usage-muted">
					{t('settings.diagnostics.perfNoSuppressions')}
				</p>
			</>
		);
	}
	return (
		<>
			<h3 className="ref-settings-perf-subtitle">
				{t('settings.diagnostics.perfRecentSuppressionsTitle')}
			</h3>
			<ul className="ref-settings-perf-alerts">
				{items.map((event, index) => (
					<li key={`${event.at}-${event.metric}-${event.dimension ?? ''}-${index}`} className="is-warn">
						<span className="ref-settings-perf-alert-time">{formatTime(event.at)}</span>
						<span className="ref-settings-perf-alert-text">
							{`${event.metric}${event.dimension ? ` ${event.dimension}` : ''} `}
							{formatMetricValue(event.value, event.unit)} &gt;{' '}
							{formatMetricValue(event.threshold, event.unit)}
						</span>
					</li>
				))}
			</ul>
		</>
	);
}

/** 看门狗快照展示（纯展示，便于状态测试） */
export function PerfWatchdogView({
	snapshot,
	loading,
	error,
	onRefresh,
	exporting = null,
	onExport,
}: {
	snapshot: PerfWatchdogSnapshotView | null;
	loading: boolean;
	error: string | null;
	onRefresh: () => void;
	/** 正在导出的格式（禁用防重复触发） */
	exporting?: 'json' | 'csv' | null;
	/** 导出原始采样（缺省不显示导出按钮） */
	onExport?: (format: 'json' | 'csv') => void;
}) {
	const { t } = useI18n();
	const { overview, dimensions, hasSamples } = useMemo(() => {
		if (!snapshot) {
			return { overview: [], dimensions: [], hasSamples: false };
		}
		const overviewRows = Object.values(snapshot.metrics).filter((row) => row.count > 0);
		const dimensionRows = Object.values(snapshot.dimensions)
			.filter((row) => row.count > 0)
			.sort((left, right) => usageRatio(right) - usageRatio(left))
			.slice(0, MAX_DIMENSION_ROWS);
		return {
			overview: overviewRows,
			dimensions: dimensionRows,
			hasSamples: overviewRows.length > 0 || dimensionRows.length > 0,
		};
	}, [snapshot]);

	return (
		<section
			className="ref-settings-usage-section ref-settings-perf"
			aria-label={t('settings.diagnostics.perfTitle')}
		>
			<div className="ref-settings-perf-head">
				<h2 className="ref-settings-usage-h2">{t('settings.diagnostics.perfTitle')}</h2>
				<button
					type="button"
					className="ref-settings-usage-refresh"
					onClick={onRefresh}
					disabled={loading}
				>
					{loading
						? t('settings.diagnostics.perfLoading')
						: t('settings.diagnostics.perfRefresh')}
				</button>
				{onExport ? (
					<>
						<button
							type="button"
							className="ref-settings-usage-refresh"
							onClick={() => onExport('json')}
							disabled={exporting !== null}
							aria-busy={exporting === 'json'}
						>
							{exporting === 'json'
								? t('settings.diagnostics.perfExporting')
								: t('settings.diagnostics.perfExportJson')}
						</button>
						<button
							type="button"
							className="ref-settings-usage-refresh"
							onClick={() => onExport('csv')}
							disabled={exporting !== null}
							aria-busy={exporting === 'csv'}
						>
							{exporting === 'csv'
								? t('settings.diagnostics.perfExporting')
								: t('settings.diagnostics.perfExportCsv')}
						</button>
					</>
				) : null}
			</div>
			<p className="ref-settings-usage-muted">{t('settings.diagnostics.perfLead')}</p>

			{error ? (
				<p className="ref-settings-perf-error">
					{t('settings.diagnostics.perfError', { message: error })}
				</p>
			) : !snapshot ? (
				<p className="ref-settings-perf-empty">{t('settings.diagnostics.perfLoading')}</p>
			) : !hasSamples ? (
				<p className="ref-settings-perf-empty">{t('settings.diagnostics.perfEmpty')}</p>
			) : (
				<>
					<p className="ref-settings-perf-meta">
						<span>
							{t('settings.diagnostics.perfCapturedAt', {
								time: formatTime(snapshot.capturedAt),
							})}
						</span>
						<span>
							{t('settings.diagnostics.perfCooldown', {
								seconds: String(Math.round(snapshot.cooldownMs / 1000)),
							})}
						</span>
						{snapshot.windowCapacity ? (
							<span>
								{t('settings.diagnostics.perfWindowCapacity', {
									count: snapshot.windowCapacity,
								})}
							</span>
						) : null}
					</p>
					<PerfMetricTable overview={overview} dimensions={dimensions} t={t} />
					<PerfRecentAlerts snapshot={snapshot} />
					<PerfRecentSuppressions snapshot={snapshot} />
				</>
			)}
		</section>
	);
}
