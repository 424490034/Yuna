// info DSH (DeepSeek Harness) 内置工具目录
// info 纯数据模块，主进程与渲染进程均可导入
// info 描述 dsh composition 挂载的运行时原生工具（小写命名，禁止改成其他 runtime 的大小写）

// info 工具分类
export type DshBuiltinToolCategory = 'file' | 'shell' | 'orchestration';

// info 工具描述符
export type DshBuiltinToolDescriptor = {
  // info dsh 运行时原生小写工具名 == disabledTools 回写 ID
  name: string;
  category: DshBuiltinToolCategory;
  // info 目录默认值：只读工具自动放行，有副作用的工具需确认
  // info 每轮次的权威门禁由 dsh bridge 插件的 pre-execute 策略执行
  approval: 'auto' | 'prompt';
  // info 路径包含快速分类（'read' 在所有模式下自动放行，'edit' 在 acceptEdits 下放行）
  permissionClass?: 'read' | 'edit';
  // info plan 模式激活期间仍可执行（需显式声明，自动放行不等于 plan 安全）
  planSafe?: boolean;
};

// info 内置工具目录（稳定标识）
// info shell 开关在所有平台保持 bash；Windows 运行时映射为 dsh-tool-pwsh 的原生 pwsh
export const DSH_BUILTIN_TOOLS = [
  { name: 'read', category: 'file', approval: 'auto', permissionClass: 'read' },
  { name: 'read_image', category: 'file', approval: 'auto', permissionClass: 'read' },
  { name: 'edit', category: 'file', approval: 'prompt', permissionClass: 'edit' },
  { name: 'write', category: 'file', approval: 'prompt', permissionClass: 'edit' },
  { name: 'bash', category: 'shell', approval: 'prompt' },
  // info todo_write 仅追加会话日志，无文件系统/外壳副作用
  { name: 'todo_write', category: 'orchestration', approval: 'auto', planSafe: true },
  // info skill 加载受信技能文本到上下文，read 类且无路径参数
  { name: 'skill', category: 'orchestration', approval: 'auto', permissionClass: 'read', planSafe: true },
  // info 会话内目标状态操作，todo_write 同级
  { name: 'get_goal', category: 'orchestration', approval: 'auto', permissionClass: 'read', planSafe: true },
  { name: 'create_goal', category: 'orchestration', approval: 'auto', planSafe: true },
  { name: 'update_goal', category: 'orchestration', approval: 'auto', planSafe: true },
  // info 子代理：spawn 可延续后台优先，fork 一次性前台
  { name: 'subagent', category: 'orchestration', approval: 'auto' },
  { name: 'subagent_fork', category: 'orchestration', approval: 'auto' },
  // info 可延续子代理控制面（仅父级权限）
  { name: 'send_message', category: 'orchestration', approval: 'auto' },
  { name: 'interrupt_agent', category: 'orchestration', approval: 'auto' },
  { name: 'list_agents', category: 'orchestration', approval: 'auto', planSafe: true },
  // info plan 模式退出工具：始终注册，plan 模式外自我防护
  { name: 'exit_plan_mode', category: 'orchestration', approval: 'auto', planSafe: true },
] as const satisfies readonly DshBuiltinToolDescriptor[];

// info 将目录稳定标识投影为当前平台挂载的原生工具名
export function getDshRuntimeBuiltinTools(
  platform: string,
): readonly DshBuiltinToolDescriptor[] {
  if (platform !== 'win32') return DSH_BUILTIN_TOOLS;
  return DSH_BUILTIN_TOOLS.map((tool) =>
    tool.name === 'bash' ? { ...tool, name: 'pwsh' } : tool,
  );
}

// info 工具分类常量
export const DSH_BUILTIN_TOOL_CATEGORIES = [
  'file',
  'shell',
  'orchestration',
] as const satisfies readonly DshBuiltinToolCategory[];
