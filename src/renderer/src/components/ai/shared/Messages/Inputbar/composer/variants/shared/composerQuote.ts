// info Composer 引用插入 Hook
// info 订阅主进程引用 IPC，将引用文本作为 quote token 插入编辑器
// info 参考 composerQuote.ts 设计

import type { RefObject } from 'react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { ComposerDraftToken } from '../../types';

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
// info TODO: 接入真实的 IPC 通道（IpcChannel.App_QuoteToMain）
export function useComposerQuoteInsertion<T extends QuoteInsertionActions>(actionsRef: RefObject<T>): void {
  const { t } = useTranslation();

  useEffect(() => {
    // info TODO: 接入真实的 IPC 监听
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const _handleQuote = (_selectedText: string) => {
      if (!_selectedText) return;
      actionsRef.current?.insertToken(createQuoteToken(_selectedText, t('selection.action.builtin.quote')));
    };

    return () => {
      // info TODO: 取消 IPC 监听
    };
  }, [actionsRef, t]);
}