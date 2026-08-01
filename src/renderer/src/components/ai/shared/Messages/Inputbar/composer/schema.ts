import { Extension, Node, mergeAttributes } from '@tiptap/core';
import { history, redo, undo } from '@tiptap/pm/history';

// info 扩展 tiptap 命令类型声明
declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    composerHardBreak: {
      setHardBreak: () => ReturnType;
    };
    composerUndoRedo: {
      undo: () => ReturnType;
      redo: () => ReturnType;
    };
  }
}

// 文档根节点，单段落模型
export const ComposerDocument = Node.create({
  name: 'composerDoc',
  topNode: true,
  content: 'block+',
});

// 段落节点
export const ComposerParagraph = Node.create({
  name: 'composerParagraph',
  group: 'block',
  content: 'inline*',
  parseHTML: () => [{ tag: 'p' }],
  renderHTML: ({ HTMLAttributes }) => ['p', mergeAttributes(HTMLAttributes), 0],
});

// 纯文本节点（ProseMirror 要求 schema 中必须有名为 'text' 的节点）
export const ComposerText = Node.create({
  name: 'text',
  group: 'inline',
});

// 换行节点，Enter 插入 <br>
export const ComposerHardBreak = Node.create({
  name: 'composerHardBreak',
  inline: true,
  group: 'inline',
  selectable: false,
  linebreakReplacement: true,
  parseHTML: () => [{ tag: 'br' }],
  renderHTML: ({ HTMLAttributes }) => ['br', mergeAttributes(HTMLAttributes)],
  renderText: () => '\n',
  addCommands() {
    return {
      setHardBreak: () => ({ chain }) => {
        return chain().insertContent({ type: this.name }).scrollIntoView().run();
      },
    };
  },
  addKeyboardShortcuts() {
    return {
      Enter: () => this.editor.commands.setHardBreak(),
      'Shift-Enter': () => this.editor.commands.setHardBreak(),
    };
  },
});

// info 撤销/重做选项接口
export interface ComposerUndoRedoOptions {
  // info 历史记录深度
  depth: number;
  // info 新分组延迟（毫秒）
  newGroupDelay: number;
}

// info 撤销/重做扩展
export const ComposerUndoRedo = Extension.create<ComposerUndoRedoOptions>({
  name: 'composerUndoRedo',

  addOptions() {
    return {
      depth: 100,
      newGroupDelay: 500,
    };
  },

  addCommands() {
    return {
      undo: () => ({ state, dispatch }) => {
        return undo(state, dispatch);
      },
      redo: () => ({ state, dispatch }) => {
        return redo(state, dispatch);
      },
    };
  },

  addKeyboardShortcuts() {
    return {
      'Mod-z': () => this.editor.commands.undo(),
      'Shift-Mod-z': () => this.editor.commands.redo(),
      'Mod-y': () => this.editor.commands.redo(),
    };
  },

  addProseMirrorPlugins() {
    return [history(this.options)];
  },
});
