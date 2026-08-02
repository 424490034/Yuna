// info Composer Token 种类（对齐）
export type ComposerTokenKind =
  | 'file'
  | 'model'
  | 'knowledge'
  | 'command'
  | 'reference'
  | 'promptVariable'
  | 'quote'
  | 'folder'
  | 'skill'
  | 'agent'
  | 'link'
  | 'workspace';

// info 输入 Token 种类（在 composer 中输入框可见的 Token）
export type ComposerInputTokenKind =
  | 'file'
  | 'model'
  | 'knowledge'
  | 'promptVariable'
  | 'quote'
  | 'folder'
  | 'skill'
  | 'agent'
  | 'link'
  | 'reference';

// info Composer 草稿 Token（编辑器中使用）
export interface ComposerDraftToken {
  // info 唯一标识
  id: string;
  // info Token 种类
  kind: ComposerTokenKind;
  // info 显示标签
  label: string;
  // info 图标（可选）
  icon?: string;
  // info 描述（可选）
  description?: string;
  // info 提示文本（发送给模型的内容）
  promptText?: string;
  // info 附加数据
  payload?: unknown;
}

// info 活跃输入 Token
export type ActiveComposerInputToken = ComposerDraftToken & { kind: ComposerInputTokenKind };

// info 序列化后的 Composer Token，用于存储和传输
export interface ComposerSerializedToken {
  // info 唯一标识
  id: string;
  // info Token 种类
  kind: ComposerTokenKind;
  // info Token 在文本中的偏移位置
  textOffset: number;
  // info Token 在数组中的索引
  index: number;
  // info 显示标签
  label: string;
  // info 图标（可选）
  icon?: string;
  // info 描述（可选）
  description?: string;
  // info 提示文本
  promptText?: string;
  // info 附加数据
  payload?: unknown;
}

// info 序列化后的 Composer 草稿，包含文本和 Token 列表
export interface ComposerSerializedDraft {
  // info 纯文本内容
  text: string;
  // info Token 列表
  tokens: ComposerSerializedToken[];
}

// info Composer Token 在编辑器中的属性（tiptap attrs）
export interface ComposerTokenAttrs {
  // info 唯一标识
  id: string;
  // info Token 种类
  kind: ComposerTokenKind;
  // info 显示标签
  label: string;
  // info 图标（可选）
  icon?: string;
  // info 描述（可选）
  description?: string;
  // info 提示文本
  promptText: string;
  // info 附加数据
  payload?: Record<string, unknown>;
}

// info 检查值是否为合法的 ComposerTokenKind
export function isComposerTokenKind(value: unknown): value is ComposerTokenKind {
  const validKinds: ComposerTokenKind[] = [
    'file', 'model', 'knowledge', 'command', 'reference',
    'promptVariable', 'quote', 'folder', 'skill', 'agent', 'link', 'workspace',
  ];
  return typeof value === 'string' && validKinds.includes(value as ComposerTokenKind);
}

// info 规范化 Token 属性（从 tiptap attrs 转换为 ComposerDraftToken）
export function normalizeComposerTokenAttrs(attrs: Record<string, unknown>): ComposerDraftToken {
  const kindValue = attrs.kind;
  const kind = isComposerTokenKind(kindValue) ? kindValue : 'reference';
  const label = typeof attrs.label === 'string' ? attrs.label : '';
  const id = typeof attrs.id === 'string' ? attrs.id : label;
  const icon = typeof attrs.icon === 'string' ? attrs.icon : undefined;
  const description = typeof attrs.description === 'string' ? attrs.description : undefined;
  const promptText = typeof attrs.promptText === 'string' ? attrs.promptText : undefined;
  const payload = attrs.payload != null ? attrs.payload : undefined;

  return {
    id,
    kind,
    label,
    ...(icon && { icon }),
    ...(description && { description }),
    ...(promptText && { promptText }),
    ...(payload !== undefined && { payload }),
  };
}