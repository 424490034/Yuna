/**
 * 工具分层核心：loadMode（essential/discoverable）判定 + xd:// 顶层豁免与
 * 传输工具名单 + 设备调用名历史归一。
 *
 * essential 工具常驻顶层工具数组；discoverable 工具默认移出数组、经 xd://
 * 设备承载。adapter 边界省略 loadMode 时按名单兜底，防止重注册的内置工具
 * 被静默降级为 discoverable 后卸下顶层。
 */

/** canonical xd:// 前缀 */
export const XD_URL_PREFIX = 'xd://';

/**
 * 从裸名或 xd:// 前缀拼写还原规范工具名。
 * @param name 工具名
 * @returns 剥前缀后的规范名
 */
export function stripXdUrlPrefix(name: string): string {
	return name.toLowerCase().startsWith(XD_URL_PREFIX) ? name.slice(XD_URL_PREFIX.length) : name;
}

/**
 * 解析 xd:// URL 为设备目标。其他或畸形 URL 返回 null；根 URL 返回 name: null。
 * @param input 待解析输入
 * @returns 设备名；非 xd:// 或含路径分隔时 null
 */
export function parseXdUrl(input: string): { name: string | null } | null {
	const trimmed = input.trim();
	if (!trimmed.toLowerCase().startsWith(XD_URL_PREFIX)) return null;
	const name = trimmed.slice(XD_URL_PREFIX.length);
	if (name.length === 0) return { name: null };
	if (/[/?#]/.test(name)) return null;
	return { name };
}

/**
 * 解析只读文档 URL xd://<tool>/<topic>。裸设备 URL 等其余形态返回 null。
 * @param input 待解析输入
 * @returns 设备名与文档主题
 */
export function parseXdTopicUrl(input: string): { name: string; topic: string } | null {
	const match = /^xd:\/\/([^/?#]+)\/([^/?#]+)$/i.exec(input.trim());
	return match ? { name: match[1], topic: match[2] } : null;
}

/**
 * 流式路径前缀是否仍可能成长为 xd:// URL（渲染层防泄漏判定用）。
 * 生产导出：渲染层流式输出前缀判定的唯一入口（前缀命中即抑制该段直出，
 * 等协议读/写落定后再呈现），消费方按需注入接线。
 * @param partialPath 流式中的部分路径
 * @returns 可能成为 xd:// 时 true
 */
export function couldBecomeXdUrl(partialPath: string): boolean {
	if (partialPath.length <= XD_URL_PREFIX.length) {
		return XD_URL_PREFIX.startsWith(partialPath.toLowerCase());
	}
	return partialPath.toLowerCase().startsWith(XD_URL_PREFIX);
}

/**
 * 工具分层档位：essential 常驻顶层；discoverable 经 xd:// 设备承载。
 */
export type ToolLoadMode = 'essential' | 'discoverable';

/**
 * essential 内置工具名单（yuna 版核心名单）：这些工具经 adapter 边界注册
 * 且省略 loadMode 时兜底为 essential，防止被静默降级挂载。
 * 分层灰度启动后本名单收敛为 essential 档真源：显式登记 discoverable 的
 * 内置工具移入 DISCOVERABLE_TOOL_NAMES 档表（两名单不相交，档表优先）。
 * MCP（mcp__*）与未来新增扩展工具默认 discoverable 走 xd:// 挂载。
 */
export const ESSENTIAL_TOOL_NAMES: Record<string, true> = {
	// IDE 五件套 + 内置文件工具（ide 模式接管后同名覆盖）
	read: true,
	write: true,
	edit: true,
	grep: true,
	glob: true,
	// info IDE 扩展命令面：bash 审批门顶层直调（藏进设备派发会绕过既有权限规则挂点）、think 推理面
	bash: true,
	think: true,
	// DAP 调试（执行类 action 已挂审批门，顶层常驻保证模型直调可达）
	debug: true,
	read_file: true,
	write_file: true,
	edit_file: true,
	list_dir: true,
	// web 面
	web_search: true,
	web_fetch: true,
	view_image: true,
	// 记忆/知识库/目标
	memory_read: true,
	goal: true,
	kb__list: true,
	kb__tree: true,
	kb__search: true,
	kb__grep: true,
	kb__read: true,
	// 子代理与后台任务面（用户交互/任务管理高频直调，藏进派发即不可用）
	task: true,
	wait: true,
	manage_skill: true,
	plan_submit_draft: true,
	send_input: true,
	resume_agent: true,
	close_agent: true,
	wait_agent: true,
	TaskCreate: true,
	TaskGet: true,
	TaskList: true,
	TaskOutput: true,
	TaskStop: true,
	TodoWrite: true,
	job_status: true,
	workpool: true,
	// info 常驻服务与任务控制面（模型直调高频：藏进派发即不可用）
	service: true,
	cancel: true,
	// 交互与问答面
	request_user_input: true,
	ask_plan_question: true,
	begin_outcome: true,
	// 浏览器/终端/自动化面（IDE 高频直调）
	browser_control: true,
	browserCapture: true,
	playwright: true,
	// 能力工具面（外置浏览器 / 电脑操作：按设置条件注册，顶层常驻保证模型直调可达）
	browser: true,
	computer: true,
	terminal: true,
	run_command: true,
	lsp: true,
	lsp_diagnostics: true,
	// MCP 资源直读（顶层常驻的发现辅助）
	list_mcp_resources: true,
	read_mcp_resource: true,
};

/**
 * discoverable 内置工具档位表（分层灰度·保守子集先行）：显式登记以 xd://
 * 设备承载的内置工具，登记即挂载口径真源（声明缺失时优先于 essential 兜底）。
 * 暂缓候选（debug/lsp/lsp_diagnostics/memory_read）：只读会话模式剥离 write
 * 传输后设备不可达（plan/ask/debug 模式无设备传输合成），且 lsp 族登记在
 * plan 提示词与只读子代理白名单、debug 执行类审批门未接入设备档位管线——
 * 待只读模式设备传输补齐后再行外移。
 */
export const DISCOVERABLE_TOOL_NAMES: Record<string, true> = {
	// 结构化代码搜索：只读检索面，设备档位（read）与审批语义一致
	ast_grep: true,
};

/**
 * xdev 挂载激活时必须保持顶层的 discoverable 内置工具（默认豁免名单）：
 * todo 供 todo prelude/prewalk 机器消费、yield 为结构化子代理终止、ask 为用户
 * 交互入口、grep 是 bash 拦截器重定向目标、web_search 被多数模型直接调用
 * （不理解 xd:// 协议，藏进派发等于不可用）。yuna 无对应工具时条目保留但无匹配。
 */
export const XDEV_KEEP_TOP_LEVEL: Record<string, true> = {
	todo: true,
	yield: true,
	ask: true,
	grep: true,
	web_search: true,
};

/**
 * 承载 xd:// 传输自身的工具，永不可挂载为设备：read xd:// 列出/文档化设备、
 * write xd://<tool> 执行设备。任一被降级则全部挂载设备不可达，故无论声明的
 * loadMode 如何都保持顶层。
 */
export const XDEV_TRANSPORT_TOOLS: Record<string, true> = { read: true, write: true };

/**
 * adapter 边界兜底：显式声明的 loadMode 优先；省略时 discoverable 档表命中
 * 即 discoverable（档表为挂载口径真源），其次名单内 essential、其余默认
 * discoverable（adapter 边界兜底语义）。
 * @param name 工具名
 * @param declared 工具显式声明的分层档位
 * @returns 生效的分层档位
 */
export function defaultLoadModeForToolName(name: string, declared?: ToolLoadMode): ToolLoadMode {
	if (declared) return declared;
	if (name in DISCOVERABLE_TOOL_NAMES) return 'discoverable';
	return name in ESSENTIAL_TOOL_NAMES ? 'essential' : 'discoverable';
}

/**
 * 判定激活的工具在 xd:// 传输激活时是否以设备形态呈现（而非顶层）。
 * 传输工具与顶层豁免名单内的工具永不挂载；essential 档永不挂载。
 * 调用方需先判定传输是否激活。
 * @param tool 工具名与显式声明档位
 * @returns 可挂载为设备时 true
 */
export function isMountableUnderXdev(tool: { name: string; loadMode?: ToolLoadMode }): boolean {
	if (tool.name in XDEV_TRANSPORT_TOOLS || tool.name in XDEV_KEEP_TOP_LEVEL) return false;
	return defaultLoadModeForToolName(tool.name, tool.loadMode) === 'discoverable';
}

/**
 * 历史重放归一由会话重放出口承担（`chatHistoryReplayCore`：assistant 结构化 parts
 * 按 `stripXdUrlPrefix` 剥 `xd://` 前缀，调用名还原为裸设备名，provider 拒绝
 * 含 `://` 的函数名会 400）。本模块仅导出前缀工具，不再提供消息级重复实现。
 */
