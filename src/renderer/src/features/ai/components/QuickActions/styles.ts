// info QuickActions 样式定义 — 现代 AI 欢迎屏（居中品牌头 + 柔和渐变面板 + 圆角指令卡片）
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontFamily } from '../../../../styles/FontFamily';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { Radius } from '../../../../styles/Radius';
import { Spacing } from '../../../../styles/Spacing';

// info 外层容器 — 柔和渐变面板，纵向排列品牌头与指令分组
export const QuickActionsRoot = styled.div`
  display: flex;
  flex-direction: column;
  width: 100%;
  padding: ${Spacing.XXL} ${Spacing.LG};
  border: 1px solid ${Color.BorderColorTwo};
  border-radius: ${Radius.Large};
  background: ${Color.WelcomePanelBackground};
  box-shadow: ${Color.CardShadow};
  font-family: ${FontFamily.system};
`;

// info 品牌头 — 徽标、主标题、副标题整体居中
export const WelcomeHeader = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: ${Spacing.XS};
  margin-bottom: ${Spacing.LG};
`;

// info 品牌徽标 — 圆形渐变底承载符号
export const WelcomeBrand = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  margin-bottom: ${Spacing.XS};
  border-radius: ${Radius.Full};
  background: ${Color.WelcomeBrandBackground};
  color: ${Color.WelcomeBrandInk};
  font-size: ${FontSize.Large};
  line-height: 1;
  box-shadow: ${Color.CardShadow};
`;

// info 欢迎主标题 — 大号半粗强化层级
export const WelcomeGreeting = styled.h2`
  margin: 0;
  font-size: ${FontSize.XXLarge};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextPrimary};
  text-align: center;
`;

// info 欢迎副标题 — 次级说明弱化展示
export const WelcomeSubtitle = styled.p`
  margin: 0;
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Regular};
  color: ${Color.TextSecondary};
  text-align: center;
  line-height: 1.5;
`;

// info 指令分组 — 纵向排列，分组间加间隔
export const GroupSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.SM};
  width: 100%;

  & + & {
    margin-top: ${Spacing.MD};
  }
`;

// info 分组标题 — 居中弱化的小字标签
export const GroupTitle = styled.div`
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextSecondary};
  text-align: center;
  letter-spacing: 0.06em;
`;

// info 指令卡片行 — 居中换行排布
export const ItemsRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: ${Spacing.SM};
`;

// info 指令卡片 — 圆角卡片，hover 抬升并滑出箭头
export const ActionButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: ${Spacing.SM};
  min-width: 132px;
  padding: ${Spacing.MD} ${Spacing.LG};
  border: 1px solid ${Color.BorderColor};
  border-radius: ${Radius.Large};
  background: ${Color.WhiteBg};
  color: ${Color.TextPrimary};
  font-family: ${FontFamily.system};
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  line-height: 1.4;
  text-align: left;
  cursor: pointer;
  box-shadow: ${Color.CardShadow};
  transition:
    transform 0.18s ease,
    box-shadow 0.18s ease,
    border-color 0.18s ease;

  &::after {
    content: '→';
    font-size: ${FontSize.Small};
    color: ${Color.Primary};
    opacity: 0;
    transform: translateX(-4px);
    transition:
      opacity 0.18s ease,
      transform 0.18s ease;
  }

  &:hover {
    border-color: ${Color.Primary};
    box-shadow: ${Color.CardHoverShadow};
    transform: translateY(-2px);
  }

  &:hover::after {
    opacity: 1;
    transform: translateX(0);
  }

  &:focus-visible {
    outline: 2px solid ${Color.Primary};
    outline-offset: 2px;
  }
`;
