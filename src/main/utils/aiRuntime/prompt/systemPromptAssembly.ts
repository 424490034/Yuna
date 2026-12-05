/**
 * systemPromptAssembly — system 提示组装总入口（#14 组装面）
 *
 * 职责（蓝本 coding-agent system-prompt.ts 的项目裁剪形态）：
 * - 块数组语义：稳定段（规则全文/技能索引/配置规则块）与易变段（显式触发正文/glob 命中）
 *   分列产出，稳定段并入缓存头跨轮命中，易变段挂动态尾不破坏前缀缓存；
 * - 轮次块（turnContextBlocks）顺序收敛：技能正文 → git 快照 → 目录指针 → 魔法提示 → 记忆，
 *   注入最后一条 user 消息而非 system（保前缀缓存）；
 * - 上下文文件运行时消费 prompt/contextFiles 等价模块：scope/段落包含去重后，
 *   被稳定段已注入正文包含的文件剔除（字节零新增），新文件渲染为独立块置稳定段头部；
 * - composeAppendPrompt：生成段与用户追加段合成（用户追加段独立分区防误判）；
 * - 稳定段预算断路：超预算丢弃尾部块并插警告行（与既有 enforceSystemPromptBudget 同语义，
 *   由 prompt 域统一承载，组装面切换后 ideChatService 直接消费本入口）。
 *
 * 组装输入为块级产物（技能/规则触发与分桶已由 agentMessagePrepCore 完成），
 * 本模块只做块序收敛与上下文文件承载，纯函数无 IO。
 */

import { enforceSystemPromptBudget, renderDirContextBlock } from '../ide/chat/agentMessagePrepCore';
import {
  dedupeContainedContextFiles,
  splitComparablePromptBlocks,
} from './contextFiles';
import {
  renderMcpServerInstructionsBlock,
  type McpServerInstructionEntry,
} from './mcpServerInstructions';

/** 上下文文件条目（与 prompt/contextFiles 的最小消费形状一致） */
export interface AssemblyContextFile {
  /** 文件绝对或相对路径 */
  path: string;
  /** 文件正文（frontmatter 已剥离） */
  content: string;
  /** 与 cwd 的目录距离（0 = cwd 内；仅 project 级） */
  depth?: number;
}

/** 轮次块输入（每轮必变的注入源；缺省项零产出） */
export interface TurnContextInput {
  /** 显式触发技能正文（inline_body 全文） */
  skillPromptMessage?: string | null;
  /** 技能会话公告（新增/描述更新/移除） */
  skillNotice?: string | null;
  /** 技能索引溢出补发块（主索引截断尾部的一次性补充清单；插在技能公告之后） */
  skillOverflowNotice?: string | null;
  /** git 快照块（分支/未提交改动/最近提交） */
  gitBlock?: string | null;
  /** 魔法关键词隐藏提示 */
  magicNotice?: string | null;
  /** 记忆 developer 块（召回精选） */
  memoryDeveloperBlock?: string | null;
}

/** 组装输入（ideChatService 轮次装配的块级产物透传） */
export interface SystemPromptAssemblyInput {
  /** 稳定段块（规则全文/技能索引/配置规则块，按优先级排序） */
  stableBlocks: readonly string[];
  /** 易变段块（显式触发正文/glob 命中，按优先级排序） */
  volatileBlocks?: readonly string[];
  /** 轮次块输入（git 快照/记忆召回等） */
  turnContext?: TurnContextInput;
  /** 深层目录规则指针条目（文件派生，渲染为目录上下文块归轮次块） */
  dirContextEntries?: readonly string[];
  /** 上下文文件条目（AGENTS.md 等系统指令文件） */
  contextFiles?: readonly AssemblyContextFile[];
  /** MCP server 自述指令条目（连接期采集，归稳定段末位） */
  mcpServerInstructions?: readonly McpServerInstructionEntry[];
  /** 稳定段字节预算（缺省走 prompt 域总预算断路） */
  budgetBytes?: number;
}

/** 组装结果（块数组语义 + 分段字符串产物） */
export interface SystemPromptAssemblyResult {
  /** system 提示块数组（稳定段在前、易变段在后；空块剔除） */
  systemPrompt: string[];
  /** 易变段正文（null = 无） */
  systemAppend: string | null;
  /** 稳定段正文（预算裁剪后；null = 无） */
  systemAppendStable: string | null;
  /** 轮次块（顺序固定；注入最后一条 user 消息） */
  turnContextBlocks: string[];
  /** 上下文文件正文块（去重后渲染；null = 无新增注入） */
  contextFilesBlock: string | null;
}

/**
 * composeAppendPrompt：生成段与用户追加段合成。
 * 用户追加段保持独立分区（XML 标记包裹，不被误判为生成指令），
 * 仅生成段时直接空行拼接，双空返回 undefined。
 * @param appendParts 生成段列表
 * @param appendSystemPrompt 用户追加段
 * @returns 合成正文；双空返回 undefined
 */
