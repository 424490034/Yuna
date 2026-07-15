// info SiblingNavigator 样式定义 - styled-components 样式组件
import styled from 'styled-components';
// 颜色常量
import { Color } from '../../../../../../styles/Color';
// 字体大小常量
import { FontSize } from '../../../../../../styles/FontSize';

// info 导航器容器 - 水平排列箭头和位置标签
export const NavigatorContainer = styled.nav`
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
  user-select: none;
`;

// info 导航箭头按钮 - 支持禁用态
export const NavButton = styled.button<{ disabled?: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: ${Color.Transparent};
  cursor: ${(props) => (props.disabled ? 'default' : 'pointer')};
  color: ${(props) => (props.disabled ? Color.DisableColor : Color.TextSecondary)};
  padding: 0 2px;
  font-size: ${FontSize.XSmall};
  line-height: 1;

  &:hover {
    color: ${(props) => (props.disabled ? Color.DisableColor : Color.Primary)};
  }
`;

// info 位置标签 - 显示当前/总数
export const PositionLabel = styled.span`
  color: ${Color.TextSecondary};
  font-size: ${FontSize.XSmall};
  min-width: 28px;
  text-align: center;
`;

// info 新建分支按钮
export const NewBranchButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: ${Color.Transparent};
  cursor: pointer;
  color: ${Color.TextSecondary};
  padding: 0 2px;
  font-size: ${FontSize.XSmall};
  line-height: 1;

  &:hover {
    color: ${Color.Primary};
  }
`;
