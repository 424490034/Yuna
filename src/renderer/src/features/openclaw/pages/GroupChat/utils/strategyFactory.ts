/**
 * 编排策略工厂
 * 参照agentUniverse的PatternFactory + AutoGen的SelectorGroupChat
 * 可注册/可扩展的编排策略，支持运行时热切换
 */

import { getGroupChatManager } from './groupChatManager';

/* 策略接口 */
export interface IOrchestrationStrategy {
  /* 策略名称 */
  readonly name: string;
  /* 策略显示名称 */
  readonly displayName: string;
  /* 策略描述 */
  readonly description: string;
  /* 策略图标 */
  readonly icon: string;
  /* 是否支持运行时切换 */
  readonly supportsHotSwitch: boolean;
  /**
   * 选择下一个执行的Agent
   * 参照AutoGen的SelectorGroupChat.select_next_speaker
   * 参照LangGraph的并行节点执行模式，返回数组支持并行派发
   * @param readyTaskIds 就绪的子任务ID列表
   * @param recentMessages 最近消息列表
   * @returns 选中的Agent和子任务列表（并行策略返回多个，顺序策略返回一个）
   */
  selectNext(
    readyTaskIds: Array<{ subTaskId: string; agentId: string; order: number }>,
    recentMessages: Array<{ senderType: string; content: string; mentionAgentIds: string[]; agentId?: string }>,
  ): Array<{ agentId: string; subTaskId: string }>;
  /**
   * 是否可切换到新策略
   * @param newStrategyName 新策略名称
   * @returns 是否可以切换
   */
  canSwitchTo(newStrategyName: string): boolean;
}

/**
 * 顺序执行策略
 * 参照CrewAI的Sequential Process
 */
class SequentialStrategy implements IOrchestrationStrategy {
  readonly name = 'sequential';
  readonly displayName = '顺序执行';
  readonly description = '子任务按顺序依次执行';
  readonly icon = '📋';
  readonly supportsHotSwitch = true;

  selectNext(
    readyTaskIds: Array<{ subTaskId: string; agentId: string; order: number }>,
    _recentMessages: Array<{ senderType: string; content: string; mentionAgentIds: string[]; agentId?: string }>,
  ): Array<{ agentId: string; subTaskId: string }> {
    if (readyTaskIds.length === 0) return [];
    const sorted = [...readyTaskIds].sort((a, b) => a.order - b.order);
    return [{ agentId: sorted[0].agentId, subTaskId: sorted[0].subTaskId }];
  }

  canSwitchTo(_newStrategyName: string): boolean {
    return true;
  }
}

/**
 * 并行执行策略
 * 参照CrewAI的并行模式
 */
class ParallelStrategy implements IOrchestrationStrategy {
  readonly name = 'parallel';
  readonly displayName = '并行执行';
  readonly description = '子任务间无依赖，可并行执行';
  readonly icon = '⚡';
  readonly supportsHotSwitch = true;

  selectNext(
    readyTaskIds: Array<{ subTaskId: string; agentId: string; order: number }>,
    _recentMessages: Array<{ senderType: string; content: string; mentionAgentIds: string[]; agentId?: string }>,
  ): Array<{ agentId: string; subTaskId: string }> {
    /* 参照LangGraph的并行节点执行模式，返回所有就绪任务 */
    return readyTaskIds.map((t) => ({ agentId: t.agentId, subTaskId: t.subTaskId }));
  }

  canSwitchTo(_newStrategyName: string): boolean {
    return true;
  }
}

/**
 * 自动编排策略
 * 参照AutoGen的SelectorGroupChat动态选择 + CrewAI的Hierarchical Process
 * 增强功能：@提及强制响应 + 发言频率均衡 + 任务相关性匹配
 */
class AutoStrategy implements IOrchestrationStrategy {
  readonly name = 'auto';
  readonly displayName = '自动编排';
  readonly description = '系统根据任务依赖关系自动选择最优执行顺序';
  readonly icon = '🤖';
  readonly supportsHotSwitch = true;

