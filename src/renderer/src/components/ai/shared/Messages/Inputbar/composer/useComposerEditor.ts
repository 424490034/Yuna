import { useEditor } from '@tiptap/react';
import { useCallback } from 'react';
import { createComposerPreset, ComposerPresetOptions } from './preset';
import { serializeComposerDocument } from './draft/serialize';
import { createComposerDocumentContent } from './draft/deserialize';
import type { ComposerSerializedDraft } from './types';

export interface UseComposerEditorOptions extends ComposerPresetOptions {
  content?: string;
  onUpdate?: (draft: ComposerSerializedDraft) => void;
}

export function useComposerEditor(options: UseComposerEditorOptions = {}) {
  const editor = useEditor({
    extensions: createComposerPreset(options),
    content: options.content ? createComposerDocumentContent(options.content) : undefined,
    onUpdate: ({ editor: ed }) => {
      const draft = serializeComposerDocument(ed);
      options.onUpdate?.(draft);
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

  return { editor, getSerializedDraft, setContent, clear };
}
