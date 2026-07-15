// info 工具活动描述生成函数 - 将工具调用参数转换为人类可读描述

// info 获取工具活动描述
export function getToolActivity(
  toolName: string,
  args: Record<string, unknown>,
): string {
  const lowerName = toolName.toLowerCase();

  switch (lowerName) {
    case 'bash': {
      // info 提取命令参数，截断到 50 字符
      const command = (args.command as string) || (args.input as string) || '';
      const truncated = command.slice(0, 50);
      return `执行命令: ${truncated}`;
    }

    case 'read': {
      const path = (args.path as string) || (args.file_path as string) || '';
      return `读取文件: ${path}`;
    }

    case 'write': {
      const path = (args.path as string) || (args.file_path as string) || '';
      return `写入文件: ${path}`;
    }

    case 'edit': {
      const path = (args.path as string) || (args.file_path as string) || '';
      return `编辑文件: ${path}`;
    }

    case 'grep': {
      const pattern = (args.pattern as string) || '';
      return `搜索: ${pattern}`;
    }

    case 'search': {
      const query = (args.query as string) || (args.pattern as string) || '';
      return `搜索: ${query}`;
    }

    case 'web_search':
    case 'websearch': {
      const query = (args.query as string) || '';
      return `搜索: ${query}`;
    }

    case 'skill': {
      const skillName = (args.skillName as string) || (args.skill_name as string) || '';
      return `Skill: ${skillName}`;
    }

    default: {
      // info MCP 工具前缀匹配
      if (lowerName.startsWith('mcp_')) {
        return `MCP 工具: ${toolName.slice(4)}`;
      }

      return `调用工具: ${toolName}`;
    }
  }
}
