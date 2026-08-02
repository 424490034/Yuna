import { useEditor } from '@tiptap/react';
import { useCallback, useRef } from 'react';
import { createComposerPreset, ComposerPresetOptions } from './preset';
import { serializeComposerDocument } from './draft/serialize';
import { createComposerDocumentContent } from './draft/deserialize';
import type { ComposerSerializedDraft } from './types';

export interface UseComposerEditorOptions extends ComposerPresetOptions {
  content?: string;
  onUpdate?: (draft: ComposerSerializedDraft) => void;
}

export function useComposerEditor(options: UseComposerEditorOptions = {}) {
  // info P1: inputAdapter subscribeInput 监听者集合
  const inputListenersRef = useRef<Set<() => void>>(new Set());

  const editor = useEditor({
    extensions: createComposerPreset({
      ...options,
    }),
    content: options.content ? createComposerDocumentContent(options.content) : undefined,
    onUpdate: ({ editor: ed }) => {
      const draft = serializeComposerDocument(ed);
      options.onUpdate?.(draft);
      // info P1: 广播给 subscribeInput 监听者（trackInputQuery 实时过滤）
      inputListenersRef.current.forEach((fn) => fn());
    },
  });

  const getSerializedDraft = useCallback((): ComposerSerializedDraft | null => {
    if (!editor) return null;
    return serializeComposerDocument(editor);
  }, [editor]);

  const setContent = useCallback((text: string, snapshot?: ComposerSerializedDraft) => {
    if (!editor) return;
    const content = createComposerDocumentContent(text, snapshot);
    editor.commands.setContent(content);
  }, [editor]);

  const clear = useCallback(() => {
    editor?.commands.clearContent();
  }, [editor]);

  // info P1: subscribeInput — QuickPanelView 的 trackInputQuery 需要
  const subscribeInput = useCallback((listener: () => void) => {
    inputListenersRef.current.add(listener);
    return () => {
      inputListenersRef.current.delete(listener);
    };
  }, []);

  return { editor, getSerializedDraft, setContent, clear, subscribeInput };
}