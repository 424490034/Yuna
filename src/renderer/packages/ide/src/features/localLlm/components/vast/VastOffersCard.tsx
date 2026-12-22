/**
 * vast.ai 面板的优惠搜索与忽略 / 收藏列表卡。
 */
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Select } from 'antd';
import type {
  MachineLists,
  OfferFilter,
  OfferSort,
  RemoteOffer,
} from '../../../../../../../../shared/localLlm/remote';
import { OFFER_SORTS } from '../../../../../../../../shared/localLlm/remote';
import { Card, Hint, ItemRow, Name, Row } from './vastWorkspaceStyled';

// 排序选项文案
export const SORT_LABELS: Record<OfferSort, string> = {
  price: '价格从低到高',
  value: '性价比（DLPerf / $）',
  vram: '显存从大到小',
  reliability: '可靠性优先',
  down: '下行带宽优先',
};

// 优惠卡属性
interface VastOffersCardProps {
  filter: OfferFilter;
  onFilter: (patch: Partial<OfferFilter>) => void;
  busy: boolean;
  onSearch: () => void;
  offers: RemoteOffer[] | null;
  hiddenCount: number;
  renting: number | null;
  marking: string | null;
  ignored: Set<number>;
  favorites: Set<number>;
  machines: MachineLists | null;
  onRent: (offerId: number) => void;
  onMark: (kind: 'ignore' | 'favorite', machineId: number, unmark: boolean) => void;
}

// 优惠搜索与名单卡
export function VastOffersCard(props: VastOffersCardProps): ReactElement {
  return (
    <>
      <Card>
        <strong>优惠搜索</strong>
        <Row>
          <Hint>显存 ≥ GB</Hint>
          <InputNumber
            size="small"
            min={1}
            max={2000}
            value={props.filter.minVramGb}
            onChange={(value) =>
              props.onFilter({ minVramGb: typeof value === 'number' ? value : props.filter.minVramGb })
            }
          />
          <Hint>$/时 ≤</Hint>
          <InputNumber
            size="small"
            min={0.01}
            step={0.1}
            value={props.filter.maxDollarsPerHour ?? undefined}
            onChange={(value) =>
              props.onFilter({ maxDollarsPerHour: typeof value === 'number' ? value : null })
            }
          />
          <Input
            size="small"
            value={props.filter.gpuName}
            placeholder="显卡型号（可空）"
            onChange={(event) => props.onFilter({ gpuName: event.target.value })}
          />
          <Select
            size="small"
            value={props.filter.sort}
            options={OFFER_SORTS.map((s) => ({ value: s, label: SORT_LABELS[s] }))}
            onChange={(value: OfferSort) => props.onFilter({ sort: value })}
          />
          <Button size="small" type="primary" loading={props.busy} disabled={props.busy} onClick={props.onSearch}>
            搜索
          </Button>
        </Row>
        {props.offers ? <Hint>返回 {props.offers.length} 条（忽略名单隐藏 {props.hiddenCount} 条）</Hint> : null}
        {(props.offers ?? []).slice(0, 20).map((offer) => (
          <ItemRow key={offer.id}>
            <Name>
              {offer.gpuName} ×{offer.numGpus} · {offer.geolocation} · 机器 {offer.machineId}
            </Name>
            <Hint>
              ${offer.dollarsPerHour.toFixed(3)}/h · 可靠性 {Math.round(offer.reliability * 100)}%
            </Hint>
            <Button
              size="small"
              type="primary"
              loading={props.renting === offer.id}
              disabled={props.renting !== null}
              onClick={() => props.onRent(offer.id)}
            >
              租用
            </Button>
            <Button
              size="small"
              loading={props.marking === `favorite:${offer.machineId}`}
              disabled={props.marking !== null}
              onClick={() => props.onMark('favorite', offer.machineId, props.favorites.has(offer.machineId))}
            >
              {props.favorites.has(offer.machineId) ? '取消收藏' : '收藏'}
            </Button>
            <Button
              size="small"
              loading={props.marking === `ignore:${offer.machineId}`}
              disabled={props.marking !== null}
              onClick={() => props.onMark('ignore', offer.machineId, props.ignored.has(offer.machineId))}
            >
              {props.ignored.has(offer.machineId) ? '取消忽略' : '忽略'}
            </Button>
          </ItemRow>
        ))}
      </Card>
      <Card>
        <strong>
          忽略 {props.machines?.ignored.length ?? 0} · 收藏 {props.machines?.favorites.length ?? 0}
        </strong>
        {(props.machines?.favorites ?? []).map((favorite) => (
          <ItemRow key={`f-${favorite.machineId}`}>
            <Name>
              机器 {favorite.machineId} · {favorite.gpu}
            </Name>
            <Hint>{favorite.note}</Hint>
            <Button
              size="small"
              loading={props.marking === `favorite:${favorite.machineId}`}
              disabled={props.marking !== null}
              onClick={() => props.onMark('favorite', favorite.machineId, true)}
            >
              取消收藏
            </Button>
          </ItemRow>
        ))}
        {(props.machines?.ignored ?? []).map((ignoredMachine) => (
          <ItemRow key={`i-${ignoredMachine.machineId}`}>
            <Name>
              机器 {ignoredMachine.machineId} · {ignoredMachine.gpu}
            </Name>
            <Hint>{ignoredMachine.note}</Hint>
            <Button
              size="small"
              loading={props.marking === `ignore:${ignoredMachine.machineId}`}
              disabled={props.marking !== null}
              onClick={() => props.onMark('ignore', ignoredMachine.machineId, true)}
            >
              取消忽略
            </Button>
          </ItemRow>
        ))}
      </Card>
    </>
  );
}
