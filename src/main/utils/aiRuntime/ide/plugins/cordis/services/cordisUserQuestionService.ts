/**
 * cordisUserQuestionService — cordis `ctx.userQuestions` 服务（宿主实现）。
 *
 * 职责：
 *   1. 对外暴露 DSH 兼容提问面：`ask(request)`
 *   2. 先做与官方实现同口径的入参校验（空问题 / intent 失配 / 取消信号）
 *   3. 派发 `user-questions/request` 瀑布交给插件应答器；无插件认领时回落宿主问答门
 *
 * 约束：
 *   - 宿主侧真正弹窗由调用方注入（answerer），本模块不直接依赖聊天管线
 *   - 无应答器或应答器抛错一律报 NO_PROVIDER（fail-loud，不静默返回空答案）
 *   - 取消语义优先：信号已中止直接抛 ASK_ABORTED
 */

/** 单个提问选项 */
export interface CordisUserQuestionOption {
  /** 用户可见标签 */
  label: string;
  /** 补充说明 */
  description?: string;
}

/** 本地化展示文案（en 必填，可携带其他语言键） */
export interface CordisLocalizedText {
  /** 英文原文（必填） */
  en: string;
  /** 其他语言文本 */
  [locale: string]: string;
}

/** 展示意图（计划评审或审批卡） */
export type CordisUserQuestionIntent =
  | {
      /** 意图类型：计划评审 */
      kind: 'plan-review';
      /** 表示通过的选项标签 */
      approve: string;
      /** 被评审计划对应的工具调用 id */
      callId?: string;
    }
  | {
      /** 意图类型：审批决策（固定动作、无自由文本） */
      kind: 'approval';
      /** 允许选项标签 */
      approve: string;
      /** 拒绝选项标签 */
      reject: string;
      /** 可记住的长期选项对（存在表示可持久化） */
      remember?: { approve: string; reject: string };
      /** 主体元数据（名称与可选图标） */
      subject?: { name: string; icon?: string };
      /** 本地化问题与范围文案 */
      display?: {
        /** 问题与范围正文 */
        question: CordisLocalizedText;
        /** 补充范围说明 */
        detail?: CordisLocalizedText;
        /** 允许按钮文案 */
        approve?: CordisLocalizedText;
      };
    };

/** 单个提问 */
export interface CordisUserQuestionItem {
  /** 问题 id（答案解析时回显） */
  id: string;
  /** 问题正文 */
  question: string;
  /** 补充详情 */
  detail?: string;
  /** 分组标题 */
  header?: string;
  /** 选项列表 */
  options?: CordisUserQuestionOption[];
  /** 是否多选 */
  multiSelect?: boolean;
  /** 展示意图 */
  intent?: CordisUserQuestionIntent;
}

/** 单题答案 */
export interface CordisUserQuestionAnswerItem {
  /** 对应问题 id */
  id: string;
  /** 选中的选项标签 */
  selected: string[];
  /** 自定义输入 */
  custom?: string;
}

/** 用户答案 */
export interface CordisUserQuestionAnswer {
  /** 逐题答案 */
  answers: CordisUserQuestionAnswerItem[];
}

/** 提问请求 */
export interface CordisUserQuestionRequest {
  /** 待提问列表 */
  questions: CordisUserQuestionItem[];
  /** 发起方代理（存在时要求是当前活动会话） */
  agent?: unknown;
  /** 取消信号 */
  signal?: AbortSignal;
}

/** 宿主问答门应答器（IDE 渲染层弹窗桥接） */
export type CordisUserQuestionAnswerer = (
  request: CordisUserQuestionRequest,
) => Promise<CordisUserQuestionAnswer> | CordisUserQuestionAnswer;

/** 提问服务错误（带稳定错误码） */
export class CordisUserQuestionError extends Error {
  /** 稳定错误码 */
  readonly code: string;

  /**
   * 构造错误
   *
   * @param message 错误说明
   * @param code 错误码
   */
  constructor(message: string, code: string) {
    super(message);
    this.name = 'CordisUserQuestionError';
    this.code = code;
  }
}

import { getSharedPluginState } from '../../sharedPluginState';

/** 模块级宿主问答门应答器（跨 chunk 共享单例） */
const userQuestionState = getSharedPluginState('cordisUserQuestionService.state', () => ({
  hostAnswerer: null as CordisUserQuestionAnswerer | null,
}));

/**
 * 配置宿主问答门应答器
 *
 * @param answerer 应答器；null 表示移除（回到无提供者）
 */
export function configureCordisUserQuestionAnswerer(
  answerer: CordisUserQuestionAnswerer | null,
): void {
  userQuestionState.hostAnswerer = answerer;
}

/** userQuestions 服务对象形状 */
export interface CordisUserQuestionService {
  /** 向用户提问并等待答案 */
  ask(request: CordisUserQuestionRequest): Promise<CordisUserQuestionAnswer>;
}

/** cordis 事件派发的最小结构契约 */
export interface CordisQuestionsContext {
  /** 瀑布式派发（最后一位为最内层 next） */
  waterfall: (name: string, ...args: unknown[]) => unknown;
}

