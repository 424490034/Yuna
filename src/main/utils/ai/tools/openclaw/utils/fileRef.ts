import path from 'node:path';

// info 文件引用类型
export type FileRefKind = 'FILE' | 'MEDIA' | 'TEXT' | 'DIRECTORY';

/**
 * 生成给模型/调用方使用的文件引用文本
 */
export function toFileRefText(params: {
  /**
   * 文件绝对路径
   */
  absolutePath: string;
  /**
   * 引用类型
   */
  kind: FileRefKind;
}): string {
  const normalized = path.resolve(params.absolutePath);
  return `${params.kind}:${normalized}`;
}

