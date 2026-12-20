import {
	YUNA_BUILTIN_SLASH_COMMANDS,
	type YunaBuiltinSlashCommandSubcommand,
} from '../../../../../../../shared/ai/agentSlashCommands';
import { TextSearchIndex } from '@deepseek-ai/dsh-util-text-search';
import { isPluginImportedCommand, type AgentCommand } from '../types/agentSettingsTypes';
import type { SkillInvokeMenuItem } from './composerSkillInvocations';
import type { SlashCommandToken } from '../utils/composerSegments';
import type { TFunction } from '../i18n';
import {
	clientCommandsToSlashMenuEntries,
	type ComposerClientCommandAction,
} from './composerClientCommands';

export type BuiltinSlashCommand = {
	id: string;
	/** 不含前导 /，如 create-skill */
	name: string;
	descriptionKey: string;
	/** 选中后插入方式 */
	insert: { type: 'chip'; chip: SlashCommandToken } | { type: 'text'; text: string };
};

/** 菜单项插入方式（chip=命令片；text=文本；action=本窗口动作；mcp-*=取回内容后插入） */
export type SlashMenuInsert =
	| BuiltinSlashCommand['insert']
	| { type: 'action'; action: ComposerClientCommandAction }
	| { type: 'mcp-prompt'; serverId: string; serverName: string; promptName: string }
	| { type: 'mcp-resource'; serverId: string; serverName: string; uri: string };

/** 合并后菜单项（内置 + 用户设置 + 提示词模板） */
export type SlashMenuEntry = {
	id: string;
	/** 小写，用于过滤匹配 */
	name: string;
	descriptionKey?: string;
	descriptionLiteral?: string;
	/** 参数提示（无子命令时展示） */
	inlineHint?: string;
	/** 子命令清单（补全与帮助展示） */
	subcommands?: readonly YunaBuiltinSlashCommandSubcommand[];
	/** 裸命令是否可直接提交；为 true 时空前缀不自动弹出子命令补全 */
	subcommandOptional?: boolean;
	insert: SlashMenuInsert;
	source: 'builtin' | 'user' | 'plugin' | 'prompt';
};

/** 菜单行（已解析 description） */
export type SlashMenuRowItem = SlashMenuEntry & { label: string; description: string };

/** 内置斜杠命令 */
export const BUILTIN_SLASH_COMMANDS: BuiltinSlashCommand[] = [
	{
		id: 'create-skill',
		name: 'create-skill',
		descriptionKey: 'slashCmd.createSkillDesc',
		insert: { type: 'chip', chip: 'create-skill' },
	},
	{
		id: 'create-rule',
		name: 'create-rule',
		descriptionKey: 'slashCmd.createRuleDesc',
		insert: { type: 'chip', chip: 'create-rule' },
	},
	{
		id: 'create-subagent',
		name: 'create-subagent',
		descriptionKey: 'slashCmd.createSubagentDesc',
		insert: { type: 'chip', chip: 'create-subagent' },
	},
];

/** 内置 name（小写）集合；同名时内置优先 */
const builtinNameKeys = () => new Set(BUILTIN_SLASH_COMMANDS.map((b) => b.name.toLowerCase()));

/** DSH 运行时内置命令（与 composition 注册的命令目录一致；发送后由运行时按命令行分发） */
const DSH_RUNTIME_SLASH_COMMANDS: BuiltinSlashCommand[] = [
	{
		id: 'dsh-compact',
		name: 'compact',
		descriptionKey: 'slashCmd.dshCompactDesc',
		insert: { type: 'chip', chip: 'compact' },
	},
	{
		id: 'dsh-goal',
		name: 'goal',
		descriptionKey: 'slashCmd.dshGoalDesc',
		insert: { type: 'chip', chip: 'goal' },
	},
];

