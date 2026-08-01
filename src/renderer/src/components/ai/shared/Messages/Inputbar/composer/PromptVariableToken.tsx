// info 提示变量 Token 组件
// info 基于 Cherry Studio PromptVariableToken 设计迁移
// info 在编辑器中内联渲染 promptVariable Token，支持编辑模式（点击进入编辑，Enter/Blur/Tab 提交）

import type React from 'react';
import { useCallback, useLayoutEffect, useRef } from 'react';
import type { ComposerDraftToken, ComposerInputTokenKind } from './types';
import { ComposerToken } from './tokenView';

// info 提示变量提交原因
export type PromptVariableCommitReason = 'blur' | 'enter' | 'tab';

// info 提示变量 Token 组件 Props
export interface PromptVariableTokenProps {
  // info 提示变量 Token
  token: ComposerDraftToken;
  // info 是否选中
  selected?: boolean;
  // info 是否正在编辑
  editing?: boolean;
  // info CSS 类名
  className?: string;
  // info 提交回调
  onCommit?: (
    value: string,
    reason: PromptVariableCommitReason,
    options: { dirty: boolean; direction?: 1 | -1 },
  ) => void;
  // info 全选回调
  onSelectAll?: (value: string, options: { dirty: boolean }) => void;
  // info 编辑请求回调
  onEditRequest?: () => void;
}

