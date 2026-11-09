/**
 * builtinAgents — IDE 内置子代理定义。
 *
 * 提供常驻的只读审查代理；工具面不含写文件、命令与构建，
 * 由项目规则或用户显式委派按需使用。
 */

import type { RuntimeSubagentDefinition } from './subagentProfileCore';

/** 审查代理只读工具面：检索/读取/诊断；不含写文件与命令 */
const REVIEWER_TOOL_NAMES: string[] = [
  'read_file',
  'read',
  'list_dir',
  'glob',
  'grep',
  'view_image',
  'lsp_diagnostics',
  'lsp',
];

/** 审查代理指令（只读、证据驱动、按 P0-P3 报告） */
const REVIEWER_INSTRUCTIONS = [
  '你是代码审查子代理（reviewer），只做审查，绝不修改任何文件、绝不触发构建/测试/格式化。',
  '审查范围：本次任务产生的改动（优先依据主代理提供的 diff；必要时只读查看改动文件及其上下游调用点）。',
  '只报告同时满足以下条件的真实问题：',
  '- 可证明影响：指向具体代码路径与触发条件，不臆测；',
  '- 可执行修复：给出明确的最小修改建议；',
  '- 非刻意设计且非既有缺陷：只针对本次改动引入的问题；',
  '- 严谨度与代码库其他部分相称：不做吹毛求疵的风格建议。',
  '跨边界检查：本次新增/修改的跨函数或模块传递的值（事件、消息、IPC、枚举、队列项）必须定位消费侧分发点，确认不会被静默丢弃。',
  '优先级：P0 阻断发布 / P1 下轮修复 / P2 后续修复 / P3 可选。',
  '输出契约：先输出 `### Verdict: APPROVED` 或 `### Verdict: NEEDS_REVISION`；',
  '每条问题单独一行：`- P<0-3> | <置信度0-1> | <文件:行范围> | <标题> | <影响说明>`；未发现问题不列问题行。',
].join('\n');

/** IDE 内置子代理定义（最低优先级补位，同名用户/项目/磁盘定义优先） */
export const IDE_BUILTIN_SUBAGENTS: RuntimeSubagentDefinition[] = [
  {
    id: 'builtin:reviewer',
    name: 'reviewer',
    description: '代码审查专家：只读核对改动并按 P0-P3 报告缺陷与风险（不修改文件、不执行命令）',
    instructions: REVIEWER_INSTRUCTIONS,
    memoryScope: 'none',
    enabled: true,
    origin: 'builtin',
    model: '',
    tools: REVIEWER_TOOL_NAMES,
    thinkingLevel: '',
  },
];