/** 将设置中的 Commands 转为菜单项（排除与内置/客户端动作同名的 slash） */
export function agentCommandsToSlashMenuEntries(
	commands: AgentCommand[] | undefined,
	extraTakenNames?: ReadonlySet<string>
): SlashMenuEntry[] {
	if (!commands?.length) {
		return [];
	}
	const taken = new Set<string>([...builtinNameKeys(), ...(extraTakenNames ?? [])]);
	const out: SlashMenuEntry[] = [];
	for (const c of commands) {
		const raw = c.slash.trim().replace(/^\//, '');
		if (!raw) {
			continue;
		}
		const key = raw.toLowerCase();
		if (taken.has(key)) {
			continue;
		}
		taken.add(key);
		const desc = (c.description ?? '').trim();
		const lit = desc || (c.name ?? '').trim() || undefined;
		out.push({
			id: `user-${c.id}`,
			name: key,
			descriptionLiteral: lit,
			insert: { type: 'chip', chip: raw },
			source: isPluginImportedCommand(c) ? 'plugin' : 'user',
		});
	}
	return out;
}

export function mergeSlashMenuEntries(userCommands: AgentCommand[] | undefined): SlashMenuEntry[] {
	const builtins: SlashMenuEntry[] = BUILTIN_SLASH_COMMANDS.map((b) => ({
		id: b.id,
		name: b.name.toLowerCase(),
		descriptionKey: b.descriptionKey,
		insert: b.insert,
		source: 'builtin' as const,
	}));
	// info 客户端动作命令补位（与内置同名时跳过，不抢占既有命令）
	const clientEntries = clientCommandsToSlashMenuEntries(builtinNameKeys());
	// info 用户命令再补位：与客户端动作同名的用户命令不重复展示
	const userEntries = agentCommandsToSlashMenuEntries(
		userCommands,
		new Set(clientEntries.map((entry) => entry.name))
	);
	// info 运行时命令补位（用户同名命令优先，避免重复条目）
	const takenNames = new Set([
		...builtinNameKeys(),
		...clientEntries.map((entry) => entry.name),
		...userEntries.map((u) => u.name),
	]);
	const runtimeEntries: SlashMenuEntry[] = DSH_RUNTIME_SLASH_COMMANDS.filter(
		(r) => !takenNames.has(r.name.toLowerCase()),
	).map((r) => ({
		id: r.id,
		name: r.name.toLowerCase(),
		descriptionKey: r.descriptionKey,
		insert: r.insert,
		source: 'builtin' as const,
	}));
	// info 平台内置命令补位：已在菜单出现的同名命令（含运行时命令）不重复注入
	const takenWithRuntime = new Set([...takenNames, ...runtimeEntries.map((entry) => entry.name)]);
	const yunaEntries: SlashMenuEntry[] = YUNA_BUILTIN_SLASH_COMMANDS.filter(
		(command) => !takenWithRuntime.has(command.name.toLowerCase()),
	).map((command) => ({
		id: `yuna-${command.name}`,
		name: command.name.toLowerCase(),
		descriptionLiteral: command.description,
		...(command.inlineHint ? { inlineHint: command.inlineHint } : {}),
		...(command.subcommands ? { subcommands: command.subcommands } : {}),
		...(command.subcommandOptional === true ? { subcommandOptional: true } : {}),
		insert: { type: 'chip', chip: command.name },
		source: 'builtin' as const,
	}));
	return [...builtins, ...clientEntries, ...userEntries, ...runtimeEntries, ...yunaEntries];
}

/** 提示词模板条目（.yuna/prompts/*.md；渲染层经 workspace:listPromptTemplates 拉取） */
export type PromptTemplateMenuItem = {
	/** 模板名（文件名去 .md，小写） */
	name: string;
	/** 展示名（frontmatter name 或文件名） */
	displayName: string;
	/** 描述（frontmatter description，可空） */
	description: string;
	/** 模板正文（选中后整体插入输入框） */
	body: string;
};

/** 提示词模板转菜单项（同名用户命令优先：模板仅补位） */
export function promptTemplatesToSlashMenuEntries(
	templates: PromptTemplateMenuItem[] | undefined,
	takenNames: Set<string>,
): SlashMenuEntry[] {
	if (!templates?.length) {
		return [];
	}
	const taken = new Set(takenNames);
	const out: SlashMenuEntry[] = [];
	for (const tpl of templates) {
		const key = tpl.name.toLowerCase();
		if (!key || taken.has(key)) {
			continue;
		}
		taken.add(key);
		out.push({
			id: `prompt-${key}`,
			name: key,
			descriptionLiteral: tpl.description || tpl.displayName,
			insert: { type: 'text', text: tpl.body },
			source: 'prompt',
		});
	}
	return out;
}

/**
 * 渲染提示词模板插入文本（选中命令后）：
 * - 正文含 {{args}} 占位符：占位符替换为参数区余文（trim 后；多处占位符同值全替换）；
 * - 无占位符：正文后拼接余文（沿用原行为，参数区不丢）。
 */
export function renderPromptTemplateBody(body: string, argsTail: string): string {
	const tail = argsTail.trim();
	if (body.includes('{{args}}')) {
		return body.replace(/\{\{args\}\}/g, tail);
	}
	return tail ? `${body}\n\n${tail}` : body;
}

/** 带模板的菜单合并（内置+运行时 + 用户命令 + 提示词模板；同名时内置/运行时 > 用户 > 模板） */
export function mergeSlashMenuEntriesWithTemplates(
	userCommands: AgentCommand[] | undefined,
	templates: PromptTemplateMenuItem[] | undefined,
	extraEntries?: SlashMenuEntry[],
): SlashMenuEntry[] {
	// info 复用命令合并（含运行时命令补位），模板在其后补位
	const base = mergeSlashMenuEntries(userCommands);
	// info 模板补位：内置/运行时/用户命令已占用的名字不再注入模板
	const taken = new Set<string>(base.map((e) => e.name));
	const templateEntries = promptTemplatesToSlashMenuEntries(templates, taken);
	const takenWithTemplates = new Set<string>([...taken, ...templateEntries.map((e) => e.name)]);
	// info 外部补位项（MCP 提示模板/资源）：仅补位，不抢占既有同名命令
	const extras = (extraEntries ?? []).filter((entry) => {
		if (takenWithTemplates.has(entry.name)) {
			return false;
		}
		takenWithTemplates.add(entry.name);
		return true;
	});
	return [...base, ...templateEntries, ...extras];
}

export function filterSlashMenuEntries(entries: SlashMenuEntry[], query: string): SlashMenuEntry[] {
	const q = query.trim();
	if (!q) {
		return [...entries];
	}
	let index = slashMenuSearchIndexCache.get(entries);
	if (!index) {
		index = new TextSearchIndex(entries, (entry) => ({
			fuzzy: [entry.name, entry.id],
			substring: [entry.name, entry.id, entry.descriptionLiteral],
		}));
		slashMenuSearchIndexCache.set(entries, index);
	}
	// info 命令名后跟参数时仍保留该条目，供参数位置映射取值
	const normalizedQuery = q.toLowerCase();
	const argumentMatches = entries.filter((entry) =>
		normalizedQuery.startsWith(`${entry.name.toLowerCase()} `),
	);
	const seen = new Set<SlashMenuEntry>();
	const out: SlashMenuEntry[] = [];
	for (const entry of [...argumentMatches, ...index.search(q)]) {
		if (seen.has(entry)) {
			continue;
		}
		seen.add(entry);
		out.push(entry);
	}
	return out;
}

/** 斜杠命令索引缓存：菜单数组合并结果稳定复用，避免每次按键重复预处理 */
const slashMenuSearchIndexCache = new WeakMap<SlashMenuEntry[], TextSearchIndex<SlashMenuEntry>>();

/** 解析 label（展示用；提示词模板以 /name 展示，正文仅作插入内容） */
export function slashMenuEntryLabel(entry: SlashMenuEntry): string {
	if (entry.source === 'prompt' && entry.insert.type === 'text') {
		return `/${entry.name}`;
	}
	if (entry.insert.type === 'text') {
		return entry.insert.text.replace(/\s+$/u, '');
	}
	return `/${entry.name}`;
}

export function resolveSlashMenuRow(entry: SlashMenuEntry, t: TFunction): SlashMenuRowItem {
	return {
		...entry,
		label: slashMenuEntryLabel(entry),
		description: entry.descriptionKey ? t(entry.descriptionKey) : (entry.descriptionLiteral ?? ''),
	};
}

/**
 * 合并菜单触发前缀匹配（沿用 @ 菜单的全角兼容先例）：
 * - 技能组前缀：`./` 及中文输入法全角变体 `．/` `。/` `．／` `。／`；
 * - 命令组前缀：`/` 及全角 `／`；
 * - `//` 仍为转义不触发。
 * @returns 前缀长度与是否技能组前缀；非触发前缀返回 null
 */
export function matchMenuPrefix(s: string): { len: number; dotSlash: boolean } | null {
	if (s.startsWith('//')) {
		return null;
	}
	const dotSlashPrefixes = ['./', '．/', '。/', '．／', '。／'];
	for (const p of dotSlashPrefixes) {
		if (s.startsWith(p)) {
			return { len: 2, dotSlash: true };
		}
	}
	if (s.startsWith('/') || s.startsWith('／')) {
		return { len: 1, dotSlash: false };
	}
	return null;
}

/**
 * 首段为 `/...` 或 `./...`（含全角变体）且光标仍在「token」内（未到空格后的参数区）时返回查询词（不含前缀）。
 * plainPrefix：caret 前由 DOM 采样的纯文本前缀，须与首段文本一致。
 */
export function getLeadingSlashCommandQuery(
	firstSegmentText: string,
	plainPrefix: string
): string | null {
	const m = matchMenuPrefix(firstSegmentText);
	if (!m || plainPrefix.length === 0 || !firstSegmentText.startsWith(plainPrefix)) {
		return null;
	}
	const nonSpaceAfter = firstSegmentText.slice(m.len).match(/^\S*/);
	if (!nonSpaceAfter) {
		return null;
	}
	const tokenLen = m.len + nonSpaceAfter[0]!.length;
	if (plainPrefix.length > tokenLen) {
		return null;
	}
	const afterPrefix = plainPrefix.slice(m.len);
	if (/\s/u.test(afterPrefix)) {
		return null;
	}
	return afterPrefix;
}

/** 光标前斜杠令牌（任意位置触发） */
export interface SlashCommandTrigger {
	/** 令牌在纯文本中的起始偏移 */
	start: number;
	/** 令牌在纯文本中的结束偏移（含光标后余部） */
	end: number;
	/** 前缀之后的查询词（仅光标前） */
	query: string;
	/** 是否技能组前缀（`./` 及全角变体） */
	dotSlash: boolean;
}

/**
 * 解析光标前的斜杠令牌，支持任意位置触发。
 * 左边界须为行首/空白/常见分隔标点；ASCII 冒号不算边界，避免 `https://` 误触发。
 * @param fullText 富文本纯文本
 * @param caret 光标偏移
 * @returns 令牌信息；非触发位置返回 null
 */
export function getSlashCommandTriggerAtCaret(
	fullText: string,
	caret: number
): SlashCommandTrigger | null {
	if (caret <= 0) {
		return null;
	}
	const before = fullText.slice(0, caret);
	// info MCP 提示命令允许在命令名后带位置参数，其余命令仍以空白终止查询
	const match =
		/(?:^|[\s"'`(<[{，。；：！？、])((?:(?:\.?[/／]|[．。][/／])mcp:[^\s]*[ \t]+[^\n]*)|(?:(?:\.?[/／]|[．。][/／])[^\s]*))$/u.exec(
			before
		);
	if (!match) {
		return null;
	}
	const tokenBefore = match[1] ?? '';
	const prefix = matchMenuPrefix(tokenBefore);
	if (!prefix) {
		return null;
	}
	const start = match.index + (match[0].length - tokenBefore.length);
	// info 光标后的令牌余部也计入替换范围（避免 /sk|ill 只替换 "/sk"）
	// info MCP 提示命令带参数时替换范围须覆盖参数本身
	const hasMcpArgs = /(?:^|[/／])mcp:[^\s]*[ \t]+[^\n]*$/u.test(tokenBefore);
	const rest = hasMcpArgs
		? tokenBefore
		: /^[^\s]*/u.exec(fullText.slice(start))?.[0] ?? tokenBefore;
	return {
		start,
		end: start + rest.length,
		query: tokenBefore.slice(prefix.len),
		dotSlash: prefix.dotSlash,
	};
}

/** 子命令菜单行 */
export type SubcommandMenuRow = {
	/** 子命令名 */
	name: string;
	/** 说明 */
	description: string;
	/** 用法提示 */
	usage?: string;
	/** 选中后写入的完整命令文本 */
	insertText: string;
};

/** 合并菜单行：分组标题 / 命令行 / 技能行 / 子命令行 */
export type ComposerCommandMenuRow =
	| { kind: 'header'; id: string; label: string }
	| { kind: 'command'; row: SlashMenuRowItem }
	| { kind: 'skill'; row: SkillInvokeMenuItem }
	| { kind: 'subcommand'; row: SubcommandMenuRow };

/**
 * 构建合并菜单行（命令 + 技能分组）：
 * - 空分组不出行（含标题）；
 * - preferSkills 时技能组在前（`./` 前缀语义），否则命令组在前（`/` 前缀语义）。
 */
export function buildComposerCommandMenuRows(args: {
	commandRows: SlashMenuRowItem[];
	skillItems: SkillInvokeMenuItem[];
	preferSkills: boolean;
	labels: { commands: string; skills: string };
}): ComposerCommandMenuRow[] {
	const { commandRows, skillItems, preferSkills, labels } = args;
	const commandSection: ComposerCommandMenuRow[] =
		commandRows.length > 0
			? [{ kind: 'header', id: 'header-commands', label: labels.commands }, ...commandRows.map((row) => ({ kind: 'command' as const, row }))]
			: [];
	const skillSection: ComposerCommandMenuRow[] =
		skillItems.length > 0
			? [{ kind: 'header', id: 'header-skills', label: labels.skills }, ...skillItems.map((row) => ({ kind: 'skill' as const, row }))]
			: [];
	return preferSkills ? [...skillSection, ...commandSection] : [...commandSection, ...skillSection];
}

/** @deprecated 使用 mergeSlashMenuEntries + filterSlashMenuEntries */
export function filterSlashCommands(commands: BuiltinSlashCommand[], query: string): BuiltinSlashCommand[] {
	const q = query.trim().toLowerCase();
	if (!q) {
		return [...commands];
	}
	return commands.filter((c) => {
		const n = c.name.toLowerCase();
		const hay = `${n} ${c.id}`.toLowerCase();
		return n.startsWith(q) || hay.includes(q);
	});
}

/** 用于在纯文本里标出 /command 范围（高亮校验） */
export function findSlashCommandTokenRanges(text: string): Array<{ start: number; end: number }> {
	const out: Array<{ start: number; end: number }> = [];
	const re = /(^|[\s\n])(\/[a-zA-Z][a-zA-Z0-9:._-]*)/gu;
	let m: RegExpExecArray | null;
	while ((m = re.exec(text)) !== null) {
		const pre = m[1] ?? '';
		const tok = m[2] ?? '';
		const start = m.index + pre.length;
		out.push({ start, end: start + tok.length });
	}
	return out;
}

export function isKnownBuiltinSlashToken(token: string): boolean {
	const name = token.startsWith('/') ? token.slice(1) : token;
	return BUILTIN_SLASH_COMMANDS.some((c) => c.name === name);
}

/** 供设置页「可用斜杠命令」只读列表 */
export type SlashCommandListRow = {
	label: string;
	description: string;
	source: 'builtin' | 'user' | 'plugin' | 'prompt';
};

export function buildSlashCommandListRows(userCommands: AgentCommand[] | undefined, t: TFunction): SlashCommandListRow[] {
	return mergeSlashMenuEntries(userCommands).map((e) => {
		const row = resolveSlashMenuRow(e, t);
		// info 帮助列表把参数提示/子命令并入描述，保持与输入框补全同一份元数据
		const subcommands = row.subcommands?.map((item) => item.name).join('|') ?? '';
		const meta = [row.inlineHint, subcommands ? `{${subcommands}}` : ''].filter(Boolean).join(' ');
		const description = meta ? `${row.description} · ${meta}` : row.description;
		return { label: row.label, description, source: e.source };
	});
}

/** 全部已知命令名（内置+运行时+用户，去 / 前缀；供消息分段解析识别命令 chip） */
export function knownSlashCommandNames(userCommands: AgentCommand[] | undefined): string[] {
	return mergeSlashMenuEntries(userCommands).map((e) => e.name);
}
