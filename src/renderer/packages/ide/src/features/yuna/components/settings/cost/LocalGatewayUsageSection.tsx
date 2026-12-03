// info 消耗统计「本地模型网关用量」分区：按网关 → 模型汇总外部客户端调用

import { Fragment, useMemo } from 'react';

import { useI18n } from '../../../i18n';
import type {
  CostDashboardData,
  CostDashboardDetailRow,
  CostTokenBuckets,
} from '../../../types/costDashboard';
import { formatCostMoney, formatCostTokens } from './costDashboardFormat';

// info 分区入参
export interface LocalGatewayUsageSectionProps {
  // info 消耗统计数据
  data: CostDashboardData;
  // info 模型展示名映射
  modelLabel: (modelId: string, providerId: string) => string;
  // info 提供商展示名映射
  providerLabel: (providerId: string) => string;
}

// info 汇总快照
interface UsageAggregate {
  // info 费用合计（全局币种）
  total: number;
  // info token 分项
  tokens: CostTokenBuckets;
  // info 请求数
  turnCount: number;
}

// info 模型汇总
interface ModelAggregate {
  // info provider key
  providerId: string;
  // info 模型 id
  modelId: string;
  // info 汇总快照
  aggregate: UsageAggregate;
}

// info 网关汇总
interface GatewayAggregate {
  // info 稳定键（网关 id / 名称 / 兜底）
  key: string;
  // info 网关 id
  gatewayId: string;
  // info 网关展示名
  gatewayName: string;
  // info 汇总快照
  aggregate: UsageAggregate;
  // info 模型汇总
  models: ModelAggregate[];
}

// info 空汇总
function emptyAggregate(): UsageAggregate {
  return {
    total: 0,
    turnCount: 0,
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
}

// info 累加单条明细
function accumulate(target: UsageAggregate, row: CostDashboardDetailRow): void {
  target.total += row.total;
  target.turnCount += 1;
  target.tokens.input += row.tokens.input;
  target.tokens.output += row.tokens.output;
  target.tokens.cacheRead += row.tokens.cacheRead;
  target.tokens.cacheWrite += row.tokens.cacheWrite;
  target.tokens.total += row.tokens.total;
}

// info 本地模型网关用量分区
export function LocalGatewayUsageSection({
  data,
  modelLabel,
  providerLabel,
}: LocalGatewayUsageSectionProps) {
  const { t } = useI18n();

  // info 按网关 → 模型分组
  const gateways = useMemo((): GatewayAggregate[] => {
    const gatewayMap = new Map<
      string,
      {
        gatewayId: string;
        gatewayName: string;
        aggregate: UsageAggregate;
        models: Map<string, ModelAggregate>;
      }
    >();
    for (const row of data.details) {
      if (row.purpose !== 'local-gateway' && !row.gatewayId) continue;
      const gatewayKey = row.gatewayId || row.gatewayName || 'local-gateway';
      let gateway = gatewayMap.get(gatewayKey);
      if (!gateway) {
        gateway = {
          gatewayId: row.gatewayId ?? '',
          gatewayName: row.gatewayName ?? '',
          aggregate: emptyAggregate(),
          models: new Map(),
        };
        gatewayMap.set(gatewayKey, gateway);
      }
      accumulate(gateway.aggregate, row);
      const modelKey = `${row.providerId}\u0000${row.modelId}`;
      let model = gateway.models.get(modelKey);
      if (!model) {
        model = {
          providerId: row.providerId,
          modelId: row.modelId,
          aggregate: emptyAggregate(),
        };
        gateway.models.set(modelKey, model);
      }
      accumulate(model.aggregate, row);
    }
    return [...gatewayMap.entries()]
      .map(([key, gateway]) => ({
        key,
        gatewayId: gateway.gatewayId,
        gatewayName: gateway.gatewayName,
        aggregate: gateway.aggregate,
        models: [...gateway.models.values()].sort(
          (left, right) => right.aggregate.total - left.aggregate.total,
        ),
      }))
      .sort((left, right) => right.aggregate.total - left.aggregate.total);
  }, [data.details]);

  if (gateways.length === 0) return null;

  return (
    <section className="ref-cost-section" aria-label={t('settings.costStats.localGateway.title')}>
      <h3 className="ref-cost-section-title">{t('settings.costStats.localGateway.title')}</h3>
      <p className="ref-cost-note">{t('settings.costStats.localGateway.subtitle')}</p>
      <div className="ref-cost-table-wrap">
        <table className="ref-cost-table">
          <thead>
            <tr>
              <th>{t('settings.costStats.localGateway.gateway')}</th>
              <th>{t('settings.costStats.model')}</th>
              <th>{t('settings.costStats.provider')}</th>
              <th>{t('settings.costStats.tokens')}</th>
              <th>{t('settings.costStats.turns')}</th>
              <th>{t('settings.costStats.cost')}</th>
            </tr>
          </thead>
          <tbody>
            {gateways.map((gateway) => (
              <Fragment key={gateway.key}>
                <tr className="ref-cost-gateway-row">
                  <td colSpan={3} className="ref-cost-gateway-label">
                    {gateway.gatewayName ||
                      gateway.gatewayId ||
                      t('settings.costStats.localGateway.unknownGateway')}
                  </td>
                  <td>{formatCostTokens(gateway.aggregate.tokens.total)}</td>
                  <td>{gateway.aggregate.turnCount}</td>
                  <td className="ref-cost-table-money">
                    {formatCostMoney(gateway.aggregate.total, data.currency)}
                  </td>
                </tr>
                {gateway.models.map((model) => (
                  <tr key={`${model.providerId}:${model.modelId}`}>
                    <td />
                    <td title={model.modelId}>{modelLabel(model.modelId, model.providerId)}</td>
                    <td title={model.providerId}>{providerLabel(model.providerId)}</td>
                    <td>{formatCostTokens(model.aggregate.tokens.total)}</td>
                    <td>{model.aggregate.turnCount}</td>
                    <td className="ref-cost-table-money">
                      {formatCostMoney(model.aggregate.total, data.currency)}
                    </td>
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="ref-cost-note">{t('settings.costStats.localGateway.pricingNote')}</p>
    </section>
  );
}
