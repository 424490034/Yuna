// info 翻译页面样式
// info 使用 styled-components 编写页面布局
import styled from 'styled-components';

// info 页面根容器
export const PageContainer = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 20px;
  overflow: hidden;
`;

// info 顶部工具栏（语言选择 + 操作按钮）
export const Toolbar = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
  flex-shrink: 0;
`;

// info 语言选择栏（源语言 / 交换按钮 / 目标语言）
export const LanguageBar = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
`;

// info 源/目标语言下拉容器（限制宽度）
export const LanguageSelectWrapper = styled.div`
  min-width: 160px;
  max-width: 220px;
`;

// info 交换按钮容器
export const SwapButtonWrapper = styled.div`
  flex-shrink: 0;
`;

// info 操作按钮区
export const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
`;

// info 双栏内容区（源文本 / 译文）
export const PanesWrapper = styled.div`
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  flex: 1;
  min-height: 0;
`;

// info 单栏容器（输入框或结果框）
export const Pane = styled.div`
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: #1e1e1e;
  border: 1px solid #333;
  border-radius: 8px;
  overflow: hidden;
`;

// info 单栏头部（标题与辅助操作）
export const PaneHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-bottom: 1px solid #333;
  background: #252525;
  flex-shrink: 0;
`;

// info 头部标题
export const PaneTitle = styled.span`
  font-size: 13px;
  font-weight: 500;
  color: #e0e0e0;
`;

// info 头部右侧操作容器
export const PaneActions = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
`;

// info 文本区域（textarea 或展示区）
export const PaneBody = styled.div`
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
`;

// info 底部信息栏（字符数统计等）
export const PaneFooter = styled.div`
  padding: 4px 16px;
  font-size: 12px;
  color: ${({ theme }) => theme.colors?.textSecondary || '#999'};
  text-align: right;
  border-top: 1px solid ${({ theme }) => theme.colors?.borderSecondary || '#f0f0f0'};
  flex-shrink: 0;
`;

// info 内联样式风格的 textarea（避免 antd Input 自带样式溢出）
export const StyledTextarea = styled.textarea`
  width: 100%;
  height: 100%;
  padding: 12px 16px;
  background: transparent;
  border: none;
  outline: none;
  resize: none;
  color: #e0e0e0;
  font-size: 14px;
  font-family:
    -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu,
    Cantarell, 'Open Sans', 'Helvetica Neue', sans-serif;
  line-height: 1.6;

  &::placeholder {
    color: #666;
  }
`;

// info 译文展示区（只读）
export const OutputContent = styled.div`
  width: 100%;
  height: 100%;
  padding: 12px 16px;
  overflow-y: auto;
  color: #e0e0e0;
  font-size: 14px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
`;

// info 译文为空时的占位提示
export const Placeholder = styled.div`
  color: #666;
  font-size: 14px;
`;

// info 检测到的语言标签
export const DetectedLabel = styled.span`
  font-size: 12px;
  color: #85abfb;
  margin-left: 8px;
`;

// info 错误提示
export const ErrorBanner = styled.div`
  padding: 8px 12px;
  margin-bottom: 12px;
  border-radius: 6px;
  background: rgba(255, 77, 79, 0.1);
  border: 1px solid rgba(255, 77, 79, 0.3);
  color: #ff4d4f;
  font-size: 13px;
`;
