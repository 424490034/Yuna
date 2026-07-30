// info FlowLegend — 消息流图图例
// info 对齐 cherry-studio：用户/助手/当前路径/已禁用

import React from 'react';
import * as S from './FlowLegend.styles';

/** FlowLegend 图例组件 */
export const FlowLegend: React.FC = () => {
  return (
    <S.LegendContainer>
      <S.LegendItem>
        <S.LegendDot $color="var(--success)" />
        <S.LegendText>用户</S.LegendText>
      </S.LegendItem>
      <S.LegendItem>
        <S.LegendDot $color="var(--info, hsl(210 95% 50%))" />
        <S.LegendText>助手</S.LegendText>
      </S.LegendItem>
      <S.LegendItem>
        <S.LegendLine $active />
        <S.LegendText>当前路径</S.LegendText>
      </S.LegendItem>
      <S.LegendItem>
        <S.LegendLine />
        <S.LegendText>已禁用</S.LegendText>
      </S.LegendItem>
    </S.LegendContainer>
  );
};
