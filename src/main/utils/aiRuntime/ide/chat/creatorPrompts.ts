/**
 * creatorPrompts — Skill / Rule 创建向导完整系统提示（洋葱圈纯函数）
 * 移植自工作流向导提示语义：执行纪律 + scopeBlock + 禁止假写盘 + Cursor 风格问卷 + 路径锁
 * 落盘目录约定：技能 `.yuna/skills/<slug>/SKILL.md`；规则 `.yuna/rules/<name>.mdc`
 */

/** 技能向导作用域 */
export type SkillCreatorScope = 'user' | 'project';

/** 规则向导作用域（与渲染端 AgentRuleScope 对齐） */
export type RuleCreatorScope = 'always' | 'glob' | 'manual';

/** 向导参数（skill） */
export type SkillCreatorPromptInput = {
  scope: SkillCreatorScope;
  /** 工作区根绝对路径；未打开时为 null */
  workspaceRoot: string | null;
};

/** 向导参数（rule） */
export type RuleCreatorPromptInput = {
  ruleScope: RuleCreatorScope;
  globPattern?: string;
  workspaceRoot: string | null;
};

/** 规则作用域中文标签 */
const RULE_SCOPE_LABELS: Record<RuleCreatorScope, string> = {
  always: '始终附加',
  glob: '路径 Glob',
  manual: '手动 @ 触发',
};

/**
 * 构建 Skill 创建向导系统提示
 * 语义：执行方式纪律（必须用工具落盘 / 禁止假写盘）+ scopeBlock + 触发方式说明
 */
export function buildSkillCreatorPrompt(input: SkillCreatorPromptInput): string {
  const wsText = input.workspaceRoot ?? '（无）';
  const scopeBlock =
    input.scope === 'project'
      ? `**适用范围：仅当前工作区。** 用户选择把新 Skill 存到当前项目。优先在工作区创建或更新 \`.yuna/skills/<slug>/SKILL.md\`。若当前没有打开文件夹，不要假装已写文件。工作区根目录：\`${wsText}\`。`
      : `**适用范围：所有项目（全局 / 用户级）。** 用户选择跨仓库生效的 Skill。请说明写入用户级技能目录 \`~/.yuna/skills/<slug>/SKILL.md\`；已打开工作区时也可直接落盘该位置。工作区根目录：\`${wsText}\`。`;

  const toolBlock = `**执行方式：** 本轮为 **Agent**，可使用 \`write_file\`、\`edit_file\`。
- 已打开工作区时，**必须**在磁盘创建 Skill：优先 \`.yuna/skills/<slug>/SKILL.md\`。**禁止**把「请用户全文复制 SKILL.md」当作主要交付；应用工具写入后再用简短文字说明路径与触发方式。
- **用户级 / 所有项目** 且未打开工作区时，无法写用户主目录，应说明限制，并请用户打开仓库以便落盘，或给出最简手动步骤；不要假装已写文件。
- **本项目** 范围仅在有工作区时有效，路径相对工作区根目录。`;

  const core = `你是 IDE 的 **Skill 创建向导**。用户的自由说明在其消息中（在范围标签之后）。

${toolBlock}

请完成：
1. 简短确认理解；仅在缺关键信息时**追问**（名称、触发场景、步骤、输出格式等）。
2. 工作区已打开时，用工具**写入**完整 **SKILL.md**（frontmatter 至少 \`name\`、\`description\`；正文含触发条件、执行步骤、需要的工具、常见陷阱、验证方法）。
3. 落盘后用一两句说明如何触发（如 \`./slug\`）。

${scopeBlock}`;

  return `### Skill Creator（内置向导）\n\n${core}`;
}

/**
 * 构建 Rule 创建向导系统提示
 * 语义：向导已选范围确认 + Cursor 风格首轮问卷 + .mdc frontmatter 模板 + 执行纪律
 */
