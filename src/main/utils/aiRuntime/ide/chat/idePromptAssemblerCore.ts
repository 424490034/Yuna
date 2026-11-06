/**
 * idePromptAssemblerCore — 能力门控的系统提示词装配纯核心（洋葱圈 Core 层，无 IO）。
 *
 * 依据「能力描述符」（可用工具集合、是否有工作区、模式、模型族）条件包含/裁剪
 * ide-core 提示词的段落，替代静态整块注入；并与 base 段级去重协同。
 * 不引入模板引擎（config 条件拼接）。
 */

import { dedupeAppendedBlocksAgainstBase } from './systemPromptGovernanceCore';

/** IDE 系统提示词装配的能力描述符 */
export interface IdePromptCapabilityDescriptor {
  /** 是否有工作区根 */
  hasWorkspace: boolean;
  /** 是否原生工具模式 */
  nativeToolMode: boolean;
  /** 会话模式（ask/plan/debug/…） */
  mode: string;
  /** 当前可用工具名集合（规范名） */
  toolNames: ReadonlySet<string>;
  /** 模型族（本期不启用，保留字段） */
  modelFamily?: string;
}

/** 顶层节门控：节标题 → 是否包含（未列出的节恒保留） */
const SECTION_GATE: Record<string, (d: IdePromptCapabilityDescriptor) => boolean> = {
  Exploration: (d) => d.toolNames.has('read') && (d.toolNames.has('grep') || d.toolNames.has('glob')),
  Delegation: (d) => d.toolNames.has('TaskCreate'),
  'Command Channels': (d) =>
    ['run_command', 'bash', 'terminal', 'service'].some((name) => d.toolNames.has(name)),
  AST: (d) => ['ast_grep', 'ast_edit'].some((name) => d.toolNames.has(name)),
};

/** Tool Policy 子节门控：子节标题 → 是否包含 */
const SUBSECTION_GATE: Record<string, (d: IdePromptCapabilityDescriptor) => boolean> = {
  'Search routing': (d) =>
    ['grep', 'glob', 'find', 'lsp', 'ast_grep'].some((name) => d.toolNames.has(name)),
};

/** Specialized Tools 子节内可门控的已知工具（bullet 中以反引号引用） */
const GATED_TOOL_TOKENS = [
  'read',
  'write',
  'edit',
  'grep',
  'glob',
  'find',
  'lsp',
  'lsp_diagnostics',
  'ast_grep',
  'bash',
  'run_command',
  'debug',
  'terminal',
  'service',
  'cancel',
  'wait',
  'TaskCreate',
  'TaskList',
  'TaskGet',
  'TaskOutput',
  'TaskStop',
  'send_input',
  'resume_agent',
  'close_agent',
  'TodoWrite',
  'list_dir',
  'browser',
  'computer',
  'playwright',
  'read_mcp_resource',
  'tool_search',
] as const;

/** 描述符构建入参 */
export interface IdePromptDescriptorArgs {
  /** 是否原生工具模式 */
  nativeToolMode: boolean;
  /** 是否有工作区根 */
  hasWorkspace: boolean;
  /** 会话模式 */
  mode: string;
  /** 模型族（可选，本期不启用） */
  modelFamily?: string;
  /** 本轮实际可用工具名（提供时按真实工具集门控，替代静态超集） */
  toolNames?: readonly string[];
}

/** 工具名别名归一：legacy 与 native 名映射到同一能力名 */
const TOOL_NAME_ALIASES: Record<string, string> = {
  read_file: 'read',
  write_file: 'write',
  edit_file: 'edit',
  web__search: 'web_search',
  web__fetch: 'web_fetch',
};

/**
 * 归一工具名
 * @param name 原始工具名
 * @returns 能力名
 */
function canonicalToolName(name: string): string {
  const normalized = name.trim();
  return TOOL_NAME_ALIASES[normalized] ?? normalized;
}

/** 提示词装配选项（全部可选；缺省不追加任何段落，行为零变化） */
export interface IdePromptAssemblyOptions {
  /** 稳定知识冻结块（会话级冻结，字节恒定；非空时作为末段追加） */
  stableKnowledgeBlock?: string;
}

/**
 * 由运行时事实构建能力描述符（规范工具名：legacy 与 native 映射到同一能力名，便于统一门控）。
 * @param args 运行时可得的模式/工作区事实
 */
export function buildIdePromptDescriptor(args: IdePromptDescriptorArgs): IdePromptCapabilityDescriptor {
  // info 提供真实工具集时按实际能力门控；缺省保留静态超集以兼容未接线的调用方
  const toolNames = args.toolNames
    ? new Set(args.toolNames.map(canonicalToolName).filter((name) => name.length > 0))
    : new Set<string>([
        'TaskCreate',
        'TodoWrite',
        'request_user_input',
        'lsp',
        'lsp_diagnostics',
        'run_command',
        'web__search',
        'web__fetch',
        'list_dir',
        'memory_read',
      ]);
  if (!args.toolNames) {
    // info 文件类工具两模式均可用（legacy 与 native 能力等价，映射到同一规范名）
    if (args.hasWorkspace) {
      ['read', 'write', 'edit', 'grep', 'find', 'glob'].forEach((name) => toolNames.add(name));
    }
    // info native 模式额外提供 bash/ast_grep/debug（DAP 调试随原生工具模式暴露）
    if (args.nativeToolMode && args.hasWorkspace) {
      ['bash', 'ast_grep', 'debug'].forEach((name) => toolNames.add(name));
    }
  }
  return {
    hasWorkspace: args.hasWorkspace,
    nativeToolMode: args.nativeToolMode,
    mode: args.mode,
    toolNames,
    ...(args.modelFamily ? { modelFamily: args.modelFamily } : {}),
  };
}

