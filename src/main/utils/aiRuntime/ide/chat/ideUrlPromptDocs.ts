/**
 * 内部 URL scheme 文档面：各 scheme 的 system 段一行用法说明 + 会话门禁。
 *
 * 每个可用 scheme 的 promptDoc 使模型可感知 URL 家族的存在与用法；
 * 缺文档面的 scheme 对模型等于不存在（scheme 不可用即不广告）。
 * attachment:// 无 promptDoc：仅由发出其 URL 的工具文档化（刻意设计）。
 * xd:// 无 promptDoc：其用法由 docs 段（renderXdevPromptDocs）承载。
 *
 * 文案数据源为内置提示词目录（resources/builtin-prompts/urlscheme/，key=url.<scheme>），
 * 目录缺失时回退本模块保留的内置 fallback 文本（无 md 也能工作）。
 */
import { IdeUrlRouter } from './ideUrlRouterCore';
import { resolvePromptText } from '../prompts/builtinPromptCatalog';
import { lookupSetting } from '../settings/settingsRegistryCore';
import { readIdeYunaAgentSettings } from './ideYunaSettingsStore';
import type { ResolveContext, SchemeHost } from './ideUrlRouterTypes';

/** url.<scheme> 提示词 key 前缀（内置提示词目录的 scheme 文档面命名空间） */
const URL_PROMPT_KEY_PREFIX = 'url.';

/**
 * 解析 scheme 文档面文案：内置提示词目录优先，缺条目回退内置文本。
 * @param scheme scheme 名（如 skill）
 * @param fallback 内置 fallback 文本（目录缺失/未扫描时生效）
 * @returns 生效文案
 */
function resolveSchemePromptDoc(scheme: string, fallback: string): string {
	try {
		return resolvePromptText(`${URL_PROMPT_KEY_PREFIX}${scheme}`)?.text ?? fallback;
	} catch {
		return fallback;
	}
}

/** skill:// 内置 fallback 文案（目录缺失时的兜底；正文与 urlscheme/url-skill.md 一致） */
const FALLBACK_SKILL_PROMPT_DOC = [
	'skill://<name> — 读取技能 SKILL.md 全文；skill://<name>/<path> 读取技能目录内相对路径资源。',
	'命名空间化技能（如插件技能 `<ns>/<name>`）用 `skill://<ns>/<path...>` 寻址：首段与技能名拼合精确匹配，命中命名空间技能后其余段为技能内路径；未命中命名空间时按裸技能名解读。',
	'匹配到技能时必须先 read skill://<name> 获取正文再执行。',
	'未被本地技能占用的 skill:// URI 若由 MCP server 广播具体资源，将自动路由到该资源（本地技能恒优先；该兜底仅精确匹配已广播的资源 URI，不做 URI 模板匹配）。',
	'URI 模板（如 notes://item/{id}）只经显式 `mcp://` 读取参与匹配；skill:// 不做模板展开。',
].join('\n');

/** mcp:// 内置 fallback 文案（目录缺失时的兜底；正文与 urlscheme/url-mcp.md 一致） */
const FALLBACK_MCP_PROMPT_DOC = [
	'mcp://<resource-uri> — 读取 MCP server 广播的资源。',
	'无对应处理器的自定义 scheme URI（如 server 广播的原生资源地址）也会自动路由到广播它的 MCP server。',
	'URI 模板（如 notes://item/{id}）同样参与匹配；读取失败时错误信息会列出全部可用资源与模板。',
	'模板匹配只发生在显式 `mcp://` 读取路径；skill:// 未知名兜底仅精确匹配已广播的具体资源 URI，不做模板匹配。',
].join('\n');

/** memory:// 内置 fallback 文案（目录缺失时的兜底；正文与 urlscheme/url-memory.md 一致） */
const FALLBACK_MEMORY_PROMPT_DOC = [
	'memory://root — 读取记忆摘要；memory://root/<path> 读取记忆根内文件（记忆根位于当前工作区 .yuna/memory）。',
	'memory.backend=mnemopi 时可用 memory://<memory-id> 读取完整记忆行（id 来自 recall 结果；返回 YAML 元数据头 + 正文的 markdown 文档）。',
	'仅 local 后端提供文件记忆读法；其他后端请用 recall/reflect 检索。',
].join('\n');