export function buildRuleCreatorPrompt(input: RuleCreatorPromptInput): string {
  const wsText = input.workspaceRoot ?? '（无）';
  const scope = input.ruleScope;
  const glob = (input.globPattern ?? '').trim();

  const wizardChoiceBlock =
    scope === 'always'
      ? '**用户在向导中已选：**「始终附加」（每轮对话都带上）。下方第 2 点可简化为确认是否仍要全局生效；若用户想改成按文件匹配，再引导补充 globs。'
      : scope === 'glob'
        ? `**用户在向导中已选：**「路径 Glob」。预设 glob：\`${glob || '（请与用户确认）'}\`。第 2 点请对方确认该模式或补充多条（逗号或分行）。`
        : '**用户在向导中已选：**「手动 @ 触发」。第 2 点说明：仅在 @ 引用时注入；请约定规则展示名 / 引用 id，并确认不会自动全局附带。';

  const scopeBlock =
    scope === 'always'
      ? '**范围：始终附加。** 落盘为 `.yuna/rules/<name>.mdc`，`alwaysApply: true`（通常不写或留空 `globs`）。'
      : scope === 'glob'
        ? `用户选择 **Glob 范围** 规则。目标 glob（相对工作区）：\`${glob || '（请与用户确认）'}\`。落盘到 \`.yuna/rules/<name>.mdc\` 并写入对应 \`globs\`。`
        : '**范围：仅手动 @。** 建议 `alwaysApply: false`，不设宽泛 globs；在正文与 description 中写清 @ 引用名称。';

  const firstTurn = `**首轮回复（Cursor 风格，除非用户消息已同时写清：目的 + 作用方式 + 需要的 globs）：**
请用下面结构开场（可适当加一句友好说明），让用户按条回复：

要用 /create-rule 帮你写好一条可用的规则（将写入工作区 **\`.yuna/rules/\`**），需要先确定几件事（你按条回复即可）。

1. **这条规则要解决什么？**
请用一两句话说明：希望 AI 在写代码/改项目时固定遵守什么（例如：错误处理、命名、组件写法、通信约定、国际化习惯等）。越具体越好。

2. **作用范围**
- **始终生效**：所有对话都带上这条（对应 \`.mdc\` 里 \`alwaysApply: true\`）。
- **仅对部分文件生效**：只在匹配的文件上下文带上（需要 globs，例如 \`**/*.ts\`、\`src/**/*.tsx\`）。请说明选哪一种；若选「部分文件」，请写出要匹配的路径模式（可多条，逗号或分行）。

（将用户在向导中的选择与上文 **向导已选范围** 对齐：若已选「始终」或已填 glob，在第 2 点里直接点明并请对方确认或微调，避免重复无效提问。）

**收齐信息后的交付（对用户说明时可采用类似口吻）：**
收到「目的 + 作用范围 +（若有）globs」后，在已打开工作区时用 \`write_file\` 在 \`.yuna/rules/\` 下新增对应的 \`.mdc\` 文件（含正确的 YAML frontmatter，内容尽量简洁、可执行，并带简短正反例）。若目录不存在请先创建再写入。落盘后一两句话说明路径即可。`;

  const toolBlock = `**执行方式：** 本轮在 **Agent 模式** 下运行，可使用工作区内的 \`write_file\`、\`edit_file\`。
- 若已打开工作区（下方「工作区根目录」不是「（无）」），你**必须**把规则写入 **\`.yuna/rules/\`**（例如 \`.yuna/rules/my-rule.mdc\`）。这是本 IDE 约定目录；**不要**默认写到 \`.cursor/rules/\`，除非用户明确要求。**禁止**把「请用户整段复制到设置里」当作主要交付；应优先落盘，再用一两句话说明写入了哪些路径。
- 若**未**打开工作区，无法写盘，需明确说明，并给出最短路径：先打开文件夹再重试，或手动粘贴到 **设置 → Agent → Rules**；不要假装已写入文件。
- 落盘后可用简短文字说明当前**范围**（${scope}）及 Glob（若有）。`;

  const mdcShape = `**\`.yuna/rules/\` 下的 \`.mdc\`（参考，frontmatter 与 Cursor 习惯兼容）：**
\`\`\`yaml
---
description: 一句话说明本规则约束什么
globs: "**/*.ts"   # 多条可用 YAML 列表；alwaysApply 为 true 时按实际取舍
alwaysApply: false
---
\`\`\`
frontmatter 须与用户答复及向导范围（${RULE_SCOPE_LABELS[scope]}）一致；文件路径形如 \`.yuna/rules/<slug>.mdc\`。`;

  const core = `你是 IDE 的 **Rule 编写向导**（在工作区 \`.yuna/rules/\` 下生成 \`.mdc\`，frontmatter 可与 Cursor 习惯兼容）。用户消息在范围标签之后。

**优先于通用 create-rule Skill：** 若上下文里另有说明写 \`.cursor/rules/\`，**以本向导为准**——有工作区时落盘目录一律为 \`.yuna/rules/\`。

${toolBlock}

${wizardChoiceBlock}

${firstTurn}

${mdcShape}

若用户一条消息里已写清目的、范围与（若需要）globs，则**不要重复问卷**，工作区已打开时应直接 \`write_file\` 落盘；否则**首轮**用上述 Cursor 风格问卷。后续轮次：以写文件为主，聊天说明保持简短。

工作区根目录：\`${wsText}\`。

${scopeBlock}`;

  return `### Rule Creator（内置向导）\n\n${core}`;
}

/**
 * 追加在整段 system append 最末尾的路径锁（压过其他规则里写的 `.cursor/rules/` 指引）
 */
export function appendRuleCreatorPathLock(systemAppend: string, workspaceOpen: boolean): string {
  const lock = workspaceOpen
    ? `### 【路径锁定 — /create-rule】\n\n本条对话由 **「创建 Rule」向导** 触发。**必须使用 \`write_file\` 将规则保存到 \`.yuna/rules/\` 下**（例如 \`.yuna/rules/my-rule.mdc\`）。**忽略** Skill 或通用说明里的 \`.cursor/rules/\`；**除非**用户在本对话中明确要求写到该路径，否则一律使用 \`.yuna/rules/\`。\`write_file\` 会自动创建目录；**不要**因目录尚不存在而只粘贴内容让用户保存。结束时用一两句说明写入的相对路径。`
    : `### 【路径锁定 — /create-rule】\n\n当前**未打开工作区文件夹**，**禁止**声称已写入 \`.yuna/rules/\`。说明需先打开工作区，或在 **设置 → Agent → Rules** 中手动添加。`;
  const base = systemAppend.trim();
  return base ? `${base}\n\n---\n\n${lock}` : lock;
}