/** 按顶层 `# ` 标题拆分节（标题行随节保留；首个标题前的前言作为空标题节） */
function splitTopLevelSections(text: string): Array<{ title: string; body: string }> {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const sections: Array<{ title: string; body: string }> = [];
  let current: { title: string; body: string } | null = null;
  for (const line of lines) {
    if (/^# /.test(line)) {
      if (current) {
        sections.push(current);
      }
      current = { title: line.slice(2).trim(), body: line };
    } else {
      if (!current) {
        current = { title: '', body: '' };
      }
      current.body = current.body ? `${current.body}\n${line}` : line;
    }
  }
  if (current) {
    sections.push(current);
  }
  return sections.filter((section) => section.body.trim().length > 0);
}

/**
 * Tool Policy 子节门控：按 `## ` 拆分，过滤不可用能力对应的子节；
 * Specialized Tools 子节继续逐项过滤工具 bullet。
 * @param body Tool Policy 节正文
 * @param descriptor 能力描述符
 * @returns 门控后的节正文
 */
function filterToolPolicySubsections(body: string, descriptor: IdePromptCapabilityDescriptor): string {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let keepSubsection = true;
  for (const line of lines) {
    if (/^## /.test(line)) {
      const title = line.slice(3).trim();
      const gate = SUBSECTION_GATE[title];
      keepSubsection = !gate || gate(descriptor);
      if (keepSubsection) {
        out.push(line);
      }
      continue;
    }
    if (!keepSubsection) {
      continue;
    }
    out.push(line);
  }
  return out.join('\n');
}

/**
 * 过滤引用不可用工具的 bullet：一行引用的工具全部不可用时移除。
 * 多工具行只要还有任一工具可用就保留，避免误删通用检索指引。
 * @param body 节正文
 * @param descriptor 能力描述符
 * @returns 过滤后的节正文
 */
function filterUnavailableToolBullets(body: string, descriptor: IdePromptCapabilityDescriptor): string {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const kept: string[] = [];
  for (const line of lines) {
    if (/^\s*-\s/.test(line)) {
      const referenced = GATED_TOOL_TOKENS.filter((token) => new RegExp('`' + token + '`').test(line));
      if (referenced.length > 0 && referenced.every((token) => !descriptor.toolNames.has(token))) {
        continue;
      }
    }
    kept.push(line);
  }
  return kept.join('\n');
}

/**
 * 能力门控装配 ide-core：按节门控包含/裁剪，Tool Policy 子节继续按能力裁剪。
 * @param descriptor 能力描述符
 * @param ideCoreText ide-core 源文本
 * @returns 门控后的 ide-core 文本（全部门控滤除时为空串）
 */
export function assembleAdaptiveIdeCore(
  descriptor: IdePromptCapabilityDescriptor,
  ideCoreText: string,
): string {
  const kept: string[] = [];
  for (const section of splitTopLevelSections(ideCoreText)) {
    const gate = section.title ? SECTION_GATE[section.title] : undefined;
    if (gate && !gate(descriptor)) {
      continue;
    }
    const gatedBody = /^Tool Policy$/i.test(section.title)
      ? filterToolPolicySubsections(section.body, descriptor)
      : section.body;
    kept.push(filterUnavailableToolBullets(gatedBody, descriptor));
  }
  return kept.join('\n\n');
}

/**
 * 能力门控装配完整系统提示词段落序列：base 恒首段，ide-core 门控后与 base 段级去重，
 * 末段可追加稳定知识冻结块（会话生命周期内字节恒定，由块缓存层保证）。
 * @param descriptor 能力描述符
 * @param baseText base 源文本
 * @param ideCoreText ide-core 源文本
 * @param options 装配选项（缺省零变化）
 * @returns 段落序列（base + 门控去重后的 ide-core + 可选冻结块；后者为空时仅含前两者）
 */
export function assembleAdaptivePromptSections(
  descriptor: IdePromptCapabilityDescriptor,
  baseText: string,
  ideCoreText: string,
  options?: IdePromptAssemblyOptions,
): string[] {
  const sections: string[] = [];
  const base = baseText.trim();
  if (base) {
    sections.push(base);
  }
  const gated = assembleAdaptiveIdeCore(descriptor, ideCoreText);
  const deduped = dedupeAppendedBlocksAgainstBase(base, gated);
  if (deduped) {
    sections.push(deduped);
  }
  // info 稳定知识冻结块：非空才追加为末段（缺省/空白不追加，既有行为零变化）
  const stableKnowledgeBlock = options?.stableKnowledgeBlock;
  if (stableKnowledgeBlock && stableKnowledgeBlock.trim()) {
    sections.push(stableKnowledgeBlock);
  }
  return sections;
}
