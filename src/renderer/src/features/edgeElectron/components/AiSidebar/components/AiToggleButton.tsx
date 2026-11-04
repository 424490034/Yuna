import { AiFloatingButton } from '../../../../../components/ai/base/AiFloatingButton';

import type { JSX } from "react";

// info AiToggleButton Props
interface AiToggleButtonProps {
  // info 面板是否展开
  active: boolean;
  // info 点击回调
  onClick: () => void;
}

// info 工具栏 AI 切换按钮
// info 使用共享 AiFloatingButton，配置 Edge 专属 Tooltip 文本
export function AiToggleButton(props: AiToggleButtonProps): JSX.Element {
  const { active, onClick } = props;

  return (
    <AiFloatingButton
      active={active}
      onClick={onClick}
      tooltip="Edge AI 助手"
    />
  );
}
