/**
 * 工作台样式：左右主区、下一步卡列、统一 API 条与底部三卡（Plinth 0.1.8 原型布局）。
 */
import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { PT_RADIUS as r } from '../../theme/plinthTokens';

// 左右两栏：左 hero + API 条 + 三卡，右「下一步」列
export const StudioGrid = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1.65fr) minmax(280px, 1fr);
  gap: 18px;
  align-items: start;
  padding: 8px 22px 28px;
  overflow-y: auto;

  @media (max-width: 1180px) {
    grid-template-columns: 1fr;
  }
`;

// 左主列
export const StudioLeft = styled.div`
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

// 全宽工作台石板
export const HeroSlab = styled.section`
  border: 1px solid var(--llm-slab-hair);
  border-radius: 30px;
  background: linear-gradient(205deg, var(--llm-slab-from), var(--llm-slab-to));
  box-shadow: ${theme.shadow};
  padding: 24px 28px 22px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  text-align: center;
`;

// 石板顶部标签行（小药丸标题）
export const SlabTag = styled.span`
  padding: 4px 14px;
  border-radius: 9999px;
  background: color-mix(in srgb, var(--llm-slab-ink) 10%, transparent);
  color: var(--llm-slab-meta);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.4px;
`;

// 石板大标题
export const HeroTitle = styled.h1`
  margin: 0;
  font-size: 32px;
  font-weight: 700;
  letter-spacing: -0.5px;
  line-height: 1.15;
  color: var(--llm-slab-ink);
`;

// 石板内半透面板（放参数与显存）
export const SlabPanel = styled.div`
  width: 100%;
  padding: 12px 16px;
  border: 1px solid var(--llm-slab-hair);
  border-radius: 20px;
  background: color-mix(in srgb, var(--llm-slab-ink) 6%, transparent);
  display: flex;
  flex-direction: column;
  gap: 8px;
  text-align: left;
  color: var(--llm-slab-meta);
  font-size: 12.5px;
`;

// 石板进度条
export const SlabBar = styled.div`
  height: 8px;
  width: 100%;
  border-radius: 9999px;
  background: var(--llm-slab-hair);
  overflow: hidden;
`;

// 石板进度填充
export const SlabBarFill = styled.i<{ $percent: number }>`
  display: block;
  height: 100%;
  border-radius: 9999px;
  background: var(--llm-slab-ink);
  width: ${({ $percent }) => Math.max(0, Math.min(100, $percent))}%;
  transition: width 0.2s ease;
`;

// 石板按钮行
export const HeroButtons = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 10px;
  margin-top: 4px;

  .ant-btn {
    border-radius: 9999px;
    min-height: 42px;
    padding: 0 24px;
    font-weight: 600;
  }
`;

// 「下一步」右列容器
export const NextColumn = styled.aside`
  display: flex;
  flex-direction: column;
  gap: 18px;
`;

// 右列 eyebrow
export const NextEyebrow = styled.h2`
  margin: 0 0 10px 6px;
  font-size: 13px;
  font-weight: 700;
  color: ${theme.textSecondary};
`;

// 步骤行（编号胶囊 + 标题）
export const StepHead = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
`;

// 编号胶囊
export const StepNum = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  height: 24px;
  padding: 0 8px;
  border-radius: 9999px;
  background: ${theme.overlay};
  color: ${theme.textPrimary};
  font-size: 12px;
  font-weight: 700;
`;

// 步骤标题
export const StepTitle = styled.h3`
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  color: ${theme.textPrimary};
`;

// pebble 大卡（通用）
export const PebbleCard = styled.section`
  border: 1px solid ${theme.border};
  border-radius: ${r.panel};
  background: ${theme.panel};
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

// 卡内弱说明
export const CardHint = styled.p`
  margin: 0;
  color: ${theme.textMuted};
  font-size: 12.5px;
  line-height: 1.55;
`;

// 统一 API 条
export const ApiBar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 16px 20px;
  border: 1px solid ${theme.border};
  border-radius: ${r.row};
  background: ${theme.panel};
`;

// API 地址 mono 文本
export const ApiMono = styled.code`
  flex: 1;
  min-width: 180px;
  padding: 8px 12px;
  border-radius: 12px;
  background: ${theme.overlay};
  font-family: var(--void-code-font-family);
  font-size: 13px;
  color: ${theme.textPrimary};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

// 底部三卡网格
export const BottomGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;

  @media (max-width: 1320px) {
    grid-template-columns: 1fr;
  }
`;

// 键值对网格
export const KvGrid = styled.dl`
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 6px 14px;
  margin: 0;
  font-size: 13px;

  dt {
    color: ${theme.textMuted};
  }

  dd {
    margin: 0;
    text-align: right;
    color: ${theme.textPrimary};
    font-variant-numeric: tabular-nums;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

// 最近使用行
export const RecentRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 12.5px;
  padding: 6px 0;
  border-bottom: 1px dashed ${theme.borderSoft};

  &:last-child {
    border-bottom: none;
  }
`;
