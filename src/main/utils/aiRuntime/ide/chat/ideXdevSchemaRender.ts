/**
 * JSON Schema → 简化 TypeScript 类型渲染（展示用途）。
 *
 * 这是展示转换而非忠实代码生成：呈现形状（对象/数组/联合/枚举/记录）与
 * 属性描述，让模型一眼掌握工具参数，远比原始 JSON Schema 可读。
 * 精炼关键词（min/max/pattern/format）有意省略；仅保留类型结构、
 * 字面量枚举与描述。
 */
import { isJsonObject, createSchemaRefSession, type SchemaRefSession } from './ideXdevSchemaRefResolver';
import { isObjectSchemaNode, mergeObjectSchemas } from './ideXdevSchemaMerge';

/** 渲染选项 */
export interface JsonSchemaToTsOptions {
	/** 嵌套对象体缩进单位；缺省两空格（harmony 风格无缩进） */
	readonly indent?: string;
	/** 是否把对象属性的 description 关键词渲染为注释；缺省 true */
	readonly comments?: boolean;
	/**
	 * 输出风格。default 渲染 JSDoc 注释、`;` 分隔与缩进体；
	 * harmony 渲染扁平约定——`//` 行注释、`,` 分隔、无缩进。
	 */
	readonly style?: 'default' | 'harmony';
}

/** 转换上下文 */
interface Ctx {
	readonly indent: string;
	readonly comments: boolean;
	readonly harmony: boolean;
	/** $ref 解析会话（单次转换共享：defs 索引与缓存复用，跨请求不共享） */
	readonly refs: SchemaRefSession;
	readonly seen: Set<unknown>;
}

/** 合法 TS 标识符 */
const SAFE_KEY = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/** 数组项内联为 T[] 的单 token 长度上限（超出用 Array<T>） */
const INLINE_ARRAY_LIMIT = 40;

/**
 * 字面量渲染为 TS 字面量文本。
 * @param value 字面量值
 * @returns TS 字面量
 */
function literal(value: unknown): string {
	if (typeof value === 'string') return JSON.stringify(value);
	if (typeof value === 'number' || typeof value === 'boolean' || value === null) return String(value);
	return JSON.stringify(value) ?? 'unknown';
}

/**
 * 联合成员去重合并（结构相同的渲染只保留一份）。
 * @param parts 成员渲染结果
 * @returns TS 联合类型文本
 */
function joinUnion(parts: readonly string[]): string {
	const seen = new Set<string>();
	const unique: string[] = [];
	for (const part of parts) {
		if (seen.has(part)) continue;
		seen.add(part);
		unique.push(part);
	}
	return unique.length > 0 ? unique.join(' | ') : 'never';
}

/**
 * 输出属性描述注释（按风格分流）。
 * @param lines 输出行数组
 * @param description 描述文本
 * @param ctx 转换上下文
 * @param pad 缩进
 */
