// info Agent 内置斜杠命令定义
// info 按 Agent 类型提供内置斜杠命令列表

import type { SlashCommand } from './slashCommands';

/** 平台内置命令名 */
export type YunaBuiltinSlashCommandName =
  | 'compact'
  | 'context'
  | 'export'
  | 'share'
  | 'speak'
  | 'transcribe'
  | 'debugbundle'
  | 'pause'
  | 'resume'
  | 'rewind'
  | 'btw'
  | 'review'
  | 'loop'
  | 'cleanse'
  | 'dirs'
  | 'guided-goal';

/** 内置命令子命令声明（供补全与帮助展示） */
export interface YunaBuiltinSlashCommandSubcommand {
  /** 子命令名 */
  name: string;
  /** 说明 */
  description: string;
  /** 用法提示（缺省不展示） */
  usage?: string;
}

/** 平台内置命令定义（渲染层菜单与主进程解析共用） */
export interface YunaBuiltinSlashCommandDefinition {
  /** 规范名（不带前导 /） */
  name: YunaBuiltinSlashCommandName;
  /** 别名（含中文命令名） */
  aliases?: readonly string[];
  /** 说明 */
  description: string;
  /** 参数提示（无子命令时展示，如 `[soft|remote] [focus]`） */
  inlineHint?: string;
  /** 子命令清单（补全与帮助展示） */
  subcommands?: readonly YunaBuiltinSlashCommandSubcommand[];
  /** 是否接受参数；显式 false 时带参调用被拒绝 */
  allowArgs?: boolean;
  /** 裸命令是否可直接提交；为 true 时空前缀不自动弹出子命令补全 */
  subcommandOptional?: boolean;
}

/** 平台内置命令清单 */
export const YUNA_BUILTIN_SLASH_COMMANDS: readonly YunaBuiltinSlashCommandDefinition[] = [
  {
    name: 'compact',
    description: '压缩当前对话上下文（可指定 soft/remote/snapcompact 与 focus）',
    inlineHint: '[soft|remote|snapcompact] [focus]',
  },
  { name: 'context', aliases: ['上下文'], description: '查看上下文来源占用', allowArgs: false },
  {
    name: 'export',
    aliases: ['导出'],
    description: '导出当前会话（md/json/docx/xlsx/pptx/html/epub）',
    inlineHint: '[md|json|docx|xlsx|pptx|html|epub]',
  },
  {
    name: 'share',
    aliases: ['分享'],
    description: '生成脱敏会话片段并复制路径，/share <定位地址> 可读回',
    inlineHint: '[seal [口令] | session-clip://<id>]',
  },
  { name: 'speak', aliases: ['朗读'], description: '朗读最近一条助手回复', allowArgs: false },
  {
    name: 'transcribe',
    aliases: ['转写'],
    description: '转写工作区内音频文件为文本',
    inlineHint: '<audio-file>',
  },
  { name: 'debugbundle', aliases: ['调试包'], description: '生成运行时调试包（事件/耗时/用量）', allowArgs: false },
  { name: 'pause', aliases: ['暂停'], description: '暂停全部模型与工具调用', allowArgs: false },
  { name: 'resume', aliases: ['恢复'], description: '恢复被暂停的模型与工具调用', allowArgs: false },
  {
    name: 'rewind',
    aliases: ['回退'],
    description: '回退会话到指定消息（序号或消息 id）',
    inlineHint: '<序号|消息 id>',
  },
  {
    name: 'btw',
    aliases: ['侧问'],
    description: '侧路提问（不写入主会话历史，仅保留侧路问答）',
    inlineHint: '<question>',
  },
  {
    name: 'review',
    aliases: ['审查'],
    description: '审查当前工作区改动（按规模并行审查，输出 P0-P3 结论）',
    inlineHint: '[focus]',
  },
  {
    name: 'loop',
    description: '按提示词循环执行（/loop 切换开关，/loop stop 停止）',
    inlineHint: '[count|duration] [--while|--until <cond>] [prompt|stop|status]',
    subcommandOptional: true,
    subcommands: [
      { name: 'stop', description: '停止当前循环' },
      { name: 'status', description: '查看循环运行状态' },
    ],
  },
  { name: 'cleanse', description: '对当前工作区执行清理修复循环（发现诊断→子代理修复→验证→报告）' },
  {
    name: 'dirs',
    description: '以报告形式列出本会话工作区目录（工作目录 + 附加目录）',
    allowArgs: false,
  },
  {
    name: 'guided-goal',
    aliases: ['引导目标'],
    description: '五要素访谈引导，创建可判定的目标（成功判据/验证/上限/边界/停止条件）',
    inlineHint: '[rough goal]',
  },
];

// info Claude Code 内置命令列表
// info 参考 https://code.claude.com/docs/en/commands
const CLAUDE_CODE_BUILTIN_COMMANDS: SlashCommand[] = [
  { command: '/clear', description: 'Start a new conversation with empty context' },
  { command: '/compact', description: 'Free up context by summarizing the conversation so far' },
  { command: '/context', description: 'Visualize current context usage as a colored grid' },
  { command: '/usage', description: 'Show session cost, plan usage limits, and activity stats' },
];

/** 平台内置命令转为菜单条目（带前导 /） */
function yunaMenuCommands(): SlashCommand[] {
  return YUNA_BUILTIN_SLASH_COMMANDS.map((command) => ({
    command: `/${command.name}`,
    description: command.description,
  }));
}

// info 根据 Agent 类型获取内置斜杠命令
export function getBuiltinSlashCommands(agentType: string | undefined): SlashCommand[] {
  if (agentType === 'claude-code') {
    return CLAUDE_CODE_BUILTIN_COMMANDS;
  }
  // info 非 Claude Code 会话（含团队模式）统一展示平台内置命令，避免菜单为空
  return yunaMenuCommands();
}
