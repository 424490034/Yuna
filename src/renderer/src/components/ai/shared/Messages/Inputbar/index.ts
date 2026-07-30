// info Inputbar 模块 barrel export — 基于 tiptap EditorContent + useComposerEditor 的输入栏
export { Inputbar } from './Inputbar';
export type { SendMessagePayload, FileUIPart, ModelInfo } from './types';
export type { InputbarProps, QuickAction } from './Inputbar';

// info AttachedFileInfo 已废弃，统一使用 FileUIPart
// info 保留别名仅为向后兼容，新代码请直接使用 FileUIPart
export type AttachedFileInfo = import('./types').FileUIPart;
