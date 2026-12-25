/**
 * 历史曲线卡片：用 SVG 折线与半透明面积展示 GPU 指标随时间变化。
 */
import { useMemo } from 'react';
import type { ReactElement } from 'react';
import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';
import { buildAreaPoints, buildCurvePoints } from '../../utils/downloadFormat';
import { CardHint, PanelCard } from './monitorStyled';

// SVG 画布尺寸常量
const VIEW_W = 320;
const VIEW_H = 88;

// 曲线容器卡片
const CurveSvg = styled.svg`
  width: 100%;
  height: 96px;
  display: block;
  overflow: visible;
`;

// 折线颜色取主题强调色
const CurveLine = styled.polyline`
  fill: none;
  stroke: ${theme.accent};
  stroke-width: 2;
  stroke-linejoin: round;
  stroke-linecap: round;
`;

// 面积填充颜色取主题强调浅色
const CurveArea = styled.polygon`
  fill: ${theme.accentSoft};
`;

// 当前值大字
const CurrentValue = styled.strong`
  font-size: 20px;
  font-weight: 700;
  color: ${theme.textPrimary};
  font-variant-numeric: tabular-nums;
`;

// 曲线属性
interface HistoryCurveProps {
  // 卡片标题
  title: string;
  // 单位后缀
  unit: string;
  // 数值序列（时间升序）
  values: number[];
  // 纵轴固定上限（不传则按最大数据自动缩放）
  maxScale?: number;
  // 格式化显示数值函数
  formatValue: (value: number) => string;
}

// 历史曲线卡
export function HistoryCurve({ title, unit, values, maxScale, formatValue }: HistoryCurveProps): ReactElement {
  // 读取当前界面语言的翻译函数
  const t = useLocalLlmT();
  // 折线与面积坐标（memo 避免每次轮询重复计算）
  const { linePoints, areaPoints, summary } = useMemo(() => {
    const line = buildCurvePoints(values, VIEW_W, VIEW_H, maxScale);
    const area = buildAreaPoints(values, VIEW_W, VIEW_H, maxScale);
    const current = values.length > 0 ? values[values.length - 1] : null;
    const peak = values.length > 0 ? Math.max(...values) : null;
    return {
      linePoints: line,
      areaPoints: area,
      summary: { current, peak },
    };
  }, [maxScale, values]);

  return (
    <PanelCard>
      <div>
        <strong>{title}</strong>
      </div>
      <CurrentValue>
        {summary.current !== null ? formatValue(summary.current) : '—'} {summary.current !== null ? unit : ''}
      </CurrentValue>
      {linePoints ? (
        <CurveSvg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          preserveAspectRatio="none"
          aria-label={t('llm.{{p0}}曲线', { p0: title })}
        >
          {areaPoints ? <CurveArea points={areaPoints} /> : null}
          <CurveLine points={linePoints} />
        </CurveSvg>
      ) : (
        <CardHint>{t('llm.采样器刚启动，等待积累时间序列点…')}</CardHint>
      )}
      <CardHint>
        {summary.peak !== null
          ? t('llm.窗口峰值 {{p0}} {{p1}} · 共 {{p2}} 个采样点', {
              p0: formatValue(summary.peak),
              p1: unit,
              p2: values.length,
            })
          : t('llm.每秒采样一次，最多保留最近 60 秒曲线')}
      </CardHint>
    </PanelCard>
  );
}