  selectNext(
    readyTaskIds: Array<{ subTaskId: string; agentId: string; order: number }>,
    recentMessages: Array<{ senderType: string; content: string; mentionAgentIds: string[]; agentId?: string }>,
  ): Array<{ agentId: string; subTaskId: string }> {
    if (readyTaskIds.length === 0) return [];

    /* 优先级1：被@提及的Agent（参照AutoGen的mention检测，强制响应） */
    const lastUserMsg = recentMessages
      .filter((m) => m.senderType === 'user')
      .pop();
    if (lastUserMsg?.mentionAgentIds.length) {
      const mentioned = readyTaskIds.find(
        (t) => lastUserMsg.mentionAgentIds.includes(t.agentId),
      );
      if (mentioned) {
        return [{ agentId: mentioned.agentId, subTaskId: mentioned.subTaskId }];
      }
    }

    /* 优先级2：发言频率均衡（参照AutoGen的轮询机制，最近发言少的Agent优先） */
    const agentSpeakCounts = new Map<string, number>();
    for (const msg of recentMessages.slice(-20)) {
      if (msg.agentId) {
        agentSpeakCounts.set(msg.agentId, (agentSpeakCounts.get(msg.agentId) ?? 0) + 1);
      }
    }
    /* 找到发言次数最少的就绪Agent */
    const sortedByFrequency = [...readyTaskIds].sort((a, b) => {
      const countA = agentSpeakCounts.get(a.agentId) ?? 0;
      const countB = agentSpeakCounts.get(b.agentId) ?? 0;
      if (countA !== countB) return countA - countB;
      return a.order - b.order;
    });

    /* 优先级3：如果只有一个就绪任务，直接返回 */
    if (sortedByFrequency.length === 1) {
      return [{ agentId: sortedByFrequency[0].agentId, subTaskId: sortedByFrequency[0].subTaskId }];
    }

    /* 优先级4：多个就绪任务时，综合考虑频率均衡和执行顺序 */
    const leastSpokenCount = agentSpeakCounts.get(sortedByFrequency[0].agentId) ?? 0;
    const leastSpokenCandidates = sortedByFrequency.filter(
      (t) => (agentSpeakCounts.get(t.agentId) ?? 0) <= leastSpokenCount + 1,
    );
    /* 在发言次数相近的候选中，选择order最小的 */
    leastSpokenCandidates.sort((a, b) => a.order - b.order);
    return [{ agentId: leastSpokenCandidates[0].agentId, subTaskId: leastSpokenCandidates[0].subTaskId }];
  }

  canSwitchTo(newStrategyName: string): boolean {
    return ['sequential', 'parallel', 'manual'].includes(newStrategyName);
  }
}

/**
 * 手动执行策略
 * 用户手动分配和触发子任务
 */
class ManualStrategy implements IOrchestrationStrategy {
  readonly name = 'manual';
  readonly displayName = '手动执行';
  readonly description = '用户手动分配和触发子任务';
  readonly icon = '👤';
  readonly supportsHotSwitch = true;

  selectNext(
    _readyTaskIds: Array<{ subTaskId: string; agentId: string; order: number }>,
    _recentMessages: Array<{ senderType: string; content: string; mentionAgentIds: string[]; agentId?: string }>,
  ): Array<{ agentId: string; subTaskId: string }> {
    /* 手动模式不自动选择 */
    return [];
  }

  canSwitchTo(newStrategyName: string): boolean {
    return ['sequential', 'parallel', 'auto'].includes(newStrategyName);
  }
}

/**
 * 编排策略工厂
 * 参照agentUniverse的PatternFactory
 * 支持注册自定义策略和创建策略实例
 */
export class StrategyFactory {
  /* 策略工厂Map */
  private static factories: Map<string, () => IOrchestrationStrategy> = new Map();

  /**
   * 注册策略
   * 参照agentUniverse的PatternFactory.register
   * @param name 策略名称
   * @param factory 策略工厂函数
   */
  static register(name: string, factory: () => IOrchestrationStrategy): void {
    StrategyFactory.factories.set(name, factory);
  }

  /**
   * 创建策略实例
   * 参照agentUniverse的PatternFactory.create
   * @param name 策略名称
   * @returns 策略实例
   */
  static create(name: string): IOrchestrationStrategy {
    const resolvedName = getGroupChatManager().resolveStrategy(name);
    if (!resolvedName) throw new Error(`Unknown strategy: ${name}`);
    const factory = StrategyFactory.factories.get(resolvedName);
    if (!factory) throw new Error(`Unknown strategy: ${name}`);
    return factory();
  }

  /**
   * 获取所有已注册策略名称
   * @returns 策略名称列表
   */
  static getRegisteredNames(): string[] {
    return Array.from(StrategyFactory.factories.keys());
  }

