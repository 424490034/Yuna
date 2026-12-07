import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { Radius } from '../../../../styles/Radius';
import { usePetTodos } from './hooks/usePetTodos';
import { TodoAddForm } from './components/TodoAddForm';
import { TodoRow } from './components/TodoRow';

/** 面板尺寸（头部 + 新增行 + 两行可滚动列表） */
const PANEL_WIDTH = 360;
const PANEL_HEIGHT = 268;

/** 面板外壳（坐标由主进程铺放规划下发；no-drag 覆盖继承；data-pet-hit 纳入穿透命中区） */
const PanelShell = styled.div<{ $x: number; $y: number }>`
  position: absolute;
  left: ${({ $x }) => $x}px;
  top: ${({ $y }) => $y}px;
  width: ${PANEL_WIDTH}px;
  height: ${PANEL_HEIGHT}px;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  padding: 12px 14px 14px;
  pointer-events: auto;
  border: 1px solid var(--void-border-soft);
  border-radius: var(--void-radius-lg);
  background: color-mix(in srgb, var(--void-bg-1) 96%, transparent);
  box-shadow: var(--shadow-floating);
  backdrop-filter: blur(18px) saturate(140%);
  z-index: 100;
  -webkit-app-region: no-drag;
`;

/** 面板头部 */
const PanelHeader = styled.div`
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding-bottom: 8px;
  margin-bottom: 8px;
  border-bottom: 1px solid var(--void-border-soft);
`;

/** 面板标题 */
const PanelTitle = styled.span`
  color: var(--void-fg-0);
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.SemiBold};
`;

/** 未完成计数徽标 */
const CountBadge = styled.span`
  padding: 1px 8px;
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Full};
  background: var(--void-accent-soft);
  color: var(--void-accent-cool);
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
`;

/** 头部右侧占位 */
const HeaderSpacer = styled.span`
  flex: 1 1 auto;
`;

/** 头部操作按钮 */
const HeaderButton = styled.button`
  padding: 3px 10px;
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Small};
  background: var(--surface-control-bg);
  color: var(--void-fg-1);
  font-size: ${FontSize.XSmall};
  cursor: pointer;

  &:hover:not(:disabled) {
    background: var(--surface-control-bg-hover);
    color: var(--void-fg-0);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

/** 头部错误提示 */
const HeaderError = styled.span`
  color: var(--void-status-danger);
  font-size: ${FontSize.XSmall};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 列表滚动区（两行高度，超出滚动） */
const ListScroll = styled.div`
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--void-scrollbar-thumb) transparent;

  &::-webkit-scrollbar {
    width: 8px;
  }

  &::-webkit-scrollbar-thumb {
    background: var(--void-scrollbar-thumb);
    border-radius: ${Radius.Full};
  }
`;

/** 空态提示 */
const EmptyHint = styled.div`
  padding: 18px 8px;
  color: var(--void-fg-3);
  font-size: ${FontSize.Small};
  text-align: center;
`;

/** 待办面板入参 */
export type TodoPanelProps = {
  /** 面板窗口内左上角坐标（主进程铺放推送） */
  x: number;
  /** 面板窗口内左上角坐标（主进程铺放推送） */
  y: number;
  /** 待办归属实例 id */
  petId: string;
  /** 关闭面板 */
  onClose: () => void;
};

/** 桌宠待办面板（新增 + 两行滚动列表 + 勾选 + 改期 + 两次确认删除） */
export const TodoPanel: React.FC<TodoPanelProps> = ({ x, y, petId, onClose }) => {
  /** 待办数据控制器（打开期间轮询） */
  const todos = usePetTodos(petId, true);
  /** 删除二次确认态（首次点击切换文案，再次点击执行） */
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  /** 勾选/删除提交中（loading 与防重复） */
  const [busy, setBusy] = useState(false);

  /** 请求删除：首次进入确认态，再次点击执行 */
  const handleRequestDelete = useCallback(
    (id: string) => {
      if (confirmingId !== id) {
        setConfirmingId(id);
        return;
      }
      setConfirmingId(null);
      setBusy(true);
      void todos.remove(id).finally(() => setBusy(false));
    },
    [confirmingId, todos],
  );

  /** 勾选切换 */
  const handleToggle = useCallback(
    (id: string) => {
      setBusy(true);
      void todos.toggle(id).finally(() => setBusy(false));
    },
    [todos],
  );

  /** 修改到期 */
  const handleChangeDue = useCallback(
    (id: string, dueAt: number | null) => {
      setBusy(true);
      void todos.updateDue(id, dueAt).finally(() => setBusy(false));
    },
    [todos],
  );

  /** 未完成计数 */
  const pendingCount = todos.todos.reduce((count, todo) => (todo.done ? count : count + 1), 0);
  /** 头部错误（列表错误优先，其次操作错误） */
  const headerError = todos.error ?? todos.actionError;
  /** 空态文案 */
  const emptyHint = todos.loading ? '加载中…' : '还没有待办，先加一条吧';

  return (
    <PanelShell $x={x} $y={y} data-pet-hit>
      <PanelHeader>
        <PanelTitle>待办事项</PanelTitle>
        {pendingCount > 0 && <CountBadge>{pendingCount} 件未完成</CountBadge>}
        {headerError && <HeaderError title={headerError}>{headerError}</HeaderError>}
        <HeaderSpacer />
        <HeaderButton type="button" disabled={busy} onClick={() => void todos.refresh()} >
          {todos.loading ? '刷新中…' : '刷新'}
        </HeaderButton>
        <HeaderButton type="button" onClick={onClose}>
          关闭
        </HeaderButton>
      </PanelHeader>
      <TodoAddForm submitting={busy} onSubmit={todos.create} />
      <ListScroll>
        {todos.todos.length === 0 && <EmptyHint>{emptyHint}</EmptyHint>}
        {todos.todos.map((todo) => (
          <TodoRow
            key={todo.id}
            todo={todo}
            confirmingDelete={confirmingId === todo.id}
            onToggle={handleToggle}
            onChangeDue={handleChangeDue}
            onRequestDelete={handleRequestDelete}
          />
        ))}
      </ListScroll>
    </PanelShell>
  );
};
