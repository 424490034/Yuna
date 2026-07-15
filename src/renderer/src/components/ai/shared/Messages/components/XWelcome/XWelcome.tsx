// info XWelcome — 空状态欢迎页组件
// info 使用 @ant-design/x 的 Welcome + Prompts 实现欢迎页和快捷命令建议
import React, { useCallback } from 'react';
// info Welcome + Prompts 组件
import { Prompts, Welcome } from '@ant-design/x';
// info 样式组件
import {
  PromptGroupWrapper,
  PromptsSection,
  WelcomeSection,
  WelcomeWrapper,
} from './XWelcome.styles';
// info Props 类型
import type { XWelcomeProps } from './XWelcome.types';

/**
 * XWelcome — 空状态欢迎页组件。
 *
 * 当消息列表为空时渲染此组件，展示欢迎信息和可点击的 prompt 建议卡片。
 * 点击 prompt 项时通过 onPromptClick 回调传出提取的文本。
 * 支持自定义 extractPromptText 函数，不传则默认从 info.data.description 提取。
 */
export const XWelcome: React.FC<XWelcomeProps> = ({
  title,
  description,
  promptGroups,
  onPromptClick,
  icon,
  extractPromptText,
}) => {
  // info 处理 prompt 项点击 — 优先使用自定义 extractPromptText，否则默认提取 description
  const handlePromptItemClick = useCallback(
    (info: Parameters<NonNullable<XWelcomeProps['extractPromptText']>>[0]) => {
      // info 如果提供了自定义提取函数，使用它
      if (extractPromptText) {
        const text = extractPromptText(info);
        if (text) onPromptClick(text);
        return;
      }
      // info 默认提取：从 info.data 中提取 description 字段
      const raw = (info as unknown as { data?: unknown }).data;
      const desc = (raw as { description?: unknown })?.description;
      // info 仅当 description 为字符串时触发回调
      if (typeof desc !== 'string') return;
      onPromptClick(desc);
    },
    [onPromptClick, extractPromptText],
  );

  // info 为每个 prompt 组构建 Prompts items 结构
  const renderedPromptGroups = useCallback(() => {
    return promptGroups.map((group, index) => {
      // info 生成唯一的组 key
      const groupKey = `welcome-prompt-group-${index}`;
      return (
        <PromptGroupWrapper key={groupKey}>
          <Prompts
            items={[
              {
                key: groupKey,
                label: '',
                children: group.items,
              },
            ]}
            onItemClick={handlePromptItemClick}
            className={group.className ?? 'xwelcome-prompt'}
          />
        </PromptGroupWrapper>
      );
    });
  }, [promptGroups, handlePromptItemClick]);

  return (
    <WelcomeWrapper>
      {/* 欢迎区域 — 标题、描述、图标 */}
      <WelcomeSection>
        <Welcome
          variant="borderless"
          icon={icon}
          title={title}
          description={description}
        />
      </WelcomeSection>
      {/* Prompt 建议区域 — 可点击的快捷命令卡片 */}
      <PromptsSection>{renderedPromptGroups()}</PromptsSection>
    </WelcomeWrapper>
  );
};
