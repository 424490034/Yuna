/**
 * strictToolValidation — strict 模式工具 schema 预检与单工具隔离
 *
 * 背景：一个带坏 schema 的工具（MCP 服务器常见：enum/const 与声明 type 矛盾）
 * 会让整轮请求被上游 400 拒绝。此处预检工具 schema，仅隔离坏工具，
 * 健康工具照常下发——以最小功能损失换取整轮对话可用。
 */

/** JSON 基础类型名白名单（strict 模式接受的全部 type 值） */
const SCHEMA_TYPE_NAMES: ReadonlySet<string> = new Set([
	'string',
	'number',
	'integer',
	'boolean',
	'object',
	'array',
	'null',
]);

/** 判定 JSON 值是否满足声明类型（integer 额外要求整数值） */
function jsonValueMatchesType(value: unknown, type: string): boolean {
	switch (type) {
		case 'string':
			return typeof value === 'string';
		case 'number':
			return typeof value === 'number';
		case 'integer':
			return typeof value === 'number' && Number.isInteger(value);
		case 'boolean':
			return typeof value === 'boolean';
		case 'null':
			return value === null;
		case 'object':
			return typeof value === 'object' && value !== null && !Array.isArray(value);
		case 'array':
			return Array.isArray(value);
		default:
			// info 未知 type 关键字不标记（前向兼容）
			return true;
	}
}

/** 读取节点声明类型列表（string 形态单值 / array 形态联合） */
function declaredTypes(node: Record<string, unknown>): string[] {
	const t = node.type;
	if (typeof t === 'string') {
		return SCHEMA_TYPE_NAMES.has(t) ? [t] : [];
	}
	if (Array.isArray(t)) {
		return t.filter(
			(item): item is string => typeof item === 'string' && SCHEMA_TYPE_NAMES.has(item)
		);
	}
	return [];
}

/** 单值子 schema 容器键（递归遍历用） */
const CHILD_SCHEMA_KEYS = [
	'items',
	'contains',
	'not',
	'if',
	'then',
	'else',
	'propertyNames',
	'additionalProperties',
	'unevaluatedProperties',
	'unevaluatedItems',
] as const;

/** 数组分支容器键（递归遍历用） */
const CHILD_ARRAY_KEYS = ['anyOf', 'oneOf', 'allOf', 'prefixItems'] as const;

/** 对象值容器键（递归遍历用） */
const CHILD_MAP_KEYS = ['properties', '$defs', 'definitions'] as const;

/** enum/const 全部值均无法满足节点声明 type → 矛盾 */
function enumContradictsType(node: Record<string, unknown>): boolean {
	const types = declaredTypes(node);
	if (types.length === 0) {
		return false;
	}
	const values = Array.isArray(node.enum)
		? node.enum
		: 'const' in node
			? [node.const]
			: undefined;
	if (!values || values.length === 0) {
		return false;
	}
	// info 任一枚举值满足任一声明类型即视为合法（联合类型宽松判定）
	return !values.some((value) => types.some((type) => jsonValueMatchesType(value, type)));
}

/**
 * 遍历工具参数 schema 查找 strict 模式下会被上游拒绝的矛盾节点：
 * enum/const 值与声明 type 无法满足。返回首个矛盾节点的 JSON-pointer 风格路径
 * （如 `#/properties/branch/anyOf/1`），schema 安全时返回 null。
 */
export function findStrictToolSchemaViolation(
	schema: unknown,
	path = '#'
): string | null {
	if (Array.isArray(schema)) {
		for (let i = 0; i < schema.length; i++) {
			const hit = findStrictToolSchemaViolation(schema[i], `${path}/${i}`);
			if (hit) {
				return hit;
			}
		}
		return null;
	}
	if (!schema || typeof schema !== 'object') {
		return null;
	}
	const node = schema as Record<string, unknown>;
	if (enumContradictsType(node)) {
		return path;
	}
	// 对象值容器递归
	for (const key of CHILD_MAP_KEYS) {
		const child = node[key];
		if (child && typeof child === 'object' && !Array.isArray(child)) {
			for (const [childKey, childValue] of Object.entries(
				child as Record<string, unknown>
			)) {
				const hit = findStrictToolSchemaViolation(
					childValue,
					`${path}/${key}/${childKey}`
				);
				if (hit) {
					return hit;
				}
			}
		}
	}
	// 单值子 schema 递归
	for (const key of CHILD_SCHEMA_KEYS) {
		if (key in node) {
			const hit = findStrictToolSchemaViolation(node[key], `${path}/${key}`);
			if (hit) {
				return hit;
			}
		}
	}
	// 数组分支递归
	for (const key of CHILD_ARRAY_KEYS) {
		const branches = node[key];
		if (Array.isArray(branches)) {
			for (let i = 0; i < branches.length; i++) {
				const hit = findStrictToolSchemaViolation(
					branches[i],
					`${path}/${key}/${i}`
				);
				if (hit) {
					return hit;
				}
			}
		}
	}
	return null;
}

/** 工具最小形状（responses/completions 两路工具共用字段） */
interface QuarantinableTool {
	name?: unknown;
	parameters?: unknown;
}

/** 工具读取器（兼容 chat/completions 的 function 包裹与 responses 的平铺形态） */
function readTool(tool: unknown): { name: string; parameters: unknown } | null {
	if (!tool || typeof tool !== 'object') {
		return null;
	}
	const record = tool as Record<string, unknown>;
	if (record.type === 'function' && record.function && typeof record.function === 'object') {
		const fn = record.function as QuarantinableTool;
		return { name: String(fn.name ?? ''), parameters: fn.parameters };
	}
	return { name: String(record.name ?? ''), parameters: record.parameters };
}

/**
 * 隔离 strict 校验会失败的工具（预检 enum/const-vs-type 矛盾）：
 * - 健康工具全部保留；
 * - 坏工具剔除并列入隔离名单（调用方提示用户该工具本回合被跳过）；
 * - 全部损坏时清空工具列表（宁可不带工具也不能整轮 400）。
 */
export function quarantineInvalidTools<T>(tools: T[]): {
	tools: T[];
	quarantined: string[];
} {
	if (tools.length === 0) {
		return { tools: [], quarantined: [] };
	}
	const kept: T[] = [];
	const quarantined: string[] = [];
	for (const tool of tools) {
		const shape = readTool(tool);
		const violation = shape
			? findStrictToolSchemaViolation(shape.parameters)
			: null;
		if (violation) {
			quarantined.push(shape?.name ?? '<unnamed>');
			continue;
		}
		kept.push(tool);
	}
	return { tools: kept, quarantined };
}

/**
 * 列出工具根参数并标注必需/可选：参数名缺失或未知时回灌给模型一次纠正。
 * @param names 参数名全集（allowedKeys；缺省时退化为必需项集合）
 * @param requiredKeys 必需参数名
 * @returns 形如 `path (required), limit (optional)` 的文本；无可列项时返回 undefined
 */
export function formatExpectedToolParameters(
	names: readonly string[] | undefined,
	requiredKeys: readonly string[] | undefined,
): string | undefined {
	const required = new Set(requiredKeys ?? []);
	const all = names && names.length > 0 ? names : (requiredKeys ?? []);
	if (all.length === 0) {
		return undefined;
	}
	return all
		.map((name) => (required.has(name) ? `${name} (required)` : `${name} (optional)`))
		.join(', ');
}
