// info 项目集 Dropbox 风格视图样式（卡片/列表行/紧凑卡/详情面板/切换器）
import styled from 'styled-components';
import { Button } from 'antd';
import { Color } from '../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../styles/FontWeight';

// info 网格卡片容器（白底圆角 hairline，hover 主色过渡）
export const CardWrapper = styled.div`
  background: ${Color.White};
  border: 1px solid ${Color.BorderColorTwo};
  border-radius: 12px;
  padding: 12px;
  cursor: pointer;
  transition: border-color 0.2s ease-out, box-shadow 0.2s ease-out;

  &:hover {
    border-color: ${Color.Primary};
    box-shadow: 0 4px 12px ${Color.CardShadow};
  }
`;

// info 卡片顶部行（星标 + 菜单）
export const CardTopRow = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  min-height: 28px;
`;

// info 置顶星标按钮（active 实星主色）
export const StarButton = styled(Button)<{ $active?: boolean }>`
  color: ${(props) => (props.$active ? Color.Primary : Color.TextDesc)} !important;

  &:hover {
    color: ${Color.Primary} !important;
  }
`;

// info ⋮ 菜单触发器
export const MenuTrigger = styled.span`
  color: ${Color.TextSecondary};
  cursor: pointer;
  padding: 0 4px;

  &:hover {
    color: ${Color.Primary};
  }
`;

// info 居中大图标块（56px 圆角方块）
export const CardIconBlock = styled.div`
  width: 56px;
  height: 56px;
  margin: 16px auto 12px;
  border-radius: 12px;
  background: ${Color.PrimaryLight};
  color: ${Color.Primary};
  font-size: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
`;

// info 卡片名称（居中单行截断）
export const CardName = styled.div`
  text-align: center;
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

// info 卡片分隔线
export const CardDivider = styled.div`
  height: 1px;
  background: ${Color.BorderColorTwo};
  margin: 12px 0 10px;
`;

// info 卡片底部行（成员数 + 徽标组）
export const CardBottomRow = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
`;

// info 成员数文本
export const CountText = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

// info 徽标行
export const BadgeRow = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
`;

// info 类型字母徽标（固定色板底、白字）
export const TypeIconChip = styled.span<{ $bg: string }>`
  min-width: 22px;
  height: 22px;
  padding: 0 4px;
  border-radius: 6px;
  background: ${(props) => props.$bg};
  color: #ffffff;
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  display: inline-flex;
  align-items: center;
  justify-content: center;
`;

// info 默认本应用徽标（typeIcons 为空时）
export const AppBadgeChip = styled.span`
  width: 22px;
  height: 22px;
  border-radius: 6px;
  background: ${Color.MutedBg};
  color: ${Color.TextSecondary};
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
`;

// info 溢出计数徽标
export const OverflowChip = styled.span`
  height: 22px;
  padding: 0 6px;
  border-radius: 6px;
  background: ${Color.MutedBg};
  color: ${Color.TextSecondary};
  font-size: ${FontSize.XSmall};
  display: inline-flex;
  align-items: center;
`;

// info 列表行容器
export const ListRow = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  background: ${Color.White};
  border: 1px solid ${Color.BorderColorTwo};
  border-radius: 12px;
  padding: 10px 14px;
  cursor: pointer;
  transition: border-color 0.2s ease-out;

  &:hover {
    border-color: ${Color.Primary};
  }

  & + & {
    margin-top: 10px;
  }
`;

// info 列表行图标块（36px）
export const ListIconBlock = styled.div`
  width: 36px;
  height: 36px;
  border-radius: 9px;
  background: ${Color.PrimaryLight};
  color: ${Color.Primary};
  font-size: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
`;

// info 列表行主信息区
export const ListMain = styled.div`
  flex: 1;
  min-width: 0;
`;

// info 列表行名称（单行截断）
export const ListName = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

// info 列表行描述（单行截断）
export const ListDesc = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

// info 列表行成员数
export const ListCount = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  flex-shrink: 0;
`;

// info 列表行操作区
export const ListActions = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
`;

// info 紧凑小卡容器
export const CompactCard = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  background: ${Color.White};
  border: 1px solid ${Color.BorderColorTwo};
  border-radius: 10px;
  padding: 10px;
  cursor: pointer;
  transition: border-color 0.2s ease-out;

  &:hover {
    border-color: ${Color.Primary};
  }
`;

// info 紧凑小卡名称（单行截断）
export const CompactName = styled.div`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

// info 紧凑小卡成员数
export const CompactCount = styled.div`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
`;

// info 紧凑卡主信息区（min-width 0 保证名称与成员数可收缩截断）
export const CompactMain = styled.div`
  min-width: 0;
`;
