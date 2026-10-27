// info QuickActions 样式定义 — styled-components 样式组件
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontFamily } from '../../../../styles/FontFamily';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { Radius } from '../../../../styles/Radius';
import { Spacing } from '../../../../styles/Spacing';

// info 外层容器 — 纵向排列各快捷指令分组
export const QuickActionsRoot = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.MD};
  width: 100%;
  font-family: ${FontFamily.system};
`;

// info 单个分组容器
export const GroupSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.SM};
  width: 100%;
`;

// info 分组标题
export const GroupTitle = styled.div`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextSecondary};
`;

// info 指令按钮行 — 自动换行排列
export const ItemsRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${Spacing.SM};
`;

// info 单条快捷指令按钮
export const ActionButton = styled.button`
  padding: ${Spacing.SM} ${Spacing.MD};
  border: 1px solid ${Color.BorderColor};
  border-radius: ${Radius.Medium};
  background: ${Color.WhiteBg};
  color: ${Color.TextPrimary};
  font-family: ${FontFamily.system};
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Regular};
  line-height: 1.4;
  cursor: pointer;
  transition:
    color 0.2s ease,
    border-color 0.2s ease,
    background-color 0.2s ease;

  &:hover {
    border-color: ${Color.Primary};
    color: ${Color.Primary};
  }

  &:focus-visible {
    outline: 2px solid ${Color.Primary};
    outline-offset: 2px;
  }
`;
