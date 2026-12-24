/**
 * 视觉理解工作台样式组件。
 */
import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';

// 部署操作行
export const DeployRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;

  .ant-select {
    min-width: 240px;
  }
`;

// 消息滚动列表
export const MessageList = styled.div`
  max-height: 380px;
  min-height: 220px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 4px 2px;
`;

// 消息气泡
export const MessageBubble = styled.div<{ $user: boolean }>`
  align-self: ${({ $user }) => ($user ? 'flex-end' : 'flex-start')};
  max-width: 86%;
  padding: 11px 15px;
  border-radius: 18px;
  background: ${({ $user }) => ($user ? theme.selected : theme.overlay)};
  border: 1px solid ${theme.borderSoft};
  color: ${theme.textPrimary};
  font-size: 13.5px;
  line-height: 1.65;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
`;

// 气泡内缩略图行
export const ThumbRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;

  img {
    width: 88px;
    height: 64px;
    object-fit: cover;
    border-radius: 10px;
    border: 1px solid ${theme.border};
  }
`;

// 附件预览网格
export const PreviewGrid = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 10px;

  .preview-item {
    position: relative;
    width: 112px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  img {
    width: 112px;
    height: 76px;
    object-fit: cover;
    border-radius: 12px;
    border: 1px solid ${theme.border};
  }

  span {
    font-size: 11px;
    color: ${theme.textMuted};
    text-align: center;
  }
`;

// 底部输入区圆角内嵌框
export const ComposerBox = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid ${theme.border};
  border-radius: 20px;
  background: ${theme.background};
`;

// 输入行
export const ComposerRow = styled.div`
  display: flex;
  align-items: flex-end;
  gap: 8px;
`;

// 操作按钮行
export const ButtonRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
`;

// 示例问题胶囊列
export const ExampleList = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;

  button {
    cursor: pointer;
    border-radius: 9999px;
    border: 1px solid ${theme.borderSoft};
    background: ${theme.overlay};
    color: ${theme.textSecondary};
    font-size: 12px;
    padding: 5px 11px;

    &:hover {
      border-color: ${theme.accent};
      color: ${theme.textPrimary};
    }
  }
`;

// 工具调用轨迹列表
export const ToolTraceBox = styled.div`
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed ${theme.borderSoft};
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 11.5px;
  color: ${theme.textMuted};
`;
