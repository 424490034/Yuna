import styled from 'styled-components';
import { FontSize } from '../../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../../styles/FontWeight';
import type { CommonFilesGridRowStyleProps } from './CommonFilesVirtualRowRenderer.styles';

// info 内容模式文件按钮
export const ContentButton = styled.button`
  width: 100%;
  min-width: 0;
  min-height: 86px;
  display: flex;
  align-items: center;
  gap: 16px;
  border: 1px solid var(--theme-window-border);
  border-radius: 16px;
  padding: 14px 16px;
  color: var(--theme-window-text-primary);
  background: var(--theme-window-surface-soft);
  cursor: pointer;
  text-align: left;

  &:hover,
  &[data-selected='true'] {
    background: rgba(92, 166, 255, 0.24);
  }

  &[data-selected='true'] {
    box-shadow: inset 0 0 0 1px var(--theme-window-highlight);
  }
`;

// info 文件元信息容器
export const MetaWrap = styled.div`
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
`;

// info 平铺模式文件名
export const TileFileName = styled.span`
  min-width: 0;
  overflow: hidden;
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 内容模式文件名
export const ContentFileName = styled.span`
  min-width: 0;
  overflow: hidden;
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 文件元信息文字
export const FileMeta = styled.span`
  min-width: 0;
  overflow: hidden;
  color: var(--theme-window-text-secondary);
  font-size: ${FontSize.Small};
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 图标模式虚拟行
export const IconGridRow = styled.div<CommonFilesGridRowStyleProps>`
  width: 100%;
  display: grid;
  grid-template-columns: repeat(${({ $columns }) => $columns}, minmax(0, 1fr));
  gap: 0 ${({ $config }) => `${$config.columnGap}px`};
  align-items: start;
  justify-items: center;
  padding: 0 4px;
`;
