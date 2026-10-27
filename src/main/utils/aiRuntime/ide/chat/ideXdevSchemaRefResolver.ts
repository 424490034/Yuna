/**
 * 本地 $ref 解析会话：URI fragment 解码 + JSON Pointer 下钻 + 会话内缓存。
 *
 * 一棵 schema 树的一次转换共享同一会话（defs 索引惰性构建、按 ref 文本
 * 缓存解析结果，避免每节点重建）；跨请求各自新建会话，无缓存泄漏。
 */

/** 判定值是否为普通 JSON 对象（非 null 非数组） */
export function isJsonObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 根级定义容器键（draft 2020-12 与旧版 draft 各一） */
const DEFS_KEYS = ['definitions', '$defs'] as const;

/** 本地 $ref 前缀（#/$defs/… 或 #/definitions/…） */
const LOCAL_REF_PREFIX = /^#\/(?:\$defs|definitions)\//;

/**
 * 解码 $ref 单个路径 token：percent 解码（非法序列回落原文）+ 指针反转义。
 * 顺序遵循 JSON Pointer：先 ~1 → /，再 ~0 → ~（防止 ~01 双重解码）。
 * @param token 原始路径段
 * @returns 解码后的键名
 */
function decodeRefToken(token: string): string {
	// info percent 解码失败（非法序列）回落原文键查找
	let decoded = token;
	try {
		decoded = decodeURIComponent(token);
	} catch {
		decoded = token;
	}
	return decoded.replace(/~1/g, '/').replace(/~0/g, '~');
}

/**
 * 解析本地 $ref 为解码后的 JSON Pointer token 序列（去掉容器段）。
 * @param ref $ref 文本
 * @returns 容器后的 token 列表；非本地 ref 返回 undefined
 */
export function parseLocalRefTokens(ref: string): string[] | undefined {
	const prefix = LOCAL_REF_PREFIX.exec(ref);
	if (!prefix) return undefined;
	return ref
		.slice(prefix[0].length)
		.split('/')
		.map(decodeRefToken);
}

/** $ref 解析结果（对象 schema 节点或未解析） */
type ResolvedRef = Record<string, unknown> | null;

/** schema 引用解析会话（单次转换内共享 defs 索引与解析缓存） */
export interface SchemaRefSession {
	/**
	 * 按文本解析本地 $ref。
	 * @param ref $ref 文本
	 * @returns 目标节点；非本地/不可解析时 undefined
	 */
	resolve(ref: string): Record<string, unknown> | undefined;
}

/**
 * 创建 $ref 解析会话：defs 索引惰性构建一次，解析结果按 ref 缓存复用。
 * @param root 根 schema（多段 Pointer 下钻起点）
 * @returns 解析会话
 */
export function createSchemaRefSession(root: unknown): SchemaRefSession {
	// info 惰性 defs 索引：无 $ref 的 schema 零构建开销
	let defsIndex: Record<string, unknown> | undefined;
	// info 按 ref 文本缓存：命中复用，null 表已知失败（避免重复下钻）
	const cache = new Map<string, ResolvedRef>();

	/**
	 * 惰性收集根级 definitions/$defs 为单一索引（后键覆盖同名义）。
	 * @returns defs 索引
	 */
	const getDefsIndex = (): Record<string, unknown> => {
		if (defsIndex) return defsIndex;
		const index: Record<string, unknown> = {};
		if (isJsonObject(root)) {
			for (const key of DEFS_KEYS) {
				const value = root[key];
				if (isJsonObject(value)) Object.assign(index, value);
			}
		}
		defsIndex = index;
		return index;
	};

	/**
	 * 从节点沿剩余 token 逐级下钻（JSON Pointer 后续段）。
	 * @param node 起点 def 节点
	 * @param tokens 剩余路径段
	 * @returns 下钻结果；中途非对象即 undefined
	 */
	const drill = (node: unknown, tokens: readonly string[]): unknown => {
		let current = node;
		for (const token of tokens) {
			if (!isJsonObject(current)) return undefined;
			current = current[token];
		}
		return current;
	};

	return {
		/**
		 * 按文本解析本地 $ref（会话内缓存复用）。
		 * @param ref $ref 文本
		 * @returns 目标节点；不可解析时 undefined
		 */
		resolve(ref: string): Record<string, unknown> | undefined {
			if (cache.has(ref)) return cache.get(ref) ?? undefined;
			const tokens = parseLocalRefTokens(ref);
			let resolved: unknown;
			if (tokens && tokens.length > 0) {
				const head = getDefsIndex()[tokens[0]];
				resolved = head !== undefined ? drill(head, tokens.slice(1)) : undefined;
			}
			const result = isJsonObject(resolved) ? resolved : null;
			cache.set(ref, result);
			return result ?? undefined;
		},
	};
}
