import React, { useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import type { PetTodo } from '../../../../../apis/ai/petDesktop';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { Radius } from '../../../../../styles/Radius';
import { formatTodoDue, toDateTimeLocalValue, fromDateTimeLocalValue } from '../utils/petTodoFormat';

/** 列表行（两行滚动列表的行容器） */
const Row = styled.div<{ $done: boolean }>`
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 7px 8px;
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Medium};
  background: ${({ $done }) =>
    $done ? 'color-mix(in srgb, var(--void-bg-0) 42%, transparent)' : 'var(--void-bg-1)'};
  opacity: ${({ $done }) => ($done ? 0.72 : 1)};
`;

/** 勾选框按钮 */
const CheckButton = styled.button<{ $done: boolean }>`
  flex: 0 0 auto;
  width: 16px;
  height: 16px;
  margin-top: 2px;
  padding: 0;
  border: 1px solid ${({ $done }) => ($done ? 'var(--void-status-success)' : 'var(--void-border-strong)')};
  border-radius: ${Radius.Small};
  background: ${({ $done }) =>
    $done ? 'var(--void-status-success)' : 'transparent'};
  color: var(--void-bg-1);
  font-size: ${FontSize.XXSmall};
  line-height: 14px;
  cursor: pointer;
`;

/** 正文列 */
const Body = styled.div`
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

/** 标题（单行省略） */
const Title = styled.span<{ $done: boolean }>`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: ${({ $done }) => ($done ? 'var(--void-fg-3)' : 'var(--void-fg-0)')};
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  text-decoration: ${({ $done }) => ($done ? 'line-through' : 'none')};
`;

/** 到期展示 */
const Due = styled.span<{ $overdue: boolean }>`
  color: ${({ $overdue }) => ($overdue ? 'var(--void-status-danger)' : 'var(--void-fg-3)')};
  font-size: ${FontSize.XSmall};
`;

/** 行内操作按钮 */
const RowButton = styled.button<{ $danger?: boolean }>`
  flex: 0 0 auto;
  padding: 2px 8px;
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Small};
  background: ${({ $danger }) =>
    $danger ? 'color-mix(in srgb, var(--void-status-danger) 12%, transparent)' : 'transparent'};
  color: ${({ $danger }) => ($danger ? 'var(--void-status-danger)' : 'var(--void-fg-2)')};
  font-size: ${FontSize.XSmall};
  cursor: pointer;

  &:hover {
    background: var(--surface-control-bg-hover);
  }
`;

/** 改期输入行 */
const DueEditor = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
`;

/** 改期输入框 */
const DueEditorInput = styled.input`
  padding: 3px 6px;
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Small};
  background: var(--surface-control-bg);
  color: var(--void-fg-1);
  font-size: ${FontSize.XSmall};
  outline: none;
`;

/** 单行待办入参 */
export type TodoRowProps = {
  /** 待办条目 */
  todo: PetTodo;
  /** 勾选切换 */
  onToggle: (id: string) => void;
  /** 修改到期（null 清除；过去时间由面板拦截） */
  onChangeDue: (id: string, dueAt: number | null) => void;
  /** 请求删除（两次确认由面板持有状态） */
  onRequestDelete: (id: string) => void;
  /** 是否处于二次确认态（按钮文案切换） */
  confirmingDelete: boolean;
};

/** 单行待办（勾选 + 标题 + 到期 + 改期 + 删除入口） */
export const TodoRow: React.FC<TodoRowProps> = ({
  todo,
  onToggle,
  onChangeDue,
  onRequestDelete,
  confirmingDelete,
}) => {
  /** 改期编辑器开关 */
  const [editing, setEditing] = useState(false);
  /** 改期输入值 */
  const [dueValue, setDueValue] = useState('');
  /** 改期本地提示 */
  const [hint, setHint] = useState<string | null>(null);
  /** 到期展示（含逾期标记） */
  const due = formatTodoDue(todo.dueAt);

  /** 打开改期时用当前到期回填 */
  useEffect(() => {
    setDueValue(todo.dueAt ? toDateTimeLocalValue(todo.dueAt) : '');
    setHint(null);
  }, [todo.dueAt, editing]);

  /** 提交改期（过期时间与空值分别处理） */
  const handleCommit = useCallback(() => {
    /** 输入时间戳 */
    const next = fromDateTimeLocalValue(dueValue);
    if (next !== null && next <= Date.now()) {
      setHint('不能改到过去');
      return;
    }
    setEditing(false);
    setHint(null);
    onChangeDue(todo.id, next);
  }, [dueValue, todo.id, onChangeDue]);

  return (
    <Row $done={todo.done}>
      <CheckButton
        type="button"
        $done={todo.done}
        aria-label={todo.done ? '标记为未完成' : '标记为完成'}
        onClick={() => onToggle(todo.id)}
      >
        {todo.done ? '✓' : ''}
      </CheckButton>
      <Body>
        <Title $done={todo.done} title={todo.title}>
          {todo.title}
        </Title>
        {due.text && <Due $overdue={due.overdue && !todo.done}>{due.text}</Due>}
        {editing && (
          <DueEditor>
            <DueEditorInput
              type="datetime-local"
              value={dueValue}
              aria-label="改为该到期时间"
              onChange={(event) => setDueValue(event.target.value)}
            />
            <RowButton type="button" onClick={handleCommit}>
              保存
            </RowButton>
            <RowButton type="button" onClick={() => setEditing(false)}>
              取消
            </RowButton>
            {hint && <Due $overdue>{hint}</Due>}
          </DueEditor>
        )}
      </Body>
      {!todo.done && !editing && (
        <RowButton type="button" onClick={() => setEditing(true)}>
          改期
        </RowButton>
      )}
      <RowButton type="button" $danger onClick={() => onRequestDelete(todo.id)}>
        {confirmingDelete ? '确认删除' : '删除'}
      </RowButton>
    </Row>
  );
};
