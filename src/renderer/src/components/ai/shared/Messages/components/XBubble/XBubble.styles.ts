// info XBubble 样式定义 — styled-components 样式组件
// info 采用气泡聊天框风格：用户消息右对齐（蓝色填充气泡），助手消息左对齐（白色卡片气泡）
// info 底部操作栏（Footer）渲染在气泡内部，通过 Bubble 组件的 footer 插槽放置
// info 气泡样式通过 Bubble 的 styles prop 控制，不使用 !important 覆盖
import styled from 'styled-components';
// 字体大小常量
import { FontSize } from '../../../../../../styles/FontSize';
// 字重常量
import { FontWeight } from '../../../../../../styles/FontWeight';

// info 消息行容器 — 根据 placement 决定对齐方向
// info 用户消息右对齐 (flex-end)，助手消息左对齐 (flex-start)
export const MessageRow = styled.div<{ $placement: 'start' | 'end' }>`
  display: flex;
  flex-direction: column;
  align-items: ${({ $placement }) => ($placement === 'end' ? 'flex-end' : 'flex-start')};
  max-width: 100%;
  margin-bottom: 16px;
`;

// info 气泡 + 目录水平行 — 水平排列气泡和目录
// info 使用 fit-content 宽度使容器仅包裹内容宽度，气泡和目录在左侧紧凑排列
// info 同时保留 block-level 特性以确保 position: sticky 正常工作
export const BubbleContentRow = styled.div`
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  position: relative;
  width: fit-content;
  max-width: 85%;
`;

// info 气泡包装器 — 跟随内容宽度，不拉伸
export const BubbleWrapper = styled.div`
  min-width: 0;
`;

// info 气泡头部容器 — 水平排列模型名/时间戳/token 信息
export const HeaderContainer = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: ${FontSize.XSmall};
  color: var(--text-secondary);
  margin-bottom: 4px;
  user-select: none;
`;

// info 模型名称 — 加粗、主文本色
export const ModelName = styled.span`
  font-weight: ${FontWeight.Medium};
  color: var(--text-primary);
`;

// info 时间戳 — 次要文本色、半透明
export const Timestamp = styled.span`
  color: var(--text-secondary);
  opacity: 0.7;
`;

// info Token 用量信息 — 次要文本色、半透明
export const TokenInfo = styled.span`
  color: var(--text-secondary);
  opacity: 0.7;
`;

// info 分隔点 — 次要文本色、低透明度
export const HeaderDot = styled.span`
  color: var(--text-secondary);
  opacity: 0.4;
`;

// info 气泡底部容器 — 渲染在 Bubble 内部（通过 footer 插槽）
export const FooterContainer = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 4px;
`;

// info 底部 Actions 容器 — hover 显隐控制（最后一条 assistant 消息始终可见）
// info $alwaysVisible 为 true 时强制常显（用于最后一条 assistant 消息）
export const FooterActions = styled.div<{ $alwaysVisible: boolean }>`
  flex: 1;
  min-width: 0;
  opacity: ${({ $alwaysVisible }) => ($alwaysVisible ? 1 : 0)};
  transition: opacity 0.2s;

  /* info 气泡 hover 时显示 Actions */
  .ant-bubble:hover & {
    opacity: 1;
  }

  /* info 键盘聚焦时保持可见（无障碍 — 避免聚焦元素不可见） */
  &:focus-within {
    opacity: 1;
  }
`;

// info 底部时间戳 — 显示在操作按钮右侧，次要文本色
export const FooterTimestamp = styled.span`
  font-size: ${FontSize.XSmall};
  color: var(--text-secondary);
  opacity: 0.7;
  user-select: none;
  white-space: nowrap;
  margin-left: 8px;
  flex-shrink: 0;
`;

// info 用户头像 — 圆形，主色背景，白色用户图标，带边框增加主题适应性
// info 使用 var(--primary) 而非 hsl(var(--primary))，因为父级 UnifiedAiChatPanel 将 --primary 设为完整 hsl() 值
export const UserAvatar = styled.div`
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  flex-shrink: 0;
  margin-top: 4px;
  background-color: var(--primary);
  color: #ffffff;
  border: 1px solid color-mix(in srgb, var(--primary) 50%, transparent);
`;

// info 助手头像 — 圆形，次要背景，主色机器人图标，带边框增加主题适应性
// info 使用 var(--primary) 而非 hsl(var(--primary))，因为父级 UnifiedAiChatPanel 将 --primary 设为完整 hsl() 值
export const AssistantAvatar = styled.div`
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  flex-shrink: 0;
  margin-top: 4px;
  background-color: hsl(var(--card));
  color: var(--primary);
  border: 1px solid hsl(var(--border));
`;
