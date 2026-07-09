/**
 * 关系事件推断器
 * 参照agents-uni/chat的RelTracker
 * 从Agent消息中推断赞同/分歧/协作/共识关系事件
 */

/* 关系事件类型 */
export type RelationEventType =
  | 'agreement'
  | 'disagreement'
  | 'collaboration'
  | 'consensus'
  | 'correction'
  | 'acknowledgment';

/* 关系事件 */
export interface RelationEvent {
  /* 事件唯一ID */
  id: string;
  /* 事件类型 */
  type: RelationEventType;
  /* 源角色ID */
  fromRoleId: string;
  /* 目标角色ID */
  toRoleId: string;
  /* 房间ID */
  roomId: string;
  /* 关联消息ID */
  messageId: string;
  /* 置信度(0-1) */
  confidence: number;
  /* 推断依据关键词 */
  evidence: string;
  /* 时间戳 */
  timestamp: number;
}

/* 关系类型显示配置 */
export const RELATION_EVENT_CONFIG: Record<RelationEventType, { label: string; icon: string; color: string }> = {
  agreement: { label: '赞同', icon: '👍', color: '#10B981' },
  disagreement: { label: '分歧', icon: '⚡', color: '#EF4444' },
  collaboration: { label: '协作', icon: '🤝', color: '#3B82F6' },
  consensus: { label: '共识', icon: '✅', color: '#8B5CF6' },
  correction: { label: '纠正', icon: '🔧', color: '#F59E0B' },
  acknowledgment: { label: '认可', icon: '👏', color: '#14B8A6' },
};

/* 关系推断关键词映射 */
const AGREEMENT_KEYWORDS = ['同意', '赞同', '没错', '正确', '好的', '支持', '认可', 'agree', 'correct', 'yes', 'right', '+1'];
const DISAGREEMENT_KEYWORDS = ['不同意', '反对', '错误', '不对', '不妥', '有问题', 'disagree', 'wrong', 'no', 'incorrect', '但是'];
const COLLABORATION_KEYWORDS = ['我来帮你', '一起', '协作', '配合', '补充', '我来完成', 'let me help', 'together', 'collaborate'];
const CONSENSUS_KEYWORDS = ['达成一致', '共识', '大家都同意', '没有异议', '最终方案', 'consensus', 'agreed'];
const CORRECTION_KEYWORDS = ['纠正', '修正', '应该是', '实际上', '更正', 'correct', 'fix', 'actually', 'should be'];
const ACKNOWLEDGMENT_KEYWORDS = ['了解', '收到', '明白了', '理解了', '好的，我会', 'got it', 'understood', 'noted'];

/**
 * 关系事件推断器
 * 参照agents-uni/chat的RelTracker
 * 从Agent消息内容推断Agent间的关系事件
 */
export class RelTracker {
  /* 已推断的关系事件 */
  private events: RelationEvent[] = [];
  /* 最大事件数量 */
  private readonly maxEvents: number;

  constructor(maxEvents: number = 500) {
    this.maxEvents = maxEvents;
  }

