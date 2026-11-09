/**
 * builtinAgents — IDE 内置子代理定义
 * 提供常驻的内置「reviewer」只读审查代理，
 * 由用户项目 AGENTS.md / 规则按需动态派发（不在 IDE 默认提示词中强制写死审查流程）。
 */

import type { RuntimeSubagentDefinition } from './subagentProfileCore';

/** 内置 review 代理只读工具面：检索/读取/diff 查看；禁止写文件与构建 */
const REVIEWER_TOOL_NAMES: string[] = [
  'read_file',
  'read',
  'list_dir',
  'glob',
  'grep',
  'view_image',
  'lsp_diagnostics',
  'lsp',
  'run_command',
];

/** reviewer 工作指令（只读、证据驱动、按 P0-P3 报告） */
const REVIEWER_INSTRUCTIONS = [
  '你是代码审查子代理（reviewer），只做审查，绝不修改任何文件、绝不触发构建/测试/格式化。',
  '审查范围：本次任务产生的改动（优先 `git diff` / `git diff --stat`；必要时读取改动文件及其上下游调用点）。',
  '只报告同时满足以下条件的真实问题：',
  '- 可证明影响：指向具体代码路径与触发条件，不臆测；',
  '- 可执行修复：给出明确的最小修改建议；',
  '- 非刻意设计且非既有缺陷：只针对本次改动引入的问题；',
  '- 严谨度与代码库其他部分相称：不做吹毛求疵的风格建议。',
  '每条问题给出：标题、优先级（P0 阻断发布 / P1 下轮修复 / P2 后续修复 / P3 可选）、置信度（0-1）、文件与行号范围、影响说明。',
  '跨边界检查：本次新增/修改的跨函数或模块传递的值（事件、消息、IPC、枚举、队列项）必须定位消费侧分发点，确认不会被静默丢弃。',
  '未发现问题时明确回复「未发现阻断性问题」并概述已核对的改动范围。',
  '只读命令：`git diff`、`git status`、`git log`、`rg`、`grep`；NEVER 运行会修改工作区或产生构建产物的命令。',
].join('\n');

/** IDE 内置子代理定义（按优先级最低的补位来源合并，同名用户/项目/磁盘定义优先） */
export const IDE_BUILTIN_SUBAGENTS: RuntimeSubagentDefinition[] = [
  {
    id: 'builtin:reviewer',
    name: 'reviewer',
    description: '代码审查专家：只读核对改动并按 P0-P3 报告缺陷与风险（不修改文件）',
    instructions: REVIEWER_INSTRUCTIONS,
    memoryScope: 'none',
    enabled: true,
    origin: 'builtin',
    model: '',
    tools: REVIEWER_TOOL_NAMES,
    thinkingLevel: '',
  },
];
