/** 工具类别归一：把工具名映射到统一的类别，供工具卡图标复用。 */

/** 工具卡类别 */
export type ToolCategory =
	| 'shell'
	| 'read'
	| 'edit'
	| 'search'
	| 'web'
	| 'todo'
	| 'subagent'
	| 'mcp'
	| 'default';

/** 工具名（小写）到类别的映射表 */
const TOOL_CATEGORY_BY_NAME: Record<string, ToolCategory> = {
	// info 命令行 / 终端
	bash: 'shell',
	shell: 'shell',
	execute_command: 'shell',
	run_command: 'shell',
	run: 'shell',
	exec: 'shell',
	command: 'shell',
	terminal: 'shell',
	powershell: 'shell',
	cmd: 'shell',
	// info 读取 / 诊断
	read: 'read',
	read_file: 'read',
	readfile: 'read',
	inspect: 'read',
	lsp: 'read',
	get_diagnostics: 'read',
	diagnostics: 'read',
	// info 编辑 / 写入
	write: 'edit',
	write_file: 'edit',
	write_to_file: 'edit',
	writefile: 'edit',
	edit: 'edit',
	edit_file: 'edit',
	str_replace: 'edit',
	str_replace_editor: 'edit',
	multiedit: 'edit',
	apply_patch: 'edit',
	patch: 'edit',
	// info 搜索 / 目录浏览
	grep: 'search',
	rg: 'search',
	search: 'search',
	search_files: 'search',
	glob: 'search',
	find: 'search',
	list_dir: 'search',
	list_files: 'search',
	toolsearch: 'search',
	tool_search: 'search',
	// info 网络 / 抓取
	web: 'web',
	websearch: 'web',
	web_search: 'web',
	fetch: 'web',
	webfetch: 'web',
	web_fetch: 'web',
	http: 'web',
	curl: 'web',
	browser: 'web',
	browser_control: 'web',
	// info 待办 / 计划
	todo: 'todo',
	todowrite: 'todo',
	todo_write: 'todo',
	plan: 'todo',
	plan_submit_draft: 'todo',
	// info 子代理 / 任务
	agent: 'subagent',
	subagent: 'subagent',
	delegate_task: 'subagent',
	resume_agent: 'subagent',
	task: 'subagent',
	taskcreate: 'subagent',
	tasklist: 'subagent',
	taskget: 'subagent',
	taskoutput: 'subagent',
	taskupdate: 'subagent',
	taskstop: 'subagent',
	// info MCP / 插件
	mcp: 'mcp',
	plugin: 'mcp',
	workpool: 'mcp',
	skill: 'mcp',
	skills: 'mcp',
	listmcpresourcestool: 'mcp',
	readmcpresourcetool: 'mcp',
};

/**
 * 解析工具名对应的展示类别。
 * 支持命名空间写法（如 web__fetch / mcp.server.tool）按末段或前缀归类。
 * @param name 工具名
 * @returns 命中的类别，未知工具回退 default
 */
export function resolveToolCategory(name: string): ToolCategory {
	// info 统一小写并去除首尾空白，避免大小写差异导致漏配
	const normalized = name.trim().toLowerCase();
	const direct = TOOL_CATEGORY_BY_NAME[normalized];
	if (direct) {
		return direct;
	}
	// info MCP 命名空间前缀统一归入 MCP
	if (normalized.startsWith('mcp')) {
		return 'mcp';
	}
	// info 命名空间分隔符取末段再匹配（web__fetch → fetch）
	const lastSegment = normalized.split(/__|[./:]/).filter(Boolean).pop() ?? normalized;
	return TOOL_CATEGORY_BY_NAME[lastSegment] ?? 'default';
}