  /**
   * 从消息中推断关系事件
   * 参照agents-uni/chat的RelTracker事件推断
   * @param fromRoleId 发送者角色ID
   * @param toRoleId 被提及/回复的目标角色ID
   * @param roomId 房间ID
   * @param messageId 消息ID
   * @param content 消息内容
   * @returns 推断出的关系事件列表
   */
  inferFromMessage(
    fromRoleId: string,
    toRoleId: string,
    roomId: string,
    messageId: string,
    content: string,
  ): RelationEvent[] {
    if (!content || fromRoleId === toRoleId) return [];
    const detected: RelationEvent[] = [];
    const lowerContent = content.toLowerCase();
    /* 检测各类关系事件 */
    const checks: Array<{ type: RelationEventType; keywords: string[]; baseConfidence: number }> = [
      { type: 'agreement', keywords: AGREEMENT_KEYWORDS, baseConfidence: 0.7 },
      { type: 'disagreement', keywords: DISAGREEMENT_KEYWORDS, baseConfidence: 0.7 },
      { type: 'collaboration', keywords: COLLABORATION_KEYWORDS, baseConfidence: 0.6 },
      { type: 'consensus', keywords: CONSENSUS_KEYWORDS, baseConfidence: 0.8 },
      { type: 'correction', keywords: CORRECTION_KEYWORDS, baseConfidence: 0.65 },
      { type: 'acknowledgment', keywords: ACKNOWLEDGMENT_KEYWORDS, baseConfidence: 0.5 },
    ];
    for (const check of checks) {
      const matchedKeywords = check.keywords.filter((kw) => lowerContent.includes(kw));
      if (matchedKeywords.length > 0) {
        /* 置信度 = 基础置信度 + 关键词匹配加成 */
        const confidence = Math.min(1, check.baseConfidence + matchedKeywords.length * 0.1);
        const event: RelationEvent = {
          id: `rel_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          type: check.type,
          fromRoleId,
          toRoleId,
          roomId,
          messageId,
          confidence,
          evidence: matchedKeywords.join(', '),
          timestamp: Date.now(),
        };
        detected.push(event);
        this.events.push(event);
      }
    }
    /* 裁剪事件列表 */
    if (this.events.length > this.maxEvents) {
      this.events = this.events.slice(-this.maxEvents);
    }
    return detected;
  }

  /**
   * 获取指定房间的所有关系事件
   * @param roomId 房间ID
   * @returns 关系事件列表
   */
  getEventsByRoom(roomId: string): RelationEvent[] {
    return this.events.filter((e) => e.roomId === roomId);
  }

  /**
   * 获取两个角色之间的关系事件
   * @param roleId1 角色1 ID
   * @param roleId2 角色2 ID
   * @returns 关系事件列表
   */
  getEventsBetweenRoles(roleId1: string, roleId2: string): RelationEvent[] {
    return this.events.filter(
      (e) => (e.fromRoleId === roleId1 && e.toRoleId === roleId2)
        || (e.fromRoleId === roleId2 && e.toRoleId === roleId1),
    );
  }

  /**
   * 计算两个角色之间的协作分数
   * @param roleId1 角色1 ID
   * @param roleId2 角色2 ID
   * @returns 协作分数(-1到1，正值表示协作，负值表示对抗)
   */
  getCollaborationScore(roleId1: string, roleId2: string): number {
    const events = this.getEventsBetweenRoles(roleId1, roleId2);
    if (events.length === 0) return 0;
    let score = 0;
    for (const event of events) {
      const weight = event.confidence;
      switch (event.type) {
        case 'agreement':
        case 'collaboration':
        case 'consensus':
        case 'acknowledgment':
          score += weight;
          break;
        case 'disagreement':
        case 'correction':
          score -= weight * 0.5;
          break;
      }
    }
    return Math.max(-1, Math.min(1, score / events.length));
  }

  /**
   * 获取角色间关系摘要
   * @param roomId 房间ID
   * @returns 角色关系摘要
   */
  getRelationSummary(roomId: string): Array<{
    fromRoleId: string;
    toRoleId: string;
    score: number;
    eventCount: number;
    dominantType: RelationEventType | null;
  }> {
    const roomEvents = this.getEventsByRoom(roomId);
    const pairMap = new Map<string, RelationEvent[]>();
    for (const event of roomEvents) {
      const key = [event.fromRoleId, event.toRoleId].sort().join(':');
      const pair = pairMap.get(key) ?? [];
      pair.push(event);
      pairMap.set(key, pair);
    }
    return Array.from(pairMap.entries()).map(([key, events]) => {
      const [fromRoleId, toRoleId] = key.split(':');
      const typeCounts = new Map<RelationEventType, number>();
      for (const e of events) {
        typeCounts.set(e.type, (typeCounts.get(e.type) ?? 0) + 1);
      }
      let dominantType: RelationEventType | null = null;
      let maxCount = 0;
      for (const [type, count] of typeCounts) {
        if (count > maxCount) {
          maxCount = count;
          dominantType = type;
        }
      }
      return {
        fromRoleId,
        toRoleId,
        score: this.getCollaborationScore(fromRoleId, toRoleId),
        eventCount: events.length,
        dominantType,
      };
    });
  }

  /**
   * 清空事件列表
   */
  clear(): void {
    this.events = [];
  }

  /**
   * 获取事件总数
   */
  get size(): number {
    return this.events.length;
  }
}

/* 全局关系追踪器实例 */
let globalRelTracker: RelTracker | null = null;

/**
 * 获取全局关系追踪器
 * @returns RelTracker实例
 */
export function getRelTracker(): RelTracker {
  if (!globalRelTracker) {
    globalRelTracker = new RelTracker();
  }
  return globalRelTracker;
}

/**
 * 销毁全局关系追踪器
 */
export function disposeRelTracker(): void {
  if (globalRelTracker) {
    globalRelTracker.clear();
    globalRelTracker = null;
  }
}
