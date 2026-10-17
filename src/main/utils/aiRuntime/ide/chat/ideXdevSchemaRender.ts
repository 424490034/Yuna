/**
 * JSON Schema → 简化 TypeScript 类型渲染（展示用途）。
 *
 * 这是展示转换而非忠实代码生成：呈现形状（对象/数组/联合/枚举/记录）与
 * 属性描述，让模型一眼掌握工具参数，远比原始 JSON Schema 可读。
 * 精炼关键词（min/max/pattern/format）有意省略；仅保留类型结构、
 * 字面量枚举与描述。
 */

/** 判定值是否为普通 JSON 对象（非 null 非数组） */
function isJsonObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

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
	readonly defs: Record<string, unknown> | undefined;
	readonly seen: Set<unknown>;
}

/** 合法 TS 标识符 */
const SAFE_KEY = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/** 本地 $ref（#/ $defs/name 或 #/ definitions/name） */
const LOCAL_REF = /^#\/(?:\$defs|definitions)\/(.+)$/;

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
 * 递归转换 schema 节点（$ref/const/enum/联合/allOf/type 分流）。
 * @param node schema 节点
 * @param ctx 转换上下文
 * @param pad 缩进
 * @returns TS 类型文本
 */
function convert(node: unknown, ctx: Ctx, pad: string): string {
	if (node === true) return 'unknown';
	if (node === false) return 'never';
	if (!isJsonObject(node)) return 'unknown';

	// info 本地 $ref 解析（含环防护，seen 集合防递归）
	const ref = node.$ref;
	if (typeof ref === 'string') {
		const match = LOCAL_REF.exec(ref);
		const resolved = match && ctx.defs ? ctx.defs[match[1]] : undefined;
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

	// info anyOf/oneOf → 联合；allOf → 交叉
	const union = Array.isArray(node.anyOf) ? node.anyOf : Array.isArray(node.oneOf) ? node.oneOf : undefined;
	if (union) return joinUnion(union.map((variant) => convert(variant, ctx, pad)));
	if (Array.isArray(node.allOf)) {
		return node.allOf.map((variant) => convert(variant, ctx, pad)).join(' & ');
	}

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
	const root = isJsonObject(schema) ? schema : undefined;
	// info 收集 $defs/definitions 供 $ref 解析
	let defs: Record<string, unknown> | undefined;
	if (root) {
		for (const key of ['definitions', '$defs'] as const) {
			const value = root[key];
			if (isJsonObject(value)) {
				defs ??= {};
				Object.assign(defs, value);
			}
		}
	}
	const harmony = options?.style === 'harmony';
	const ctx: Ctx = {
		indent: options?.indent ?? (harmony ? '' : '  '),
		comments: options?.comments ?? true,
		harmony,
		defs,
		seen: new Set(),
	};
	return convert(schema, ctx, '');
}
