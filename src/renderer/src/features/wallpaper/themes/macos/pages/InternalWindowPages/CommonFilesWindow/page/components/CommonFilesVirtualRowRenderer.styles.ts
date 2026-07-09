import styled from 'styled-components';
import { FontSize } from '../../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../../styles/FontWeight';
import type { CommonFilesVirtualViewConfig } from '../utils/virtualLayout';

// info 虚拟列表总高度容器
export const VirtualWrap = styled.div<{ $height: number }>`
  position: relative;
  width: 100%;
  height: ${({ $height }) => `${$height}px`};
  min-height: 1px;
`;

// info 虚拟列表可见行容器
export const VirtualRow = styled.div<{ $top: number; $height: number }>`
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: ${({ $height }) => `${$height}px`};
  transform: translateY(${({ $top }) => `${$top}px`});
  will-change: transform;
`;

// info 日期分组标题
export const SectionHeader = styled.div`
  min-height: 28px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 8px;
  border-bottom: 1px solid var(--theme-window-border);
`;

// info 日期分组标题文字
export const SectionTitle = styled.span`
  color: var(--theme-window-text-primary);
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
`;

// info 日期分组数量文字
export const SectionCount = styled.span`
  color: var(--theme-window-text-secondary);
  font-size: ${FontSize.Small};
`;

// info 网格虚拟行属性
export type CommonFilesGridRowStyleProps = {
  $columns: number;
  $config: CommonFilesVirtualViewConfig;
};

// info 列表模式虚拟行
export const ListRow = styled.div<CommonFilesGridRowStyleProps>`
  width: 100%;
  display: grid;
  grid-template-columns: repeat(${({ $columns }) => $columns}, minmax(0, 1fr));
  gap: 0 ${({ $config }) => `${$config.columnGap}px`};
  padding: 0 4px;
`;

// info 列表模式文件按钮
export const ListButton = styled.button`
  min-width: 0;
  height: 32px;
  display: flex;
  align-items: center;
  gap: 8px;
  border: 0;
  border-radius: 8px;
  padding: 0 8px;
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

// info 普通文件名文字
export const FileName = styled.span`
  min-width: 0;
  overflow: hidden;
  font-size: ${FontSize.Small};
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 详情模式虚拟行
export const DetailsRow = styled.div`
  width: 100%;
  padding: 0 4px;
`;

// info 详情模式表头行
export const DetailsHeaderRow = styled.div`
  display: grid;
  grid-template-columns: minmax(220px, 1.6fr) minmax(150px, 0.9fr) minmax(
      120px,
      0.7fr
    ) minmax(88px, 0.5fr);
  gap: 10px;
  padding: 0 16px 8px;
  color: var(--theme-window-text-secondary);
  font-size: ${FontSize.Small};
`;

// info 详情模式表头单元格
export const HeaderCell = styled.div`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 详情模式文件按钮
export const DetailRowButton = styled.button`
  width: 100%;
  min-width: 0;
  height: 36px;
  display: grid;
  grid-template-columns: minmax(220px, 1.6fr) minmax(150px, 0.9fr) minmax(
      120px,
      0.7fr
    ) minmax(88px, 0.5fr);
  gap: 10px;
  align-items: center;
  border: 0;
  border-radius: 8px;
  padding: 0 12px;
  color: var(--theme-window-text-primary);
  background: transparent;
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

// info 详情模式文件单元格
export const DetailCell = styled.span`
  min-width: 0;
  overflow: hidden;
  font-size: ${FontSize.Small};
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 平铺模式虚拟行
export const TileRow = styled.div<CommonFilesGridRowStyleProps>`
  width: 100%;
  display: grid;
  grid-template-columns: repeat(${({ $columns }) => $columns}, minmax(0, 1fr));
  gap: 0 ${({ $config }) => `${$config.columnGap}px`};
  padding: 0 4px;
`;

// info 平铺模式文件按钮
export const TileButton = styled.button`
  min-width: 0;
  min-height: 72px;
  display: flex;
  align-items: center;
  gap: 14px;
  border: 1px solid var(--theme-window-border);
  border-radius: 14px;
  padding: 12px;
  color: var(--theme-window-text-primary);
  background: var(--theme-window-surface-soft);
  cursor: pointer;
  text-align: left;
  transition:
    background 0.18s ease,
    transform 0.18s ease;

  &:hover,
  &[data-selected='true'] {
    background: rgba(92, 166, 255, 0.24);
  }

  &:hover {
    transform: translateY(-8px) scale(1.08);
  }

  &[data-selected='true'] {
    box-shadow: inset 0 0 0 1px var(--theme-window-highlight);
  }

  &:active {
    transform: scale(0.96);
  }

  @media (prefers-reduced-motion: reduce) {
    transition: none;

    &:hover,
    &:active {
      transform: none;
    }
  }
`;

// info 内容模式虚拟行
export const ContentRow = styled.div`
  width: 100%;
  padding: 0 4px;
`;
