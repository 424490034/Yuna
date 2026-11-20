import styled from 'styled-components';
import { DownloaderButton } from '../../../components/ui/Button';
import { DownloaderTheme } from '../../../styles/tokens';
import { normalizeDirectoryKey } from '../../../utils/directoryKey';

/** 目录列表 */
export const List = styled.ul`
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
`;

/** 目录列表行 */
export const ListItem = styled.li`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dl-muted) 40%, transparent);
`;

/** 目录路径 */
export const PathText = styled.span`
  flex: 1;
  min-width: 0;
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.5;
  word-break: break-all;
`;

/** 添加入口 */
export const AddRow = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
`;

/** 目录选择容器 */
export const AddPicker = styled.div`
  flex: 1 1 220px;
  min-width: 0;
`;

/** 空列表提示 */
export const EmptyText = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
`;

/** 列表操作按钮 */
export const RowAction = styled(DownloaderButton)`
  & > svg {
    width: 14px;
    height: 14px;
  }
`;

/**
 * 生成收藏操作标识
 * @param directory 目录
 * @returns 操作标识
 */
export const favoriteActionKey = (directory: string): string =>
  `favorite:${normalizeDirectoryKey(directory)}`;

/**
 * 生成历史操作标识
 * @param directory 目录
 * @returns 操作标识
 */
export const historyActionKey = (directory: string): string =>
  `history:${normalizeDirectoryKey(directory)}`;
