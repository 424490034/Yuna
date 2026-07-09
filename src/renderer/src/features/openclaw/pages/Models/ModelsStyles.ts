/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Models 页面样式组件
 * 柔和渐变+光效设计系统
 * 使用 styled-components 和 CSS 变量
 */
import styled from 'styled-components';
import {
  gradientShift,
} from '../../styles/animations';

/* 页面容器 */
export const PageContainer = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  margin: -1.5rem;
  background: hsl(var(--background));
  height: 100%;
  min-height: 600px;
  overflow: hidden;
`;

/* 内容包装器 */
export const ContentWrapper = styled.div`
  position: relative;
  width: 100%;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 2.5rem;
  padding-top: 4rem;
  z-index: 1;
`;

/* 头部区域 */
export const HeaderSection = styled.div`
  display: flex;
  flex-direction: column;
  margin-bottom: 3rem;
  flex-shrink: 0;
  gap: 1rem;

  @media (min-width: 768px) {
    flex-direction: row;
    align-items: flex-start;
    justify-content: space-between;
  }
`;

/* 主标题 */
export const MainTitle = styled.h1`
  position: relative;
  font-size: 3rem;
  color: hsl(var(--foreground));
  margin-bottom: 0.75rem;
  font-weight: 400;
  letter-spacing: -0.025em;
  font-family: Georgia, Cambria, 'Times New Roman', Times, serif;
  background: var(--gradient-primary);
  background-clip: text;
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-size: 200% 200%;
  animation: ${gradientShift} 4s ease infinite;

  @media (min-width: 768px) {
    font-size: 3.75rem;
  }
`;

/* 副标题 */
export const SubTitle = styled.p`
  position: relative;
  font-size: 17px;
  color: hsl(var(--muted-foreground));
  font-weight: 500;
`;

/* 内容滚动区域 */
export const ContentScrollArea = styled.div`
  flex: 1;
  overflow-y: auto;
  padding-right: 0.5rem;
  padding-bottom: 2.5rem;
  min-height: 0;
  margin-right: -0.5rem;
`;

/* 内容区块 */
export const ContentSection = styled.div`
  margin-bottom: 3rem;

  &:last-child {
    margin-bottom: 0;
  }
`;

/* 区块标题 */
export const SectionTitle = styled.h2`
  position: relative;
  font-size: 1.875rem;
  color: hsl(var(--foreground));
  margin-bottom: 1.5rem;
  font-weight: 400;
  letter-spacing: -0.025em;
  font-family: Georgia, Cambria, 'Times New Roman', Times, serif;
`;

/* 空状态容器 */
export const EmptyStateContainer = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 3rem;
  color: hsl(var(--muted-foreground));
  background: linear-gradient(
    135deg,
    hsl(var(--muted) / 0.3) 0%,
    hsl(var(--muted) / 0.1) 100%
  );
  border-radius: 1.5rem;
  border: 1px dashed hsl(var(--border) / 0.5);
`;

/* 过滤器容器 */
export const FilterContainer = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 1.5rem;
`;

/* 过滤器按钮组 */
export const FilterButtonGroup = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
`;

/* 按钮组容器 */
export const ButtonGroup = styled.div`
  display: flex;
  border-radius: 0.75rem;
  background: hsl(var(--muted) / 0.3);
  padding: 0.25rem;
  border: 1px solid hsl(var(--border) / 0.3);
`;

/* 记录数量文本 */
export const RecordCountText = styled.p`
  position: relative;
  font-size: 13px;
  font-weight: 500;
  color: hsl(var(--muted-foreground));
`;

