/**
 * 文档检索页局部样式：两栏卡片内的字段行、文件夹行与命中结果。
 */
import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';

// 行：输入框和按钮同行，空间不足时换行
export const Row = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;

  > .ant-input,
  > .ant-input-affix-wrapper,
  > .ant-select {
    flex: 1;
    min-width: 180px;
  }
`;

// 字段
export const Field = styled.label`
  display: flex;
  flex-direction: column;
  gap: 8px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.5;
`;

// 布尔字段：控件在左、说明在右
export const ToggleRow = styled.label`
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 10px;
  color: ${theme.textSecondary};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;
  cursor: pointer;

  > span {
    flex: 1;
    min-width: 0;
  }
`;

// 提示
export const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;
`;

// 文件夹行
export const FolderRow = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 12px 0;
  border-top: 1px solid ${theme.borderSoft};
  font-size: var(--void-font-size-xs);
  color: ${theme.textPrimary};

  > span:first-child {
    flex: 1 1 260px;
    min-width: 0;
    line-height: 1.6;
    overflow-wrap: anywhere;
  }
`;

// 检索结果列表
export const SearchResults = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

// 命中文本
export const HitText = styled.div`
  margin-top: 4px;
  padding: 10px 12px;
  border: 1px solid ${theme.borderSoft};
  border-radius: 12px;
  background: ${theme.overlay};
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;
  max-height: 180px;
  overflow-y: auto;
`;
