import { useCallback, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type { PetStageController } from '../PetStage';
import { useSleepSystem } from './useSleepSystem';
import {
  mergeSleepPhraseOverrides,
  nextAngryWakeLine,
  nextDisturbedLine,
  nextSleepTalkLine,
  pickSleepSet,
  type SleepPhraseOverrides,
} from './useSleepEnhance';
import { usePetInteraction } from './usePetInteraction';
import type { PetDriverInteractionSlice } from './usePetPhysicsDriver';
import { ANIMATION_GROUPS } from '../consts/animations';
import { BUILTIN_PACKS, type PetAnimations } from '../consts/animationConfig';
import type { SleepAnimationSet, SleepPhrasePools } from '../consts/animationConfig';
import { PET_PHRASES, pickPhrase } from '../consts/phrases';
import { pickRandomAvoidRepeat } from '../utils/schedule';
import { createThrottledCallback } from '../utils/throttle';
import {
  selectClickPool,
  selectDragAnimation,
  selectFeedPool,
} from '../utils/packAnimationPools';
import { playClickSound } from '../utils/clickSound';

/** 喂食冷却（毫秒） */
const FEED_COOLDOWN_MS = 30 * 1000;

/** 交互语音节流窗口（毫秒；快速连点不重复出声） */
const INTERACTION_SPEECH_INTERVAL_MS = 1500;

/** 工作中被打扰的回应文案 */
const WORK_DISTURBED_TEXT = '哎呀，别打扰我干活啦…';

/** 被扰反抗层阈值（本睡眠段第 N 次打扰起播反抗层并愤怒唤醒） */
const ANGRY_DISTURB_COUNT = 3;

/** 交互依赖的动画能力切片 */
type AnimationSlice = {
  /** 舞台控制器引用 */
  stageRef: MutableRefObject<PetStageController | null>;
  /** 当前阶段引用 */
  phaseRef: MutableRefObject<string>;
  /** 是否处于 ide 工作中 */
  isWorkingRef: MutableRefObject<boolean>;
  /** 显示气泡文案 */
  showMessage: (text: string) => void;
  /** 清除待机轮换定时器 */
  clearIdleTimer: () => void;
  /** 回到待机轮播 */
  playIdleCycle: () => void;
  /** 播放一段单次动画后回待机 */
  playSpecial: (name: string, bubble?: string) => void;
  /** 启动工作轮播 */
  startWorkLoop: () => void;
  /** 工作中插播一段单次动画 */
  playWorkSpecial: (name: string) => void;
};

/** 指针交互处理器集合（透传给 PetStage） */
export type PetInteractionBinder = {
  onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerCancel: (event: React.PointerEvent<HTMLDivElement>) => void;
  onClick: (event: React.MouseEvent<HTMLDivElement>) => void;
  onDoubleClick: (event: React.MouseEvent<HTMLDivElement>) => void;
  /** 主动喂食（右键菜单触发；force 跳过冷却） */
  feed: (options?: { force?: boolean }) => void;
  /** 睡觉切换（快捷键 S：睡中唤醒，醒着入睡） */
  toggleSleep: () => void;
  /** 睡中被扰拒绝（睡中扰动回应：三层拒绝台词递进，第 3 次愤怒唤醒；非睡眠态返回 false） */
  disturbInSleep: () => boolean;
  /** 记录激活交互实例（多实例拖拽/弹弓路由依据） */
  setActivePet: (petId: string | null) => void;
};

/** 主进程窗口拖动切片（跨显示器迁移与拖动期穿透锁定） */
export type PetWindowDragSlice = {
  /** 拖动开始（屏幕光标坐标） */
  begin: (screen: { x: number; y: number }) => void;
  /** 拖动位移（屏幕光标坐标） */
  move: (screen: { x: number; y: number }) => void;
  /** 拖动结束（可选最终宠物左上角屏幕坐标，供主进程持久化） */
  end: (finalPoint?: { x: number; y: number }) => void;
};

/** usePetInteractions 入参 */
export type PetInteractionsOptions = {
  /** 动画能力切片 */
  animation: AnimationSlice;
  /** 物理驱动器切片（拖拽喂目标/轨迹，松手甩抛；双击弹弓） */
  driver: PetDriverInteractionSlice;
  /** 当前素材包动画清单（点击/喂食/摸头/拖拽按包选择，缺项回落内置池） */
  animations?: PetAnimations | null;
  /** 主进程窗口拖动切片（渲染层物理拖拽同时驱动跨屏迁移） */
  windowDrag?: PetWindowDragSlice;
  /** 交互语音播报（气泡原文；播报门禁由上层统一处理） */
  speakInteraction?: (text: string) => void;
  /** 睡姿套数组（多套随机挑整套；缺省用内置 main 包清单） */
  sleepSets?: readonly SleepAnimationSet[];
  /** 睡觉台词覆盖池（三层文案的 pack 层来源；缺省读内置 main 包同名条目） */
  packSleepPhrases?: SleepPhrasePools | null;
  /** 睡觉台词覆盖池（三层文案的实例层来源；缺省字段回落 pack 层） */
  instanceSleepPhrases?: SleepPhraseOverrides | null;
  /** 梦话回调（睡中周期冒泡；上层接气泡/语音） */
  onSleepTalk?: (text: string) => void;
  /** 梦话周期毫秒（settings.eventsRefreshSec.sleepTalk × 1000；缺省 60s） */
  sleepTalkMs?: number;
};

/** 桌宠指针/睡眠交互（单击、双击喂食+弹弓、拖拽物理弹簧跟手、睡眠唤醒） */
export const usePetInteractions = ({
  animation,
  driver,
  animations,
  windowDrag,
  speakInteraction,
  sleepSets,
  packSleepPhrases,
  instanceSleepPhrases,
  onSleepTalk,
  sleepTalkMs,
}: PetInteractionsOptions): PetInteractionBinder => {
  /** 上一次喂食时间 */
  const lastFeedRef = useRef(0);
  /** 睡眠交互标记引用（onSleep 闭包内调用，避免 hook 依赖抖动） */
  const markInteractionRef = useRef<() => void>(() => undefined);
  /** 睡眠进入/唤醒标记引用（入睡/醒来切换梦话周期） */
  const sleepMarkRef = useRef<{ asleep: () => void; awake: () => void }>({
    asleep: () => undefined,
    awake: () => undefined,
  });
  /** 本睡眠段被打扰次数（三层拒绝台词递进依据） */
  const disturbCountRef = useRef(0);
  /** 当前交互实例 id 引用（多实例拖拽/弹弓路由；pointerDown 时由接线层写入） */
  const activePetRef = useRef<string | null>(null);
  /** 交互语音回调引用（避免节流函数重建） */
  const speakInteractionRef = useRef(speakInteraction);
  speakInteractionRef.current = speakInteraction;
  /** 节流后的交互语音（1.5s 内连点只播一次） */
  const speakThrottled = useMemo(
    () =>
      createThrottledCallback(
        (text: string) => speakInteractionRef.current?.(text),
        INTERACTION_SPEECH_INTERVAL_MS,
      ),
    [],
  );

  /** 点击回应池（包清单优先，缺项回落内置池） */
  const clickPool = useMemo(() => selectClickPool(animations), [animations]);
  /** 喂食池 */
  const feedPool = useMemo(() => selectFeedPool(animations), [animations]);
  /** 拖拽悬空动画 */
  const dragAnimation = useMemo(() => selectDragAnimation(animations), [animations]);

  /** 合并三层睡觉台词（默认层 → pack 条目级 → 实例级；未注入 pack 时读内置 main 包同名条目） */
  const sleepPhrasePools = useMemo(
    () =>
      mergeSleepPhraseOverrides(
        packSleepPhrases !== undefined ? packSleepPhrases : BUILTIN_PACKS.main.sleepPhrases ?? null,
        instanceSleepPhrases,
      ),
    [packSleepPhrases, instanceSleepPhrases],
  );

  /** 立即入睡（空闲定时与快捷键 S 共用；工作中顺延下一次入睡检查） */
  const enterSleep = useCallback(() => {
    // info ide 工作中不入睡，顺延下一次入睡检查
    if (animation.isWorkingRef.current) {
      markInteractionRef.current();
      return;
    }
    animation.phaseRef.current = 'sleep-enter';
    animation.clearIdleTimer();
    disturbCountRef.current = 0;
    // info 入睡台词：pack 层覆盖优先，无覆盖回落内置文案
    animation.showMessage(
      sleepPhrasePools.sleepEnter && sleepPhrasePools.sleepEnter.length > 0
        ? pickPhrase(sleepPhrasePools.sleepEnter)
        : pickPhrase(PET_PHRASES.sleep),
    );
    // info 多套睡姿随机挑整套（start/loop/end 同套；未注入时用内置 main 包清单）
    const picked = pickSleepSet(sleepSets ?? BUILTIN_PACKS.main.sleep ?? []);
    if (!picked) {
      animation.playIdleCycle();
      return;
    }
    animation.stageRef.current?.play(picked.start, {
      onEnded: () => {
        animation.phaseRef.current = 'sleep-loop';
        animation.stageRef.current?.play(picked.loop, { loop: true });
        sleepMarkRef.current.asleep();
      },
    });
  }, [animation, sleepSets, sleepPhrasePools]);

  /** 睡眠系统（onSleep 闭包经引用调用；梦话周期睡中启动、醒来停止；台词取合并层） */
  const { markInteraction, markAsleep, markAwake } = useSleepSystem({
    onSleep: enterSleep,
    onSleepTalk: onSleepTalk ? () => onSleepTalk(nextSleepTalkLine(sleepPhrasePools.sleepTalk)) : undefined,
    sleepTalkMs,
  });
  markInteractionRef.current = markInteraction;
  sleepMarkRef.current = { asleep: markAsleep, awake: markAwake };

  /** 任意交互入口：处理睡眠唤醒并重置空闲计时 */
  const handleInteraction = useCallback(() => {
    markInteractionRef.current();
    if (
      animation.phaseRef.current === 'sleep-loop' ||
      animation.phaseRef.current === 'sleep-enter'
    ) {
      disturbCountRef.current = 0;
      sleepMarkRef.current.awake();
      animation.phaseRef.current = 'wake';
      animation.clearIdleTimer();
      /** 唤醒回应文案（pack 层覆盖优先；气泡与语音同口径） */
      const wakeText =
        sleepPhrasePools.sleepWake && sleepPhrasePools.sleepWake.length > 0
          ? pickPhrase(sleepPhrasePools.sleepWake)
          : pickPhrase(PET_PHRASES.wake);
      animation.showMessage(wakeText);
      speakThrottled(wakeText);
      animation.stageRef.current?.play(ANIMATION_GROUPS.sleepWake, {
        onEnded: () => animation.playIdleCycle(),
      });
      return true;
    }
    return false;
  }, [animation, speakThrottled, sleepPhrasePools]);

  /**
   * 睡中被扰拒绝（睡觉阶段单击直接消化）：
   * 不唤醒，按累计打扰次数三层递进台词；第 3 次反抗层后愤怒唤醒。
   */
  const disturbInSleep = useCallback(() => {
    if (
      animation.phaseRef.current !== 'sleep-loop' &&
      animation.phaseRef.current !== 'sleep-enter'
    ) {
      return false;
    }
    disturbCountRef.current += 1;
    /** 本次打扰应答台词（选句源=三层合并层；按打扰次数递进选层） */
    const line = nextDisturbedLine(disturbCountRef.current, sleepPhrasePools.disturbed);
    animation.showMessage(line);
    speakThrottled(line);
    // 反抗层达到阈值：愤怒唤醒回待机（仍视为一次交互完成唤醒）
    if (disturbCountRef.current >= ANGRY_DISTURB_COUNT) {
      disturbCountRef.current = 0;
      sleepMarkRef.current.awake();
      animation.phaseRef.current = 'wake';
      animation.clearIdleTimer();
      /** 愤怒唤醒台词（选句源=三层合并层） */
      const angry = nextAngryWakeLine(sleepPhrasePools.angryWake);
      animation.showMessage(angry);
      speakThrottled(angry);
      animation.stageRef.current?.play(ANIMATION_GROUPS.sleepWake, {
        onEnded: () => animation.playIdleCycle(),
      });
      return true;
    }
    return true;
  }, [animation, speakThrottled, sleepPhrasePools]);

  /** 单击回应（睡中被扰走三层拒绝递进（第 3 次反抗唤醒）；工作中转为"被打扰"） */
  const handleSingleClick = useCallback(() => {
    // info 点击本体播放内置点击音效（可被 clickSoundEnabled 关闭；100ms 节流）
    playClickSound();
    // info 睡中被扰：三层拒绝消化该次点击（不唤醒）；反抗层唤醒时 disturbInSleep 返回 true 后走收尾
    if (
      animation.phaseRef.current === 'sleep-loop' ||
      animation.phaseRef.current === 'sleep-enter'
    ) {
      markInteractionRef.current();
      disturbInSleep();
      return;
    }
    if (handleInteraction()) {
      return;
    }
    if (animation.isWorkingRef.current) {
      animation.showMessage(WORK_DISTURBED_TEXT);
      speakThrottled(WORK_DISTURBED_TEXT);
      animation.playWorkSpecial(ANIMATION_GROUPS.workDisturbed);
      return;
    }
    /** 单击回应文案（气泡与语音同口径） */
    const clickText = pickPhrase(PET_PHRASES.click);
    speakThrottled(clickText);
    animation.playSpecial(
      pickRandomAvoidRepeat(clickPool, null),
      clickText,
    );
  }, [animation, handleInteraction, disturbInSleep, speakThrottled, clickPool]);

  /** 喂食（双击与菜单共用；菜单显式喂食跳过冷却，双击保留 30s 冷却防连点） */
  const feed = useCallback(
    (options?: { force?: boolean }) => {
      if (handleInteraction()) {
        return;
      }
      // info 工作中只触发工作相关动画：喂食转为被打扰回应，不播放喂食动画
      if (animation.isWorkingRef.current) {
        handleSingleClick();
        return;
      }
      const now = Date.now();
      if (!options?.force && now - lastFeedRef.current < FEED_COOLDOWN_MS) {
        handleSingleClick();
        return;
      }
      lastFeedRef.current = now;
      /** 喂食回应文案（气泡与语音同口径） */
      const feedText = pickPhrase(PET_PHRASES.feed);
      speakThrottled(feedText);
      animation.playSpecial(
        pickRandomAvoidRepeat(feedPool, null),
        feedText,
      );
    },
    [animation, handleInteraction, handleSingleClick, speakThrottled, feedPool],
  );

  /** 睡觉切换（快捷键 S：睡中唤醒，醒着立即入睡） */
  const toggleSleep = useCallback(() => {
    if (!handleInteraction()) {
      enterSleep();
    }
  }, [handleInteraction, enterSleep]);

  /** 双击：喂食回应 + 弹弓向上初速（物理演出与动画回应并行；弹弓按激活实例路由） */
  const handleDoubleClick = useCallback(() => {
    feed();
    driver.slingshot(activePetRef.current ?? undefined);
  }, [feed, driver]);

  /** 记录激活交互实例（pointerDown 路由入口；多实例拖拽/弹弓选中依据） */
  const setActivePet = useCallback((petId: string | null) => {
    activePetRef.current = petId;
  }, []);

  /** 指针按下（立即锁定主进程拖动守卫，登记抓取偏移） */
  const handlePointerDown = useCallback(
    (screen: { x: number; y: number }) => {
      windowDrag?.begin(screen);
    },
    [windowDrag],
  );

  /** 未进入拖动的抬起（释放守卫） */
  const handleDragAbort = useCallback(() => {
    windowDrag?.end();
  }, [windowDrag]);

  /** 拖动开始（选中实例进入拖拽态 + 悬空动画） */
  const handleDragStart = useCallback(
    (screen: { x: number; y: number }) => {
      handleInteraction();
      animation.phaseRef.current = 'drag';
      animation.clearIdleTimer();
      animation.stageRef.current?.play(dragAnimation, { loop: true });
      driver.beginDrag(activePetRef.current ?? undefined);
      windowDrag?.move(screen);
    },
    [animation, handleInteraction, driver, windowDrag, dragAnimation],
  );

  /** 拖动位移（世界坐标喂物理弹簧目标：本体屏幕坐标由光标决定，窗口逐帧跟随；精灵球仍整窗拖动） */
  const handleDragMove = useCallback(
    (_point: { x: number; y: number }, screen: { x: number; y: number }) => {
      driver.moveDrag(screen);
      windowDrag?.move(screen);
    },
    [driver, windowDrag],
  );

  /** 拖动结束（甩抛结算；结束主进程拖动会话并回到工作/待机轮播） */
  const handleDragEnd = useCallback(() => {
    driver.endDrag();
    /** 当前拖动实例快照（世界坐标中心 + 边长） */
    const snapshot = driver.getSnapshot?.(activePetRef.current ?? undefined);
    /** 最终宠物左上角屏幕坐标（世界坐标），主进程据此保存自定义位置；精灵球无物理快照走整窗落点 */
    const finalPoint = snapshot
      ? {
          x: Math.round(snapshot.x - snapshot.size / 2),
          y: Math.round(snapshot.y - snapshot.size / 2),
        }
      : undefined;
    windowDrag?.end(finalPoint);
    if (animation.isWorkingRef.current) {
      animation.startWorkLoop();
    } else {
      animation.playIdleCycle();
    }
  }, [animation, driver, windowDrag]);

  /** 指针交互处理器集合（feed 显式暴露供右键菜单复用双击喂食路径；toggleSleep 供快捷键 S） */
  return {
    ...usePetInteraction({
      onPointerDown: handlePointerDown,
      onSingleClick: handleSingleClick,
      onDoubleClick: handleDoubleClick,
      onDragStart: handleDragStart,
      onDragMove: handleDragMove,
      onDragEnd: handleDragEnd,
      onDragAbort: handleDragAbort,
    }),
    feed,
    toggleSleep,
    disturbInSleep,
    setActivePet,
  };
};
