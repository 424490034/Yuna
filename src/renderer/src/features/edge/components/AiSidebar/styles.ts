// info [P4 待删除] 当前无引用：仅供已无引用的 EdgeSenderFooter / EdgeContextInfo 使用，保留至 P4 清理
import styled from 'styled-components';
import { FontSize } from '../../../../styles/FontSize';

// info 侧栏根容器（暗色主题）
export const SidebarWrapper = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  background-color: var(--edge-panel-background);

  .edge-sender {
    width: 100%;
  }
`;

// info 对话消息区域（暗色滚动条）
export const ChatArea = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  background-color: var(--edge-panel-background);

  &::-webkit-scrollbar {
    width: 6px;
  }
  &::-webkit-scrollbar-track {
    background: transparent;
  }
  &::-webkit-scrollbar-thumb {
    background: var(--edge-white-alpha-15);
    border-radius: 3px;
  }
  &::-webkit-scrollbar-thumb:hover {
    background: var(--edge-white-alpha-30);
  }
`;

// info 输入区域（暗色背景）
export const SenderRow = styled.div`
  flex-shrink: 0;
  padding: 8px 12px 12px;
  background-color: var(--edge-panel-background);
  border-top: 1px solid var(--edge-white-alpha-08);
`;

// info 上下文信息行
export const ContextRow = styled.div`
  padding: 12px 16px;
  flex-shrink: 0;
  background-color: var(--edge-panel-background);
  border-bottom: 1px solid var(--edge-white-alpha-08);
`;

// info Skill 选择行
export const SkillRow = styled.div`
  padding: 8px 16px;
  flex-shrink: 0;
  background-color: var(--edge-panel-background);
`;

// info 分隔线
export const Divider = styled.hr`
  width: 100%;
  height: 1px;
  margin: 0;
  border: none;
  background-color: var(--edge-white-alpha-08);
  flex-shrink: 0;
`;

// info Sender 按钮图标样式
export const IconStyle: React.CSSProperties = {
  fontSize: 16,
  color: 'var(--edge-white-alpha-82)',
};

// info 已选元素标签容器
export const SelectedElementRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
`;

// info 已选元素标签
export const SelectedElementTag = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 4px 8px;
  border-radius: 999px;
  background-color: var(--success);
  color: var(--white);
  font-size: ${FontSize.XSmall};
  line-height: 1.3;
`;

// info 已选元素选择器文本
export const SelectedElementSelector = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
`;

// info 已选元素清除按钮
export const SelectedElementClearButton = styled.button`
  flex-shrink: 0;
  border: none;
  padding: 0;
  color: var(--white);
  background: transparent;
  cursor: pointer;
  font-size: ${FontSize.XSmall};
  line-height: 1;
`;

// info EdgeContextInfo 信息容器
export const InfoWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
`;

// info EdgeContextInfo 图标
export const FaviconImg = styled.img`
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  border-radius: 2px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  line-height: 1;
`;

// info EdgeContextInfo 标题
export const TitleText = styled.span`
  font-size: ${FontSize.Small};
  color: var(--edge-white-alpha-82);
  line-height: 1.4;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  text-overflow: ellipsis;
  word-break: break-all;
`;

// info EdgeContextInfo URL
export const UrlText = styled.span`
  font-size: ${FontSize.XSmall};
  color: var(--edge-white-alpha-55);
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

// info EdgeContextInfo 空态文本
export const EmptyText = styled.span`
  font-size: ${FontSize.Small};
  color: var(--edge-white-alpha-45);
`;

// info 错误提示
export const ErrorHint = styled.div`
  padding: 8px 16px;
  font-size: ${FontSize.Small};
  color: var(--error);
  text-align: center;
  background-color: var(--edge-white-alpha-06);
  border-radius: 6px;
  margin: 0 16px 8px;
`;