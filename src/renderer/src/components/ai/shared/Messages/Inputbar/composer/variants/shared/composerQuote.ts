// info Composer 引用插入 Hook
// info 订阅主进程引用 IPC，将引用文本作为 quote token 插入编辑器
// info 基于 Cherry Studio composerQuote.ts 设计迁移

import type { RefObject } from 'react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

// info Composer Token 属性接口
// info TODO: 从 ../../tokens 导入真实的 ComposerDraftToken 类型
interface ComposerDraftToken {
  id: string;
  kind: string;
  label: string;
  description?: string;
  promptText?: string;
  payload?: unknown;
}

// info 格式化引用 Token 提示文本
// info TODO: 从 @/renderer/components/composer/quoteToken 导入真实的 formatQuoteTokenPromptText
function formatQuoteTokenPromptText(selectedText: string): string {
  return `The user quoted this text:\n\n"""\n${selectedText}\n"""`;
}

// info 创建引用 Token
export const createQuoteToken = (selectedText: string, label: string): ComposerDraftToken => ({
  id: `quote:${Date.now()}:${Math.random().toString(36).slice(2)}`,
  kind: 'quote',
  label,
  description: selectedText,
  promptText: formatQuoteTokenPromptText(selectedText),
});

// info 引用插入操作接口
export interface QuoteInsertionActions {
  insertToken: (token: ComposerDraftToken) => void;
}

// info 订阅主进程引用 IPC，将引用文本作为 quote token 插入编辑器
// info 使用 useEffectEvent 模式确保 IPC 监听器稳定
// info TODO: 接入真实的 IPC 通道（IpcChannel.App_QuoteToMain）
export function useComposerQuoteInsertion<T extends QuoteInsertionActions>(actionsRef: RefObject<T>): void {
  const { t } = useTranslation();

  useEffect(() => {
    // info TODO: 接入真实的 IPC 监听
    // info 当前为占位实现，后续需连接 Electron IPC 引用通道
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const handleQuote = (_selectedText: string) => {
      if (!_selectedText) return;
      actionsRef.current?.insertToken(createQuoteToken(_selectedText, t('selection.action.builtin.quote')));
    };

    // info 返回清理函数
    return () => {
      // info TODO: 取消 IPC 监听
    };
  }, [actionsRef, t]);
}