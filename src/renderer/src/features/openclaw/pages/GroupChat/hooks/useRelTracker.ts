/**
 * 关系事件追踪Hook
 * 参照agents-uni/chat的RelTracker
 * 从消息流自动推断Agent间关系事件，提供给MemberPanel展示
 */
import { useCallback, useRef } from 'react';
import {
  getRelTracker,
  type RelationEvent,
  type RelationEventType,
  RELATION_EVENT_CONFIG,
} from '../utils/relTracker';

/* useRelTracker 返回值 */
interface UseRelTrackerReturn {
  /* 从消息中推断关系事件 */
  inferFromMessage: (
    fromRoleId: string,
    toRoleId: string,
    roomId: string,
    messageId: string,
    content: string,
  ) => RelationEvent[];
  /* 获取指定房间的所有关系事件 */
  getEventsByRoom: (roomId: string) => RelationEvent[];
  /* 获取两个角色之间的协作分数 */
  getCollaborationScore: (roleId1: string, roleId2: string) => number;
  /* 获取角色间关系摘要 */
  getRelationSummary: (roomId: string) => Array<{
    fromRoleId: string;
    toRoleId: string;
    score: number;
    eventCount: number;
    dominantType: RelationEventType | null;
  }>;
  /* 获取关系事件配置 */
  getEventConfig: (type: RelationEventType) => { label: string; icon: string; color: string };
  /* 销毁追踪器 */
  dispose: () => void;
}

/**
 * 关系事件追踪Hook
 * 参照agents-uni/chat的RelTracker
 * @returns 关系追踪操作方法
 */
export function useRelTracker(): UseRelTrackerReturn {
  /* 使用ref持有RelTracker实例，避免重复创建 */
  const trackerRef = useRef(getRelTracker());

  /**
   * 从消息中推断关系事件
   * 参照agents-uni/chat的RelTracker事件推断
   */
  const inferFromMessage = useCallback(
    (
      fromRoleId: string,
      toRoleId: string,
      roomId: string,
      messageId: string,
      content: string,
    ): RelationEvent[] => {
      return trackerRef.current.inferFromMessage(
        fromRoleId,
        toRoleId,
        roomId,
        messageId,
        content,
      );
    },
    [],
  );

  /**
   * 获取指定房间的所有关系事件
   */
  const getEventsByRoom = useCallback((roomId: string): RelationEvent[] => {
    return trackerRef.current.getEventsByRoom(roomId);
  }, []);

  /**
   * 获取两个角色之间的协作分数
   */
  const getCollaborationScore = useCallback((roleId1: string, roleId2: string): number => {
    return trackerRef.current.getCollaborationScore(roleId1, roleId2);
  }, []);

  /**
   * 获取角色间关系摘要
   */
  const getRelationSummary = useCallback(
    (roomId: string) => trackerRef.current.getRelationSummary(roomId),
    [],
  );

  /**
   * 获取关系事件配置
   */
  const getEventConfig = useCallback(
    (type: RelationEventType) => RELATION_EVENT_CONFIG[type],
    [],
  );

  /**
   * 销毁追踪器
   */
  const dispose = useCallback(() => {
    trackerRef.current.clear();
  }, []);

  return {
    inferFromMessage,
    getEventsByRoom,
    getCollaborationScore,
    getRelationSummary,
    getEventConfig,
    dispose,
  };
}
