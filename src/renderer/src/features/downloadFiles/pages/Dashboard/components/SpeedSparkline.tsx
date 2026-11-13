import React, { useMemo } from 'react';
import styled from 'styled-components';

/** 图表容器 */
const Wrap = styled.div`
  position: absolute;
  right: -16px;
  bottom: 0;
  left: -16px;
  z-index: 0;
  height: 70%;
  overflow: hidden;
  pointer-events: none;
`;

/** 画布 */
const Svg = styled.svg`
  width: 100%;
  height: 100%;
`;

/** 曲线属性 */
export interface SpeedSparklineProps {
  /** 数值序列 */
  values: number[];
  /** 描边颜色 */
  color: string;
  /** 填充颜色 */
  fill: string;
}

/**
 * 速度曲线
 * @param props 曲线属性
 * @returns 曲线元素
 */
export const SpeedSparkline: React.FC<SpeedSparklineProps> = ({
  values,
  color,
  fill,
}: SpeedSparklineProps) => {
  // 生成路径
  const paths = useMemo(() => {
    if (values.length < 2) {
      return null;
    }
    const max = Math.max(1, ...values);
    const points = values.map((value, index) => {
      const x = (index / (values.length - 1)) * 1000;
      const y = 900 - (value / max) * 800;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    return {
      line: points.join(' '),
      area: `0,1000 ${points.join(' ')} 1000,1000`,
    };
  }, [values]);

  if (!paths) {
    return null;
  }

  return (
    <Wrap aria-hidden="true">
      <Svg viewBox="0 0 1000 1000" preserveAspectRatio="none">
        <polygon points={paths.area} fill={fill} opacity={0.12} />
        <polyline
          points={paths.line}
          fill="none"
          stroke={color}
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
      </Svg>
    </Wrap>
  );
};
