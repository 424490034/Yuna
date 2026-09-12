/**
 * teamPeerCore — 团队专家间通信纯核心（洋葱圈 Core 层）
 * 参考 Yuna teamPeerRequestTool/teamEscalateToLead/teamReplyToPeer：
 * 本项目团队编排为同步 completion 模型（无异步任务队列），peer 通信采用同步直答语义：
 * - request_from_peer：专家向另一专家发起问题，目标专家小轮次 completion 直接回答
 * - escalate_to_lead：专家向 lead 上报阻塞/需要决策，lead 小轮次 completion 给出裁决
 * - reply_to_peer 在同步语义下退化为 request 的答案文本（无需独立工具）
 */

import type { IdeTeamExpert } from './ideTeamOrchestrator';

/** 同步专家 completion 抽象（由编排器注入，避免 Core 层依赖 Service） */
export type PeerCompletionFn = (expert: IdeTeamExpert, prompt: string) => Promise<string | null>;

/** peer 请求入参归一化结果 */
export type NormalizedPeerRequest = {
  ok: boolean;
  askExpertId: string;
  question: string;
  context: string;
  error?: string;
};

/** 归一化 peer 请求参数（宽松字段读取） */
export function normalizePeerRequestArgs(raw: Record<string, unknown>): NormalizedPeerRequest {
  // info 目标专家 id 三名兼容：askExpertId（现名）/ targetExpertId（Async 语义名）/ expertId（旧别名）
  const askExpertId = String(
    raw.askExpertId ?? raw.targetExpertId ?? raw.expertId ?? '',
  ).trim();
  const question = String(raw.question ?? '').trim();
  if (!askExpertId) {
    return {
      ok: false,
      askExpertId: '',
      question: '',
      context: '',
      error: 'request_from_peer requires askExpertId (target expert id).',
    };
  }
  if (!question) {
    return {
      ok: false,
      askExpertId,
      question: '',
      context: '',
      error: 'request_from_peer requires question.',
    };
  }
  return {
    ok: true,
    askExpertId,
    question,
    context: String(raw.context ?? '').trim(),
  };
}

/**
 * 构造 peer 请求的目标专家 prompt（带角色边界：只回答问题不做文件改动）
 * ownTask 注入目标专家自身任务上下文（结合自身任务作答）
 */
export function buildPeerAnswerPrompt(params: {
  fromExpertName: string;
  question: string;
  context: string;
  ownTask?: string;
}): string {
  return (
    `【同事咨询】来自专家「${params.fromExpertName}」，需要你结合当前工作进展作答。\n` +
    (params.ownTask ? `【你当前的任务】\n${params.ownTask}\n\n` : '') +
    (params.context ? `【相关上下文】\n${params.context}\n\n` : '') +
    `【问题】\n${params.question}\n\n` +
    '请基于你当前掌握的信息给出简明的回答（含结论、依据与建议）；' +
    '尚不确定时明确说明缺失信息或给出可用的假设，不要执行文件修改。'
  );
}

/** 构造 escalate 的 lead 裁决 prompt（lead 只做决策仲裁，不代替执行） */
export function buildEscalateAnswerPrompt(params: {
  fromExpertName: string;
  blocker: string;
  question: string;
  context: string;
}): string {
  return (
    `【专家升级上报】来自「${params.fromExpertName}」，该专家在执行中遇到需要你决策的事项。\n` +
    (params.context ? `【相关上下文】\n${params.context}\n\n` : '') +
    `【阻塞事项】\n${params.blocker}\n\n【上报问题】\n${params.question}\n\n` +
    '请给出明确裁决或建议（二选一式回答优先），不要执行文件修改；回答保持简洁（≤300 字）。'
  );
}

/** 工具结果文本封装 */
export function formatPeerAnswer(answer: string | null, targetName: string): string {
  if (!answer || !answer.trim()) {
    return `（专家「${targetName}」暂时无法回应，请基于现有信息继续或稍后重试。）`;
  }
  return `【来自 ${targetName} 的回答】\n${answer.trim()}`;
}
