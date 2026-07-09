// info valueConverter — unknown → AttributeValue 安全转换
// info Y9 修复：消除 as AttributeValue 类型断言，复杂对象序列化为 JSON 字符串
// info 对齐 cherry-studio adapters/aiSdk/aiSdkSpanAdapter.ts
// info 差异：全部 any 替换为 unknown + 精确类型断言（yuan-platform 禁止 any）
// info 从 aiSdkSpanAdapter.ts 拆分而来，行为与原 toAttributeValue 静态方法完全一致

import type { AttributeValue } from '../../../traceCore/types/config';

// info Y9 修复：unknown → AttributeValue 安全转换 — 消除 as AttributeValue 类型断言
// info 标量直接返回；复杂对象（含数组/嵌套对象）序列化为 JSON 字符串
// info 下游 mergeAttributes 检测到 {-开头字符串会 JSON.parse 还原后深合并，故语义无丢失
// info null/undefined 转换为空字符串（AttributeValue 不允许 null/undefined 直接赋值）
export function toAttributeValue(value: unknown): AttributeValue {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value === null || value === undefined) {
    return '';
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
