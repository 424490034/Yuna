/**
 * DiscoverDialog 的样式组件。
 */

import styled from 'styled-components';
import { localLlmTheme as theme } from '../theme/localLlmTheme';

// 结果列表容器
export const ResultList = styled.ul`
  list-style: none;
  margin: 12px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// 单个仓库条目
export const ResultItem = styled.li`
  padding: 10px 12px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-md);
  background: ${theme.background};
`;

// 仓库 ID
export const RepoId = styled.div`
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
  font-weight: 600;
  overflow-wrap: anywhere;
`;

// 仓库标题行（名称与查看文件按钮）
export const RepoHeader = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
`;

// 仓库主要信息列
export const RepoMain = styled.div`
  min-width: 0;
`;

// 仓库元信息
export const RepoMeta = styled.div`
  margin-top: 4px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// GGUF 文件详情列表
export const FileList = styled.div`
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid ${theme.borderSoft};
  color: ${theme.textMuted};
  font-family: var(--void-code-font-family);
  font-size: var(--void-font-size-sm);
  overflow-wrap: anywhere;
`;

// 单个 GGUF 文件行
export const FileRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`;

// GGUF 文件信息
export const FileInfo = styled.span`
  min-width: 0;
  overflow-wrap: anywhere;
`;

// 下载状态行
export const DownloadMeta = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// 空结果或失败提示
export const Notice = styled.div`
  padding: 24px 12px;
  text-align: center;
  color: ${theme.textMuted};
`;

// 更新检查结果区域
export const UpdatesBox = styled.div`
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
  overflow-wrap: anywhere;
`;

// 更新检查按钮行
export const UpdatesAction = styled.div`
  display: flex;
  justify-content: flex-end;
  margin-top: 8px;
`;

// 单条更新检查结果行
export const UpdateRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`;

// 显存档位切换行
export const TierRow = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin: 12px 0 4px;
  font-size: var(--void-font-size-xs);
  color: ${theme.textMuted};
`;

// 档位行前缀文案
export const TierLabel = styled.span`
  margin-right: 2px;
`;

// 推荐文件行
export const RecommendRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 6px;
  padding: 8px 12px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-lg);
  background: ${theme.overlay};
`;

// 推荐文件文案
export const RecommendText = styled.span`
  min-width: 0;
  font-size: var(--void-font-size-xs);
  line-height: 1.5;
  color: ${theme.textSecondary};
`;