/* 使用记录列表 */
export const UsageRecordList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding-top: 0.5rem;
`;

/* 使用记录卡片 */
export const UsageRecordCard = styled.div`
  position: relative;
  border-radius: 1rem;
  background: hsl(var(--card));
  border: 1px solid hsl(var(--border) / 0.3);
  padding: 1.25rem;
  overflow: hidden;
  transition:
    transform var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out),
    border-color var(--duration-normal) var(--ease-smooth);

  /* 右上角色块光晕 */
  &::before {
    content: '';
    position: absolute;
    top: -20%;
    right: -10%;
    width: 60%;
    height: 80%;
    background: radial-gradient(
      ellipse at center,
      hsl(var(--primary) / 0.05) 0%,
      transparent 70%
    );
    pointer-events: none;
    opacity: 0;
    transition: opacity var(--duration-normal) var(--ease-smooth);
    border-radius: inherit;
  }

  &:hover {
    transform: translateY(-2px);
    box-shadow: var(--shadow-hover);
    border-color: hsl(var(--primary) / 0.2);

    &::before {
      opacity: 1;
    }
  }
`;

/* 记录头部 */
export const RecordHeader = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem;
`;

/* 记录信息区 */
export const RecordInfo = styled.div`
  min-width: 0;
`;

/* 模型名称 */
export const ModelName = styled.p`
  position: relative;
  font-weight: 700;
  font-size: 15px;
  color: hsl(var(--foreground));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 模型元信息 */
export const ModelMeta = styled.p`
  position: relative;
  font-size: 13px;
  color: hsl(var(--muted-foreground));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-top: 0.125rem;
`;

/* Token 数量区 */
export const TokenCountArea = styled.div`
  position: relative;
  text-align: right;
  flex-shrink: 0;
`;

/* Token 总数 */
export const TokenTotal = styled.p`
  position: relative;
  font-weight: 800;
  font-size: 16px;
  color: hsl(var(--primary));
  text-shadow: 0 0 10px hsl(var(--primary) / 0.3);
`;

/* 时间戳 */
export const Timestamp = styled.p`
  position: relative;
  font-size: 12px;
  color: hsl(var(--muted-foreground));
  margin-top: 0.125rem;
`;

/* Token 详情行 */
export const TokenDetailRow = styled.div`
  position: relative;
  margin-top: 0.75rem;
  display: flex;
  flex-wrap: wrap;
  gap: 1rem 1rem;
  font-size: 13px;
  font-weight: 600;
  color: hsl(var(--foreground));
`;

/* Token 详情项 */
export const TokenDetailItem = styled.span`
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.375rem;
  background: hsl(var(--muted) / 0.5);
  padding: 0.25rem 0.625rem;
  border-radius: 0.5rem;
  border: 1px solid hsl(var(--border) / 0.3);
`;

/* Token 颜色指示器 */
export const TokenColorDot = styled.div<{ $color: 'sky' | 'violet' | 'amber' }>`
  position: relative;
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 9999px;
  box-shadow: 0 0 6px ${(props) => {
    switch (props.$color) {
      case 'sky':
        return 'hsl(var(--sky-500) / 0.6)';
      case 'violet':
        return 'hsl(var(--violet-500) / 0.6)';
      case 'amber':
        return 'hsl(var(--amber-500) / 0.6)';
    }
  }};
  background: ${(props) => {
    switch (props.$color) {
      case 'sky':
        return 'hsl(var(--sky-500))';
      case 'violet':
        return 'hsl(var(--violet-500))';
      case 'amber':
        return 'hsl(var(--amber-500))';
    }
  }};
`;

/* 费用标签 */
export const CostBadge = styled.span`
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.375rem;
  margin-left: auto;
  color: hsl(var(--foreground));
  background: hsl(var(--primary) / 0.1);
  padding: 0.125rem 0.5rem;
  border-radius: 0.375rem;
  border: 1px solid hsl(var(--primary) / 0.2);
`;

/* 分页容器 */
export const PaginationContainer = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding-top: 0.5rem;
`;

/* 页码文本 */
export const PageText = styled.p`
  position: relative;
  font-size: 13px;
  font-weight: 500;
  color: hsl(var(--muted-foreground));
`;

/* 分页按钮组 */
export const PaginationButtonGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
`;

/* 柱状图容器 */
export const BarChartContainer = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  background: hsl(var(--card));
  padding: 1.25rem;
  border-radius: 1rem;
  border: 1px solid hsl(var(--border) / 0.3);
  box-shadow: var(--shadow-primary);
`;

