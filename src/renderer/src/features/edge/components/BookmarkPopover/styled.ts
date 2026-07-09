import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';

// 浮层容器
export const Popover = styled.div`
  position: absolute;
  top: 44px;
  right: 16px;
  z-index: 60;
  width: 380px;
  border-radius: 14px;
  background: ${Color.EdgePanelBackground};
  border: 1px solid ${Color.EdgeWhiteAlpha10};
  box-shadow: 0 18px 42px ${Color.EdgeShadow};
  color: ${Color.White};
  overflow: hidden;
`;

// 头部
export const PopoverHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-bottom: 1px solid ${Color.EdgeWhiteAlpha08};
`;

// 标题
export const PopoverTitle = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: 600;
`;

// 内容区
export const PopoverBody = styled.div`
  display: grid;
  gap: 12px;
  padding: 14px 16px 16px;
`;

// 表单组
export const FieldGroup = styled.div`
  display: grid;
  gap: 8px;
`;

// 标签
export const FieldLabel = styled.div`
  font-size: ${FontSize.XSmall};
  color: ${Color.EdgeWhiteAlpha50};
`;

// 操作区
export const ActionRow = styled.div`
  display: flex;
  gap: 8px;
  justify-content: flex-end;
`;

// 当前页面信息
export const PageInfo = styled.div`
  display: grid;
  gap: 4px;
  padding: 10px 12px;
  border-radius: 10px;
  background: ${Color.EdgeWhiteAlpha06};
`;

// 页面标题
export const PageTitle = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: ${FontSize.Small};
  color: ${Color.White};
`;

// 页面地址
export const PageUrl = styled.div`
  font-size: ${FontSize.XSmall};
  color: ${Color.EdgeWhiteAlpha50};
  word-break: break-all;
`;
