/**
 * 设备派发渲染快照（渲染层契约）。
 *
 * 与主进程 ideUrlRouterTypes.XdevRenderDispatch 形状一致（跨进程载荷，
 * 独立声明避免渲染层引入主进程模块）。
 */

/** 设备派发渲染快照（xd:// 写操作附加到转录卡片的形状） */
export interface XdevRenderDispatch {
	/** 被派发的设备名 */
	tool: string;
	/** 派发形态：execute 执行 / help 返回文档 */
	mode: 'execute' | 'help';
	/** 校验后的设备参数 */
	args?: Record<string, unknown>;
	/** 审批档位（read 免审 / write 审批 / exec 特权；解析失败缺省） */
	tier?: 'read' | 'write' | 'exec';
	/**
	 * 被派发工具的只读声明（工具元数据 readOnlyHint；未声明时缺省）。
	 * 渲染层仅类型同步：XdevToolCallCard 当前无只读视觉位，不据此新造外观。
	 */
	readOnlyHint?: boolean;
	/** 内层工具执行的原始结果细节 */
	inner?: unknown;
}

/**
 * 从 tool_result 载荷提取设备派发元数据（details 通道；存在时优先于参数投影）。
 * @param payload 工具结果载荷（details 字段候选）
 * @returns 设备派发元数据；非设备调用 null
 */
export function extractXdevDispatch(payload: unknown): XdevRenderDispatch | null {
	if (typeof payload !== 'object' || payload === null) return null;
	const details = (payload as { details?: unknown }).details;
	if (typeof details !== 'object' || details === null) return null;
	const xdev = (details as { xdev?: unknown }).xdev;
	if (typeof xdev !== 'object' || xdev === null) return null;
	const shaped = xdev as { tool?: unknown; mode?: unknown };
	if (typeof shaped.tool !== 'string' || shaped.tool === '') return null;
	if (shaped.mode !== 'execute' && shaped.mode !== 'help') return null;
	return xdev as XdevRenderDispatch;
}

/**
 * 从工具调用参数投影设备派发元数据（主进程 details 通道之外的兼容路径）。
 *
 * 设备调用经传输工具承载：`read xd://[tool]`（发现/文档）与
 * `write xd://<tool>`（content 为 JSON args 或 `?`/`help`）。
 * 参数层投影对实时流与历史回显一致（历史消息同样保存工具调用参数）。
 * @param name 工具名（read/write）
 * @param args 工具调用参数
 * @returns 设备派发元数据；非设备调用 null
 */
export function deriveXdevFromCall(name: string, args: Record<string, unknown>): XdevRenderDispatch | null {
	if (name !== 'read' && name !== 'write') return null;
	const rawPath = typeof args.path === 'string' ? args.path : '';
	if (!/^xd:\/\//i.test(rawPath)) return null;
	const rest = rawPath.replace(/^xd:\/\//i, '').trim();
	// info read：裸 xd:// 为设备清单；xd://<tool> 为设备文档（均按 help 语义呈现）
	if (name === 'read') {
		return { tool: rest || 'xd://', mode: 'help' };
	}
	// info write：content 为 JSON args；空/`?`/`help` 为文档请求
	const content = typeof args.content === 'string' ? args.content : '';
	if (/^\s*(\?|help)?\s*$/i.test(content)) {
		return { tool: rest, mode: 'help' };
	}
	let parsedArgs: Record<string, unknown> | undefined;
	try {
		const parsed = JSON.parse(content) as unknown;
		if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
			parsedArgs = parsed as Record<string, unknown>;
		}
	} catch {
		// info 非法 JSON：执行通道会给出精确错误，卡片按无参数呈现
	}
	return { tool: rest, mode: 'execute', args: parsedArgs };
}
