/**
 * usePetTodoReminders — 待办梯度提醒（轮询到档位 → 气泡 + 可选念出 → 标记已触发）。
 *
 * 档位判定与去重统一在 petTodosModel.pickDueReminder（依据持久化 firedTiers），
 * 本 hook 额外维护会话级已提醒键，避免标记回写失败时同一档位重复打断；
 * 气泡受限提醒总开关（bubbleNotice），念出受限语音播报与分类开关（voiceAnnounceInteraction）；
 * 面板打开或宠物睡觉时只入队列不念出，避免用户正在阅读时被打断。
 */
import { useCallback, useEffect, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { usePetTodosRpc } from '../../../../../apis/ai/petDesktop';
import type { PetTodo } from '../../../../../apis/ai/petDesktop';
import type { PetSettings } from '../../../../../../../main/utils/petDesktop/petSettings';
import { pickDueReminder } from '../../../../../../../main/utils/petDesktop/petTodosModel';
import {
  buildTodoReminderText,
  collectDueHits,
  todoReminderKey,
} from '../utils/petTodoFormat';

/** 提醒轮询间隔（毫秒；档位粒度 5 分钟，1 分钟轮询足够） */
const REMINDER_POLL_MS = 60 * 1000;

/** hook 入参 */
export interface UsePetTodoRemindersOptions {
  /** 实例 id（待办归属与气泡路由） */
  petId: string;
  /** 设置引用（提醒开关 / 播报开关实时读取） */
  settingsRef: MutableRefObject<PetSettings | null>;
  /** 气泡投递 */
  say: (petId: string, text: string) => void;
  /** 念出（调用方内部按分类门禁与音量判定） */
  announce: (text: string) => void;
  /** 面板打开态（打开时只气泡不念出） */
  paused: () => boolean;
  /** 宠物是否睡觉（睡中静默） */
  sleeping: () => boolean;
}

/** 桌宠待办梯度提醒轮询（档位命中一次即标记，跨重启沿用落盘记录） */
export const usePetTodoReminders = (options: UsePetTodoRemindersOptions): void => {
  /** 最新入参引用（定时器闭包读取） */
  const optionsRef = useRef(options);
  optionsRef.current = options;
  /** 实例 id */
  const { petId } = options;
  /** 待办 RPC */
  const [, fetchTodos] = usePetTodosRpc();
  /** 会话级已提醒键（防标记回写失败重复提醒） */
  const firedKeysRef = useRef<Set<string>>(new Set());
  /** 在途标记（防轮询重叠） */
  const busyRef = useRef(false);

  /** 标记已触发档位（落盘 firedTiers；失败静默，下一轮由会话级集合兜底） */
  const markFired = useCallback(
    async (todoId: string, tier: string): Promise<void> => {
      try {
        await fetchTodos({
          data: { action: 'todos:update', petId, id: todoId, markFiredTier: tier },
        });
      } catch {
        // info 标记失败不打断提醒链路（会话级集合已记录，避免本轮重复）
      }
    },
    [fetchTodos, petId],
  );

  /** 单轮提醒检查 */
  const tick = useCallback(async (): Promise<void> => {
    if (busyRef.current) {
      return;
    }
    busyRef.current = true;
    try {
      const response = await fetchTodos({ data: { action: 'todos:list', petId } });
      const payload = response?.data;
      if (!payload?.ok) {
        return;
      }
      /** 当前设置（提醒与播报开关） */
      const settings = optionsRef.current.settingsRef.current;
      if (!settings || settings.enabled === false) {
        return;
      }
      // info 睡中整体静默：醒来后下一轮仍会命中同一档位（未记已提醒键）
      if (optionsRef.current.sleeping()) {
        return;
      }
      /** 本轮命中 */
      const hits = collectDueHits(
        payload.todos ?? [],
        Date.now(),
        firedKeysRef.current,
        pickDueReminder,
      );
      if (hits.length === 0) {
        return;
      }
      /** 气泡/念出门禁（提醒总开关关闭则整轮静默；气泡另受气泡开关，念出另受播报与面板态限制） */
      const reminderAllowed = settings.notificationsEnabled !== false;
      const bubbleAllowed = reminderAllowed && settings.bubbleNotice !== false;
      const speechAllowed =
        reminderAllowed &&
        settings.voiceAnnounceEnabled !== false &&
        settings.voiceAnnounceInteraction !== false &&
        !optionsRef.current.paused();
      for (const hit of hits) {
        firedKeysRef.current.add(todoReminderKey(hit.todo.id, hit.tier));
        const text = buildTodoReminderText(hit.todo, hit.tier);
        // info 任一门禁通过即至少气泡可见；全关时也标记已触发，避免反复打扰
        if (bubbleAllowed) {
          optionsRef.current.say(petId, text);
        }
        if (speechAllowed) {
          optionsRef.current.announce(text);
        }
        void markFired(hit.todo.id, hit.tier);
      }
    } finally {
      busyRef.current = false;
    }
  }, [fetchTodos, petId, markFired]);

  /** 周期轮询（首次延迟一拍，避免与面板首屏拉取争抢） */
  useEffect(() => {
    const timer = window.setInterval(() => {
      void tick();
    }, REMINDER_POLL_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [tick]);
};

/** 导出待办类型（面板与提醒共用，避免多层相对路径） */
export type { PetTodo };
