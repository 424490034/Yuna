// info EdgeSessionSelect — Edge 面板会话操作行：历史会话切换与新建会话
// info 会话列表加载、切换、新建在后端调用期间统一 loading + 禁用，避免重复请求
import React, { useCallback, useMemo, useState } from 'react';
import { Select } from 'antd';
import styled from 'styled-components';
import type { YunaPanelSessionItem } from '../../../../ai/yunaPanel/types';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { Spacing } from '../../../../../styles/Spacing';

// info 会话操作行
const HeaderControls = styled.div`
  display: flex;
  align-items: center;
  gap: ${Spacing.SM};
`;

// info 会话选择容器：占据头部剩余空间
const SessionSelectRoot = styled.div`
  flex: 1;
  min-width: 0;
`;

// info 会话操作失败提示
const ErrorText = styled.span`
  color: ${Color.TextRed};
  font-size: ${FontSize.XSmall};
`;

// info 新建会话按钮
const NewSessionButton = styled.button`
  flex-shrink: 0;
  height: 24px;
  padding: 0 ${Spacing.SM};
  border: 1px solid ${Color.EdgeWhiteAlpha15};
  border-radius: 4px;
  background: transparent;
  color: ${Color.EdgeWhiteAlpha45};
  cursor: pointer;
  font-size: ${FontSize.XSmall};
  white-space: nowrap;

  &:hover:not(:disabled) {
    border-color: ${Color.Primary};
    color: ${Color.White};
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }
`;

// info 组件 Props
export interface EdgeSessionSelectProps {
  // info 可切换会话
  sessions: ReadonlyArray<YunaPanelSessionItem>;
  // info 当前会话标识
  activeSessionId: string | null;
  // info 会话列表加载中
  sessionsLoading?: boolean;
  // info 新建会话
  onCreateSession?: () => void | Promise<void>;
  // info 切换会话
  onSelectSession?: (id: string) => void | Promise<void>;
}

// info Edge 会话操作行
export const EdgeSessionSelect: React.FC<EdgeSessionSelectProps> = ({
  sessions,
  activeSessionId,
  sessionsLoading = false,
  onCreateSession,
  onSelectSession,
}) => {
  // info 新建会话与切换会话的进行中状态
  const [creating, setCreating] = useState(false);
  const [switching, setSwitching] = useState(false);
  // info 会话操作失败提示
  const [error, setError] = useState<string | null>(null);

  // info 会话选择项（统一 options 写法）
  const options = useMemo(
    () => sessions.map((session) => ({ label: session.title, value: session.id })),
    [sessions],
  );

  // info 新建会话：异步期间 loading + 禁用
  const handleCreate = useCallback(async () => {
    if (!onCreateSession || creating) {
      return;
    }
    setError(null);
    setCreating(true);
    try {
      await onCreateSession();
    } catch {
      setError('新建会话失败，请重试');
    } finally {
      setCreating(false);
    }
  }, [creating, onCreateSession]);

  // info 切换会话：异步回调期间保持 loading
  const handleSelect = useCallback(
    async (nextId: string) => {
      if (!onSelectSession || switching || nextId === activeSessionId) {
        return;
      }
      setError(null);
      setSwitching(true);
      try {
        await onSelectSession(nextId);
      } catch {
        setError('切换会话失败，请重试');
      } finally {
        setSwitching(false);
      }
    },
    [activeSessionId, onSelectSession, switching],
  );

  // info 会话列表加载与切换共用忙碌态
  const sessionBusy = sessionsLoading || switching;

  return (
    <HeaderControls>
      <SessionSelectRoot aria-busy={sessionBusy}>
        <Select<string>
          size="small"
          options={options}
          value={activeSessionId ?? undefined}
          loading={sessionBusy}
          disabled={sessionBusy || options.length === 0}
          placeholder="选择会话"
          aria-label="切换会话"
          popupMatchSelectWidth={false}
          onChange={handleSelect}
        />
      </SessionSelectRoot>
      <NewSessionButton
        type="button"
        disabled={creating || !onCreateSession}
        aria-busy={creating}
        onClick={() => {
          void handleCreate();
        }}
      >
        {creating ? '创建中…' : '新建会话'}
      </NewSessionButton>
      {error ? <ErrorText role="alert">{error}</ErrorText> : null}
    </HeaderControls>
  );
};
