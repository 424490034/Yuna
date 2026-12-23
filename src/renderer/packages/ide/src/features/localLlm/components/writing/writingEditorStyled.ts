/**
 * WritingEditor 的样式组件。
 */

import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { Input } from 'antd';

// 容器
export const Wrap = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 16px 14px;
  background: ${theme.background};
`;

// 顶栏：面板底色与正文区分层
export const Header = styled.header`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border: 1px solid ${theme.border};
  border-radius: 20px;
  background: ${theme.panel};
`;

// 主体
export const Body = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  gap: 12px;
`;

// 左栏：大纲列表区
export const Side = styled.aside`
  width: 260px;
  flex-shrink: 0;
  overflow-y: auto;
  border: 1px solid ${theme.border};
  border-radius: 22px;
  background: ${theme.panel};
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  scrollbar-width: thin;
`;

// 中间编辑区
export const Main = styled.div`
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border: 1px solid ${theme.border};
  border-radius: 22px;
  background: ${theme.panel};
`;

// 顶栏标题输入
export const TitleInput = styled(Input)`
  && {
    width: 240px;
    border-color: transparent;
    background: transparent;
    font-weight: var(--void-font-weight-semibold);
  }
`;

// 顶栏占位
export const HeaderSpacer = styled.div`
  flex: 1;
`;

// 场景标题栏
export const SceneBar = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 24px 8px;
`;

// 场景标题组
export const SceneHeading = styled.div`
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  flex: 1;
`;

// 场景名
export const SceneName = styled.div`
  font-size: var(--void-font-size-lg);
  font-weight: var(--void-font-weight-semibold);
  color: ${theme.textPrimary};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// 场景状态标签
export const Chip = styled.span`
  flex-shrink: 0;
  font-size: var(--void-font-size-xs);
  color: ${theme.textMuted};
  border: 1px solid ${theme.borderSoft};
  border-radius: 999px;
  padding: 1px 8px;
`;

// 场景元信息
export const SceneMeta = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 工具栏
export const Toolbar = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 0 24px 10px;
`;

// 工具组
export const ToolGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
`;

// 工具分隔线
export const ToolDivider = styled.div`
  width: 1px;
  height: 18px;
  background: ${theme.borderSoft};
  margin: 0 4px;
`;

// 正文区
export const Prose = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  padding: 0 24px 12px;
`;

// 正文输入
export const ProseInput = styled(Input.TextArea)`
  && {
    flex: 1;
    resize: none;
    font-size: var(--void-font-size-sm);
    line-height: 1.9;
  }
`;

// 空状态
export const EmptyHint = styled.div`
  margin: auto;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// 结果区容器
export const ResultArea = styled.div`
  padding: 0 24px 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// 底部状态栏
export const StatusBar = styled.footer`
  display: flex;
  align-items: center;
  gap: 16px;
  height: 32px;
  flex-shrink: 0;
  padding: 0 16px;
  border-top: 1px solid ${theme.borderSoft};
  background: ${theme.panel};
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 状态栏占位
export const StatusSpacer = styled.div`
  flex: 1;
`;

// 章节卡片
export const ChapterCard = styled.div`
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

// 场景按钮
export const SceneButton = styled.button<{ $active: boolean }>`
  flex: 1;
  min-width: 0;
  border: none;
  text-align: left;
  cursor: pointer;
  padding: 4px 6px;
  border-radius: var(--void-radius-sm);
  background: ${(p) => (p.$active ? theme.selected : 'transparent')};
  color: ${(p) => (p.$active ? theme.accent : theme.textPrimary)};
  font-size: var(--void-font-size-xs);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// 章节标题行
export const ChapterHead = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;
`;

// 场景行
export const SceneRow = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;
`;

// 行
export const Row = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
`;

// 提示
export const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 错误
export const ErrorText = styled(Hint)`
  color: ${theme.danger};
`;

// 任务结果
export const ResultBox = styled.div`
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  padding: 10px 12px;
  background: ${theme.panel};
  white-space: pre-wrap;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
  line-height: 1.7;
  max-height: 260px;
  overflow-y: auto;
`;