/** rule:// 内置 fallback 文案（目录缺失时的兜底；正文与 urlscheme/url-rule.md 一致） */
const FALLBACK_RULE_PROMPT_DOC =
	'rule://<name> — 读取已激活规则的完整正文（system 段仅含规则标题时用此按需读取全文）。';

/** history:// 内置 fallback 文案（目录缺失时的兜底；正文与 urlscheme/url-history.md 一致） */
const FALLBACK_HISTORY_PROMPT_DOC = [
	'history:// — 会话历史索引（只读）：列出已注册会话及其转录入口（id/status/kind/parent/最近活动五列；索引同样含磁盘转录行并标注来源）。',
	'history://<threadId> — 读取该会话的完整转录 markdown（Entry 标头含 Parent/Timestamp，消息体按结构化块渲染）。',
	'history://current/full — 当前会话分支全量转录：压缩前原文、压缩边界（首个保留条目与压缩前 token 数）与摘要卡按分支顺序内联，不折叠。',
	'history://current/compacted — 当前会话分支折叠视图：压缩区间折叠为摘要，与模型上下文同口径。',
	'大转录用行选择器分页读取：history://current/full:1-200 或 history://<threadId>:1-200（:raw 保留原样行）。',
	'磁盘上的会话文件同样以格式化 markdown 返回（不是原始 JSONL）；运行中尚未落盘的会话给出起始时间占位。',
	'需要回顾早期会话内容、工具调用与上下文压缩前的原文时使用（当前会话上下文只含压缩后的视图）。',
].join('\n');

/** agent:// 内置 fallback 文案（目录缺失时的兜底；正文与 urlscheme/url-agent.md 一致） */
const FALLBACK_AGENT_PROMPT_DOC = [
	'agent:// — 子代理任务索引；agent://<taskId> — 读取该子代理最新完成的输出（未发布时返回状态与运行进度视图）。',
	'agent://<taskId>/<json-path> — 按路径提取结果 JSON 字段：以 `/` 逐段走查（如 agent://P.C/reports/0/data，数组用数字索引），并兼容点分段（如 items.0.name）；字符串字段按散文原样返回。',
	'任务 id 支持嵌套点分 id（子代理再派生的任务）；id 内的点属于 id 本身，路径分段以 URL 中的 `/` 为准。',
	'write agent://<taskId> — 向该子代理投递消息（写入即消息投递，不是文件写入）；附 `?progress` 表示随后还有正式回复的进度更新（单目标有效）。',
	'write agent://all — 仅主代理可向可见对等子代理广播消息（子代理请改用 agent://<id> 显式指定目标）；agent://all 只写不读，读取会给出广播写入引导。',
	'agent://peers — 列出可见对等实例；agent://<pid> — 按实例/进程 id 跨实例读取。',
	'被新轮取代或已停止的任务先给状态横幅再给历史输出；运行中任务读取返回进度视图，完整转录见 history://<taskId>。',
].join('\n');

/** proc:// 内置 fallback 文案（目录缺失时的兜底；正文与 urlscheme/url-proc.md 一致） */
const FALLBACK_PROC_PROMPT_DOC = [
	'proc:// — 后台任务、运行中子代理与常驻服务列表；proc://<id> — 单目标状态（任务给结果/错误，子代理给活动与 agent:// 转录指针，服务附日志尾部与日志文件定位）。',
	'write proc://<id>/kill 终止任务/子代理/服务（无需内容，可省略 content）；被取代或缺失的任务用 agent://<id>、history://<id> 追踪。',
].join('\n');

/** proc:// 长尾语法 fallback（按需文档 help://read/urls 正文） */
const FALLBACK_PROC_REFERENCE_DOC =
	'proc://<id>/streams 列出后台任务保留的管道流；proc://<id>/streams/<n> 读取第 n 条流的保留字节。流式输出被管道截留期间读 /streams/<n> 即可看到已流出的字节，禁止为看输出重跑原命令。write proc://<service>（content 为 stdin，空 content 为回车）向常驻服务写入输入；write proc://<service>/mode content 为 persist、session 或 detached 切换服务生命周期。stdin 与 mode 仅常驻服务可用；进程内任务与子代理无输入通道。';