/* 图例行 */
export const LegendRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  font-size: 13px;
  font-weight: 500;
  color: hsl(var(--muted-foreground));
  margin-bottom: 0.5rem;
`;

/* 图例项 */
export const LegendItem = styled.span`
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
`;

/* 图例颜色点 */
export const LegendDot = styled.span<{ $color: 'sky' | 'violet' | 'amber' }>`
  position: relative;
  height: 0.625rem;
  width: 0.625rem;
  border-radius: 9999px;
  box-shadow: 0 0 6px ${(props) => {
    switch (props.$color) {
      case 'sky':
        return 'hsl(var(--sky-500) / 0.5)';
      case 'violet':
        return 'hsl(var(--violet-500) / 0.5)';
      case 'amber':
        return 'hsl(var(--amber-500) / 0.5)';
    }
  }};
  background: ${(props) => {
    switch (props.$color) {
      case 'sky':
        return 'hsl(var(--sky-500))';
      case 'violet':
        return 'hsl(var(--violet-500))';
      case 'amber':
        return 'hsl(var(--amber-500))';
    }
  }};
`;

/* 柱状图行 */
export const BarChartRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
`;

/* 柱状图标签行 */
export const BarChartLabelRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  font-size: 13.5px;
`;

/* 柱状图标签 */
export const BarChartLabel = styled.span`
  position: relative;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 700;
  font-size: 14px;
  color: hsl(var(--foreground));
`;

/* 柱状图数值 */
export const BarChartValue = styled.span`
  position: relative;
  color: hsl(var(--primary));
  font-weight: 700;
  font-size: 13px;
  text-shadow: 0 0 8px hsl(var(--primary) / 0.3);
`;

/* 柱状图背景轨道 */
export const BarTrack = styled.div`
  position: relative;
  height: 0.875rem;
  overflow: hidden;
  border-radius: 9999px;
  background: hsl(var(--muted) / 0.5);
  border: 1px solid hsl(var(--border) / 0.3);
`;

/* 柱状图填充容器 */
export const BarFill = styled.div<{ $width: number }>`
  display: flex;
  height: 100%;
  overflow: hidden;
  border-radius: 9999px;
  width: ${(props) =>
    props.$width > 0 ? `${Math.max(props.$width, 6)}%` : '0%'};
`;

/* 柱状图分段 */
export const BarSegment = styled.div<{
  $color: 'sky' | 'violet' | 'amber';
  $width: number;
}>`
  position: relative;
  height: 100%;
  width: ${(props) => props.$width}%;
  box-shadow: 0 0 8px ${(props) => {
    switch (props.$color) {
      case 'sky':
        return 'hsl(var(--sky-500) / 0.4)';
      case 'violet':
        return 'hsl(var(--violet-500) / 0.4)';
      case 'amber':
        return 'hsl(var(--amber-500) / 0.4)';
    }
  }};
  background: ${(props) => {
    switch (props.$color) {
      case 'sky':
        return 'hsl(var(--sky-500))';
      case 'violet':
        return 'hsl(var(--violet-500))';
      case 'amber':
        return 'hsl(var(--amber-500))';
    }
  }};
`;

/* 空柱状图容器 */
export const EmptyBarChart = styled.div`
  position: relative;
  border-radius: 1rem;
  border: 1px dashed hsl(var(--border) / 0.5);
  padding: 2rem;
  text-align: center;
  font-size: 14px;
  font-weight: 500;
  color: hsl(var(--muted-foreground));
  background: hsl(var(--muted) / 0.2);
`;

/* 弹框内容容器 */
export const PopupContent = styled.div`
  position: relative;
  padding: 1.5rem;
  padding-top: 1rem;
`;

/* 预格式化内容 */
export const PreformattedContent = styled.pre`
  position: relative;
  white-space: pre-wrap;
  font-size: 13px;
  font-family: monospace;
  color: hsl(var(--foreground));
  background: hsl(var(--muted) / 0.5);
  padding: 1rem;
  border-radius: 0.75rem;
  max-height: 400px;
  overflow-y: auto;
  border: 1px solid hsl(var(--border) / 0.3);
`;
