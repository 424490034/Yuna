/**
 * Writing 设定集窗口的选项常量。
 */
import type { WritingBibleKind } from '../../../../../../../../shared/localLlm/writing';

// 类型选项
export const KIND_OPTIONS: { value: WritingBibleKind; label: string }[] = [
  { value: 'character', label: '角色' },
  { value: 'place', label: '地点' },
  { value: 'lore', label: '背景' },
  { value: 'other', label: '其他' },
];
