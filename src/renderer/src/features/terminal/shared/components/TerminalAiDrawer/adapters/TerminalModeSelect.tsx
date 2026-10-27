// info TerminalModeSelect — 终端 AI 工作模式选择器（resident / claude / opencode）
// info 切换期间保持 loading，防止重复提交；状态由宿主（抽屉）持有
import React, { useCallback, useState } from 'react';
import { Select } from 'antd';
import styled from 'styled-components';
import { Spacing } from '../../../../../../styles/Spacing';

// info 终端 AI 工作模式
export type TerminalAiMode = 'resident' | 'claude' | 'opencode';

// info 模式选项（Select 统一使用 options 写法）
const MODE_OPTIONS: Array<{ label: string; value: TerminalAiMode }> = [
  { label: '常规', value: 'resident' },
  { label: 'Claude', value: 'claude' },
  { label: 'OpenCode', value: 'opencode' },
];

// info 选择器外层容器：承载 loading 语义与最小宽度
const ModeSelectRoot = styled.div`
  min-width: 80px;
  margin-right: ${Spacing.SM};
`;

// info 组件 Props
export interface TerminalModeSelectProps {
  // info 当前模式
  mode: TerminalAiMode;
  // info 模式切换回调（可返回 Promise，用于 loading 期）
  onChange: (mode: TerminalAiMode) => void | Promise<void>;
  // info 外部强制 loading（例如初始化模式能力时）
  loading?: boolean;
}

// info 模式选择器
export const TerminalModeSelect: React.FC<TerminalModeSelectProps> = ({
  mode,
  onChange,
  loading = false,
}) => {
  // info 内部切换中状态
  const [switching, setSwitching] = useState(false);

  // info 切换模式：异步回调期间保持 loading，完成后恢复
  const handleChange = useCallback(
    async (nextMode: TerminalAiMode) => {
      if (nextMode === mode) {
        return;
      }
      setSwitching(true);
      try {
        await onChange(nextMode);
      } finally {
        setSwitching(false);
      }
    },
    [mode, onChange],
  );

  // info 外部 loading 与内部切换中取并集
  const busy = loading || switching;

  return (
    <ModeSelectRoot aria-busy={busy}>
      <Select<TerminalAiMode>
        size="small"
        options={MODE_OPTIONS}
        value={mode}
        loading={busy}
        disabled={busy}
        popupMatchSelectWidth={false}
        aria-label="终端 AI 工作模式"
        onChange={handleChange}
      />
    </ModeSelectRoot>
  );
};
