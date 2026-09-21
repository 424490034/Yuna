// info 终端 AI 快捷操作常量（与 Edge edgePrompts.ts 模式保持一致）

// info 快捷操作定义
export interface TerminalQuickAction {
  // info 操作唯一标识
  key: string;
  // info 操作标签
  label: string;
  // info 操作描述
  description: string;
}

// info 快捷操作分组
export interface TerminalQuickActionsGroup {
  // info 分组唯一标识
  key: string;
  // info 分组标签
  label: string;
  // info 分组操作列表
  children: TerminalQuickAction[];
}

// info 终端 AI 快捷操作
export const TERMINAL_QUICK_ACTIONS: TerminalQuickActionsGroup = {
  key: 'terminal-quick-actions',
  label: '快捷操作',
  children: [
    {
      key: 'analyze-output',
      label: '📋 分析终端输出',
      description: '分析当前终端输出的内容',
    },
    {
      key: 'generate-command',
      label: '🔧 生成命令',
      description: '帮我生成一个命令',
    },
    {
      key: 'explain-error',
      label: '🔍 解释报错',
      description: '解释这个报错是什么意思',
    },
  ],
};
