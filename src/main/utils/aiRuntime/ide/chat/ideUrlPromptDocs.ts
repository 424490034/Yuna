/**
 * 内部 URL scheme 文档面：各 scheme 的 system 段一行用法说明 + 会话门禁。
 *
 * 每个可用 scheme 的 promptDoc 使模型可感知 URL 家族的存在与用法；
 * 缺文档面的 scheme 对模型等于不存在（scheme 不可用即不广告）。
 * attachment:// 无 promptDoc：仅由发出其 URL 的工具文档化（刻意设计）。
 * xd:// 无 promptDoc：其用法由 docs 段（renderXdevPromptDocs）承载。
 */
import type { ResolveContext, SchemeHost } from './ideUrlRouterTypes';

/** skill:// 文档面（技能正文按需读取） */
export const SKILL_PROMPT_DOC = [
	'skill://<name> — 读取技能 SKILL.md 全文；skill://<name>/<path> 读取技能目录内相对路径资源。',
	'匹配到技能时必须先 read skill://<name> 获取正文再执行。',
].join('\n');

/** mcp:// 文档面（MCP 资源读取 + 未注册 scheme 兜底；恒广告） */
export const MCP_PROMPT_DOC = [
	'mcp://<resource-uri> — 读取 MCP server 广播的资源。',
	'无对应处理器的自定义 scheme URI（如 server 广播的原生资源地址）也会自动路由到广播它的 MCP server。',
].join('\n');

/** memory:// 文档面（记忆文件根读取） */
export const MEMORY_PROMPT_DOC = [
	'memory://root — 读取记忆摘要；memory://root/<path> 读取记忆根内文件。',
	'记忆根位于当前工作区 .yuna/memory。',
].join('\n');

/** rule:// 文档面（规则正文读取） */
export const RULE_PROMPT_DOC = 'rule://<name> — 读取已激活规则的完整正文（system 段仅含规则标题时用此按需读取全文）。';

/** history:// 文档面（会话历史转录；只读） */
export const HISTORY_PROMPT_DOC = [
	'history:// — 会话历史索引（只读）：列出已注册会话及其转录入口。',
	'history://<threadId> — 读取该会话的完整转录 markdown（索引不含未注册会话）。',
	'history://current/full — 当前会话分支全量转录：压缩前原文与摘要卡按分支顺序内联，不折叠。',
	'history://current/compacted — 当前会话分支折叠视图：压缩区间折叠为摘要，与模型上下文同口径。',
	'需要回顾早期会话内容或上下文压缩前的原文时使用（当前会话上下文只含压缩后的视图）。',
].join('\n');

/** agent:// 文档面（子代理输出读取） */
export const AGENT_PROMPT_DOC = [
	'agent:// — 子代理任务索引；agent://<taskId> — 读取该子代理的输出（运行中任务返回实时进度视图）。',
	'agent://<taskId>/<json-path> — 按路径提取结果 JSON 字段（点分路径，数组用数字索引，如 items.0.name）。',
	'任务 id 支持嵌套点分 id（子代理再派生的任务）。',
].join('\n');

/** proc:// 文档面（后台任务状态与控制） */
export const PROC_PROMPT_DOC = [
	'proc:// — 后台任务列表；proc://<id> — 任务状态。',
	'write proc://<id>（content 为输入内容）向任务写 stdin；write proc://<id>/kill 终止任务（无需内容）。',
	'任务为一次性编排，不支持驻留模式（/mode 不可用）。',
].join('\n');

/** local:// 文档面（会话 scratch 空间） */
export const LOCAL_PROMPT_DOC = [
	'local:// — 会话级 scratch 空间（跨轮留存）：local:// 列出文件，local://<path> 读取。',
	'write local://<path> 落盘大型中间产物（计划草稿、子代理交接数据等），plan 模式下仍可写。',
].join('\n');

/** ide:// 文档面（IDE 内置文档：内置提示词语料） */
export const IDE_PROMPT_DOC = [
	'ide:// — IDE 内置文档清单（内置提示词语料按分类分组）；ide://<key> — 读取单条文档正文。',
	'文档 key 形如 agent.system.base（见清单）；用户覆盖生效时以覆盖文本为准。',
].join('\n');

/** ssh:// 文档面（远程 SSH 主机只读读取） */
export const SSH_PROMPT_DOC = [
	'ssh://<profile>/<远程路径> — 读取远端文件内容（目录给列表）。',
	'profile 为终端配置的 SSH 连接名（见终端面板）；远端只读，不可本地定位。',
].join('\n');

