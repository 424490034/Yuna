import styled from 'styled-components';
import { Space } from 'antd';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

/** 页面容器 */
export const Wrapper = styled(Space)`
  width: min(96%, 1000px);
  margin: 0 7px !important;
  &.show {
    .tile::after {
      content: ' ' !important;
    }
  }
`;

/** 页面标题 */
export const Title = styled.div`
  font-size: ${FontSize.Medium};
  color: ${Color.TextPrimary};
  font-weight: ${FontWeight.Medium};
`;

/** 列表区域 */
export const ListArea = styled.div`
  width: 100%;
`;

/** 空状态提示 */
export const EmptyText = styled.div`
  padding: 24px 0;
  text-align: center;
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
`;

/** 绑定状态标签 */
export const StatusTag = styled.span<{ $active: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 10px;
  border-radius: 10px;
  font-size: ${FontSize.XSmall};
  color: ${(props) => (props.$active ? Color.Success : Color.TextDesc)};
  background: ${(props) =>
    props.$active ? 'rgba(33, 201, 144, 0.12)' : 'rgba(156, 163, 175, 0.12)'};
`;

/** 状态圆点 */
export const StatusDot = styled.span<{ $active: boolean }>`
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: ${(props) => (props.$active ? Color.Success : Color.TextDesc)};
`;
