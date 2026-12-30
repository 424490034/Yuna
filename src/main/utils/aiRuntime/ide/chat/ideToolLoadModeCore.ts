/**
 * 工具分层核心：loadMode（essential/discoverable）判定 + xd:// 顶层豁免与
 * 传输工具名单 + 设备调用名历史归一。
 *
 * essential 工具常驻顶层工具数组；discoverable 工具默认移出数组、经 xd://
 * 设备承载。adapter 边界省略 loadMode 时按名单兜底，防止重注册的内置工具
 * 被静默降级为 discoverable 后卸下顶层。
 */
import type { UrlToolTier } from './ideUrlRouterTypes';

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
	// IDE 文件面（ide 模式接管后同名覆盖）：读写编辑
	read: true,
	write: true,
	edit: true,
	read_file: true,
	write_file: true,
	edit_file: true,
	// info 检索核心：glob/find/grep 常驻顶层；grep 保留为内容检索主路径
	glob: true,
	grep: true,
	find: true,
	// info 命令核心：bash 审批门与 run_command 执行主路径
	bash: true,
	run_command: true,
	// info 任务核心：派发、列表、结果、停止、等待
	TaskCreate: true,
	TaskList: true,
	TaskOutput: true,
	TaskStop: true,
	wait_agent: true,
	// info 后台作业核心：等待与状态查询常驻顶层，避免长任务经设备面发现失败
	wait: true,
	job_status: true,
	// info 交互与流程面
	TodoWrite: true,
	// info 上下文段管理：笔记读写与新上下文段常驻顶层，避免切段能力被设备面隐藏
	context_notes: true,
	new_context: true,
	begin_outcome: true,
	ask: true,
	plan_submit_draft: true,
	ask_plan_question: true,
	list_dir: true,
	// info 技能与 MCP 管理入口（藏进设备后无发现通道）
	manage_skill: true,
	// info 知识库统一入口常驻顶层，避免主动召回前模型经设备二次发现
	knowledge: true,
	web_search: true,
	// info 外置浏览器最高优先：网页任务的主入口必须常驻顶层，避免被设备发现门槛降权
	browser: true,
	// info CUA 主入口：仅在 CUA 开启并注册工具时出现，常驻顶层避免经设备二次发现
	cua_run_code: true,
	// info 原始 CUA 工具：验收会话等仅提供原始工具面时也必须保留在顶层，不能被设备发现门槛隐藏
	cua: true,
	// info dsh-whale-eye：验收预设放行 whale 时也必须常驻顶层，避免被 xdev 设备发现门槛隐藏
	whale: true,
	// info DSH 技能加载入口：插件注册的 skill 要靠它进入模型可见目录；验收预设同样保留
	skill: true,
	// info CUA 批量流程入口：与 cua_run_code 同时出现，避免被设备发现门槛降权
	cua_flow: true,
};

/**
 * discoverable 内置工具档位表：显式登记以 xd:// 设备承载的内置工具，登记即挂载
 * 口径真源（声明缺失时优先于 essential 兜底）。
 * 剩余条目为「低频/带副作用的非检索面」：调试（DAP）、诊断、记忆正文读取。
 * 检索面（grep / glob / ast_grep / lsp）已收敛回 essential 顶层：检索是主循环动作，
 * 藏进设备会让模型退化为全树内容扫描。
 * debug/lsp_diagnostics 写类 action 经工具自声明 approvalTier 按档送审（执行类 fail-closed）。
 */
export const DISCOVERABLE_TOOL_NAMES: Record<string, true> = {
	// info 代码智能：按需经 xd:// 发现，避免固定工具面常驻
	lsp: true,
	lsp_diagnostics: true,
	ast_grep: true,
	debug: true,
	// info 任务扩展操作：单任务查询/续做/投递/关闭经设备提供
	TaskGet: true,
	send_input: true,
	resume_agent: true,
	close_agent: true,
	cancel: true,
	// info 后台服务/终端：低频控制面（wait/job_status 已回归 essential 顶层）
	service: true,
	terminal: true,
	workpool: true,
	// info 内置浏览器与抓包：外置浏览器主入口 browser 已锁定为 essential 顶层
	browser_control: true,
	browserCapture: true,
	playwright: true,
	// info 旧 kb__* 只读工具（其它表面使用）：保留 discoverable 档位登记；
	// info IDE 对话顶层改由统一常驻入口 knowledge 承载，不再注入这五项。
	kb__list: true,
	kb__tree: true,
	kb__search: true,
	kb__grep: true,
	kb__read: true,
	// info 记忆/资源/其他低频面
	memory_read: true,
	view_image: true,
	list_mcp_resources: true,
	read_mcp_resource: true,
	web_fetch: true,
	goal: true,
	checkpoint: true,
	rewind: true,
	think: true,
	doctor: true,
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

/** 装配侧附加在工具条目上的档位声明面（工具库类型之外的挂载消费字段） */
export interface ToolTierDeclarations {
	/** 显式分层档位（装配侧 declaredModes 收集源） */
	loadMode?: ToolLoadMode;
	/** 设备写审批档位（resolveDeviceApprovalTier 识别的参数化档位函数） */
	approvalTier?: (args: Record<string, unknown>) => UrlToolTier;
}

/**
 * 给工具条目就地附加档位声明并返回同一对象。
 * 工具库的条目类型不含 loadMode/approvalTier，直接写进字面量会触发多余属性检查，
 * 经本函数收口后装配侧统一以声明形态挂载（分层与设备审批档同口径）。
 * @param entry 工具条目（aiTool 产物）
 * @param declarations 分层档位与设备审批档声明
 * @returns 携带声明的同一对象
 */
export function declareToolTiers<T extends object>(
	entry: T,
	declarations: ToolTierDeclarations,
): T & ToolTierDeclarations {
	return Object.assign(entry, declarations);
}

/**
 * 历史重放归一由会话重放出口承担（`chatHistoryReplayCore`：assistant 结构化 parts
 * 按 `stripXdUrlPrefix` 剥 `xd://` 前缀，调用名还原为裸设备名，provider 拒绝
 * 含 `://` 的函数名会 400）。本模块仅导出前缀工具，不再提供消息级重复实现。
 */
