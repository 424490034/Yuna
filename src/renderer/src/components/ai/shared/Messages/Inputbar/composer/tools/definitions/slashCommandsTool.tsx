// info 斜杠命令工具定义
// info 将 Agent 会话的斜杠命令集成到 Inputbar，提供 "/" 根建议条目

import React from 'react';
import { defineTool, type ToolRenderContext } from '../../toolRuntime/types';
import { getBuiltinSlashCommands } from '../../../../../../../../../../shared/ai/agentSlashCommands';
import { getQuickPanelSearchAliases } from '../../quickPanel/searchAliases';
import type { ComposerToolLauncher } from '../../toolLauncher';
import type { QuickPanelInputAdapter } from '../../quickPanel/types';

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
        const { session, actions } = context;
        const slashCommandsLabel = '斜杠命令';

        // info 优先使用会话级命令（来自 Agent 会话运行时），缺省按 Agent 类型回退内置命令
        const slashCommands = session?.slashCommands?.length
          ? session.slashCommands.map((command) => ({ command, description: '' }))
          : getBuiltinSlashCommands(session?.agentType);

        if (slashCommands.length === 0) {
          return [];
        }

        // info 扁平根面板启动器：每个斜杠命令是一条 "/" 根建议行
        const commandLaunchers: ComposerToolLauncher[] = slashCommands.map((cmd, index) => {
          const description = cmd.description ?? '';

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