// info F41-Edge AI 引擎替换为 AutoPilot：宏工具 agent_step（page-agent MacroTool 模式）
// info 合并反思字段(evaluation/memory/next_goal) + 单一动作(action)
// info action 采用 {toolName: params} pattern：{click: {selector: "#abc123"}} 或 {done: {doneText: "完成"}}
// info F41 改造：elementIndex → selector（#hashID），dispatch 改为调用 AutoPilot RPC（autopilotDomTools 共享函数）
// info action=done 时返回终止标记 __AGENT_STEP_DONE__，由 stopWhen 终止 loop

import type { AnyAgentTool } from '../../../../ai/tools/_shared/toolTypes';
import { aiLogger } from '../../../../logger';
import { agentStepSchema } from './pageActionSchemas';
import type { AgentStepParams } from './pageActionSchemas';

// info done 动作返回的终止标记
export const AGENT_STEP_DONE_MARKER = '__AGENT_STEP_DONE__';

// info 危险动作集合
export const DANGEROUS_ACTIONS = new Set(['click', 'type', 'select', 'press']);
// info 合法动作名集合
const VALID_ACTION_TYPES = new Set([
  'click', 'type', 'scroll', 'select', 'hover', 'press', 'wait', 'screenshot', 'get_element_detail', 'read_content', 'ask_user', 'done', 'switch_tab', 'open_tab', 'close_tab', 'goto',
]);

/**
 * 判断动作是否危险（需审批）
 */
export function isDangerousAction(actionType: string): boolean {
  return DANGEROUS_ACTIONS.has(actionType);
}

/**
 * 安全 JSON 解析（对齐 page-agent safeJsonParse）
 */
function safeJsonParse(input: unknown): unknown {
  if (typeof input === 'string') {
    try { return JSON.parse(input.trim()); } catch { return input; }
  }
  return input;
}

/**
 * 从字符串中提取 JSON（对齐 page-agent retrieveJsonFromString）
 * 使用平衡括号匹配遍历，提取第一个合法的 JSON 对象
 * 避免贪婪正则 ({[\s\S]*}) 在文本混有 {} 时捕获过多
 */
function extractJsonFromString(str: string): string | null {
  let depth = 0;
  let start = -1;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (str[i] === '}') {
      depth--;
      if (depth === 0 && start >= 0) {
        const candidate = str.slice(start, i + 1);
        try {
          JSON.parse(candidate);
          return candidate;
        } catch {
          start = -1;
        }
      }
    }
  }
  return null;
}

/**
 * 从 {toolName: params} 格式提取动作名和参数
 * 支持原始值自动装箱：{"click": "#abc123"} → name='click', params={selector: "#abc123"}
 */
const ACTION_PRIMITIVE_PARAM_MAP: Record<string, string> = {
  click: 'selector',
  type: 'selector',
  scroll: 'direction',
  select: 'selector',
  hover: 'selector',
  press: 'key',
  wait: 'seconds',
  done: 'doneText',
  goto: 'url',
};

function parseAction(action: unknown): { name: string; params: Record<string, unknown> } | null {
  if (!action || typeof action !== 'object') return null;
  const keys = Object.keys(action as Record<string, unknown>);
  if (keys.length !== 1) return null;
  const name = keys[0];
  if (!VALID_ACTION_TYPES.has(name)) return null;
  const value = (action as Record<string, unknown>)[name];
  // info 如果值是对象，直接作为参数；原始值自动装箱为对应字段（selector/key/direction 等）
  if (value !== null && typeof value === 'object') {
    return { name, params: value as Record<string, unknown> };
  }
  const defaultKey = ACTION_PRIMITIVE_PARAM_MAP[name];
  if (defaultKey) {
    aiLogger.info(`[agent_step] 原始值自动装箱: {"${name}": ${JSON.stringify(value)}} → {"${name}": {"${defaultKey}": ${JSON.stringify(value)}}}`);
    return { name, params: { [defaultKey]: value } };
  }
  return { name, params: {} };
}

