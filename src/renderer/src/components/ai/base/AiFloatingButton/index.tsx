import { Tooltip } from 'antd';
import { Badge, ButtonWrapper, IconText } from './styles';

import type { JSX } from "react";

// info AI 浮动按钮 Props
interface AiFloatingButtonProps {
  // info 是否激活态（面板展开时 true）
  active: boolean;
  // info 点击回调
  onClick: () => void;
  // info 是否有新消息（显示红点）
  hasNewMessage?: boolean;
  // info Tooltip 文本
  tooltip?: string;
}

// info AI ✨ 浮动按钮
// info 工具栏中的 AI 面板入口按钮，支持激活态、红点提示和 Tooltip
export function AiFloatingButton(props: AiFloatingButtonProps): JSX.Element {
  const { active, onClick, hasNewMessage = false, tooltip = 'AI 助手' } = props;

  return (
    <Tooltip title={tooltip} placement="bottom">
      <ButtonWrapper
        $active={active}
        onClick={onClick}
        aria-label={tooltip}
        type="button"
      >
        <IconText>{'✨'}</IconText>
        {hasNewMessage && <Badge />}
      </ButtonWrapper>
    </Tooltip>
  );
}