/** local:// 内置 fallback 文案（目录缺失时的兜底；正文与 urlscheme/url-local.md 一致） */
const FALLBACK_LOCAL_PROMPT_DOC = [
	'local:// — 会话级 scratch 空间（跨轮留存）：local:// 列出文件，local://<path> 读取。',
	'write local://<path> 落盘大型中间产物（计划草稿、子代理交接数据等），plan 模式下仍可写。',
	'local://<N>.log — 命令超长输出自动溢出落盘；读取时 :N-M 取行区间，:raw 原样输出，:raw:N-M 精确行区间。',
].join('\n');

/** ide:// 内置 fallback 文案（目录缺失时的兜底；正文与 urlscheme/url-ide.md 一致） */
const FALLBACK_IDE_PROMPT_DOC = [
	'ide:// — IDE 内置文档清单（内置提示词语料按分类分组）；ide://<key> — 读取单条文档正文。',
	'文档 key 形如 agent.system.core（见清单）；用户覆盖生效时以覆盖文本为准。',
	'grep/glob 的 path 可为内部 URL（如 ide://），在该资源作用域内匹配。',
	'仅在需要了解本机 harness（内置提示词语料/能力清单）时再读取；日常任务直接按已有工具与技能执行，无需先浏览清单。',
].join('\n');

/** ssh:// 内置 fallback 文案（目录缺失时的兜底；正文与 urlscheme/url-ssh.md 一致） */
const FALLBACK_SSH_PROMPT_DOC = [
	'ssh://<profile>/<远程路径> — 读取远端文件内容（目录给单层列表）；write 同样可用：经 SFTP 上传写回远端文件（exec 档审批），并非只读。',
	'裸 `ssh://`（或 `ssh:///`）不带 host 时列出全部已配置 SSH 主机的索引清单。',
].join('\n');

/** ssh:// 长尾语法 fallback（按需文档 help://read/urls 正文） */
const FALLBACK_SSH_REFERENCE_DOC =
	'ssh://host/<path>：profile 为终端配置的 SSH 连接名（名称含特殊字符时用百分号编码），仅按名寻址已配置目标，不接受 user@/端口覆盖。路径中字面出现 : ? # 时须编码为 %3A %3F %23（:N-M 行选择器与 authority 尾部端口除外）。路径 /~ 与 /~/... 展开为该连接账号的远端 HOME，/~user 不支持。远端须以 POSIX 语义寻址；读取仅接受 UTF-8 文本且单文件 ≤1 MiB，超限/二进制/特殊文件显式拒绝。';

/** artifact:// 内置 fallback 文案（目录缺失时的兜底；正文与 urlscheme/url-artifact.md 一致） */
const FALLBACK_ARTIFACT_PROMPT_DOC = [
	'artifact://<数字编号> — 读取命令输出溢出落盘的原始产物文本（编号见工具结果中的溢出提示）。',
	'大文件用行选择器分页：artifact://<id>:1-3000 或 artifact://<id>:raw:1-3000（raw 保留原始行）。',
	'产物目录为当前工作区 .yuna/shell-output。',
].join('\n');

/** cfg:// 内置 fallback 文案（目录缺失时的兜底；正文与 urlscheme/url-cfg.md 一致） */
const FALLBACK_CFG_PROMPT_DOC = [
	'cfg://：设置项读写；仅当用户询问或要求修改设置时使用。`cfg://<命名空间>` 读子树（含中间命名空间行），`cfg://<命名空间>/<键>` 读单条（值/类型/默认值/来源层）。',
  '写 `cfg://<路径>/<键>`（内容为新值）仅会话生效，`…/save` 持久化到全局配置；所有写需用户审批（可选仅本次放行 / 本会话内同类写不再询问 / 拒绝；未响应按错误处理并继续推进，不再重试）。session-only 写成功后询问用户是否需要 /save 持久化；实际生效值被更高优先级层遮蔽时会一并告知实际生效值。',
].join('\n');

