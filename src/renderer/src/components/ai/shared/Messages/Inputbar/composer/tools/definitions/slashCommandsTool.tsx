// info 斜杠命令工具定义
// info 将 Agent Session 的斜杠命令集成到 Inputbar，提供 "/" 根建议条目

import React from 'react';
import { defineTool, type ToolRenderContext } from '../../toolRuntime/types';
import { getQuickPanelSearchAliases } from '../../quickPanel/searchAliases';
import type { ComposerToolLauncher } from '../../toolLauncher';
import type { QuickPanelInputAdapter } from '../../quickPanel/types';

// info 内置斜杠命令列表
const getBuiltinSlashCommands = (): { command: string; description: string }[] => {
  return [
    { command: '/clear', description: '清理对话' },
    { command: '/compact', description: '压缩对话' },
    { command: '/context', description: '查看上下文信息' },
    { command: '/usage', description: '查看 Token 用量' },
  ];
};

// info 插入斜杠命令到编辑器
const insertSlashCommand = (
  command: string,
  onTextChange: (updater: (prev: string) => string) => void,
  inputAdapter?: QuickPanelInputAdapter,
) => {
  if (inputAdapter) {
    inputAdapter.insertText(`${command} `);
    inputAdapter.focus();
    return;
  }

  onTextChange((prev: string) => {
    const separator = prev.length > 0 && !/\s$/.test(prev) ? ' ' : '';
    return `${prev}${separator}${command} `;
  });
};

// info 斜杠命令运行时上下文类型
type _SlashCommandsToolContext = ToolRenderContext<
  readonly [],
  readonly ['onTextChange']
>;

// info 斜杠命令工具定义
const slashCommandsTool = defineTool({
  key: 'slash_commands',
  label: '斜杠命令',

  // info 仅在 Agent 会话中可见
  visibleInScopes: ['agent'],

  dependencies: {
    actions: ['onTextChange'] as const,
  },

  composer: {
    menuItems: {
      createItems: (context) => {
        const { actions } = context;
        const slashCommandsLabel = '斜杠命令';

        // info 获取斜杠命令列表
        const slashCommands = getBuiltinSlashCommands();

        if (slashCommands.length === 0) {
          return [];
        }

        // info 扁平根面板启动器：每个斜杠命令是一条 "/" 根建议行
        const commandLaunchers: ComposerToolLauncher[] = slashCommands.map((cmd, index) => {
          const description = cmd.description;

          return {
            id: `slash-command:${cmd.command}`,
            kind: 'command' as const,
            sources: ['root-panel'] as const,
            // info 渲染在常规根面板启动器之后
            rootPanelPlacement: 'trailing' as const,
            order: 20 + (index + 1) / 100,
            label: cmd.command,
            description,
            searchAliases: [
              slashCommandsLabel,
              ...getQuickPanelSearchAliases(description),
            ],
            icon: React.createElement('span', { className: 'slash-command-icon' }, '/'),
            action: ({ inputAdapter }) => {
              insertSlashCommand(cmd.command, actions.onTextChange, inputAdapter);
            },
          };
        });

        return commandLaunchers;
      },
    },
  },
});

export default slashCommandsTool;