function emitDescription(lines: string[], description: string, ctx: Ctx, pad: string): void {
	// info harmony 风格：// 行注释逐行输出
	if (ctx.harmony) {
		for (const line of description.split('\n')) lines.push(`${pad}// ${line}`.trimEnd());
		return;
	}
	// info 描述含 */ 时转义防注释提前闭合
	const safe = description.replace(/\*\//g, '* /');
	if (!safe.includes('\n')) {
		lines.push(`${pad}/** ${safe} */`);
		return;
	}
	lines.push(`${pad}/**`);
	for (const line of safe.split('\n')) lines.push(`${pad} * ${line}`);
	lines.push(`${pad} */`);
}

/**
 * 数组 schema → TS 数组类型（prefixItems 元组 / items 数组）。
 * @param node 数组 schema 节点
 * @param ctx 转换上下文
 * @param pad 缩进
 * @returns TS 类型文本
 */
function convertArray(node: Record<string, unknown>, ctx: Ctx, pad: string): string {
	// info prefixItems → 元组形态
	const prefixItems = node.prefixItems;
	if (Array.isArray(prefixItems)) {
		return `[${prefixItems.map((item) => convert(item, ctx, pad)).join(', ')}]`;
	}
	const items = node.items;
	if (items === undefined || items === true) return 'unknown[]';
	if (items === false) return 'never[]';
	const inner = convert(items, ctx, pad);
	// info 联合或超长内联改用 Array<T> 保持单行可读
	if (inner.includes('\n') || inner.includes(' | ') || inner.length > INLINE_ARRAY_LIMIT) {
		return `Array<${inner}>`;
	}
	return `${inner}[]`;
}

/**
 * 对象 schema → TS 对象类型（属性/required/附加属性索引签名）。
 * @param node 对象 schema 节点
 * @param ctx 转换上下文
 * @param pad 缩进
 * @returns TS 类型文本
 */
function convertObject(node: Record<string, unknown>, ctx: Ctx, pad: string): string {
	const properties = isJsonObject(node.properties) ? node.properties : undefined;
	const additional = node.additionalProperties;
	const childPad = pad + ctx.indent;

	const body: string[] = [];
	if (properties) {
		const required = new Set(
			Array.isArray(node.required) ? node.required.filter((key): key is string => typeof key === 'string') : [],
		);
		const delimiter = ctx.harmony ? ',' : ';';
		for (const key in properties) {
			const value = properties[key];
			// info 属性描述渲染为注释（可关）
			if (
				ctx.comments &&
				isJsonObject(value) &&
				typeof value.description === 'string' &&
				value.description.length > 0
			) {
				emitDescription(body, value.description, ctx, childPad);
			}
			const optional = required.has(key) ? '' : '?';
			const name = SAFE_KEY.test(key) ? key : JSON.stringify(key);
			body.push(`${childPad}${name}${optional}: ${convert(value, ctx, childPad)}${delimiter}`);
		}
	}

	// info 无具名属性：纯 record / 开放 / 空对象
	if (body.length === 0) {
		if (isJsonObject(additional)) return `Record<string, ${convert(additional, ctx, pad)}>`;
		if (additional === true) return 'Record<string, unknown>';
		return '{}';
	}

	// info 具名属性 + 自由值 schema → 索引签名
	if (isJsonObject(additional)) {
		body.push(`${childPad}[key: string]: ${convert(additional, ctx, childPad)}${ctx.harmony ? ',' : ';'}`);
	}
	return `{\n${body.join('\n')}\n${pad}}`;
}

/**
 * 单一 type 关键词 → TS 类型。
 * @param type JSON Schema type
 * @param node 所在 schema 节点
 * @param ctx 转换上下文
 * @param pad 缩进
 * @returns TS 类型文本
 */
function convertType(type: string, node: Record<string, unknown>, ctx: Ctx, pad: string): string {
	switch (type) {
		case 'string':
			return 'string';
		case 'integer':
		case 'number':
			return 'number';
		case 'boolean':
			return 'boolean';
		case 'null':
			return 'null';
		case 'array':
			return convertArray(node, ctx, pad);
		case 'object':
			return convertObject(node, ctx, pad);
		default:
			return 'unknown';
	}
}

/**
 * 组合关键词转换（allOf × anyOf/oneOf 混合合并，规则表见 ideXdevSchemaMerge.ts）。
 * @param input 组合输入（allOf 成员 / 联合分支 / 上下文 / 缩进）
 * @returns TS 类型文本
 */
function convertComposition(input: {
	/** allOf 成员（可空） */
	allOf: readonly unknown[] | undefined;
	/** anyOf/oneOf 分支（可空） */
	union: readonly unknown[] | undefined;
	/** 转换上下文 */
	ctx: Ctx;
	/** 缩进 */
	pad: string;
}): string {
	const { allOf, union, ctx, pad } = input;
	// info 规则 4：allOf 先结构合并为 base，再与联合分支两两合并为联合
	if (allOf && union) {
		const base = mergeObjectSchemas(allOf);
		if (base) {
			return joinUnion(
				union.map((variant) => {
					// info 分支同为对象 schema → 与 base 结构合并；否则文本交叉
					const combined = isObjectSchemaNode(variant) ? mergeObjectSchemas([base, variant]) : undefined;
					return combined
						? convert(combined, ctx, pad)
						: `${convert(base, ctx, pad)} & ${convert(variant, ctx, pad)}`;
				}),
			);
		}
		// info base 不可结构合并：交叉 ∧ 联合（& 优先级高于 |，联合文本加括号保语义）
		const cross = allOf.map((member) => convert(member, ctx, pad));
		const unionText = `(${joinUnion(union.map((variant) => convert(variant, ctx, pad)))})`;
		return [...cross, unionText].join(' & ');
	}
	// info 规则 1/2：仅 allOf——可结构合并则单对象，否则交叉
	if (allOf) {
		const merged = mergeObjectSchemas(allOf);
		if (merged) return convert(merged, ctx, pad);
		return allOf.map((member) => convert(member, ctx, pad)).join(' & ');
	}
	// info 规则 3：仅联合
	return joinUnion((union ?? []).map((variant) => convert(variant, ctx, pad)));
}

/**
 * 递归转换 schema 节点（$ref/const/enum/组合关键词/type 分流）。
 * @param node schema 节点
 * @param ctx 转换上下文
 * @param pad 缩进
 * @returns TS 类型文本
 */
function convert(node: unknown, ctx: Ctx, pad: string): string {
	if (node === true) return 'unknown';
	if (node === false) return 'never';
	if (!isJsonObject(node)) return 'unknown';

	// info 本地 $ref 解析（会话缓存复用 + seen 集合环防护）
	const ref = node.$ref;
	if (typeof ref === 'string') {
		const resolved = ctx.refs.resolve(ref);
		if (isJsonObject(resolved) && !ctx.seen.has(resolved)) {
			ctx.seen.add(resolved);
			const out = convert(resolved, ctx, pad);
			ctx.seen.delete(resolved);
			return out;
		}
		return ref.slice(ref.lastIndexOf('/') + 1);
	}

	// info const / enum → 字面量联合
	if ('const' in node) return literal(node.const);
	if (Array.isArray(node.enum)) {
		return node.enum.length > 0 ? joinUnion(node.enum.map(literal)) : 'never';
	}

	// info 组合关键词混合分流（合并规则表见 ideXdevSchemaMerge.ts）
	const union = Array.isArray(node.anyOf) ? node.anyOf : Array.isArray(node.oneOf) ? node.oneOf : undefined;
	const allOf = Array.isArray(node.allOf) ? node.allOf : undefined;
	if (allOf || union) return convertComposition({ allOf, union, ctx, pad });

	// info type 关键词（单值或数组）
	const type = node.type;
	if (Array.isArray(type)) {
		return joinUnion(type.map((entry) => convertType(String(entry), node, ctx, pad)));
	}
	if (typeof type === 'string') return convertType(type, node, ctx, pad);

	return 'unknown';
}

/**
 * 把 JSON Schema 对象转换为简化 TypeScript 类型文本。
 * @param schema JSON Schema（任意形态）
 * @param options 渲染选项
 * @returns TS 类型文本
 */
export function jsonSchemaToTypeScript(schema: unknown, options?: JsonSchemaToTsOptions): string {
	const harmony = options?.style === 'harmony';
	const ctx: Ctx = {
		indent: options?.indent ?? (harmony ? '' : '  '),
		comments: options?.comments ?? true,
		harmony,
		refs: createSchemaRefSession(schema),
		seen: new Set(),
	};
	return convert(schema, ctx, '');
}
