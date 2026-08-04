// info Composer 引用插入 Hook
// info 订阅主进程引用 IPC，将引用文本作为 quote token 插入编辑器

import type { RefObject } from 'react';
import { useEffect } from 'react';
import type { ComposerDraftToken } from '../../types';
import { CustomEventName } from '../../../../../../../../consts/event';

// info 格式化引用 Token 提示文本
function formatQuoteTokenPromptText(selectedText: string): string {
  return `The user quoted this text:\n\n"""\n${selectedText}\n"""`;
}

// info 创建引用 Token
export const createQuoteToken = (selectedText: string, label: string): ComposerDraftToken => ({
  id: `quote:${Date.now()}:${Math.random().toString(36).slice(2)}`,
  kind: 'quote',
  label,
  promptText: formatQuoteTokenPromptText(selectedText),
  payload: { selectedText },
});

// info 引用插入操作接口
export interface QuoteInsertionActions {
  insertToken: (token: ComposerDraftToken) => void;
}

// info 订阅主进程引用 IPC，将引用文本作为 quote token 插入编辑器
export function useComposerQuoteInsertion<T extends QuoteInsertionActions>(actionsRef: RefObject<T>): void {

  useEffect(() => {
    const handleQuote = (event: CustomEvent) => {
      const selectedText = event.detail?.selectedText;
      if (!selectedText || typeof selectedText !== 'string') return;
      actionsRef.current?.insertToken(createQuoteToken(selectedText, '引用'));
    };

    window.addEventListener(CustomEventName.AppQuoteToMain, handleQuote as EventListener);

    return () => {
      window.removeEventListener(CustomEventName.AppQuoteToMain, handleQuote as EventListener);
    };
  }, [actionsRef]);
}