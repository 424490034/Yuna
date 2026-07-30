// 序列化后的 Composer Token，用于存储和传输
export interface ComposerSerializedToken {
  id: string;
  kind: 'file' | 'model' | 'knowledge' | 'command' | 'reference';
  textOffset: number;
  length: number;
  label: string;
  promptText: string;
  payload?: Record<string, unknown>;
}

// 序列化后的 Composer 草稿，包含文本和 Token 列表
export interface ComposerSerializedDraft {
  text: string;
  tokens: ComposerSerializedToken[];
}

// Composer Token 在编辑器中的属性
export interface ComposerTokenAttrs {
  id: string;
  kind: 'file' | 'model' | 'knowledge' | 'command' | 'reference';
  label: string;
  icon?: string;
  description?: string;
  promptText: string;
  payload?: Record<string, unknown>;
}