/**
 * 判断是否为合法答案形状
 *
 * @param value 待判定值
 * @returns 是否合法
 */
function isAnswer(value: unknown): value is CordisUserQuestionAnswer {
  if (!value || typeof value !== 'object') {
    return false;
  }
  return Array.isArray((value as { answers?: unknown }).answers);
}

/**
 * 校验提问入参（与官方实现同口径）
 *
 * @param request 提问请求
 */
function validateRequest(request: CordisUserQuestionRequest): void {
  if (request.signal?.aborted) {
    throw new CordisUserQuestionError('ask_user_question was aborted before the user answered', 'ASK_ABORTED');
  }
  if (!Array.isArray(request.questions) || request.questions.length === 0) {
    throw new CordisUserQuestionError('ask_user_question requires at least one question', 'EMPTY_QUESTIONS');
  }
  for (const question of request.questions) {
    const intent = question.intent;
    if (!intent) {
      continue;
    }
    // info 与官方同口径：审批意图校验 approve/reject/remember 全部动作标签；
    //      计划评审仅校验 approve 标签
    const labels =
      intent.kind === 'approval'
        ? [
            intent.approve,
            intent.reject,
            ...(intent.remember ? [intent.remember.approve, intent.remember.reject] : []),
          ]
        : [intent.approve];
    const options = question.options ?? [];
    const unoffered = labels.find(
      (label) => !options.some((option) => option.label === label),
    );
    if (unoffered !== undefined) {
      if (intent.kind === 'plan-review') {
        throw new CordisUserQuestionError(
          `question ${question.id} declares intent ${intent.kind} whose approve label `
            + `${JSON.stringify(intent.approve)} names none of its options`,
          'BAD_INTENT',
        );
      }
      throw new CordisUserQuestionError(
        `question ${question.id} declares intent ${intent.kind} whose action label `
          + `${JSON.stringify(unoffered)} names none of its options`,
        'BAD_INTENT',
      );
    }
    if (question.detail === undefined) {
      const detail =
        intent.kind === 'approval' ? 'scope detail it requires' : 'detail it reviews';
      throw new CordisUserQuestionError(
        `question ${question.id} declares intent ${intent.kind} without the ${detail}`,
        'BAD_INTENT',
      );
    }
    if (intent.kind === 'approval') {
      if (request.questions.length !== 1) {
        throw new CordisUserQuestionError(
          `approval presentation requires one question; received ${request.questions.length}`,
          'BAD_INTENT',
        );
      }
      if (question.multiSelect === true) {
        throw new CordisUserQuestionError(
          `approval question ${question.id} does not support multiSelect`,
          'BAD_INTENT',
        );
      }
      if (new Set(labels).size !== labels.length) {
        throw new CordisUserQuestionError(
          `approval question ${question.id} requires distinct action labels; received ${JSON.stringify(labels)}`,
          'BAD_INTENT',
        );
      }
      if (options.length !== labels.length) {
        throw new CordisUserQuestionError(
          `approval question ${question.id} requires ${labels.length} options matching its actions; received ${options.length}`,
          'BAD_INTENT',
        );
      }
    }
  }
}

/**
 * 创建 userQuestions 服务实例
 *
 * @param ctx cordis 根 Context（派发 user-questions/request 瀑布）
 * @returns 服务对象
 */
export function createCordisUserQuestionService(
  ctx: CordisQuestionsContext,
): CordisUserQuestionService {
  return {
    async ask(request: CordisUserQuestionRequest): Promise<CordisUserQuestionAnswer> {
      validateRequest(request);
      let fromPlugins: unknown;
      try {
        // info 终端 next 返回 undefined：无插件认领时据此回落宿主问答门
        fromPlugins = await ctx.waterfall(
          'user-questions/request',
          request,
          () => Promise.resolve(undefined),
        );
      } catch (error) {
        // info 插件应答器缺陷按未认领处理，交给宿主门兜底
        fromPlugins = undefined;
        void error;
      }
      if (isAnswer(fromPlugins)) {
        return fromPlugins;
      }
      if (!userQuestionState.hostAnswerer) {
        throw new CordisUserQuestionError(
          'no user-questions answerer accepted the request',
          'NO_PROVIDER',
        );
      }
      try {
        const answer = await userQuestionState.hostAnswerer(request);
        if (!isAnswer(answer)) {
          throw new CordisUserQuestionError('user-questions answerer returned an invalid answer', 'BAD_ANSWER');
        }
        return answer;
      } catch (error) {
        if (error instanceof CordisUserQuestionError) {
          throw error;
        }
        if (request.signal?.aborted) {
          throw new CordisUserQuestionError(
            'ask_user_question was aborted before the user answered',
            'ASK_ABORTED',
          );
        }
        throw new CordisUserQuestionError(
          error instanceof Error ? error.message : 'user-questions answerer failed',
          'NO_PROVIDER',
        );
      }
    },
  };
}

/**
 * 清空宿主应答器（运行时关闭时调用）
 */
export function resetCordisUserQuestionAnswerer(): void {
  userQuestionState.hostAnswerer = null;
}
