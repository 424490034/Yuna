import styled from 'styled-components';
import { Input } from '../../../../../components/Form/Input';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';

/** 共享文件夹抽屉容器 */
export const SharedDrawerBody = styled.div`
  display: flex;
  height: 100%;
  min-height: 0;
`;

/** 左侧 Tab 列表 */
export const FolderTabList = styled.div`
  width: 120px;
  flex-shrink: 0;
  overflow-y: auto;
  border-right: 1px solid ${Color.BorderColor};
`;

/** 单个 Tab 按钮 */
export const FolderTabButton = styled.button<{ $active: boolean }>`
  display: block;
  width: 100%;
  padding: 12px 10px;
  border: none;
  border-bottom: 1px solid ${Color.BorderColor};
  background: ${({ $active }) => ($active ? Color.BackgroundBlue : Color.WhiteBg)};
  color: ${({ $active }) => ($active ? Color.Primary : Color.TextColor)};
  font-size: ${FontSize.Small};
  font-weight: ${({ $active }) => ($active ? FontWeight.Bold : FontWeight.Regular)};
  text-align: left;
  cursor: pointer;
  transition: background 0.2s ease;

  &:hover {
    background: ${Color.BackgroundBlue};
  }
`;

/** 右侧文件列表区域 */
export const FileListPanel = styled.div`
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow-y: auto;
`;

/** 右侧粘性搜索区域 */
export const SharedSearchBar = styled.div`
  position: sticky;
  top: 0;
  z-index: 2;
  padding: 12px 12px 8px;
  background: ${Color.WhiteBg};
  border-bottom: 1px solid ${Color.BorderColorTwo};
`;

/** 共享文件搜索输入 */
export const SharedSearchInput = styled(Input.Search)`
  width: 100%;
`;

/** 文件内容滚动区域 */
export const FileListContent = styled.div`
  padding: 12px;
`;

/** 面包屑容器 */
export const BreadcrumbBar = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 12px;
  flex-wrap: wrap;
`;

/** 面包屑片段 */
export const BreadcrumbSegment = styled.button`
  padding: 0;
  border: none;
  background: transparent;
  color: ${Color.Primary};
  font-size: ${FontSize.Small};
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }

  &:last-child {
    color: ${Color.TextColor};
    cursor: default;

    &:hover {
      text-decoration: none;
    }
  }
`;

/** 面包屑分隔符 */
export const BreadcrumbSeparator = styled.span`
  color: ${Color.TextDesc};
  font-size: ${FontSize.XSmall};
`;

/** 文件项容器 */
export const FileItemRow = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 0;
  border-bottom: 1px solid ${Color.BorderColorTwo};
`;

/** 文件图标区域 */
export const FileIconWrap = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  font-size: 20px;
`;

/** 文件信息区域 */
export const FileInfoWrap = styled.div`
  flex: 1;
  min-width: 0;
`;

/** 文件名称 */
export const FileName = styled.div`
  color: ${Color.TextColor};
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  word-break: break-all;
`;

/** 文件元信息 */
export const FileMeta = styled.div`
  margin-top: 2px;
  color: ${Color.TextDesc};
  font-size: ${FontSize.XSmall};
`;

/** 文件操作按钮组 */
export const FileActions = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
`;
