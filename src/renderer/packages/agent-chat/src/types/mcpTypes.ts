/**
 * MCP (Model Context Protocol) 前端类型定义
 * 与主进程 aiRuntime/mcp 的配置契约保持一致
 */

/** MCP Server 配置 */
export type McpServerConfig = {
	/** 唯一标识 */
	id: string;
	/** 显示名称 */
	name: string;
	/** 启用状态 */
	enabled: boolean;
	/** Transport 类型 */
	transport: 'stdio' | 'sse' | 'http';
	/** stdio 配置 */
	command?: string;
	args?: string[];
	env?: Record<string, string>;
	/** SSE/HTTP 配置 */
	url?: string;
	headers?: Record<string, string>;
	/** 自动启动（默认 true） */
	autoStart?: boolean;
	/** 超时（毫秒，默认 30000） */
	timeout?: number;
	/** 插件管理的只读来源；存在时该配置由已安装插件自动提供 */
	pluginSourceName?: string;
	pluginSourceRelPath?: string;
	pluginManaged?: boolean;
	/** 宿主内置 server（aiRuntime builtin seed），IDE 侧只读：禁止删除与配置编辑 */
	isBuiltin?: boolean;
	/** 内置稳定标识（如 builtin.filesystem）；仅 isBuiltin 时存在 */
	builtinId?: string;
	/** server 来源（builtin/manual/imported 等，展示用） */
	source?: string;
	/** 宿主扩展：自动批准工具 */
	autoApproveTools?: string[];
	/** 宿主扩展：禁用工具 */
	disabledTools?: string[];
	/** 宿主扩展：禁用自动批准工具 */
	disabledAutoApproveTools?: string[];
	/** 宿主扩展：是否已信任 */
	isTrusted?: boolean;
	/** 宿主扩展：排序权重 */
	sortOrder?: number;
	/** 宿主扩展：共享给 OpenClaw */
	shareWithOpenclaw?: boolean;
	/** 宿主扩展：启用状态别名 */
	isActive?: boolean;
};

/** MCP 自主安装免审批白名单 */
export type McpAdminAutonomyWhitelist = {
	/** 免审批安装的包名（支持带版本后缀） */
	packages: string[];
	/** 免审批接入的远程地址（精确匹配或路径前缀） */
	urls: string[];
	/** 免审批执行的 stdio 命令（仅包管理器命令生效） */
	commands: string[];
};

/** MCP 自主安装设置（默认关闭，仅白名单命中免审批） */
export type McpAdminBuiltinSettings = {
	/** 是否开启全自主安装档 */
	enabled: boolean;
	/** 免审批白名单 */
	whitelist: McpAdminAutonomyWhitelist;
};

/** MCP 工具定义（来自 server） */
export type McpToolDef = {
	name: string;
	description?: string;
	inputSchema: {
		type: 'object';
		properties?: Record<string, unknown>;
		required?: string[];
	};
};

/** MCP 资源定义 */
export type McpResourceDef = {
	uri: string;
	name: string;
	description?: string;
	mimeType?: string;
};

/** MCP 提示定义 */
export type McpPromptDef = {
	name: string;
	description?: string;
	arguments?: Array<{ name: string; description?: string; required?: boolean }>;
};

/** MCP 工具调用指标（宿主下发的脱敏聚合数据） */
export type McpToolCallMetrics = {
	/** 成功调用次数 */
	successCount: number;
	/** 失败调用次数 */
	failureCount: number;
	/** 已完成调用总次数 */
	totalCount: number;
	/** 最近一次调用耗时（毫秒） */
	lastDurationMs?: number;
	/** 平均调用耗时（毫秒） */
	averageDurationMs?: number;
	/** 最近一次失败错误（已脱敏、限长） */
	lastError?: string;
	/** 最近一次失败时间戳 */
	lastErrorAt?: number;
};

/** MCP Server 状态 */
export type McpServerStatus = {
	id: string;
	status: 'not_started' | 'connecting' | 'connected' | 'stopped' | 'disconnected' | 'error' | 'disabled';
	error?: string;
	tools: McpToolDef[];
	resources: McpResourceDef[];
	prompts: McpPromptDef[];
	/** 最后连接时间 */
	lastConnected?: number;
	/** 工具调用指标（无调用数据时不出现，保持旧字段兼容） */
	toolMetrics?: McpToolCallMetrics;
};

/** MCP 工具调用结果 */
export type McpToolResult = {
	content: Array<{
		type: 'text' | 'image' | 'resource';
		text?: string;
		data?: string;
		mimeType?: string;
	}>;
	isError?: boolean;
};

/** Agent 工具定义（用于 MCP 工具转换） */
export type AgentToolDef = {
	name: string;
	description: string;
	parameters: {
		type: 'object';
		properties: Record<string, Record<string, unknown>>;
		required: string[];
	};
};

/** 带来源信息的 MCP 工具 */
export type McpToolWithSource = McpToolDef & {
	serverId: string;
	serverName: string;
};

/** 预设 MCP 服务器模板 */
export type McpServerTemplate = {
	id: string;
	name: string;
	description: string;
	transport: 'stdio' | 'sse';
	command?: string;
	args?: string[];
	url?: string;
	env?: Record<string, string>;
};

/** MCP 预设模板列表 */
export const MCP_SERVER_TEMPLATES: McpServerTemplate[] = [
	{
		id: 'filesystem',
		name: 'Filesystem',
		description: 'Local filesystem access with configurable paths',
		transport: 'stdio',
		command: 'npx',
		args: ['-y', '@modelcontextprotocol/server-filesystem', '/path/to/allowed/dir'],
	},
	{
		id: 'github',
		name: 'GitHub',
		description: 'GitHub API integration for repos, issues, PRs',
		transport: 'stdio',
		command: 'npx',
		args: ['-y', '@modelcontextprotocol/server-github'],
		env: { GITHUB_PERSONAL_ACCESS_TOKEN: '' },
	},
	{
		id: 'postgres',
		name: 'PostgreSQL',
		description: 'PostgreSQL database query and schema inspection',
		transport: 'stdio',
		command: 'npx',
		args: ['-y', '@modelcontextprotocol/server-postgres'],
		env: { POSTGRES_CONNECTION_STRING: '' },
	},
	{
		id: 'sqlite',
		name: 'SQLite',
		description: 'SQLite database query and inspection',
		transport: 'stdio',
		command: 'uvx',
		args: ['mcp-server-sqlite', '--db-path', '/path/to/database.db'],
	},
	{
		id: 'fetch',
		name: 'Fetch',
		description: 'Web content fetching and search',
		transport: 'stdio',
		command: 'uvx',
		args: ['mcp-server-fetch'],
	},
	{
		id: 'puppeteer',
		name: 'Puppeteer',
		description: 'Browser automation and web scraping',
		transport: 'stdio',
		command: 'npx',
		args: ['-y', '@modelcontextprotocol/server-puppeteer'],
	},
	{
		id: 'slack',
		name: 'Slack',
		description: 'Slack API integration for channels and messages',
		transport: 'stdio',
		command: 'npx',
		args: ['-y', '@modelcontextprotocol/server-slack'],
		env: { SLACK_BOT_TOKEN: '', SLACK_TEAM_ID: '' },
	},
];