  /**
   * 检查策略是否已注册
   * @param name 策略名称
   * @returns 是否已注册
   */
  static has(name: string): boolean {
    return StrategyFactory.factories.has(name);
  }
}

/* 注册内置策略 */
StrategyFactory.register('sequential', () => new SequentialStrategy());
StrategyFactory.register('parallel', () => new ParallelStrategy());
StrategyFactory.register('auto', () => new AutoStrategy());
StrategyFactory.register('manual', () => new ManualStrategy());

/**
 * 终止条件检测器
 * 参照AutoGen的TerminationCondition（MaxMessageTermination + TextMentionTermination + TimeoutTermination）
 */
export class TerminationChecker {
  /* 最大消息数 */
  private maxMessages: number;
  /* 终止关键词 */
  private keywords: string[];
  /* 最大轮数 */
  private maxRounds: number;
  /* 超时时间(ms) */
  private timeoutMs: number;
  /* 开始时间戳 */
  private startTime: number;
  /* 最大无进展轮数（参照AutoGen的stagnation检测） */
  private maxStagnationRounds: number;
  /* 上一轮的消息数 */
  private lastRoundMessageCount: number;
  /* 无进展轮数计数 */
  private stagnationCount: number;

  constructor(options: {
    maxMessages?: number;
    keywords?: string[];
    maxRounds?: number;
    timeoutMs?: number;
    maxStagnationRounds?: number;
  } = {}) {
    this.maxMessages = options.maxMessages ?? 100;
    this.keywords = options.keywords ?? ['## 完成总结', '任务已完成', 'TASK_COMPLETE'];
    this.maxRounds = options.maxRounds ?? 20;
    this.timeoutMs = options.timeoutMs ?? 30 * 60 * 1000;
    this.maxStagnationRounds = options.maxStagnationRounds ?? 5;
    this.startTime = Date.now();
    this.lastRoundMessageCount = 0;
    this.stagnationCount = 0;
  }

  /**
   * 重置计时器
   */
  resetTimer(): void {
    this.startTime = Date.now();
    this.lastRoundMessageCount = 0;
    this.stagnationCount = 0;
  }

  /**
   * 检查是否应终止
   * 参照AutoGen的TerminationCondition.should_terminate
   * @param messageCount 当前消息数
   * @param lastContent 最后一条消息内容
   * @param round 当前轮数
   * @returns 终止结果（含是否终止和原因）
   */
  shouldTerminate(messageCount: number, lastContent: string, round: number): TerminationResult {
    /* 条件1：超过最大消息数（参照AutoGen MaxMessageTermination） */
    if (messageCount >= this.maxMessages) {
      return { shouldTerminate: true, reason: 'max_messages', detail: `消息数(${messageCount})达到上限(${this.maxMessages})` };
    }
    /* 条件2：检测终止关键词（参照AutoGen TextMentionTermination） */
    const matchedKeyword = this.keywords.find((kw) => lastContent.includes(kw));
    if (matchedKeyword) {
      return { shouldTerminate: true, reason: 'keyword', detail: `检测到终止关键词: ${matchedKeyword}` };
    }
    /* 条件3：超过最大轮数 */
    if (round >= this.maxRounds) {
      return { shouldTerminate: true, reason: 'max_rounds', detail: `轮数(${round})达到上限(${this.maxRounds})` };
    }
    /* 条件4：超时（参照AutoGen TimeoutTermination） */
    if (Date.now() - this.startTime > this.timeoutMs) {
      return { shouldTerminate: true, reason: 'timeout', detail: `执行超时(${this.timeoutMs}ms)` };
    }
    /* 条件5：无进展检测（参照AutoGen stagnation检测） */
    if (messageCount === this.lastRoundMessageCount) {
      this.stagnationCount++;
      if (this.stagnationCount >= this.maxStagnationRounds) {
        return { shouldTerminate: true, reason: 'stagnation', detail: `连续${this.stagnationCount}轮无新消息` };
      }
    } else {
      this.stagnationCount = 0;
    }
    this.lastRoundMessageCount = messageCount;
    return { shouldTerminate: false, reason: null, detail: null };
  }
}

/* 终止条件检测结果 */
export interface TerminationResult {
  /* 是否应终止 */
  shouldTerminate: boolean;
  /* 终止原因 */
  reason: 'max_messages' | 'keyword' | 'max_rounds' | 'timeout' | 'stagnation' | null;
  /* 详细信息 */
  detail: string | null;
}
