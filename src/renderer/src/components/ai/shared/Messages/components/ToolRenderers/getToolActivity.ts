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

    case 'bash_output': {
      return '终端输出';
    }

    case 'multi_edit': {
      return '多文件编辑';
    }

    case 'notebook_edit': {
      return '笔记本编辑';
    }

    case 'glob': {
      const pattern = (args.pattern as string) || '';
      return `搜索文件: ${pattern}`;
    }

    case 'tool_search': {
      const query = (args.query as string) || '';
      return `搜索工具: ${query}`;
    }

    case 'task_create': {
      const name = (args.name as string) || (args.taskName as string) || '';
      return `创建任务: ${name}`;
    }

    case 'task_get': {
      const taskId = (args.taskId as string) || (args.task_id as string) || '';
      return `获取任务: ${taskId}`;
    }

    case 'task_list': {
      return '列出任务';
    }

    case 'task_output': {
      const taskId = (args.taskId as string) || (args.task_id as string) || '';
      return `任务输出: ${taskId}`;
    }

    case 'task_stop': {
      const taskId = (args.taskId as string) || (args.task_id as string) || '';
      return `停止任务: ${taskId}`;
    }

    case 'task_update': {
      const taskId = (args.taskId as string) || (args.task_id as string) || '';
      return `更新任务: ${taskId}`;
    }

    case 'exit_plan_mode': {
      return '退出计划模式';
    }

    case 'enter_plan_mode': {
      return '进入计划模式';
    }

    case 'list_mcp_resources': {
      return '列出 MCP 资源';
    }

    case 'read_mcp_resource': {
      return '读取 MCP 资源';
    }

    case 'send_message': {
      return '发送消息';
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