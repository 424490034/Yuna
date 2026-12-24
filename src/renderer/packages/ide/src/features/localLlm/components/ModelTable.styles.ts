/**
 * 模型表格的 styled-components 样式。
 */
import styled from 'styled-components';
import { localLlmTheme as theme } from '../theme/localLlmTheme';

// 模型列表容器：纵向滚动卡片列表
export const ListShell = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 16px;
  scrollbar-width: thin;
`;

// 表格容器（保留给历史引用，覆盖 antd 默认外观为共享主题令牌）
export const TableShell = styled.div`
  flex: 1;
  min-height: 0;
  overflow: hidden;

  && .ant-table {
    background: transparent;
    color: ${theme.textPrimary};
    font-size: var(--void-font-size-sm);
  }

  && .ant-table-thead > tr > th {
    padding: 8px 12px;
    background: ${theme.panel};
    border-bottom: 1px solid ${theme.border};
    color: ${theme.textMuted};
    font-size: var(--void-font-size-xs);
    font-weight: var(--void-font-weight-medium);
    white-space: nowrap;
  }

  && .ant-table-tbody > tr > td {
    padding: 9px 12px;
    border-bottom: 1px solid ${theme.borderSoft};
    background: transparent;
    color: ${theme.textSecondary};
    vertical-align: middle;
  }

  && .ant-table-tbody > tr.ant-table-row {
    cursor: pointer;
  }

  && .ant-table-tbody > tr.ant-table-row:hover > td {
    background: ${theme.overlay};
  }

  && .ant-table-tbody > tr.is-selected > td,
  && .ant-table-tbody > tr.is-selected:hover > td {
    background: ${theme.selected};
  }

  && .ant-table-tbody > tr.ant-table-row:focus-visible {
    outline: 2px solid ${theme.accent};
    outline-offset: -2px;
  }

  && .ant-table-placeholder > td {
    border-bottom: 0;
  }

  && .ant-table-placeholder:hover > td {
    background: transparent;
  }

  && .ant-table-body {
    scrollbar-width: thin;
  }
`;

// 名称列外层
export const NameCell = styled.div`
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

// 名称主行
export const NamePrimary = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: ${theme.textPrimary};
  font-weight: var(--void-font-weight-medium);
`;

// 名称文本，超出时省略
export const NameText = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// 模型 ID 次行
export const ModelIdText = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: ${theme.textMuted};
  font-family: var(--void-code-font-family);
  font-size: var(--void-font-size-xs);
`;

// 视觉能力标记
export const VisionMark = styled.span`
  display: inline-flex;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;
