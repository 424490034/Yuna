/**
 * 房间主题管理工具
 * 参照 AutoGen Topic Pub/Sub 模型
 * 提供 roomId 维度的事件序号、版本递增与最近事件裁剪
 */
import type {
  RoomTopicEvent,
  RoomTopicEventBase,
  RoomTopicEventSource,
  RoomTopicEventType,
  RoomTopicState,
} from '../types/roomTopic';

/* 房间主题事件状态别名 */
type RoomTopicEventState = RoomTopicState;

/* 房间主题事件监听器 */
type RoomTopicListener = (event: RoomTopicEvent) => void;

/* 创建房间主题事件参数 */
interface CreateRoomTopicEventParams<TPayload> {
  /* 房间ID */
  roomId: string;
  /* 事件类型 */
  type: RoomTopicEventType;
  /* 事件来源 */
  source: RoomTopicEventSource;
  /* 事件负载 */
  payload: TPayload;
}

/* 房间主题管理器 */
export class RoomTopicManager {
  /* 每个房间最多保留的最近事件数量 */
  private readonly maxRecentEvents: number;

  /* 房间主题状态映射 */
  private readonly topics = new Map<string, RoomTopicEventState>();

  /* 房间主题监听器映射 */
  private readonly listeners = new Map<string, Set<RoomTopicListener>>();

  constructor(maxRecentEvents = 200) {
    this.maxRecentEvents = maxRecentEvents;
  }

  /* 获取房间主题状态 */
  getTopic(roomId: string): RoomTopicEventState {
    const existing = this.topics.get(roomId);
    if (existing) return existing;
    const now = Date.now();
    const topic: RoomTopicEventState = {
      roomId,
      sequence: 0,
      revision: 0,
      recentEvents: [],
      updatedAt: now,
    };
    this.topics.set(roomId, topic);
    return topic;
  }

  /* 发布房间主题事件 */
  publish<TPayload>(params: CreateRoomTopicEventParams<TPayload>): RoomTopicEvent {
    const topic = this.getTopic(params.roomId);
    const nextSequence = topic.sequence + 1;
    const nextRevision = topic.revision + 1;
    const now = Date.now();
    const event: RoomTopicEventBase<TPayload> = {
      id: `room_evt_${params.roomId}_${nextSequence}_${now}`,
      roomId: params.roomId,
      type: params.type,
      source: params.source,
      sequence: nextSequence,
      revision: nextRevision,
      createdAt: now,
      payload: params.payload,
    };
    const recentEvents = [...topic.recentEvents, event as RoomTopicEvent].slice(
      -this.maxRecentEvents,
    );
    this.topics.set(params.roomId, {
      roomId: params.roomId,
      sequence: nextSequence,
      revision: nextRevision,
      recentEvents,
      updatedAt: now,
    });
    this.listeners
      .get(params.roomId)
      ?.forEach((listener) => listener(event as RoomTopicEvent));
    return event as RoomTopicEvent;
  }

  /* 获取房间最近事件 */
  getRecentEvents(roomId: string): RoomTopicEvent[] {
    return this.getTopic(roomId).recentEvents;
  }

  /* 获取指定序号后的事件 */
  getEventsAfter(roomId: string, sequence: number): RoomTopicEvent[] {
    return this.getTopic(roomId).recentEvents.filter(
      (event) => event.sequence > sequence,
    );
  }

  /* 订阅房间主题事件 */
  subscribe(roomId: string, listener: RoomTopicListener): () => void {
    const listeners = this.listeners.get(roomId) ?? new Set<RoomTopicListener>();
    listeners.add(listener);
    this.listeners.set(roomId, listeners);
    return () => {
      const currentListeners = this.listeners.get(roomId);
      if (!currentListeners) return;
      currentListeners.delete(listener);
      if (currentListeners.size === 0) this.listeners.delete(roomId);
    };
  }

  /* 清理房间主题 */
  clearTopic(roomId: string): void {
    this.topics.delete(roomId);
    this.listeners.delete(roomId);
  }
}

/* 单例房间主题管理器 */
const roomTopicManager = new RoomTopicManager();

/* 获取房间主题管理器 */
export const getRoomTopicManager = () => roomTopicManager;
