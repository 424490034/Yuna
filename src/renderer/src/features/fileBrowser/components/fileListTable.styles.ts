/**
 * 文件共享浏览器 — 文件列表表格样式
 */
import styled from 'styled-components';
import { Color } from '../../../styles/Color';
import { FontSize } from '../../../styles/FontSize';

/** 表格外层包装器：圆角卡片 + 阴影 */
export const TableWrapper = styled.div<{ isDark: boolean }>`
  border: 1px solid ${({ isDark }) => (isDark ? '#2d2d44' : Color.BorderColor)};
  border-radius: 10px;
  overflow: hidden;
  box-shadow: ${({ isDark }) =>
    isDark
      ? '0 2px 8px rgba(0,0,0,0.3)'
      : '0 2px 8px rgba(0,0,0,0.06)'};

  /* 表格背景 */
  .ant-table {
    background: ${({ isDark }) => (isDark ? '#1e1e2e' : '#ffffff')};
  }

  /* 表头样式 */
  .ant-table-thead > tr > th {
    font-size: ${FontSize.Medium};
    font-weight: 600;
    color: ${({ isDark }) => (isDark ? '#cdcdcd' : '#333333')};
    background: ${({ isDark }) => (isDark ? '#2a2a3e' : '#f8f8f8')};
    border-bottom: 1px solid
      ${({ isDark }) => (isDark ? '#2d2d44' : Color.BorderColor)};
  }

  /* 单元格样式 */
  .ant-table-tbody > tr > td {
    border-bottom: 1px solid
      ${({ isDark }) => (isDark ? '#2d2d44' : Color.BorderColor)};
    color: ${({ isDark }) => (isDark ? '#cdcdcd' : '#333333')};
  }

  .ant-table-tbody > tr:last-child > td {
    border-bottom: none;
  }

  /* 行 hover 效果 */
  .ant-table-row:hover > td {
    background: ${({ isDark }) =>
      isDark ? 'rgba(44,104,255,0.08)' : 'rgba(44,104,255,0.04)'} !important;
  }

  /* 空状态居中 */
  .ant-empty-description {
    color: ${({ isDark }) => (isDark ? '#999' : '#767676')};
  }

  /* antd Table 空状态图标 */
  .ant-empty-img-simple-path {
    fill: ${({ isDark }) => (isDark ? '#666' : undefined)};
  }

  .ant-empty-img-simple-ellipse {
    fill: ${({ isDark }) => (isDark ? '#333' : undefined)};
  }

  .ant-empty-img-simple-g {
    stroke: ${({ isDark }) => (isDark ? '#444' : undefined)};
  }
`;

/** 文件名单元格布局 */
export const FileNameCell = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

/** 文件图标包装器 */
export const FileIconWrapper = styled.span`
  font-size: 18px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
`;

/** 普通文件的下载链接 */
export const FileLink = styled.a<{ isDark: boolean }>`
  color: ${({ isDark }) => (isDark ? '#cdcdcd' : '#333333')};
  font-size: ${FontSize.Medium};
  text-decoration: none;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  &:hover {
    color: ${Color.Primary};
    text-decoration: underline;
  }
`;

/** 文件夹的导航链接 */
export const FolderLink = styled.a<{ isDark: boolean }>`
  color: ${Color.Primary};
  font-size: ${FontSize.Medium};
  text-decoration: none;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  &:hover {
    text-decoration: underline;
  }
`;

/** 文件大小文字 */
export const SizeText = styled.span<{ isDark: boolean }>`
  color: ${({ isDark }) => (isDark ? '#999' : '#666666')};
  font-size: 13px;
`;

/** 文件类型文字 */
export const TypeText = styled.span<{ isDark: boolean }>`
  color: ${({ isDark }) => (isDark ? '#999' : '#666666')};
  font-size: 13px;
`;

/** 修改时间文字 */
export const TimeText = styled.span<{ isDark: boolean }>`
  color: ${({ isDark }) => (isDark ? '#888' : '#767676')};
  font-size: ${FontSize.Small};
`;
