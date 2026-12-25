/**
 * CodingWorkspace 的样式组件：主对话卡 + 右侧控制卡列。
 */

import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';

// 容器
export const Wrap = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: ${theme.background};
`;

// 顶栏（纸面上直接排布，不用整行底板）
export const Header = styled.header`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 24px 10px;
`;

// 标题
export const Title = styled.div`
  color: ${theme.textPrimary};
  font-size: 26px;
  font-weight: 700;
  letter-spacing: -0.4px;
`;

// 页头文字块：eyebrow + 标题两行
export const HeadBlock = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
`;

// 主体双栏：左对话主卡 + 右控制列
export const BodySplit = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  gap: 16px;
  padding: 4px 22px 18px;
`;

// 左对话主卡
export const ChatCard = styled.div`
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border: 1px solid ${theme.border};
  border-radius: 26px;
  background: ${theme.panel};
  overflow: hidden;
`;

// 消息区
export const Messages = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 20px;
`;

// 消息居中列
export const MessageColumn = styled.div`
  width: 100%;
  max-width: 768px;
  margin: 0 auto;
  padding: 20px 0 8px;
  display: flex;
  flex-direction: column;
  gap: 18px;
`;

// 消息气泡
export const Bubble = styled.div<{ $user: boolean }>`
  max-width: 820px;
  padding: 12px 16px;
  border-radius: 18px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.7;
  font-size: var(--void-font-size-sm);
  color: ${theme.textPrimary};
  background: ${(p) => (p.$user ? theme.selected : theme.overlay)};
  border: 1px solid ${theme.borderSoft};
  align-self: ${(p) => (p.$user ? 'flex-end' : 'flex-start')};
`;

// 空状态：图标三联引导 + 大提示
export const Empty = styled.div`
  margin: auto;
  max-width: 520px;
  padding: 36px 20px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
  text-align: center;
  line-height: 1.7;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
`;

// 空态三图标列
export const EmptySteps = styled.div`
  display: flex;
  justify-content: center;
  gap: 36px;

  > div {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    color: ${theme.textSecondary};
    cursor: pointer;

    .anticon {
      font-size: 26px;
      color: ${theme.textMuted};
    }
  }
`;

// 输入区：圆角内嵌框
export const Composer = styled.div`
  margin: 8px 14px 14px;
  padding: 10px 12px;
  border: 1px dashed ${theme.border};
  border-radius: 20px;
  background: ${theme.background};
`;

// 输入列
export const ComposerColumn = styled.div`
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 10px;

  .ant-btn {
    border-radius: 9999px;
    min-height: 38px;
    padding: 0 22px;
    font-weight: 600;
  }
`;

// 输入框下方工具条：左侧工具、右侧固定发送
export const ComposerFooter = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px 12px;
`;

// 工具条左侧操作组
export const ComposerTools = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;

  label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: ${theme.textSecondary};
    font-size: var(--void-font-size-xs);
    cursor: pointer;
  }
`;

// 工具条右侧发送区，始终贴右
export const ComposerSend = styled.div`
  margin-left: auto;
`;

// 提示词匹配列表
export const PromptMatches = styled.div`
  width: 100%;
  margin: 0 0 6px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

// 错误
export const ErrorText = styled.div`
  color: ${theme.danger};
  font-size: var(--void-font-size-xs);
  padding: 0 24px 4px;
`;

// 引用来源
export const Sources = styled.div`
  margin-top: 6px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;
`;

// 右控制列
export const SideColumn = styled.aside`
  width: 300px;
  flex-shrink: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
  scrollbar-width: thin;

  @media (max-width: 1080px) {
    width: 250px;
  }
`;

// 控制卡
export const ControlCard = styled.section`
  border: 1px solid ${theme.border};
  border-radius: 22px;
  background: ${theme.panel};
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

// 控制卡标题
export const ControlTitle = styled.h3`
  margin: 0;
  font-size: 17px;
  font-weight: 700;
  color: ${theme.textPrimary};
`;

// 键值行
export const KvLine = styled.div`
  display: flex;
  justify-content: space-between;
  gap: 10px;
  font-size: 12.5px;
  color: ${theme.textMuted};

  b {
    color: ${theme.textPrimary};
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
`;

// 说明文案
export const NoteText = styled.p`
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: ${theme.textMuted};
`;

// 示例问题胶囊列表
export const ExampleList = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

// 模型选择器宽度盒
export const SelectBox = styled.div`
  width: 220px;
  flex-shrink: 0;

  .ant-select {
    width: 100%;
  }
`;