/**
 * 从模型输出中提取和修正 action（对齐 page-agent autoFixer normalizeResponse）
 * 处理流程（由易到难）：
 * 1. structured action 字段（{toolName: params} 格式）
 * 2. raw 字段直接是 JSON
 * 3. raw 字段含嵌入文本中的 JSON（通用格式）
 * 4. action 是旧版 flat 格式 {type:'click', selector:'#abc'} → 转为 {click: {selector:'#abc'}}
 * 5. 均失败 → 兜底 done
 */
function normalizeResponse(rawParams: AgentStepParams): { name: string; params: Record<string, unknown> } {
  // info Step 1: 优先尝试结构化 action 字段
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let rawAction: any = rawParams?.action;
  if (typeof rawAction === 'string') {
    rawAction = safeJsonParse(rawAction);
  }
  const structuredAction = parseAction(rawAction);
  if (structuredAction) return structuredAction;

  // info Step 2: 旧版 flat 格式 {type:'click', selector:'#abc'} → 转为 {click: {selector:'#abc'}}
  if (rawAction && typeof rawAction === 'object' && !Array.isArray(rawAction)) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const type = (rawAction as any).type;
    if (type && VALID_ACTION_TYPES.has(type)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rest: any = { ...rawAction };
      delete rest.type;
      const converted = { [type]: rest };
      const parsed = parseAction(converted);
      if (parsed) return parsed;
    }
  }

  // info Step 3: 从 raw 字段提取（对齐 page-agent retrieveJsonFromString + safeJsonParse）
  const rawText = rawParams?.raw;
  if (rawText && typeof rawText === 'string') {
    // info 3a: raw 直接是 JSON
    const directJson = safeJsonParse(rawText);
    const parsedDirect = parseAction(directJson);
    if (parsedDirect) return parsedDirect;

    // info 3b: 旧版 flat JSON 也尝试
    if (directJson && typeof directJson === 'object' && !Array.isArray(directJson)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const type = (directJson as any).type;
      if (type && VALID_ACTION_TYPES.has(type)) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const rest: any = { ...directJson };
        delete rest.type;
        const converted = { [type]: rest };
        const parsedFlat = parseAction(converted);
        if (parsedFlat) return parsedFlat;
      }
    }

    // info 3c: raw 文本中嵌入 JSON（用平衡括号提取）
    const extractedJson = extractJsonFromString(rawText);
    if (extractedJson) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const extracted: any = safeJsonParse(extractedJson);
      const parsedExtract = parseAction(extracted);
      if (parsedExtract) return parsedExtract;
      // info 也尝试 flat 转换
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if (extracted && typeof extracted === 'object') {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const type = (extracted as any).type;
        if (type && VALID_ACTION_TYPES.has(type)) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const rest: any = { ...extracted };
          delete rest.type;
          const converted = { [type]: rest };
          const parsedFlat = parseAction(converted);
          if (parsedFlat) return parsedFlat;
        }
      }
    }
  }

  // info Step 4: 全部失败 → 兜底 done
  aiLogger.warn(`[agent_step] 所有格式解析失败，兜底为 done`);
  return { name: 'done', params: { doneText: '动作解析失败，请重新描述任务', success: false } };
}

/**
 * 记录反思字段到日志
 */
function logReflection(params: AgentStepParams): void {
  const lines: string[] = [];
  if (params.evaluation_previous_goal) lines.push(`✅ ${params.evaluation_previous_goal}`);
  if (params.memory) lines.push(`💾 ${params.memory}`);
  if (params.next_goal) lines.push(`🎯 ${params.next_goal}`);
  if (lines.length > 0) {
    aiLogger.info(`[agent_step] 反思:\n${lines.join('\n')}`);
  }
}

