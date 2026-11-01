import React, { useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import type { HourBucket, DayBucket } from '../../../../../../main/utils/petDesktop/petUsageCost';
import { formatCost, formatTokens, formatHourLabel, formatDayLabel } from './utils/usageFormat';

/** 看板尺寸 */
const BOARD_WIDTH = 560;
const BOARD_HEIGHT = 320;
/** 图表绘制区边距 */
const MARGIN = { top: 24, right: 16, bottom: 28, left: 44 };

/** 三桶颜色（缓存命中/未命中/输出） */
const BUCKET_COLORS = {
  cacheRead: '#4f8cff',
  input: '#f59e42',
  output: '#8b5cf6',
} as const;

/** 弹层容器（no-drag：挂载于 drag 根容器下，须显式覆盖继承；坐标由主进程铺放规划下发） */
const BoardShell = styled.div<{ $x: number; $y: number }>`
  position: absolute;
  left: ${({ $x }) => $x}px;
  top: ${({ $y }) => $y}px;
  width: ${BOARD_WIDTH + 32}px;
  padding: 16px;
  border-radius: 14px;
  background: rgba(20, 22, 28, 0.92);
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.4);
  z-index: 100;
  backdrop-filter: blur(12px);
  -webkit-app-region: no-drag;
`;

/** 头部行 */
const BoardHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
`;

/** 标题 */
const BoardTitle = styled.span`
  color: #f0f2f5;
  font-size: 14px;
  font-weight: 600;
`;

/** 关闭按钮 */
const CloseButton = styled.button`
  border: none;
  background: rgba(255, 255, 255, 0.1);
  color: #f0f2f5;
  border-radius: 8px;
  padding: 4px 10px;
  font-size: 12px;
  cursor: pointer;

  &:hover {
    background: rgba(255, 255, 255, 0.18);
  }
`;

/** 视图切换组 */
const ViewTabs = styled.div`
  display: flex;
  gap: 6px;
  margin-bottom: 8px;
`;

/** 视图切换按钮 */
const ViewTab = styled.button<{ $active: boolean }>`
  border: none;
  border-radius: 8px;
  padding: 4px 12px;
  font-size: 12px;
  cursor: pointer;
  background: ${({ $active }) => ($active ? 'rgba(79, 140, 255, 0.25)' : 'rgba(255, 255, 255, 0.08)')};
  color: ${({ $active }) => ($active ? '#9cc0ff' : '#c8cdd4')};
`;

/** 汇总条 */
const SummaryRow = styled.div`
  display: flex;
  gap: 14px;
  margin-bottom: 8px;
  flex-wrap: wrap;
`;

/** 汇总格 */
const SummaryCell = styled.div`
  display: flex;
  flex-direction: column;
  gap: 1px;
`;

/** 汇总标签 */
const SummaryLabel = styled.span`
  color: #8a9099;
  font-size: 11px;
`;

/** 汇总值 */
const SummaryValue = styled.span`
  color: #f0f2f5;
  font-size: 13px;
  font-weight: 600;
`;

/** 图例 */
const LegendRow = styled.div`
  display: flex;
  gap: 12px;
  margin-top: 6px;
  justify-content: center;
`;

/** 图例项 */
const LegendItem = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: #c8cdd4;
  font-size: 11px;
`;

/** 图例色块 */
const LegendDot = styled.i<{ $color: string }>`
  width: 10px;
  height: 10px;
  border-radius: 3px;
  background: ${({ $color }) => $color};
`;

/** 看板入参 */
export type UsageBoardProps = {
  /** 小时桶（近 24 小时） */
  hours: HourBucket[];
  /** 日桶（近 7 天） */
  days: DayBucket[];
  /** 近 24 小时汇总 */
  recent24h: { total: number; tokens: number; turns: number };
  /** 今日汇总 */
  today: { total: number; tokens: number; turns: number };
  /** 缓存命中率（null=无数据） */
  cacheHitRate: number | null;
  /** 铺放坐标（主进程规划：窗口内左上角） */
  $x: number;
  $y: number;
  /** 关闭回调 */
  onClose: () => void;
};

/** 桶通用形状（绘图取数用） */
type BucketLike = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** 费用三桶（元） */
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  total: number;
  turnCount: number;
  label: string;
  peak?: number;
};

