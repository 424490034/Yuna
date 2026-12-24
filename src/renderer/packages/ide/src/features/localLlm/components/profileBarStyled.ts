/**
 * LoadProfileBar 样式。
 */
import styled from 'styled-components';
import { localLlmTheme as theme } from '../theme/localLlmTheme';

// 容器
export const ProfileBarWrap = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border: 1px dashed ${theme.border};
  border-radius: 16px;
  background: ${theme.overlay};

  .profile-hint {
    font-size: var(--void-font-size-xs);
    color: ${theme.textMuted};
  }

  .ant-select {
    flex: 1;
    min-width: 0;
  }
`;

// 第一行：下拉 + 删除
export const ProfileRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// 第二行：输入名称 + 另存
export const ProfileSaveRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;