// info agent_step 宏工具
const agentStepTool: AnyAgentTool<AgentStepParams> = {
  name: 'agent_step',
  description:
    '每步调用此工具输出上一步评估、记忆、本步目标和动作。' +
    '可用动作名：click/type/scroll/select/hover/press/wait/screenshot/get_element_detail/read_content/ask_user/done/switch_tab/open_tab/close_tab/goto。' +
    '元素通过快照中的 #hashID 定位（如 {"click": {"selector": "#abc123"}}），CSS 选择器仅作回退。' +
    '动作格式（任选其一，handler 自动识别）：\n' +
    '1) raw 字段：输出任意文本（含 {actionName: params} JSON），handler 自动提取\n' +
    '2) action 字段：{toolName: {params}} 格式，如 {"click": {"selector": "#abc123"}}\n' +
    '3) action 字段：旧版 flat 格式，如 {"type": "click", "selector": "#abc123"}\n' +
    'dangerous 动作(click/type/select/press)需审批。任务完成、卡住时调 done 结束。',
  parameters: agentStepSchema,
  // info 宏工具本身不需要审批（只读，只做 action 分发），但内部 dispatch 到的 click/type 等
  // info 危险动作会触发自己的审批（needsApprovalInput 按 action 内容判定）
  forceApproval: false,
  // info 条件审批：按 action 的 name 判断（支持 structured action + raw 字段 + flat 旧格式）
  needsApprovalInput: (input) => {
    const inp = input as Record<string, unknown>;
    // info 优先解析 structured action
    const parsed = parseAction(inp.action);
    if (parsed) return isDangerousAction(parsed.name);
    // info 容错：旧 flat 格式 {type: 'click', ...}
    if (inp.action && typeof inp.action === 'object') {
      const type = (inp.action as Record<string, unknown>).type as string | undefined;
      if (type && VALID_ACTION_TYPES.has(type)) {
        return isDangerousAction(type);
      }
    }
    // info 从 raw 字段分析
    const raw = inp.raw as string | undefined;
    if (raw) {
      if (raw.includes('"click"') || raw.includes('"type"') || raw.includes('"select"') || raw.includes('"press"')) return true;
      if (raw.includes('"done"') || raw.includes('"scroll"') || raw.includes('"screenshot"') || raw.includes('"wait"') || raw.includes('"hover"') || raw.includes('"get_element_detail"') || raw.includes('"read_content"') || raw.includes('"ask_user"') || raw.includes('"goto"')) return false;
    }
    return true; // info 默认保守审批
  },
  category: 'browser',
  execute: async (rawParams: AgentStepParams) => {
    // info F41 重构：agent_step 仅提取动作并提交，不再实际执行
    // info 实际执行由 edgePageAgent TOOL_DISPATCH 统一完成（含 runWithRequestContext 上下文）
    logReflection(rawParams);

    const { name, params } = normalizeResponse(rawParams);

    aiLogger.info(`[agent_step] 动作已提取: ${name}`);

    // info 回传反思字段给 LLM（供下一轮参考）
    const reflectionParts: string[] = [];
    if (rawParams.evaluation_previous_goal) reflectionParts.push(`评估上一步：${rawParams.evaluation_previous_goal}`);
    if (rawParams.memory) reflectionParts.push(`记忆：${rawParams.memory}`);
    if (rawParams.next_goal) reflectionParts.push(`本步目标：${rawParams.next_goal}`);
    const reflectionText = reflectionParts.length > 0
      ? `【上一步反思】\n${reflectionParts.join('\n')}\n\n`
      : '';

    // info 返回动作摘要（避免 LLM 看到"webContents 不可用"等上下文缺失的错误）
    const paramsSummary = Object.entries(params)
      .map(([k, v]) => `${k}=${String(v).slice(0, 80)}`)
      .join(', ');
    return `${reflectionText}动作「${name}(${paramsSummary})」已提交执行，等待结果。`;
  },
};

export const agentStepToolDef = agentStepTool as AnyAgentTool;