/** 三桶堆叠柱状看板（小时/日切换 + 花费/token 指标；铺放坐标由主进程规划） */
export const UsageBoard: React.FC<UsageBoardProps> = ({
  hours,
  days,
  recent24h,
  today,
  cacheHitRate,
  $x,
  $y,
  onClose,
}) => {
  /** 视图：today-hour / 7d-day */
  const [view, setView] = useState<'hours' | 'days'>('hours');
  /** 指标：cost / tokens */
  const [metric, setMetric] = useState<'cost' | 'tokens'>('cost');

  /** 当前桶集（映射出标签） */
  const buckets: BucketLike[] = useMemo(() => {
    if (view === 'hours') {
      return hours.map((b) => ({ ...b, label: formatHourLabel(b.hourKey) }));
    }
    return days.map((b) => ({ ...b, label: formatDayLabel(b.dayKey) }));
  }, [view, hours, days]);

  /** Y 轴最大值（按指标取桶最大堆叠值，向上取整到美观档位） */
  const yMax = useMemo(() => {
    const values = buckets.map((b) =>
      metric === 'cost' ? b.total : b.inputTokens + b.outputTokens + b.cacheReadTokens + b.cacheWriteTokens,
    );
    const raw = Math.max(0.01, ...values);
    const pow = 10 ** Math.floor(Math.log10(raw));
    return Math.ceil(raw / pow) * pow;
  }, [buckets, metric]);

  /** 绘图区尺寸 */
  const plotW = BOARD_WIDTH - MARGIN.left - MARGIN.right;
  const plotH = BOARD_HEIGHT - MARGIN.top - MARGIN.bottom;
  /** 柱宽 */
  const barW = Math.max(10, Math.min(36, plotW / Math.max(1, buckets.length) - 8));

  /** Y 轴刻度（4 档） */
  const yTicks = useMemo(
    () => [0, 0.25, 0.5, 0.75, 1].map((r) => ({ ratio: r, value: yMax * r })),
    [yMax],
  );

  /** 数值格式化（按指标） */
  const fmt = (v: number): string => (metric === 'cost' ? formatCost(v) : formatTokens(v));

  /** 柱高比例（堆叠总高） */
  const barTotal = (b: BucketLike): number =>
    metric === 'cost' ? b.total : b.inputTokens + b.outputTokens + b.cacheReadTokens + b.cacheWriteTokens;

  /** 空白点击关闭（点在 shell 空隙/标题区时关闭；交互控件、汇总区与图表内部不触发） */
  const handleShellClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement;
      /** 命中交互控件（按钮/tab）、汇总数据区或图表内部则不算空白 */
      if (target.closest('button, svg, [data-board-info]')) {
        return;
      }
      onClose();
    },
    [onClose],
  );

  return (
    <BoardShell $x={$x} $y={$y} onClick={handleShellClick} data-pet-hit>
      <BoardHeader>
        <BoardTitle>📊 分时段用量</BoardTitle>
        <CloseButton onClick={onClose}>关闭</CloseButton>
      </BoardHeader>
      <ViewTabs>
        <ViewTab $active={view === 'hours'} onClick={() => setView('hours')}>近 24 小时</ViewTab>
        <ViewTab $active={view === 'days'} onClick={() => setView('days')}>近 7 天</ViewTab>
        <ViewTab $active={metric === 'cost'} onClick={() => setMetric('cost')}>花费</ViewTab>
        <ViewTab $active={metric === 'tokens'} onClick={() => setMetric('tokens')}>token</ViewTab>
      </ViewTabs>
      <SummaryRow data-board-info>
        <SummaryCell>
          <SummaryLabel>近 24 小时</SummaryLabel>
          <SummaryValue>{formatCost(recent24h.total)}</SummaryValue>
        </SummaryCell>
        <SummaryCell>
          <SummaryLabel>今日</SummaryLabel>
          <SummaryValue>{formatCost(today.total)}</SummaryValue>
        </SummaryCell>
        <SummaryCell>
          <SummaryLabel>近 24h tokens</SummaryLabel>
          <SummaryValue>{formatTokens(recent24h.tokens)}</SummaryValue>
        </SummaryCell>
        <SummaryCell>
          <SummaryLabel>调用次数</SummaryLabel>
          <SummaryValue>{recent24h.turns}</SummaryValue>
        </SummaryCell>
        <SummaryCell>
          <SummaryLabel>缓存命中率</SummaryLabel>
          <SummaryValue>
            {cacheHitRate === null ? '—' : `${Math.round(cacheHitRate * 100)}%`}
          </SummaryValue>
        </SummaryCell>
      </SummaryRow>
      <svg width={BOARD_WIDTH} height={BOARD_HEIGHT} role="img" aria-label="用量看板">
        {/* Y 轴刻度线与标签 */}
        {yTicks.map((t) => {
          const y = MARGIN.top + plotH - plotH * t.ratio;
          return (
            <g key={t.ratio}>
              <line
                x1={MARGIN.left}
                x2={BOARD_WIDTH - MARGIN.right}
                y1={y}
                y2={y}
                stroke="rgba(255,255,255,0.08)"
              />
              <text x={4} y={y + 4} fill="#8a9099" fontSize={10}>
                {fmt(t.value)}
              </text>
            </g>
          );
        })}
        {/* 三桶堆叠柱 */}
        {buckets.map((b, i) => {
          const x = MARGIN.left + (plotW / Math.max(1, buckets.length)) * (i + 0.5) - barW / 2;
          const totalRatio = barTotal(b) / yMax;
          // info tokens 视图段高计算（按 token 数占 Y 轴）
          const segH = (tokens: number): number =>
            (tokens / yMax) * plotH;
          // info cost 视图三桶按各自费用占比堆叠；tokens 视图按 token 数堆叠
          const segs =
            metric === 'cost'
              ? [
                  { key: 'cacheRead', v: b.total > 0 ? (b.cacheRead > 0 ? b.cacheRead / b.total : 0) * totalRatio * plotH : 0, color: BUCKET_COLORS.cacheRead },
                  { key: 'input', v: b.total > 0 ? (b.input > 0 ? b.input / b.total : 0) * totalRatio * plotH : 0, color: BUCKET_COLORS.input },
                  { key: 'output', v: b.total > 0 ? (b.output > 0 ? b.output / b.total : 0) * totalRatio * plotH : 0, color: BUCKET_COLORS.output },
                ]
              : [
                  { key: 'cacheRead', v: segH(b.cacheReadTokens), color: BUCKET_COLORS.cacheRead },
                  { key: 'input', v: segH(b.inputTokens + b.cacheWriteTokens), color: BUCKET_COLORS.input },
                  { key: 'output', v: segH(b.outputTokens), color: BUCKET_COLORS.output },
                ];
          /** 段堆叠游标 */
          let acc = 0;
          const baseY = MARGIN.top + plotH;
          return (
            <g key={`${view}-${b.label}`}>
              {/* 高峰底纹（仅小时视图） */}
              {view === 'hours' && b.peak === 1 && (
                <rect x={x - 3} y={MARGIN.top} width={barW + 6} height={plotH} fill="rgba(245,158,66,0.06)" />
              )}
              {segs.map((s) => {
                const y = baseY - acc - s.v;
                acc += s.v;
                if (s.v <= 0) {
                  return null;
                }
                return (
                  <rect key={s.key} x={x} y={y} width={barW} height={s.v} fill={s.color} rx={2}>
                    <title>
                      {`${b.label} · ${fmt(barTotal(b))} · ${b.turnCount} 次`}
                    </title>
                  </rect>
                );
              })}
              {/* X 轴标签 */}
              <text x={x + barW / 2} y={BOARD_HEIGHT - 8} fill="#8a9099" fontSize={10} textAnchor="middle">
                {b.label}
              </text>
            </g>
          );
        })}
      </svg>
      <LegendRow>
        <LegendItem><LegendDot $color={BUCKET_COLORS.cacheRead} />缓存命中</LegendItem>
        <LegendItem><LegendDot $color={BUCKET_COLORS.input} />缓存未命中</LegendItem>
        <LegendItem><LegendDot $color={BUCKET_COLORS.output} />输出</LegendItem>
      </LegendRow>
    </BoardShell>
  );
};