/** skill:// 文档面（技能正文按需读取；数据源=urlscheme/url-skill.md） */
export const SKILL_PROMPT_DOC = resolveSchemePromptDoc('skill', FALLBACK_SKILL_PROMPT_DOC);

/** mcp:// 文档面（MCP 资源读取 + 未注册 scheme 兜底；恒广告；数据源=urlscheme/url-mcp.md） */
export const MCP_PROMPT_DOC = resolveSchemePromptDoc('mcp', FALLBACK_MCP_PROMPT_DOC);

/** memory:// 文档面（记忆文件根读取；数据源=urlscheme/url-memory.md） */
export const MEMORY_PROMPT_DOC = resolveSchemePromptDoc('memory', FALLBACK_MEMORY_PROMPT_DOC);

/** rule:// 文档面（规则正文读取；数据源=urlscheme/url-rule.md） */
export const RULE_PROMPT_DOC = resolveSchemePromptDoc('rule', FALLBACK_RULE_PROMPT_DOC);

/** history:// 文档面（会话历史转录；只读；数据源=urlscheme/url-history.md） */
export const HISTORY_PROMPT_DOC = resolveSchemePromptDoc('history', FALLBACK_HISTORY_PROMPT_DOC);

/** agent:// 文档面（子代理输出读取；数据源=urlscheme/url-agent.md） */
export const AGENT_PROMPT_DOC = resolveSchemePromptDoc('agent', FALLBACK_AGENT_PROMPT_DOC);

/** proc:// 文档面（后台任务状态与控制；数据源=urlscheme/url-proc.md） */
export const PROC_PROMPT_DOC = resolveSchemePromptDoc('proc', FALLBACK_PROC_PROMPT_DOC);

/** local:// 文档面（会话 scratch 空间；数据源=urlscheme/url-local.md） */
export const LOCAL_PROMPT_DOC = resolveSchemePromptDoc('local', FALLBACK_LOCAL_PROMPT_DOC);

/** ide:// 文档面（IDE 内置文档：内置提示词语料；数据源=urlscheme/url-ide.md） */
export const IDE_PROMPT_DOC = resolveSchemePromptDoc('ide', FALLBACK_IDE_PROMPT_DOC);

/** ssh:// 文档面（远程 SSH 主机只读读取；数据源=urlscheme/url-ssh.md） */
export const SSH_PROMPT_DOC = resolveSchemePromptDoc('ssh', FALLBACK_SSH_PROMPT_DOC);

/** artifact:// 文档面（命令输出溢出产物原始文本；数据源=urlscheme/url-artifact.md） */
export const ARTIFACT_PROMPT_DOC = resolveSchemePromptDoc('artifact', FALLBACK_ARTIFACT_PROMPT_DOC);

/** cfg:// 文档面（设置项读写；数据源=urlscheme/url-cfg.md） */
export const CFG_PROMPT_DOC = resolveSchemePromptDoc('cfg', FALLBACK_CFG_PROMPT_DOC);

/** 解析长尾语法文案：内置目录优先，缺条目回退内置文本 */
function resolveSchemeReferenceDoc(scheme: string, fallback: string): string {
	return resolveSchemePromptDoc(`${scheme}.reference`, fallback);
}

/** proc:// 长尾语法（按需文档 help://read/urls 正文） */
export const PROC_REFERENCE_DOC = resolveSchemeReferenceDoc('proc', FALLBACK_PROC_REFERENCE_DOC);

/** ssh:// 长尾语法（按需文档 help://read/urls 正文） */
export const SSH_REFERENCE_DOC = resolveSchemeReferenceDoc('ssh', FALLBACK_SSH_REFERENCE_DOC);

/** issue:// 长尾语法 fallback */
const FALLBACK_ISSUE_REFERENCE_DOC =
	'issue:// 与 issue://<owner>/<repo> 列出近期 issue，支持 ?state=&limit=&author=&label=；?comments=0 抑制评论。单条经本地缓存并注记新鲜度，刷新失败降级缓存并警示；缓存按凭据指纹分账户隔离。需 gh CLI 在 PATH 且会话可解析 git origin。';

