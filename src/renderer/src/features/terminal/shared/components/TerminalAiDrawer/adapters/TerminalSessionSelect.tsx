// info TerminalSessionSelect — 终端 AI 历史会话切换器
// info 切换期间保持 loading 与禁用，避免重复触发后端会话切换
import React, { useCallback, useMemo, useState } from 'react';
import { Select } from 'antd';
import styled from 'styled-components';
import type { YunaPanelSessionItem } from '../../../../../ai/yunaPanel/types';
import { Color } from '../../../../../../styles/Color';
import { FontSize } from '../../../../../../styles/FontSize';

// info 选择器容器：在头部剩余空间中自适应
const SessionSelectRoot = styled.div`
  flex: 1;
  min-width: 0;
`;

// info 切换失败提示
const ErrorText = styled.span`
  color: ${Color.TextRed};
  font-size: ${FontSize.XSmall};
`;

// info 组件 Props
export interface TerminalSessionSelectProps {
  // info 可选会话列表
  sessions: ReadonlyArray<YunaPanelSessionItem>;
  // info 当前会话标识
  value: string | null;
  // info 会话列表加载中
  loading?: boolean;
  // info 切换会话回调（异步期间展示 loading）
  onChange: (id: string) => void | Promise<void>;
}

// info 历史会话切换器
export const TerminalSessionSelect: React.FC<TerminalSessionSelectProps> = ({
  sessions,
  value,
  loading = false,
  onChange,
}) => {
  // info 内部切换中状态
  const [switching, setSwitching] = useState(false);
  // info 切换失败提示
  const [error, setError] = useState<string | null>(null);

  // info Select options（统一 options 写法）
  const options = useMemo(
    () => sessions.map((session) => ({ label: session.title, value: session.id })),
    [sessions],
  );

  // info 切换会话：异步回调期间保持 loading
  const handleChange = useCallback(
    async (nextId: string) => {
      if (nextId === value) {
        return;
      }
      setError(null);
      setSwitching(true);
      try {
        await onChange(nextId);
      } catch {
        setError('切换会话失败，请重试');
      } finally {
        setSwitching(false);
      }
    },
    [onChange, value],
  );

  // info 列表加载与切换中取并集
  const busy = loading || switching;

  return (
    <SessionSelectRoot aria-busy={busy}>
      <Select<string>
        size="small"
        options={options}
        value={value ?? undefined}
        loading={busy}
        disabled={busy || options.length === 0}
        placeholder="选择会话"
        aria-label="切换会话"
        popupMatchSelectWidth={false}
        onChange={handleChange}
      />
      {error ? <ErrorText role="alert">{error}</ErrorText> : null}
    </SessionSelectRoot>
  );
};
