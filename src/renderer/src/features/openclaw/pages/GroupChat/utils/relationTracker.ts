/**
 * 关系事件推断器
 * 参照agents-uni/chat的RelTracker
 * 从Agent消息中推断赞同/分歧/协作/共识关系事件
 */

/* 关系事件类型 */
export type RelationEventType = 'agree' | 'disagree' | 'collaborate' | 'consensus';

/* 关系事件 */
export interface RelationEvent {
  /* 事件类型 */
  type: RelationEventType;
  /* 来源Agent ID */
  from: string;
  /* 目标Agent ID或角色ID */
  to: string;
  /* 时间戳 */
  timestamp: number;
  /* 关联的消息ID */
  messageId: string | null;
}

/* 赞同模式正则 */
const AGREE_PATTERNS = /我(同意|赞同|认可|支持)|agree|correct|good point|exactly|right/i;

/* 分歧模式正则 */
const DISAGREE_PATTERNS = /我(不同意|反对|有异议)|disagree|however|but i think|i think differently/i;

/* 协作模式正则 */
const COLLABORATE_PATTERNS = /基于.*的(结果|输出|方案)|根据.*的分析|参考.*的建议|在.*基础上/i;

/* 共识模式正则 */
const CONSENSUS_PATTERNS = /我们达成(共识|一致)|大家都(同意|认可)|consensus reached/i;

/**
 * 关系事件推断器
 * 参照agents-uni/chat的RelTracker
 * 从Agent消息中推断关系事件
 */
export class RelationTracker {
  /* 推断出的事件列表 */
  private events: RelationEvent[] = [];

  /* 最大事件缓存数量 */
  private readonly maxEvents: number;

  constructor(maxEvents: number = 500) {
    this.maxEvents = maxEvents;
  }

  /**
   * 从Agent消息中推断关系事件
   * 参照agents-uni/chat的RelTracker.inferRelations
   * @param agentId 发送消息的Agent ID
   * @param content 消息内容
   * @param targetId 目标Agent/角色ID（如被回复或被提及的）
   * @param messageId 消息ID
   * @returns 推断出的关系事件，或null
   */
  inferFromMessage(
    agentId: string,
    content: string,
    targetId: string | null,
    messageId: string | null,
  ): RelationEvent | null {
    if (!targetId) return null;

    /* 检测共识 */
    if (CONSENSUS_PATTERNS.test(content)) {
      return this.addEvent({
        type: 'consensus',
        from: agentId,
        to: targetId,
        timestamp: Date.now(),
        messageId,
      });
    }

    /* 检测赞同 */
    if (AGREE_PATTERNS.test(content)) {
      return this.addEvent({
        type: 'agree',
        from: agentId,
        to: targetId,
        timestamp: Date.now(),
        messageId,
      });
    }

    /* 检测分歧 */
    if (DISAGREE_PATTERNS.test(content)) {
      return this.addEvent({
        type: 'disagree',
        from: agentId,
        to: targetId,
        timestamp: Date.now(),
        messageId,
      });
    }

    /* 检测协作 */
    if (COLLABORATE_PATTERNS.test(content)) {
      return this.addEvent({
        type: 'collaborate',
        from: agentId,
        to: targetId,
        timestamp: Date.now(),
        messageId,
      });
    }

    return null;
  }

  /**
   * 添加事件到列表
   * @param event 关系事件
   * @returns 添加的事件
   */
  private addEvent(event: RelationEvent): RelationEvent {
    this.events.push(event);
    /* LRU淘汰 */
    if (this.events.length > this.maxEvents) {
      this.events.shift();
    }
    return event;
  }

  /**
   * 获取指定Agent的关系事件
   * @param agentId Agent ID
   * @returns 与该Agent相关的关系事件列表
   */
  getEventsByAgent(agentId: string): RelationEvent[] {
    return this.events.filter(
      (e) => e.from === agentId || e.to === agentId,
    );
  }

  /**
   * 获取两个Agent之间的关系事件
   * @param agentIdA Agent A
   * @param agentIdB Agent B
   * @returns 两个Agent之间的关系事件列表
   */
  getEventsBetween(agentIdA: string, agentIdB: string): RelationEvent[] {
    return this.events.filter(
      (e) => (e.from === agentIdA && e.to === agentIdB) ||
             (e.from === agentIdB && e.to === agentIdA),
    );
  }

  /**
   * 获取所有事件
   * @returns 事件列表
   */
  getAllEvents(): RelationEvent[] {
    return [...this.events];
  }

  /**
   * 统计关系类型
   * @returns 各类型事件数量
   */
  getEventCounts(): Record<RelationEventType, number> {
    return {
      agree: this.events.filter((e) => e.type === 'agree').length,
      disagree: this.events.filter((e) => e.type === 'disagree').length,
      collaborate: this.events.filter((e) => e.type === 'collaborate').length,
      consensus: this.events.filter((e) => e.type === 'consensus').length,
    };
  }

  /**
   * 清空事件列表
   */
  clear(): void {
    this.events = [];
  }
}

/* 全局关系追踪器实例 */
let globalTracker: RelationTracker | null = null;

/**
 * 获取全局关系追踪器
 * @returns RelationTracker实例
 */
export function getRelationTracker(): RelationTracker {
  if (!globalTracker) {
    globalTracker = new RelationTracker();
  }
  return globalTracker;
}

/**
 * 销毁全局关系追踪器
 */
export function disposeRelationTracker(): void {
  if (globalTracker) {
    globalTracker.clear();
    globalTracker = null;
  }
}