/** issue:// 长尾语法（按需文档 help://read/urls 正文） */
export const ISSUE_REFERENCE_DOC = resolveSchemeReferenceDoc('issue', FALLBACK_ISSUE_REFERENCE_DOC);

/** pr:// 长尾语法 fallback */
const FALLBACK_PR_REFERENCE_DOC =
	'PR diff 三态：pr://<N>/diff（文件清单）、/diff/all（全量 unified diff）、/diff/<i>（单文件，1 起）；追加 ?at=<fetchedAt> 钉住缓存代次快照。超限大 PR 自动降级为文件级接口重组 diff，无 patch 文件标记 patch unavailable。列表支持 ?state=&limit=&author=&label=，?comments=0 抑制评论；单条/diff 经本地缓存并注记新鲜度。';

/** pr:// 长尾语法（按需文档 help://read/urls 正文） */
export const PR_REFERENCE_DOC = resolveSchemeReferenceDoc('pr', FALLBACK_PR_REFERENCE_DOC);

/** mr:// 长尾语法 fallback */
const FALLBACK_MR_REFERENCE_DOC =
	'mr://<host>/<group>/<project>/<iid>/diff 读取指定项目；/diff/all 全量 unified diff，/diff/<i> 单文件（1 起）。mr://<iid>/diff 短形按会话 git origin 解析项目。抓取前校验目标 host 受信（gitlab.com / GITLAB_HOST / glab 配置 / 本仓库 git origin）；环境变量携带 GitLab 令牌时非受信 host 拒绝抓取。';

/** mr:// 长尾语法（按需文档 help://read/urls 正文） */
export const MR_REFERENCE_DOC = resolveSchemeReferenceDoc('mr', FALLBACK_MR_REFERENCE_DOC);

/**
 * 会话交互事实（settingsApproval 门禁数据源）。
 * 由装配侧按轮次真实计算：交互 UI 有无来自审批门上下文，子代理来自嵌套派发打标，
 * 读工具存在来自本轮工具集（无读工具时 skill:// 等读协议对模型不可达）。
 */
export interface SchemeHostFacts {
	/** 会话具备交互 UI（有可审批窗口）；缺省 false */
	hasInteractiveUi?: boolean;
	/** 会话为子代理（用户未驱动）；缺省 false */
	isSubagent?: boolean;
	/** 本轮工具集存在读工具（read_file/read）；缺省 false（无读工具不广告读协议） */
	hasSkillReader?: boolean;
	/** 本轮工具集存在读工具：可按需读取 help://read/urls；缺省 false 时内联长尾说明 */
	hasReadTool?: boolean;
}

/** 记忆后端读取器（装配侧注入；缺省 local 文件后端） */
let memoryBackendReader: (() => string) | undefined;

/**
 * 注入记忆后端读取器（装配侧接线：与 memory:// 提供方 backendId 同口径）。
 * @param reader 读取实现；undefined 解除注入
 */
export function setSchemeHostMemoryBackendReader(reader: (() => string) | undefined): void {
	memoryBackendReader = reader;
}

/**
 * 读取 security 设置（agent.securityEnabled；未注册/非布尔回退设置默认 false）。
 * 与 security:// handler 的默认解析器同口径（设置存储 + 注册表默认值）。
 * @returns 设置生效值
 */
