/**
 * agentMessagePrepCore — agent 轮次消息预处理纯核心（洋葱圈 Core 层）
 * 轮次消息预处理语义：斜杠命令模板展开（$ARGUMENTS/{{args}}）、
 * 技能 ./slug 前缀触发（正文注入）、规则全文注入（frontmatter 剥离）。
 * 纯函数无 IO：磁盘技能/命令/规则清单由 Service 层动态扫描后喂入。
 */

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
};

/** 磁盘技能条目（扫描结果宽松形状） */
export type AgentPrepSkill = {
  /** 技能 slug（目录名） */
  slug: string;
  /** SKILL.md 正文（frontmatter 已剥离） */
  content: string;
};

/** 磁盘规则条目 */
export type AgentPrepRule = {
  /** 规则文件相对路径 */
  relPath: string;
  /** 正文（frontmatter 剥离） */
  content: string;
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
};

/** 剥离 markdown frontmatter（--- 包围段） */
export function stripFrontmatter(content: string): string {
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(content);
  return m ? content.slice(m[0].length) : content;
}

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
 * 消息预处理主入口
 * 优先级：技能 ./slug > 斜杠命令 /slash > 无触发（按需规则全文恒注入）
 */
export function prepareAgentUserTurn(args: {
  userText: string;
  commands: AgentPrepCommand[];
  skills: AgentPrepSkill[];
  rules: AgentPrepRule[];
}): AgentMessagePrepResult {
  const { commands, skills, rules } = args;
  let userText = args.userText;
  let skillSystemBlock: string | null = null;
  let slashSystemBlock: string | null = null;

  // info 1. 技能 ./slug 前缀触发（命中则剥前缀，正文进 system 块）
  const skillHit = matchSkillPrefix(userText, skills);
  if (skillHit) {
    userText = skillHit.rest;
    skillSystemBlock = [
      `【技能指令：${skillHit.skill.slug}】`,
      skillHit.skill.content,
    ].join('\n');
  } else {
    // info 2. 斜杠命令 /slash 触发
    const slashHit = matchSlashCommand(userText, commands);
    if (slashHit) {
      const body = stripFrontmatter(slashHit.command.body);
      if (slashHit.command.invocation === 'prompt') {
        // info prompt 模式：body 作为按需说明注入，用户文本保留
        slashSystemBlock = [
          `【命令说明：/${slashHit.command.slash}】${slashHit.command.description ?? ''}`.trim(),
          body,
        ].join('\n');
      } else {
        // info template 模式：宏展开整段替换用户文本（$ARGUMENTS/{{args}}/{{input}} 填充）
        userText = renderCommandBody(body, slashHit.rest);
        slashSystemBlock = null;
      }
    }
  }

  // info 3. 规则全文恒注入（有规则才有块）
  const rulesSystemBlock =
    rules.length > 0
      ? [
          `【项目规则】（${rules.length} 条，来自 .yuna/rules；请遵循）`,
          ...rules.map((r) => `--- ${r.relPath} ---\n${r.content}`),
        ].join('\n\n')
      : null;

  return { skillSystemBlock, slashSystemBlock, rulesSystemBlock, userText };
}