export function composeAppendPrompt(
  appendParts: readonly string[],
  appendSystemPrompt?: string,
): string | undefined {
  const generated = appendParts.filter((part) => part.trim()).join('\n\n') || undefined;
  const userAppend = appendSystemPrompt?.trim();
  if (!userAppend) {
    return generated;
  }
  if (!generated) {
    return userAppend;
  }
  return `<generated-append>\n${generated}\n</generated-append>\n\n<user-append>\n${userAppend}\n</user-append>`;
}

/** 上下文文件块段头 */
const CONTEXT_FILES_HEADER = '#### Context files';

/**
 * 上下文文件块渲染（正文按来源路径标题分节）。
 * @param files 去重后的上下文文件条目
 * @returns 渲染正文；空清单返回 null
 */
function renderContextFilesBlock(files: readonly AssemblyContextFile[]): string | null {
  if (files.length === 0) {
    return null;
  }
  const sections = files.map((file) => `##### ${file.path}\n\n${file.content.trim()}`);
  return [CONTEXT_FILES_HEADER, ...sections].join('\n\n');
}

/**
 * 判定上下文文件正文是否已被稳定段既有内容按段落包含（连续子序列语义）。
 * @param fileContent 上下文文件正文
 * @param stableBlocks 稳定段块（含规则全文块等既有注入源）
 * @returns 已包含时返回 true（该文件不再重复注入）
 */
function isCoveredByStableBlocks(fileContent: string, stableBlocks: readonly string[]): boolean {
  const fileBlocks = splitComparablePromptBlocks(fileContent);
  if (fileBlocks.length === 0) {
    return true;
  }
  return stableBlocks.some((block) => {
    const sourceBlocks = splitComparablePromptBlocks(block);
    if (sourceBlocks.length < fileBlocks.length) {
      return false;
    }
    for (let start = 0; start <= sourceBlocks.length - fileBlocks.length; start += 1) {
      if (fileBlocks.every((part, offset) => sourceBlocks[start + offset] === part)) {
        return true;
      }
    }
    return false;
  });
}

/**
 * system 提示块组装总入口：块序收敛 + 上下文文件承载 + 预算断路。
 * @param input 组装输入
 */
export function assembleSystemPromptBlocks(input: SystemPromptAssemblyInput): SystemPromptAssemblyResult {
  // info 上下文文件先做文件间包含去重（浅层权威文件包含的深层重复剔除）
  const contextFiles = dedupeContainedContextFiles(input.contextFiles ?? []);
  // info 再对稳定段既有注入源做包含判定：正文已注入的文件剔除（字节零新增）
  const stableInput = input.stableBlocks.filter((block) => block.trim().length > 0);
  const newContextFiles = contextFiles.filter((file) => !isCoveredByStableBlocks(file.content, stableInput));
  const contextFilesBlock = renderContextFilesBlock(newContextFiles);

  // info 稳定段块序：上下文文件（新增指令源）→ 既有稳定块；预算断路统一裁剪
  // info MCP server 自述指令归稳定段末位：server 重连/变更仅重建一次前缀，符合重建语义
  const mcpInstructionsBlock = renderMcpServerInstructionsBlock(input.mcpServerInstructions ?? []);
  const stableBlocks = [
    ...(contextFilesBlock ? [contextFilesBlock] : []),
    ...stableInput,
    ...(mcpInstructionsBlock ? [mcpInstructionsBlock] : []),
  ];
  const budgetedStable = enforceSystemPromptBudget([...stableBlocks], input.budgetBytes);

  // info 易变段：trim 过滤后预算断路（显式触发正文优先保留，超预算丢尾并插警告行）
  const volatileInput = (input.volatileBlocks ?? []).filter((block) => block.trim().length > 0);
  const volatileBlocks = enforceSystemPromptBudget([...volatileInput], input.budgetBytes);

  // info 轮次块序收敛（每轮必变，注入末条 user；顺序固定防跨轮漂移破坏消息重放一致性）
  const turn = input.turnContext ?? {};
  const dirBlock =
    input.dirContextEntries && input.dirContextEntries.length > 0
      ? renderDirContextBlock([...input.dirContextEntries])
      : null;
  const turnContextBlocks = [
    turn.skillPromptMessage,
    turn.skillNotice,
    turn.skillOverflowNotice,
    turn.gitBlock,
    dirBlock,
    turn.magicNotice,
    turn.memoryDeveloperBlock,
  ]
    .map((block) => (typeof block === 'string' && block.trim() ? block : null))
    .filter((block): block is string => block !== null);

  return {
    // info 块数组：稳定段在前（缓存头语义），易变段独立成块（动态尾语义）
    systemPrompt: [...budgetedStable, ...volatileBlocks],
    systemAppend: volatileBlocks.length > 0 ? volatileBlocks.join('\n\n') : null,
    systemAppendStable: budgetedStable.length > 0 ? budgetedStable.join('\n\n') : null,
    turnContextBlocks,
    contextFilesBlock,
  };
}
