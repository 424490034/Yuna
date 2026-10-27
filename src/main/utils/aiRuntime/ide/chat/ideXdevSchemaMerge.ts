/**
 * allOf × anyOf/oneOf 确定性结构合并（展示级语义）。
 *
 * 合并规则表：
 * | # | 输入形态                                       | 规则                                                                                | 输出 |
 * |---|----------------------------------------------|------------------------------------------------------------------------------------|------|
 * | 1 | 仅 allOf，成员均为对象 schema                   | 属性逐键合并（冲突后者胜）、required 并集、additionalProperties 后者胜                  | 合并后的单对象 |
 * | 2 | 仅 allOf，含非对象成员                          | 无法结构合并                                                                          | `A & B` 交叉 |
 * | 3 | 仅 anyOf/oneOf                                 | 联合                                                                                  | `A | B` |
 * | 4 | allOf 与 anyOf/oneOf 同节点                     | allOf 先按规则 1/2 得 base；base 与每个分支两两合并（均对象 → 结构合并，否则文本交叉）      | 联合 |
 * | 5 | 嵌套（allOf 成员含 anyOf、anyOf 分支含 allOf）    | 递归适用全部规则                                                                       | — |
 */
import { isJsonObject } from './ideXdevSchemaRefResolver';

/**
 * 判定节点是否为对象 schema（type: object 或具备对象结构关键词）。
 * @param node schema 节点
 * @returns 是对象 schema 时 true
 */
export function isObjectSchemaNode(node: unknown): node is Record<string, unknown> {
	if (!isJsonObject(node)) return false;
	if (node.type === 'object') return true;
	return node.properties !== undefined || node.additionalProperties !== undefined;
}

/**
 * 结构合并一组对象 schema：属性逐键合并（同名冲突后者胜）、required 并集
 * 去重、additionalProperties 后者胜（含 true/false 关闭语义）。
 * @param members allOf 成员列表
 * @returns 合并后的对象 schema；任一成员非对象 schema 或成员为空时 undefined
 */
export function mergeObjectSchemas(members: readonly unknown[]): Record<string, unknown> | undefined {
	if (members.length === 0) return undefined;
	const merged: Record<string, unknown> = { type: 'object' };
	const required = new Set<string>();
	for (const member of members) {
		// info 非对象 schema 成员无法结构合并，交由调用方退化交叉
		if (!isObjectSchemaNode(member)) return undefined;
		// info 属性逐键合并：同名冲突后者胜
		if (isJsonObject(member.properties)) {
			const properties = isJsonObject(merged.properties) ? merged.properties : {};
			Object.assign(properties, member.properties);
			merged.properties = properties;
		}
		// info required 并集去重
		if (Array.isArray(member.required)) {
			for (const key of member.required) {
				if (typeof key === 'string') required.add(key);
			}
		}
		// info additionalProperties 后者胜
		if (member.additionalProperties !== undefined) {
			merged.additionalProperties = member.additionalProperties;
		}
	}
	if (required.size > 0) merged.required = [...required];
	return merged;
}