function readSecurityEnabledSetting(): boolean {
	try {
		const raw = readIdeYunaAgentSettings().securityEnabled;
		if (typeof raw === 'boolean') return raw;
		return lookupSetting('agent.securityEnabled')?.default === true;
	} catch {
		// info 设置存储不可用（app 未就绪等）：保守按关闭处理
		return false;
	}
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
 * outReplies 与交互 UI 同口径；securityEnabled 读取设置存储真实生效；
 * memoryBackend 同步记忆提供方真实后端（未注入时 local）；
 * skillUriAccess 补「读工具存在」条件（无读工具时读协议不可达）。
 * @param facts 会话交互事实
 * @param context 读上下文
 * @returns 会话事实快照
 */
export function buildSchemeHost(facts?: SchemeHostFacts, context?: ResolveContext): SchemeHost {
	return {
		// info 技能面存在（有可读技能）且本轮有读工具才广告 skill://
		skillUriAccess: facts?.hasSkillReader === true && (context?.skills?.length ?? 0) > 0,
		// info 有可寻址规则才广告 rule://
		ruleCount: context?.rules?.length ?? 0,
		// info 记忆后端同步真实值（装配侧注入提供方 backendId；缺省 local）
		memoryBackend: memoryBackendReader?.() ?? 'local',
		// info security:// 广告与 handler 门禁同口径（agent.securityEnabled 设置）
		securityEnabled: readSecurityEnabledSetting(),
		// info out:// 广告与回复通道可达性同口径（有交互 UI 才可回复用户）
		outReplies: facts?.hasInteractiveUi === true,
		// info 设置写审批能力（子代理/无界面会话为 false）
		settingsApproval: computeSettingsApproval(facts),
		// info 本轮存在读工具才可按需读取 help://read/urls 长尾语法
		readTool: facts?.hasReadTool === true,
	};
}

/**
 * 首期 scheme 文档面注册表：scheme → 文案 + 门禁判定。
 * 文案数据源为内置提示词目录（url.<scheme>）；门禁与文案解耦，装配侧按会话事实过滤后渲染。
 */
export interface SchemePromptDocEntry {
	/** scheme 名 */
	scheme: string;
	/** 文案（多行） */
	doc: string;
	/** 门禁判定（host → 是否广告；缺省恒广告） */
	gate?: (host: SchemeHost) => boolean;
}

/** 首期 12 scheme 文档面注册表（xd:// 与 attachment:// 刻意缺席：由 docs 段/发出工具文档化） */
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
	// info cfg:// 与 handler 广告集一致：仅可审批写操作的会话可见（settingsApproval 门）
	{ scheme: 'cfg', doc: CFG_PROMPT_DOC, gate: (host) => host.settingsApproval },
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

/**
 * 压缩 scheme 文档面：每个 scheme 只保留首行用法。
 * 完整文档按需经 ide:// 读取，避免固定前缀被多行长文档占满。
 * @param docs 原始文档面行
 * @returns 压缩后的文档面行
 */
export function compactPromptDocs(docs: readonly string[]): string[] {
	return docs
		.map((doc) => doc.split('\n').map((line) => line.trim()).find((line) => line.length > 0) ?? '')
		.filter((line) => line.length > 0);
}

/**
 * 构建恒注入的 scheme 文档段（xdev 关闭时 system 段仍广告全部已注册 scheme）。
 * 仅依赖路由器实例与会话事实，不依赖 xd 装配运行时；
 * 调用方需先保证协议路由已注册（ensureRouterRegistered）。
 * @param facts 会话交互事实
 * @param context 读上下文（技能/规则门禁数据源）
 * @returns 文档段文本（无可用 scheme 时空串）
 */
export function buildAlwaysOnSchemeDocsSection(
	facts?: SchemeHostFacts,
	context?: ResolveContext,
): string {
	const host = buildSchemeHost(facts, context);
	const docs = IdeUrlRouter.instance().describe(host);
	if (docs.length === 0) return '';
	return renderSchemeDocsSection(host, docs);
}

/**
 * 渲染内部 URL 文档段：每个 scheme 只保留首行入口；
 * 有读工具时指向 help://read/urls，否则内联长尾语法保证必要说明仍在。
 * @param host 会话事实快照
 * @param docs 已注册 scheme 的完整文档面
 * @returns system 段文本
 */
export function renderSchemeDocsSection(host: SchemeHost, docs: readonly string[]): string {
	const lines = compactPromptDocs(docs);
	if (host.readTool) {
		lines.push('', '进一步子路径/查询/上限：read help://read/urls。');
	} else {
		const references = IdeUrlRouter.instance().reference();
		if (references.length > 0) {
			lines.push('', ...references.map((line) => `- ${line}`));
		}
	}
	return ['### 内部 URL 资源', '', ...lines].join('\n');
}
