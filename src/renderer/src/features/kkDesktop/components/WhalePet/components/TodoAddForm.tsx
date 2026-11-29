import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { Radius } from '../../../../../styles/Radius';
import { fromDateTimeLocalValue } from '../utils/petTodoFormat';

/** 输入框（新待办标题） */
const TitleInput = styled.input`
  flex: 1 1 auto;
  min-width: 0;
  padding: 6px 8px;
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Small};
  background: var(--surface-control-bg);
  color: var(--void-fg-0);
  font-size: ${FontSize.Small};
  outline: none;

  &:focus {
    border-color: var(--void-ring);
  }

  &::placeholder {
    color: var(--void-fg-3);
  }
`;

/** 到期时间输入（原生 datetime-local） */
const DueInput = styled.input`
  flex: 0 0 168px;
  padding: 5px 8px;
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Small};
  background: var(--surface-control-bg);
  color: var(--void-fg-1);
  font-size: ${FontSize.XSmall};
  outline: none;

  &:focus {
    border-color: var(--void-ring);
  }
`;

/** 提交按钮 */
const AddButton = styled.button`
  flex: 0 0 auto;
  padding: 6px 12px;
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Small};
  background: var(--void-accent-soft);
  color: var(--void-accent-cool);
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  cursor: pointer;

  &:hover:not(:disabled) {
    background: var(--surface-control-bg-hover);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

/** 表单行 */
const FormRow = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  padding-bottom: 8px;
`;

/** 表单错误提示 */
const FormError = styled.span`
  color: var(--void-status-danger);
  font-size: ${FontSize.XSmall};
  white-space: nowrap;
`;

/** 新增待办表单入参 */
export type TodoAddFormProps = {
  /** 提交中（按钮 loading 防重复） */
  submitting: boolean;
  /** 提交新增（返回是否成功，成功清空输入） */
  onSubmit: (input: { title: string; dueAt: number | null }) => Promise<boolean>;
};

/** 新增待办表单（标题 + 可选到期时间；到期早于当前时刻拒绝） */
export const TodoAddForm: React.FC<TodoAddFormProps> = ({ submitting, onSubmit }) => {
  /** 标题输入 */
  const [title, setTitle] = useState('');
  /** 到期输入值（datetime-local 原始串） */
  const [dueValue, setDueValue] = useState('');
  /** 本地校验提示 */
  const [hint, setHint] = useState<string | null>(null);

  /** 提交新增 */
  const handleSubmit = useCallback(async () => {
    /** 归一化标题 */
    const trimmed = title.trim();
    if (!trimmed) {
      setHint('先写点什么吧');
      return;
    }
    /** 到期时间戳（空表示无期限） */
    const dueAt = fromDateTimeLocalValue(dueValue);
    // info 新建也拦截过去时间，避免一落盘就是逾期项
    if (dueAt !== null && dueAt <= Date.now()) {
      setHint('到期时间不能早于现在');
      return;
    }
    setHint(null);
    const ok = await onSubmit({ title: trimmed, dueAt });
    if (ok) {
      setTitle('');
      setDueValue('');
    }
  }, [title, dueValue, onSubmit]);

  return (
    <FormRow>
      <TitleInput
        value={title}
        placeholder="要做点什么…"
        aria-label="待办标题"
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            void handleSubmit();
          }
        }}
      />
      <DueInput
        type="datetime-local"
        value={dueValue}
        aria-label="到期时间"
        onChange={(event) => setDueValue(event.target.value)}
      />
      {hint && <FormError>{hint}</FormError>}
      <AddButton type="button" disabled={submitting} onClick={() => void handleSubmit()}>
        {submitting ? '添加中…' : '添加'}
      </AddButton>
    </FormRow>
  );
};
