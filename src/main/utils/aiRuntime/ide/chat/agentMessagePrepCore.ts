/**
 * agentMessagePrepCore — agent 轮次消息预处理纯核心（洋葱圈 Core 层）
 * 轮次消息预处理语义：斜杠命令模板展开（$ARGUMENTS/{{args}}）、
 * 技能 ./slug 前缀触发（正文注入）、规则全文注入（frontmatter 剥离）、
 * 设置域规则三 scope（always 恒注入 / glob 路径命中 / manual @rule 调用）
 * 与可读资源根（readableRoots）收集。
 * 纯函数无 IO：磁盘技能/命令/规则清单由 Service 层动态扫描后喂入。
 */

import { makeRe as minimatchMakeRe } from 'minimatch';
import path from 'path';
import { collectAtWorkspacePathsInText } from './workspaceContextCore';

/** 磁盘技能条目（扫描结果宽松形状） */
export type AgentPrepSkill = {
  /** 技能 slug（目录名） */
  slug: string;
  /** SKILL.md 正文（frontmatter 已剥离） */
  content: string;
  /** 技能展示名（frontmatter name/title；缺省用 slug） */
  name?: string;
  /** 技能描述（frontmatter description） */
  description?: string;
  /** 技能目录绝对路径（渲染 Base directory 头与目录宏替换） */
  skillDir?: string;
};

/** 磁盘规则条目 */
export type AgentPrepRule = {
  /** 规则文件相对路径 */
  relPath: string;
  /** 正文（frontmatter 剥离） */
  content: string;
};

/** 斜杠命令条目（与渲染层 AgentCommand 契约对齐的宽松形状） */
export type AgentPrepCommand = {
  /** 命令名（不含 /） */
  name: string;
  /** 斜杠触发词（不含 /，如 plan） */
  slash: string;
  /** 命令正文模板 */
  body: string;
  /** template=传统宏展开；prompt=body 作为按需注入说明；缺省 template */
  invocation?: 'template' | 'prompt';
  description?: string;
  /** 命令目录绝对路径（prompt 模式目录宏替换） */
  commandDir?: string;
};

/** 剥离 markdown frontmatter（--- 包围段） */
export function stripFrontmatter(content: string): string {
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(content);
  return m ? content.slice(m[0].length) : content;
}