// info 提示变量 Token 组件
export function PromptVariableToken({
  token,
  selected = false,
  editing = false,
  className,
  onCommit,
  onSelectAll,
  onEditRequest,
}: PromptVariableTokenProps) {
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const isComposingRef = useRef(false);
  const isDirtyRef = useRef(false);
  const hasFinishedCurrentDraftRef = useRef(false);
  const activeEditTokenIdRef = useRef<string | null>(null);
  const onCommitRef = useRef(onCommit);
  const onSelectAllRef = useRef(onSelectAll);
  const isEditing = editing && !!onCommit;

  onCommitRef.current = onCommit;
  onSelectAllRef.current = onSelectAll;

  // info 编辑模式：绑定输入事件、键盘事件、失焦事件
  useLayoutEffect(() => {
    if (!isEditing) {
      activeEditTokenIdRef.current = null;
      isDirtyRef.current = false;
      hasFinishedCurrentDraftRef.current = false;
      return;
    }

    const input = inputRef.current;
    if (!input) return;

    // info 输入法组合开始
    const handleCompositionStart = (event: Event) => {
      event.stopPropagation();
      isComposingRef.current = true;
    };

    // info 输入法组合结束
    const handleCompositionEnd = (event: Event) => {
      event.stopPropagation();
      isComposingRef.current = false;
      const compositionText = (event as CompositionEvent).data;
      const nextValue =
        compositionText && input.value === token.label ? compositionText : input.value;
      if (input.value !== nextValue) input.value = nextValue;
      if (nextValue !== token.label) isDirtyRef.current = true;
      resizePromptVariableInput(input);
    };

    // info 更新草稿状态
    const updateDraftState = () => {
      isDirtyRef.current = true;
      hasFinishedCurrentDraftRef.current = false;
      resizePromptVariableInput(input);
    };

    // info 完成编辑
    const finishEditing = (
      reason: PromptVariableCommitReason,
      options: { direction?: 1 | -1 } = {},
    ) => {
      const nextValue = input.value;
      const dirty = isDirtyRef.current || nextValue !== token.label;
      if (!dirty && hasFinishedCurrentDraftRef.current) return;

      onCommitRef.current?.(nextValue, reason, { dirty, ...options });
      isDirtyRef.current = false;
      hasFinishedCurrentDraftRef.current = true;
    };

    // info 键盘事件处理
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || isComposingRef.current) return;

      if (
        (event.metaKey || event.ctrlKey) &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === 'a'
      ) {
        event.preventDefault();
        event.stopPropagation();
        onSelectAllRef.current?.(input.value, { dirty: isDirtyRef.current });
        isDirtyRef.current = false;
        hasFinishedCurrentDraftRef.current = true;
        return;
      }

      if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        finishEditing('enter');
        input.blur();
        return;
      }

      if (event.key === 'Tab') {
        event.preventDefault();
        event.stopPropagation();
        finishEditing('tab', { direction: event.shiftKey ? -1 : 1 });
      }
    };

    // info 失焦完成编辑
    const handleBlur = () => {
      finishEditing('blur');
    };

    input.addEventListener('compositionstart', handleCompositionStart);
    input.addEventListener('compositionend', handleCompositionEnd);
    input.addEventListener('input', updateDraftState);
    input.addEventListener('change', updateDraftState);
    input.addEventListener('keydown', handleKeyDown);
    input.addEventListener('blur', handleBlur);

    // info 首次进入编辑时聚焦并全选
    let focusFrame: number | undefined;
    if (activeEditTokenIdRef.current !== token.id) {
      activeEditTokenIdRef.current = token.id;
      isDirtyRef.current = false;
      hasFinishedCurrentDraftRef.current = false;
      input.focus({ preventScroll: true });
      input.select();
      resizePromptVariableInput(input);
      focusFrame = window.requestAnimationFrame(() => {
        input.focus({ preventScroll: true });
        input.select();
        resizePromptVariableInput(input);
      });
    }

    return () => {
      if (focusFrame !== undefined) window.cancelAnimationFrame(focusFrame);
      input.removeEventListener('compositionstart', handleCompositionStart);
      input.removeEventListener('compositionend', handleCompositionEnd);
      input.removeEventListener('input', updateDraftState);
      input.removeEventListener('change', updateDraftState);
      input.removeEventListener('keydown', handleKeyDown);
      input.removeEventListener('blur', handleBlur);
    };
  }, [isEditing, token.id, token.label]);

  // info 输入变更处理
  const handleInputChange = useCallback(() => {
    isDirtyRef.current = true;
    hasFinishedCurrentDraftRef.current = false;
    resizePromptVariableInput(inputRef.current);
  }, []);

  // info Token 鼠标按下 → 请求编辑
  const handleTokenMouseDown: React.MouseEventHandler<HTMLSpanElement> | undefined =
    !isEditing && onEditRequest
      ? (event) => {
          event.preventDefault();
          event.stopPropagation();
          onEditRequest();
        }
      : undefined;

  // info 渲染内容
  const content = isEditing ? (
    <textarea
      ref={inputRef}
      defaultValue={token.label}
      aria-label={token.description ?? token.label}
      rows={1}
      style={{
        minWidth: '2ch',
        maxWidth: '100%',
        margin: 0,
        resize: 'none',
        overflow: 'hidden',
        whiteSpace: 'pre-wrap',
        border: 0,
        background: 'transparent',
        color: 'inherit',
        font: 'inherit',
        lineHeight: 'inherit',
        padding: 0,
        outline: 'none',
      }}
      onChange={handleInputChange}
      onMouseDown={(event) => event.stopPropagation()}
    />
  ) : (
    <span style={{ whiteSpace: 'pre-wrap', minWidth: 0 }}>{token.label}</span>
  );

  return (
    <ComposerToken
      token={{
        id: token.id,
        kind: token.kind as ComposerInputTokenKind,
        label: token.label,
        description: token.description,
        promptText: token.promptText,
        payload: token.payload,
      }}
      selected={selected}
      className={className}
      onMouseDown={handleTokenMouseDown}>
      {content}
    </ComposerToken>
  );
}

// info 调整提示变量输入框大小
function resizePromptVariableInput(input: HTMLTextAreaElement | null) {
  if (!input) return;

  input.style.height = 'auto';
  if (input.scrollHeight > 0) input.style.height = `${input.scrollHeight}px`;
}