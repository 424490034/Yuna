/**
 * MarketLocalTab — 市场页「本地」类型：规则与命令清单
 *
 * 数据来自现有规则/命令存储（扁平 .yuna/rules 与 .yuna/commands）；
 * 仅做本地筛选，不参与远程源搜索。
 */

import { useMemo, useState } from 'react';
import { useI18n } from '../../../i18n';
import type {
  AgentCommand,
  AgentItemOrigin,
  AgentRule,
} from '../../../types/agentSettingsTypes';
import {
  MarketChips,
  MarketEmpty,
  MarketGrid,
  MarketGridCard,
} from './MarketGridCard';
import type { MarketChipOption } from './MarketGridCard';
import {
  buildLocalItems,
  filterLocalItems,
  type LocalMarketFilter,
} from './marketLocalCore';

/** 本地 tab 属性 */
export interface MarketLocalTabProps {
  /** 本地规则 */
  rules: AgentRule[];
  /** 本地命令 */
  commands: AgentCommand[];
  /** 页头搜索关键词 */
  keyword: string;
}

/** 归属展示 key */
function originKey(origin: AgentItemOrigin): string {
  if (origin === 'global') {
    return 'market.local.origin.global';
  }
  if (origin === 'user') {
    return 'market.local.origin.user';
  }
  return 'market.local.origin.project';
}

/** 本地规则/命令市场 tab */
export function MarketLocalTab({ rules, commands, keyword }: MarketLocalTabProps) {
  const { t } = useI18n();
  const [filter, setFilter] = useState<LocalMarketFilter>('all');
  const items = useMemo(() => buildLocalItems(rules, commands), [rules, commands]);
  const filtered = useMemo(
    () => filterLocalItems(items, filter, keyword),
    [items, filter, keyword],
  );
  const chipOptions = useMemo<MarketChipOption[]>(
    () => [
      { value: 'all', label: t('market.local.chip.all') },
      { value: 'rule', label: t('market.local.type.rule') },
      { value: 'command', label: t('market.local.type.command') },
    ],
    [t],
  );
  return (
    <div className="ref-settings-agent-import-box">
      <p className="ref-settings-agent-section-desc">{t('market.local.hint')}</p>
      <MarketChips
        options={chipOptions}
        value={filter}
        onChange={(next) => setFilter(next as LocalMarketFilter)}
      />
      {filtered.length > 0 ? (
        <MarketGrid>
          {filtered.map((item) => (
            <MarketGridCard
              key={item.id}
              name={item.name}
              description={item.description}
              avatarText={item.name}
              badges={[
                t(
                  item.type === 'rule'
                    ? 'market.local.type.rule'
                    : 'market.local.type.command',
                ),
                ...(item.origin ? [t(originKey(item.origin))] : []),
              ]}
            />
          ))}
        </MarketGrid>
      ) : (
        <MarketEmpty text={t('market.local.empty')} />
      )}
    </div>
  );
}
