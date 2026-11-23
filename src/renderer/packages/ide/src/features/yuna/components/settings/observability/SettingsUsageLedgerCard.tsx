/**
 * 用量账本范围统计卡：按周期读取持久账本聚合，展示模型/用途/side channel 维度。
 */

import { useCallback, useMemo, useState } from 'react';
import {
  USAGE_PERIODS,
  resolveUsagePeriodRange,
  type UsagePeriod,
} from '../../../../../../../../../shared/ide/usagePeriod';
import { useI18n } from '../../../i18n';
import { useObservabilityRpc } from '../../../../../../../../src/hooks/useObservabilityRpc';
import type { UsageJournalRangeData } from '../../../../../../../../src/services/observabilityService';
import type {
  UsageJournalSideChannelRow,
  UsageJournalTotals,
} from '../../../../../../../../../main/utils/aiRuntime/ide/stats/usageJournalAggregate';

/** 用量账本范围统计卡 */
export function SettingsUsageLedgerCard() {
  /** 国际化 */
  const { t, locale } = useI18n();
  /** 当前统计周期 */
  const [period, setPeriod] = useState<UsagePeriod>('month');
  /** 范围账本请求状态 */
  const { data, error, loading, run } = useObservabilityRpc<UsageJournalRangeData>({
    action: 'usageJournalRange',
  });

  /** 加载当前周期范围 */
  const handleLoad = useCallback(async () => {
    const { fromMs, toMs } = resolveUsagePeriodRange(period, new Date());
    await run({ fromMs, toMs });
  }, [period, run]);

  /** 聚合结果 */
  const aggregate = data?.aggregate ?? null;
  /** 总请求数 */
  const requests = aggregate?.total.requests ?? 0;

  /** 数字格式化 */
  const formatNumber = useCallback(
    (value: number) => value.toLocaleString(locale === 'zh-CN' ? 'zh-CN' : 'en-US'),
    [locale],
  );

  /** 成本格式化 */
  const formatCost = useCallback(
    (value: number) => value.toFixed(4),
    [],
  );

  /** 错误文案（区分配置原因） */
  const errorText = useMemo(() => {
    if (!error) {
      return '';
    }
    if (error.code === 'usage-statistics-disabled') {
      return t('settings.observability.usageDisabled');
    }
    if (error.code === 'usage-directory-missing') {
      return t('settings.observability.usageNoDirectory');
    }
    return `${t('settings.observability.failed')}: ${error.error}`;
  }, [error, t]);

  /** 合计行渲染 */
  const renderTotals = (totals: UsageJournalTotals) => (
    <>
      <td>{formatNumber(totals.requests)}</td>
      <td title={totals.totalTokens.toLocaleString()}>{formatNumber(totals.totalTokens)}</td>
      <td>{formatCost(totals.costTotal)}</td>
    </>
  );

  /** side channel 判定文案 */
  const decisionLabel = (row: UsageJournalSideChannelRow) =>
    row.decision ? t('settings.observability.decisionYes') : t('settings.observability.decisionNo');

  return (
    <div
      className="ref-settings-agent-card"
      data-testid="settings-usage-ledger-card"
      aria-busy={loading}
      aria-labelledby="settings-usage-ledger-title"
    >
      <div
        id="settings-usage-ledger-title"
        className="ref-settings-agent-card-title"
      >
        {t('settings.observability.usageTitle')}
      </div>
      <p className="ref-settings-agent-card-desc">{t('settings.observability.usageDesc')}</p>

      <div className="ref-settings-usage-toolbar">
        <div
          className="ref-settings-usage-seg"
          role="group"
          aria-label={t('settings.observability.periodGroup')}
        >
          {USAGE_PERIODS.map((item) => (
            <button
              key={item}
              type="button"
              className={period === item ? 'is-active' : ''}
              aria-pressed={period === item}
              onClick={() => setPeriod(item)}
            >
              {t(`settings.costStats.period.${item}`)}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="ref-settings-usage-refresh"
          disabled={loading}
          aria-label={
            loading
              ? t('settings.observability.loadingAria')
              : t('settings.observability.loadAria')
          }
          onClick={() => void handleLoad()}
        >
          {loading ? t('settings.observability.loading') : t('settings.observability.load')}
        </button>
      </div>

      {error ? (
        <div className="ref-settings-plugins-inline-error" role="alert">
          {errorText}
        </div>
      ) : null}

      {!error && aggregate && requests === 0 ? (
        <p className="ref-settings-field-hint" role="status">
          {t('settings.observability.usageEmpty')}
        </p>
      ) : null}

      {aggregate && requests > 0 ? (
        <>
          <div className="ref-settings-usage-kpis ref-settings-usage-kpis--ledger">
            <div>
              <div className="ref-settings-usage-kpi-label">{t('settings.observability.requests')}</div>
              <div className="ref-settings-usage-kpi-val">{formatNumber(aggregate.total.requests)}</div>
            </div>
            <div>
              <div className="ref-settings-usage-kpi-label">{t('settings.observability.tokens')}</div>
              <div className="ref-settings-usage-kpi-val">{formatNumber(aggregate.total.totalTokens)}</div>
            </div>
            <div>
              <div className="ref-settings-usage-kpi-label">{t('settings.observability.cost')}</div>
              <div className="ref-settings-usage-kpi-val">{formatCost(aggregate.total.costTotal)}</div>
            </div>
          </div>

          <section className="ref-settings-usage-section" aria-label={t('settings.observability.byModel')}>
            <h2 className="ref-settings-usage-h2">{t('settings.observability.byModel')}</h2>
            <div className="ref-settings-observability-table-scroll">
              <table
                className="ref-settings-usage-table"
                aria-label={t('settings.observability.byModel')}
              >
                <thead>
                  <tr>
                    <th scope="col">{t('settings.observability.model')}</th>
                    <th scope="col">{t('settings.observability.requests')}</th>
                    <th scope="col">{t('settings.observability.tokens')}</th>
                    <th scope="col">{t('settings.observability.cost')}</th>
                  </tr>
                </thead>
                <tbody>
                  {aggregate.byModel.map((row) => (
                    <tr key={`${row.modelId}-${row.providerId ?? ''}`}>
                      <td className="ref-settings-usage-mono" title={row.modelId}>
                        {row.modelId}
                      </td>
                      {renderTotals(row)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="ref-settings-usage-section" aria-label={t('settings.observability.byPurpose')}>
            <h2 className="ref-settings-usage-h2">{t('settings.observability.byPurpose')}</h2>
            <div className="ref-settings-observability-table-scroll">
              <table
                className="ref-settings-usage-table"
                aria-label={t('settings.observability.byPurpose')}
              >
                <thead>
                  <tr>
                    <th scope="col">{t('settings.observability.purpose')}</th>
                    <th scope="col">{t('settings.observability.requests')}</th>
                    <th scope="col">{t('settings.observability.tokens')}</th>
                    <th scope="col">{t('settings.observability.cost')}</th>
                  </tr>
                </thead>
                <tbody>
                  {aggregate.byPurpose.map((row) => (
                    <tr key={row.purpose}>
                      <td className="ref-settings-usage-mono" title={row.purpose}>
                        {row.purpose}
                      </td>
                      {renderTotals(row)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section
            className="ref-settings-usage-section"
            aria-label={t('settings.observability.bySideChannel')}
          >
            <h2 className="ref-settings-usage-h2">{t('settings.observability.bySideChannel')}</h2>
            <div className="ref-settings-observability-table-scroll">
              <table
                className="ref-settings-usage-table"
                aria-label={t('settings.observability.bySideChannel')}
              >
                <thead>
                  <tr>
                    <th scope="col">{t('settings.observability.category')}</th>
                    <th scope="col">{t('settings.observability.decision')}</th>
                    <th scope="col">{t('settings.observability.requests')}</th>
                    <th scope="col">{t('settings.observability.tokens')}</th>
                    <th scope="col">{t('settings.observability.cost')}</th>
                  </tr>
                </thead>
                <tbody>
                  {aggregate.bySideChannel.map((row) => (
                    <tr key={`${row.category}-${row.decision ? '1' : '0'}`}>
                      <td className="ref-settings-usage-mono" title={row.category}>
                        {row.category}
                      </td>
                      <td>{decisionLabel(row)}</td>
                      {renderTotals(row)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
