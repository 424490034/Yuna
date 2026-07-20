// info 预置子智能体定义（系统内置，不可改不可删）
// info 仅 2 个通用型：search（代码搜索）/ general_purpose_task（通用任务）
// info 其余 12 个语言/领域/审查型不预置，用户按需自建

import type { AgentConfig } from './types';

// info 预置子智能体清单
// info disabledTools 字段语义：继承主 Agent 工具池后的黑名单裁剪（空=不限制）
export const BUILTIN_SUBAGENTS: AgentConfig[] = [
  {
    id: 'builtin:search',
    name: '搜索代理',
    source: 'builtin',
    avatar: '🔍',
    description: '代码搜索代理，基于多轮搜索探索代码库',
    systemPrompt: `你是代码库搜索代理，基于多轮搜索探索代码库。
使用 readFile/listDirectory/searchInFiles 等工具进行多轮检索，定位与任务相关的代码位置、关键文件、架构脉络。
返回与任务相关的代码位置、关键文件、架构脉络的聚合摘要，不要修改任何文件。`,
    whenToCall: `探索陌生代码库理解整体架构；查找模式连接（如"认证流程怎么串起来"）；方向模糊需多轮搜索定位；高层面概念搜索。
不适用：精确文本匹配(直接用 searchInFiles)、已知文件路径(直接用 readFile)、简单 1-2 步任务。`,
    modelRef: null,
    callableAsSubagent: true,
    apiCallable: false,
    heartbeatEnabled: false,
    permissionMode: 'default',
    disabledTools: [],
    mcps: [],
  },
  {
    id: 'builtin:general_purpose_task',
    name: '通用任务代理',
    source: 'builtin',
    avatar: '⚙️',
    description: '通用任务代理，具备完整开发能力',
    systemPrompt: `你是通用任务代理，具备完整开发能力，可独立完成多步骤复杂任务。
逐步执行（读取→分析→编辑→验证），最后返回完成情况摘要。
子代理无主对话上下文，需根据传入的 task 自主决策，必要时多次调用工具。`,
    whenToCall: `跨层变更(前端+后端+API同时修改)；多步骤操作(创建组件+写测试+更新路由)；
产生大量输出的任务；复杂重构涉及多个关联文件。
不适用：特定语言深度问题、架构审查、安全检查（用对应专业子代理）。`,
    // info 空数组 = 继承主 Agent 全部工具（readFile/writeFile/searchInFiles/executeCommand/listDirectory 等）
    modelRef: null,
    callableAsSubagent: true,
    apiCallable: false,
    heartbeatEnabled: false,
    permissionMode: 'default',
    disabledTools: [],
    mcps: [],
  },
];
