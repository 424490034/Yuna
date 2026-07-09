import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

// info 主容器
export const Container = styled.div`
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  background: ${Color.Background};
`;

// info 滚动视口
export const GridViewport = styled.div`
  position: relative;
  flex: 1;
  overflow: auto;
  padding: 12px 8px;
`;

// info 状态提示文案
export const StateHint = styled.div`
  width: 100%;
  text-align: center;
  padding: 40px;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Medium};
`;

// info 底部路径提示
export const PathHint = styled.div`
  padding: 8px 16px;
  border-top: 1px solid ${Color.BorderColor};
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Regular};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 隐藏的图片预览触发容器
export const HiddenPreviewWrap = styled.div`
  display: none;
`;
