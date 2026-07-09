/**
 * 任务拆解结果多格式解析器（前端版本）
 * 参照CrewAI Planning Agent的_parse_steps + AutoGen的"AgentName:Task"格式
 * 支持多种格式：JSON代码块 → 直接JSON → AutoGen格式 → 兜底单一任务
 */

/* 拆解后的子任务结构 */
export interface DecomposedSubTask {
  /* 子任务ID */
  id: string;
  /* 子任务标题 */
  title: string;
  /* 子任务详细描述 */
  description: string;
  /* 预期输出 */
  expectedOutput: string;
  /* 分配的Agent ID或角色名 */
  assignedAgent: string;
  /* 依赖的前置子任务ID列表 */
  dependencies: string[];
  /* 执行顺序 */
  order: number;
  /* 是否可并行 */
  canParallel: boolean;
}

/* 拆解结果 */
export interface DecompositionResult {
  /* 任务分析说明 */
  analysis: string;
  /* 建议策略 */
  strategy: 'auto' | 'sequential' | 'parallel';
  /* 子任务列表 */
  subTasks: DecomposedSubTask[];
  /* 执行计划说明 */
  executionPlan: string;
}

/**
 * 多格式拆解结果解析器
 * 参照CrewAI Planning Agent的多格式解析策略
 * 解析优先级：JSON代码块 → 直接JSON → AutoGen格式 → 兜底
 * @param response Agent返回的拆解响应文本
 * @returns 结构化的拆解结果
 */
export function parseDecompositionResponse(response: string): DecompositionResult {
  /* 尝试1：提取```json```代码块（参照CrewAI） */
  const jsonBlockMatch = response.match(/```json\s*([\s\S]*?)\s*```/);
  if (jsonBlockMatch) {
    try {
      const parsed = JSON.parse(jsonBlockMatch[1]);
      return validateDecomposition(parsed);
    } catch {
      /* JSON解析失败，继续尝试 */
    }
  }

  /* 尝试2：直接解析整个响应为JSON */
  try {
    const parsed = JSON.parse(response);
    return validateDecomposition(parsed);
  } catch {
    /* 直接JSON解析失败，继续尝试 */
  }

  /* 尝试3：AutoGen格式 "AgentName: TaskDescription"（参照AutoGen） */
  const autoGenResult = parseAutoGenFormat(response);
  if (autoGenResult.subTasks.length > 0) {
    return autoGenResult;
  }

  /* 兜底：整段输出作为单一子任务 */
  return {
    analysis: '无法结构化解析，降级为单一任务',
    strategy: 'sequential',
    subTasks: [{
      id: 'st_1',
      title: '执行任务',
      description: response.slice(0, 500),
      expectedOutput: '完整输出',
      assignedAgent: 'coordinator',
      dependencies: [],
      order: 1,
      canParallel: false,
    }],
    executionPlan: '单一任务执行',
  };
}

/**
 * AutoGen格式解析
 * 参照AutoGen的Planning Agent输出格式："AgentName: TaskDescription"
 * @param response Agent返回的文本
 * @returns 拆解结果
 */
function parseAutoGenFormat(response: string): DecompositionResult {
  const lines = response.split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && l.includes(':'));

  const subTasks: DecomposedSubTask[] = [];
  let order = 1;

  for (const line of lines) {
    /* 跳过看起来像JSON或Markdown标题的行 */
    if (line.startsWith('#') || line.startsWith('{') || line.startsWith('```')) continue;

    const colonIndex = line.indexOf(':');
    const agentPart = line.slice(0, colonIndex).trim();
    const descPart = line.slice(colonIndex + 1).trim();

    /* 验证agentPart看起来像角色名 */
    if (!agentPart || agentPart.length > 50) continue;
    if (descPart.length < 5) continue;

    subTasks.push({
      id: `st_${order}`,
      title: descPart.slice(0, 30),
      description: descPart,
      expectedOutput: '按职责输出',
      assignedAgent: agentPart,
      dependencies: order > 1 ? [`st_${order - 1}`] : [],
      order,
      canParallel: order === 1,
    });
    order++;
  }

  if (subTasks.length === 0) {
    return { analysis: '', strategy: 'sequential', subTasks: [], executionPlan: '' };
  }

  return {
    analysis: `自动解析为${subTasks.length}个子任务（AutoGen格式）`,
    strategy: 'sequential',
    subTasks,
    executionPlan: '按顺序执行',
  };
}

/**
 * 验证和规范化拆解结果
 * 参照CrewAI的输出验证逻辑
 * @param parsed JSON解析后的原始对象
 * @returns 规范化后的拆解结果
 */
function validateDecomposition(parsed: Record<string, unknown>): DecompositionResult {
  const analysis = typeof parsed.analysis === 'string' ? parsed.analysis : '';
  const strategy = validateStrategy(parsed.strategy);
  const executionPlan = typeof parsed.executionPlan === 'string' ? parsed.executionPlan : '';

  const rawSubTasks = Array.isArray(parsed.subTasks) ? parsed.subTasks : [];
  const subTasks: DecomposedSubTask[] = rawSubTasks
    .map((st: unknown, idx: number) => normalizeSubTask(st, idx))
    .filter((st): st is DecomposedSubTask => st !== null);

  /* 如果没有有效的子任务，返回兜底结果 */
  if (subTasks.length === 0) {
    return {
      analysis: analysis || '解析结果无有效子任务',
      strategy: 'sequential',
      subTasks: [{
        id: 'st_1',
        title: '执行任务',
        description: analysis || '请完成指定任务',
        expectedOutput: '完整输出',
        assignedAgent: 'coordinator',
        dependencies: [],
        order: 1,
        canParallel: false,
      }],
      executionPlan: executionPlan || '单一任务执行',
    };
  }

  return { analysis, strategy, subTasks, executionPlan };
}

/**
 * 验证策略值
 * @param value 原始策略值
 * @returns 规范化的策略
 */
function validateStrategy(value: unknown): 'auto' | 'sequential' | 'parallel' {
  if (value === 'auto' || value === 'sequential' || value === 'parallel') {
    return value;
  }
  return 'auto';
}

/**
 * 规范化子任务数据
 * @param st 原始子任务对象
 * @param idx 索引
 * @returns 规范化后的子任务，或null（如果无效）
 */
function normalizeSubTask(st: unknown, idx: number): DecomposedSubTask | null {
  if (!st || typeof st !== 'object') return null;
  const item = st as Record<string, unknown>;

  const description = typeof item.description === 'string' ? item.description : '';
  if (!description) return null;

  return {
    id: typeof item.id === 'string' ? item.id : `st_${idx + 1}`,
    title: typeof item.title === 'string' ? item.title : description.slice(0, 30),
    description,
    expectedOutput: typeof item.expectedOutput === 'string' ? item.expectedOutput : '按职责输出',
    assignedAgent: typeof item.assignedAgent === 'string' ? item.assignedAgent : 'coordinator',
    dependencies: Array.isArray(item.dependencies)
      ? item.dependencies.filter((d: unknown) => typeof d === 'string') as string[]
      : [],
    order: typeof item.order === 'number' ? item.order : idx + 1,
    canParallel: typeof item.canParallel === 'boolean' ? item.canParallel : idx === 0,
  };
}
