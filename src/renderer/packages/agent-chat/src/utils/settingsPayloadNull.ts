/**
 * 设置补丁序列化辅助：JSON 传输会丢弃 undefined 属性，导致「清空/继承」无法覆盖旧值。
 * 在发送前把对象自有键里的 undefined 显式转成 null，让主进程浅合并能够覆盖为“未设置”。
 */

/** 判定是否为普通对象（排除 null 与数组） */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 递归把设置对象里的 undefined 转为 null。
 *
 * 仅处理对象自有键；数组项中的 undefined 也转为 null，保持数组长度不丢失。
 */
export function nullForUndefined<T>(value: T): T {
	if (Array.isArray(value)) {
		return value.map((item) => nullForUndefined(item)) as T;
	}
	if (isPlainRecord(value)) {
		const next: Record<string, unknown> = {};
		for (const [key, item] of Object.entries(value)) {
			next[key] = item === undefined ? null : nullForUndefined(item);
		}
		return next as T;
	}
	return value;
}