/** artifact:// 文档面（命令输出溢出产物原始文本） */
export const ARTIFACT_PROMPT_DOC = [
	'artifact://<数字编号> — 读取命令输出溢出落盘的原始产物文本（编号见工具结果中的溢出提示）。',
	'大文件用行选择器分页：artifact://<id>:1-3000 或 artifact://<id>:raw:1-3000（raw 保留原始行）。',
	'产物目录为当前工作区 .yuna/shell-output。',
].join('\n');

/**
 * 会话交互事实（settingsApproval 门禁数据源）。
 * 由装配侧按轮次真实计算：交互 UI 有无来自审批门上下文，子代理来自嵌套派发打标。
 */
export interface SchemeHostFacts {
	/** 会话具备交互 UI（有可审批窗口）；缺省 false */
	hasInteractiveUi?: boolean;
	/** 会话为子代理（用户未驱动）；缺省 false */
	isSubagent?: boolean;
}

/**
 * 计算会话设置审批能力：有交互 UI 且非子代理才可写设置。
 * 写门与 promptDoc 广告共用同一真源（子代理/无界面会话恒 false）。
 * @param facts 会话交互事实
 * @returns 具备审批能力时 true
 */
export function computeSettingsApproval(facts?: SchemeHostFacts): boolean {
	return facts?.hasInteractiveUi === true && facts?.isSubagent !== true;
}

/**
 * 从会话交互事实 + 读上下文构建会话事实快照（promptDoc 门禁数据源）。
 * settingsApproval 按「有交互 UI 且非子代理」真实计算；
 * securityEnabled 恒 false（无对等子系统）；memoryBackend 恒 local（local-only 后端）。
 * @param facts 会话交互事实
 * @param context 读上下文
 * @returns 会话事实快照
 */
export function buildSchemeHost(facts?: SchemeHostFacts, context?: ResolveContext): SchemeHost {
	return {
		// info 技能面存在（有可读技能）才广告 skill://
		skillUriAccess: (context?.skills?.length ?? 0) > 0,
		// info 有可寻址规则才广告 rule://
		ruleCount: context?.rules?.length ?? 0,
		memoryBackend: 'local',
		securityEnabled: false,
		// info 设置写审批能力（子代理/无界面会话为 false）
		settingsApproval: computeSettingsApproval(facts),
	};
}

/**
 * 首期 scheme 文档面注册表：scheme → 文案 + 门禁判定。
 * 文案集中在本模块（对照上游 prompts/internal-urls/*.md 内联文本范式）；
 * 门禁与文案解耦，装配侧按会话事实过滤后渲染。
 */
export interface SchemePromptDocEntry {
	/** scheme 名 */
	scheme: string;
	/** 文案（多行） */
	doc: string;
	/** 门禁判定（host → 是否广告；缺省恒广告） */
	gate?: (host: SchemeHost) => boolean;
}

/** 首期 10 scheme 文档面注册表（xd:// 与 attachment:// 刻意缺席：由 docs 段/发出工具文档化） */
export const SCHEME_PROMPT_DOCS: readonly SchemePromptDocEntry[] = [
	{ scheme: 'skill', doc: SKILL_PROMPT_DOC, gate: (host) => host.skillUriAccess },
	{ scheme: 'mcp', doc: MCP_PROMPT_DOC },
	{ scheme: 'memory', doc: MEMORY_PROMPT_DOC },
	{ scheme: 'rule', doc: RULE_PROMPT_DOC, gate: (host) => host.ruleCount > 0 },
	{ scheme: 'history', doc: HISTORY_PROMPT_DOC },
	{ scheme: 'agent', doc: AGENT_PROMPT_DOC },
	{ scheme: 'proc', doc: PROC_PROMPT_DOC },
	{ scheme: 'local', doc: LOCAL_PROMPT_DOC },
	{ scheme: 'artifact', doc: ARTIFACT_PROMPT_DOC },
	{ scheme: 'ide', doc: IDE_PROMPT_DOC },
	{ scheme: 'ssh', doc: SSH_PROMPT_DOC },
];

/**
 * 收集 host 可用的文档面行（注册表顺序；门禁不过滤的 scheme 对模型等于不存在）。
 * @param host 会话事实快照
 * @returns 非空文档面行列表
 */
export function collectPromptDocs(host: SchemeHost): string[] {
	const lines: string[] = [];
	for (const entry of SCHEME_PROMPT_DOCS) {
		if (entry.gate && !entry.gate(host)) continue;
		if (entry.doc !== '') lines.push(entry.doc);
	}
	return lines;
}