/** 解析 frontmatter 简单键值（name/title/description；供技能块头部展示） */
export function parseFrontmatterMeta(content: string): {
  name?: string;
  description?: string;
} {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (!m) {
    return {};
  }
  const meta: { name?: string; description?: string } = {};
  for (const line of m[1].split('\n')) {
    const kv = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (!kv) {
      continue;
    }
    const value = kv[2].replace(/^["']|["']$/g, '').trim();
    if (kv[1] === 'name' || kv[1] === 'title') {
      meta.name ??= value;
    }
    if (kv[1] === 'description') {
      meta.description ??= value;
    }
  }
  return meta;
}

/**
 * 技能正文渲染（对齐 Async renderSkillContent：Base directory 头 + 目录宏替换）
 */
function renderSkillContentCore(skill: AgentPrepSkill): string {
  const skillDir = skill.skillDir?.replace(/\\/g, '/');
  let content = skill.content.trim();
  if (skillDir) {
    content = content.replace(/\$\{CLAUDE_SKILL_DIR\}/g, skillDir);
  }
  const header = skillDir ? [`Base directory for this skill: ${skillDir}`] : [];
  return header.length > 0 ? `${header.join('\n')}\n\n${content}` : content;
}

/** 设置域规则条目（与渲染端 AgentRule 契约对齐的宽松形状） */
export type AgentConfiguredRule = {
  /** 规则 id（manual @rule 调用可用 id 命中） */
  id: string;
  /** 规则名（manual @rule 调用可用名称命中） */
  name: string;
  /** 规则正文 */
  content: string;
  /** 作用域：always=每轮恒注入；glob=用户消息 @ 路径命中注入；manual=@rule: 显式调用 */
  scope: 'always' | 'glob' | 'manual';
  /** glob 作用域的匹配模式（相对工作区路径） */
  globPattern?: string;
  /** 是否启用（缺省视为启用） */
  enabled: boolean;
  /** 来源轨（user=全局设置；project=工作区 .yuna/agent.json）；undefined=未标注轨 */
  origin?: 'user' | 'project';
};

/** 消息预处理结果（system 追加块集合） */
export type AgentMessagePrepResult = {
  /** 触发的技能正文块（./slug 命中时） */
  skillSystemBlock: string | null;
  /** 触发的命令块（/slash 命中时；template 展开或 prompt 说明） */
  slashSystemBlock: string | null;
  /** 规则全文块（存在规则时） */
  rulesSystemBlock: string | null;
  /** 实际发模型的用户文本（前缀已剥离） */
  userText: string;
  /** 设置域规则块（always→glob 命中→manual 顺序合成；无配置规则时为空） */
  configuredRuleBlocks: string[];
  /** 本轮激活的可读资源根（skill/command 目录绝对路径，正斜杠规范化去重） */
  readableRoots: string[];
  /** 用户文本中 @ 引用收集到的工作区相对路径（glob 规则匹配源） */
  atPaths: string[];
};

/** 匹配消息开头的斜杠命令（最长 slash 优先，防 plan 吃掉 planx） */
export function matchSlashCommand(
  text: string,
  commands: AgentPrepCommand[],
): { command: AgentPrepCommand; rest: string } | null {
  const m = /^\/([\w-]+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!m) {
    return null;
  }
  const slash = m[1];
  const rest = (m[2] ?? '').trim();
  // info 最长匹配（slash 名长度降序）
  const sorted = [...commands].sort((a, b) => b.slash.length - a.slash.length);
  const hit = sorted.find((c) => c.slash === slash);
  return hit ? { command: hit, rest } : null;
}

/** 匹配消息开头的技能 ./slug 前缀 */
export function matchSkillPrefix(
  text: string,
  skills: AgentPrepSkill[],
): { skill: AgentPrepSkill; rest: string } | null {
  const m = /^\.\/([\w-]+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!m) {
    return null;
  }
  const slug = m[1];
  const skill = skills.find((s) => s.slug === slug);
  if (!skill) {
    return null;
  }
  return { skill, rest: (m[2] ?? '').trim() };
}

/** 宏替换（$ARGUMENTS / {{args}} / {{input}} 统一填充） */
export function renderCommandBody(body: string, args: string): string {
  return body
    .replace(/\$ARGUMENTS/g, args)
    .replace(/\{\{args\}\}/gi, args)
    .replace(/\{\{input\}\}/gi, args);
}

/**
 * 规则全文块渲染（主轮与子代理基座共用）：
 * 块头标注来源目录清单（对齐 Async「从项目导入的规则」语义），逐条路径见各行
 */
export function renderRulesSystemBlock(rules: AgentPrepRule[]): string | null {
  return rules.length > 0
    ? [
        `【项目规则】（${rules.length} 条；来源 .yuna/rules、.claude/rules、.cursor/rules、CLAUDE.md；请遵循）`,
        ...rules.map((r) => `--- ${r.relPath} ---\n${r.content}`),
      ].join('\n\n')
    : null;
}

/**
 * 消息预处理主入口
 * 优先级：技能 ./slug > 斜杠命令 /slash > 无触发（按需规则全文恒注入）
 * 设置域规则三 scope：manual @rule 标记剥离 → @ 路径收集 → always/glob/manual 块合成；
 * 可读资源根：skill/command 命中目录收集（供工具层只读白名单）。
 */
export function prepareAgentUserTurn(args: {
  userText: string;
  commands: AgentPrepCommand[];
  skills: AgentPrepSkill[];
  rules: AgentPrepRule[];
  /** 设置域规则（三 scope；缺省视为无配置规则） */
  configuredRules?: AgentConfiguredRule[];
  /** 工作区已知相对路径（@ 引用收集与 glob 规则匹配源；缺省跳过收集） */
  workspaceFiles?: string[];
}): AgentMessagePrepResult {
  const { commands, skills, rules } = args;
  let userText = args.userText;
  let skillSystemBlock: string | null = null;
  let slashSystemBlock: string | null = null;
  const readableRootDirs: Array<string | undefined> = [];

  // info 1. 技能 ./slug 前缀触发（命中则剥前缀，正文进 system 块）
  const skillHit = matchSkillPrefix(userText, skills);
  if (skillHit) {
    // info 空参占位（对齐 Async）：仅 ./slug 无正文时 userText 不能为空串（部分 provider 拒收空消息）
    userText =
      skillHit.rest.length > 0
        ? skillHit.rest
        : '（已调用 Skill，请按下列说明执行。）';
    // info 块头对齐 Async：#### Skill: <name> + description + Base directory 头/目录宏替换
    const skillHeader = `#### Skill: ${skillHit.skill.name || skillHit.skill.slug}`;
    skillSystemBlock = [
      skillHeader,
      skillHit.skill.description ?? '',
      renderSkillContentCore(skillHit.skill),
    ]
      .filter((part) => part.length > 0)
      .join('\n\n');
    // info 技能目录纳入本轮可读资源根（对齐 Async collectSkillReadableRoots）
    readableRootDirs.push(skillHit.skill.skillDir);
  } else {
    // info 2. 斜杠命令 /slash 触发
    const slashHit = matchSlashCommand(userText, commands);
    if (slashHit) {
      const body = stripFrontmatter(slashHit.command.body);
      if (slashHit.command.invocation === 'prompt') {
        // info prompt 模式（对齐 Async）：剥离 slash 前缀 + $ARGUMENTS 填充 rest + 空参 fallback
        let rendered = renderCommandBody(
          body,
          slashHit.rest.length > 0 ? slashHit.rest : '(none)',
        );
        if (slashHit.command.commandDir) {
          rendered = rendered.replace(
            /\$\{CLAUDE_SKILL_DIR\}/g,
            slashHit.command.commandDir.replace(/\\/g, '/'),
          );
        }
        slashSystemBlock = [
          `#### Slash command: /${slashHit.command.slash}${
            slashHit.command.description ? `\n${slashHit.command.description}` : ''
          }`,
          rendered.trim(),
        ].join('\n\n');
        userText =
          slashHit.rest.length > 0
            ? slashHit.rest
            : `Execute the /${slashHit.command.slash} workflow.`;
      } else {
        // info template 模式：宏展开整段替换用户文本（$ARGUMENTS/{{args}}/{{input}} 填充）
        userText = renderCommandBody(body, slashHit.rest);
        slashSystemBlock = null;
      }
      // info 命令目录纳入本轮可读资源根（对齐 Async collectCommandReadableRoots）
      readableRootDirs.push(slashHit.command.commandDir);
    }
  }

  // info 3. 设置域 manual 规则：@rule: 标记剥离并渲染正文块（对齐 Async applyManualRuleInvocations）
  const configuredRules = args.configuredRules ?? [];
  const { userText: afterManual, manualBlocks } = applyManualRuleInvocationsCore(
    userText,
    configuredRules,
  );
  userText = afterManual;

  // info 4. @ 工作区路径收集（对齐 Async：基于最终用户文本；glob 规则匹配源）
  const atPaths = args.workspaceFiles
    ? collectAtWorkspacePathsInText(userText, args.workspaceFiles)
    : [];

  // info 5. 规则全文恒注入（有规则才有块；渲染与子代理基座共用）
  const rulesSystemBlock = renderRulesSystemBlock(rules);

  // info 6. 设置域规则块合成：always 恒注入 → glob 命中 → manual（对齐 Async buildAgentSystemAppend 顺序）
  const configuredRuleBlocks = [
    ...renderAlwaysRuleBlocks(configuredRules),
    ...renderGlobMatchedRuleBlocks(configuredRules, atPaths),
    ...manualBlocks,
  ];

  // info 可读资源根规范化（resolve + 正斜杠 + 大小写不敏感去重）
  const readableRoots = collectPrepReadableRoots(readableRootDirs);

  return {
    skillSystemBlock,
    slashSystemBlock,
    rulesSystemBlock,
    userText,
    configuredRuleBlocks,
    readableRoots,
    atPaths,
  };
}

/**
 * 设置域规则规范化（宽松校验）：非对象/缺 id/name/content/非法 scope 丢弃；
 * enabled 缺省视为启用；globPattern 仅在字符串非空时保留。
 */
export function normalizeConfiguredRules(raw: unknown): AgentConfiguredRule[] {
	return normalizeConfiguredRulesFromOrigin(raw, 'user').rules.filter(
		// info 兼容既有签名：委托归一后剔除 origin 标记（原消费方不感知来源轨）
		({ origin: _origin, ...rest }) => rest,
	);
}

/** 单条设置域规则校验：合法返回归一条目，非法返回 null（字段语义与既有宽松校验一致） */
function normalizeConfiguredRuleItem(item: unknown): AgentConfiguredRule | null {
	if (!item || typeof item !== 'object') {
		return null;
	}
	const rec = item as Record<string, unknown>;
	const id = typeof rec.id === 'string' ? rec.id.trim() : '';
	const name = typeof rec.name === 'string' ? rec.name.trim() : '';
	const content = typeof rec.content === 'string' ? rec.content.trim() : '';
	const scope = rec.scope;
	if (!id || !name || !content) {
		return null;
	}
	if (scope !== 'always' && scope !== 'glob' && scope !== 'manual') {
		return null;
	}
	const globPattern =
		typeof rec.globPattern === 'string' && rec.globPattern.trim()
			? rec.globPattern.trim()
			: undefined;
	return { id, name, content, scope, globPattern, enabled: rec.enabled !== false };
}

/**
 * 带来源轨的设置域规则归一：逐字段校验 + origin 标记 + 丢弃计数；
 * 非法条目剔除（调用方按 droppedCount 告警），防御 .yuna/agent.json 原样落盘的历史脏数据
 */
export function normalizeConfiguredRulesFromOrigin(
	raw: unknown,
	origin: 'user' | 'project',
): { rules: AgentConfiguredRule[]; droppedCount: number } {
	if (!Array.isArray(raw)) {
		return { rules: [], droppedCount: 0 };
	}
	const rules: AgentConfiguredRule[] = [];
	let droppedCount = 0;
	for (const item of raw) {
		const rule = normalizeConfiguredRuleItem(item);
		if (rule) {
			rules.push({ ...rule, origin });
		} else {
			droppedCount += 1;
		}
	}
	return { rules, droppedCount };
}

/** manual 规则调用标记：@rule:"名称" / @rule:<uuid> / @rule:裸token（对齐 Async MANUAL_RULE_RE） */
const MANUAL_RULE_RE = /@rule:\s*(?:"([^"]+)"|([a-f0-9-]{36})|([^\s@]+))/gi;

/**
 * 设置域 manual 规则调用：用户文本出现 @rule: 标记时注入对应规则正文并从文本剥离标记
 * （对齐 Async applyManualRuleInvocations；未命中标记输出占位提示块）
 */
export function applyManualRuleInvocationsCore(
  text: string,
  rules: AgentConfiguredRule[],
): { userText: string; manualBlocks: string[] } {
  const manual = rules.filter((r) => r.enabled && r.scope === 'manual');
  if (!manual.length) {
    return { userText: text, manualBlocks: [] };
  }

  /** 按标记解析规则（id 精确命中或名称大小写不敏感命中） */
  const resolveRule = (key: string): AgentConfiguredRule | undefined => {
    const k = key.trim();
    if (!k) {
      return undefined;
    }
    const lower = k.toLowerCase();
    return manual.find((r) => r.id === k || r.name.trim().toLowerCase() === lower);
  };

  const blocks: string[] = [];
  const userText = text
    .replace(
      MANUAL_RULE_RE,
      (_full, q1: string | undefined, q2: string | undefined, q3: string | undefined) => {
        const key = (q1 ?? q2 ?? q3 ?? '').trim();
        const rule = resolveRule(key);
        if (rule) {
          blocks.push(
            `#### Rule（手动 @rule）: ${ruleNameWithOrigin(rule.name, rule.origin)}\n${rule.content}`,
          );
        } else {
          blocks.push(
            `#### Rule（手动 @rule）: 未找到匹配项 "${key}"\n（请检查规则 id 或名称是否与设置中 Manual 规则一致。）`,
          );
        }
        return ' ';
      },
    )
    .replace(/\s{2,}/g, ' ')
    .trim();
  return { userText, manualBlocks: blocks };
}

/** glob 编译正则缓存（模式级复用；防每轮重复编译） */
const globReCache = new Map<string, RegExp>();

/**
 * 相对路径 glob 匹配：完整路径优先、basename 兜底两级（对齐 Async pathMatchesGlob）
 */
export function pathMatchesGlobCore(relPath: string, pattern: string): boolean {
  const norm = relPath.replace(/\\/g, '/');
  const pat = pattern.replace(/\\/g, '/').trim();
  if (!pat) {
    return false;
  }
  let re = globReCache.get(pat);
  if (!re) {
    // info minimatch v3 makeRe 模式非法时返回 false（不抛异常）
    const compiled = minimatchMakeRe(pat, {
      dot: true,
      nocase: process.platform === 'win32',
    });
    if (!compiled) {
      return false;
    }
    re = compiled;
    // info 简单容量控制：超限淘汰最早条目，防病态模式集合无限膨胀
    if (globReCache.size >= 200) {
      const first = globReCache.keys().next().value;
      if (first !== undefined) {
        globReCache.delete(first);
      }
    }
    globReCache.set(pat, re);
  }
  if (re.test(norm)) {
    return true;
  }
  const base = norm.split('/').pop() ?? norm;
  return re.test(base);
}

/** 规则名来源标注（project 轨追加「（项目级）」；user 轨维持原样） */
function ruleNameWithOrigin(name: string, origin: AgentConfiguredRule['origin']): string {
  return origin === 'project' ? `${name}（项目级）` : name;
}

/** always 规则块渲染（仅 enabled+always；对齐 Async buildEnabledAlwaysRuleBlocks 标题格式） */
export function renderAlwaysRuleBlocks(rules: AgentConfiguredRule[]): string[] {
  return rules
    .filter((r) => r.enabled && r.scope === 'always')
    .map(
      (r) => `#### Rule: ${ruleNameWithOrigin(r.name, r.origin)}\n${r.content}`,
    );
}

/** glob 规则块渲染（atPaths 任一路径命中模式即注入；对齐 Async 路径匹配块标题） */
export function renderGlobMatchedRuleBlocks(
  rules: AgentConfiguredRule[],
  atPaths: string[],
): string[] {
  if (atPaths.length === 0) {
    return [];
  }
  const blocks: string[] = [];
  for (const r of rules) {
    if (!r.enabled || r.scope !== 'glob' || !r.globPattern?.trim()) {
      continue;
    }
    if (atPaths.some((p) => pathMatchesGlobCore(p, r.globPattern ?? ''))) {
      blocks.push(
        `#### Rule（路径匹配）: ${ruleNameWithOrigin(r.name, r.origin)}\n${r.content}`,
      );
    }
  }
  return blocks;
}

/**
 * 可读资源根规范化收集：resolve 绝对化 + win32 正斜杠 + 大小写不敏感去重
 * （对齐 Async uniqueAbsPaths；空/undefined 输入跳过）
 */
export function collectPrepReadableRoots(
  dirs: Array<string | undefined>,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const dir of dirs) {
    const raw = dir?.trim();
    if (!raw) {
      continue;
    }
    const resolved = path.resolve(raw);
    const normalized =
      process.platform === 'win32' ? resolved.replace(/\\/g, '/') : resolved;
    const key =
      process.platform === 'win32' ? normalized.toLowerCase() : normalized;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(normalized);
  }
  return out;
}
