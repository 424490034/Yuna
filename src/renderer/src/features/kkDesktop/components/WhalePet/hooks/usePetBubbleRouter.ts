/**
 * usePetBubbleRouter — 每实例 FIFO 气泡队列路由（petId → 气泡文案 map）。
 *
 * 主实例编排气泡（bubbleMessage）与打字机 override 由 index.tsx 合成；
 * 本 hook 供次实例/定向播报入队（say(petId, text)），快照上报与渲染直接读 map。
 */
import { useCallback, useMemo, useRef, useState } from 'react';

/** 气泡路由控制器 */
export type PetBubbleRouter = {
  /** 当前各实例气泡文案 map（petId → 文案） */
  messages: Record<string, string>;
  /** 定向说话（petId 实例入队一条文案；FIFO 由 PetBubble 消费） */
  say: (petId: string, text: string) => void;
  /** 定向清空（petId 实例队列清空） */
  clear: (petId: string) => void;
};

/** 每实例气泡队列路由（map 状态 + 定向入队） */
export const usePetBubbleRouter = (): PetBubbleRouter => {
  /** 各实例当前文案 map */
  const [messages, setMessages] = useState<Record<string, string>>({});
  /** 每实例队列引用（petId → 文案数组） */
  const queuesRef = useRef(new Map<string, string[]>());

  /** 重新发布实例队列（map 同步） */
  const publish = useCallback((petId: string, queue: string[]) => {
    setMessages((prev) => {
      /** 不可变更新（删除空项防 map 膨胀） */
      const next = { ...prev };
      if (queue.length > 0) {
        next[petId] = queue[0];
      } else {
        delete next[petId];
      }
      return next;
    });
  }, []);

  /** 定向说话：入队并发布队首（首条直接展示） */
  const say = useCallback(
    (petId: string, text: string) => {
      if (!text) {
        return;
      }
      /** 该实例队列 */
      const queue = queuesRef.current.get(petId) ?? [];
      // info 同文案且仍在展示中不重复入队（与 PetBubble 去重口径一致）
      if (queue.length > 0 && queue[queue.length - 1] === text) {
        return;
      }
      queue.push(text);
      queuesRef.current.set(petId, queue);
      publish(petId, queue);
    },
    [publish],
  );

  /** 定向清空 */
  const clear = useCallback(
    (petId: string) => {
      queuesRef.current.delete(petId);
      publish(petId, []);
    },
    [publish],
  );

  /** 控制器引用稳定 */
  return useMemo(() => ({ messages, say, clear }), [messages, say, clear]);
};
