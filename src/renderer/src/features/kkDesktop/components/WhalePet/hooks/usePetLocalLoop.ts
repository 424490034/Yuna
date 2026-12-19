/**
 * usePetLocalLoop — 次实例本地循环（自主待机轮播 + 多套睡姿睡觉 + 梦话周期）。
 *
 * 主实例的动画编排由全局 usePetAnimation/usePetInteractions 驱动（orchestrated），
 * 本 hook 仅供非编排次实例自主运转；睡觉链路与主实例共用 useSleepEnhance 纯逻辑。
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type { PetStageController } from '../PetStage';
import type { SleepAnimationSet, SleepPhrasePools } from '../consts/animationConfig';
import { DEFAULT_ANIMATIONS } from '../consts/animationConfig';
import { PET_PHRASES, pickPhrase } from '../consts/phrases';
import { pickRandomAvoidRepeat, randomDelay } from '../utils/schedule';
import { nextSleepTalkLine, pickSleepSet, type PickedSleepSet } from './useSleepEnhance';
import { useSleepSystem } from './useSleepSystem';
import { resolveInstanceAnimations } from './packRegistry';

/** 待机轮换间隔（毫秒；与全局编排口径一致） */
const IDLE_GAP_MIN_MS = 600;
const IDLE_GAP_MAX_MS = 2400;

/** 本地阶段引用形态（供 state-report 读取） */
export type PetLocalPhase = 'idle' | 'sleep-enter' | 'sleep-loop';

/** 本地循环入参 */
export type PetLocalLoopOptions = {
  /** 是否启用（编排主实例传 false 关闭本地轮播） */
  enabled: boolean;
  /** 舞台控制器读取（本地播放出口） */
  getStage: () => PetStageController | null;
  /** 说话出口（梦话/入睡文案路由到该实例气泡队列） */
  onSay: (text: string) => void;
  /** 实例素材包根目录（已登记 pack 时待机/睡姿池换包；缺省内置清单） */
  packRoot?: string;
  /** 睡姿套数组（多套随机挑整套；缺省按 packRoot 解析） */
  sleepSets?: readonly SleepAnimationSet[];
  /** 包级睡觉台词（随包接管：入睡/醒来覆盖；缺省回落内置文案） */
  packSleepPhrases?: SleepPhrasePools | null;
  /** 梦话周期毫秒（缺省 60s；<=0 关闭） */
  sleepTalkMs?: number;
};

/** 本地循环控制器 */
export type PetLocalLoopController = {
  /** 当前阶段引用（state-report sleeping 判定） */
  phaseRef: MutableRefObject<PetLocalPhase>;
  /** 睡觉切换（悬停 S 路由入口） */
  toggleSleep: () => void;
};

/** 次实例本地循环（自主待机 + 睡觉 + 梦话） */
export const usePetLocalLoop = (options: PetLocalLoopOptions): PetLocalLoopController => {
  /** 最新入参引用（定时器闭包读取免重挂） */
  const optionsRef = useRef(options);
  optionsRef.current = options;
  /** 当前阶段引用 */
  const phaseRef = useRef<PetLocalPhase>('idle');
  /** 当前选中的睡姿套（入睡时写入；唤醒动画取该套 end 段保持入睡/唤醒同口径） */
  const pickedSetRef = useRef<PickedSleepSet | null>(null);
  /** 上一条待机动画（避重复） */
  const lastIdleRef = useRef<string | null>(null);
  /** 待机轮换定时器 */
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 入睡标记引用（onSleep 闭包调用） */
  const markInteractionRef = useRef<() => void>(() => undefined);
  /** 睡眠进/出标记引用（梦话周期切换） */
  const sleepMarkRef = useRef<{ asleep: () => void; awake: () => void }>({
    asleep: () => undefined,
    awake: () => undefined,
  });

  /** 实例动画清单（pack 实例用包配置，内置实例回落 main 清单；pool 派生的 memo 依赖） */
  const animations = useMemo(
    () => resolveInstanceAnimations(options.packRoot ?? 'main', DEFAULT_ANIMATIONS),
    [options.packRoot],
  );

  /** 睡姿套（入参优先，缺省按实例清单 sleep；只读消费） */
  const sleepSets = useMemo(
    () => options.sleepSets ?? animations.sleep ?? [],
    [options.sleepSets, animations],
  );

  /** 清除待机轮换定时器 */
  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  /** 播放下一条待机动画（onEnded 链式排程） */
  const playIdle = useCallback(() => {
    if (!optionsRef.current.enabled) {
      return;
    }
    phaseRef.current = 'idle';
    clearIdleTimer();
    /** 待机池（实例清单，pack 实例换包） */
    const pool = animations.idle;
    const next = pickRandomAvoidRepeat(pool, lastIdleRef.current);
    lastIdleRef.current = next;
    optionsRef.current.getStage()?.play(next, {
      onEnded: () => {
        idleTimerRef.current = setTimeout(
          () => playIdle(),
          randomDelay(IDLE_GAP_MIN_MS, IDLE_GAP_MAX_MS),
        );
      },
    });
  }, [clearIdleTimer, animations]);

  /** 立即入睡（空闲定时触发；多套挑整套 + 入睡文案） */
  const enterSleep = useCallback(() => {
    if (!optionsRef.current.enabled) {
      return;
    }
    phaseRef.current = 'sleep-enter';
    clearIdleTimer();
    /** 包层入睡台词（无覆盖回落内置文案） */
    const enterPool = optionsRef.current.packSleepPhrases?.sleepEnter;
    optionsRef.current.onSay(
      enterPool && enterPool.length > 0 ? pickPhrase(enterPool) : pickPhrase(PET_PHRASES.sleep),
    );
    /** 挑中的一整套睡姿（记录供唤醒段取 end） */
    const picked = pickSleepSet(sleepSets);
    pickedSetRef.current = picked;
    if (!picked) {
      playIdle();
      return;
    }
    optionsRef.current.getStage()?.play(picked.start, {
      onEnded: () => {
        phaseRef.current = 'sleep-loop';
        optionsRef.current.getStage()?.play(picked.loop, { loop: true });
        sleepMarkRef.current.asleep();
      },
    });
  }, [clearIdleTimer, playIdle, sleepSets]);

  /** 睡眠系统（空闲入睡定时 + 梦话周期） */
  const { markInteraction, markAsleep, markAwake } = useSleepSystem({
    onSleep: enterSleep,
    onSleepTalk: () => optionsRef.current.onSay(nextSleepTalkLine()),
    sleepTalkMs: options.sleepTalkMs,
  });
  markInteractionRef.current = markInteraction;
  sleepMarkRef.current = { asleep: markAsleep, awake: markAwake };

  /** 睡觉切换（睡中唤醒，醒着入睡） */
  const toggleSleep = useCallback(() => {
    markInteractionRef.current();
    if (phaseRef.current === 'sleep-loop' || phaseRef.current === 'sleep-enter') {
      sleepMarkRef.current.awake();
      phaseRef.current = 'idle';
      clearIdleTimer();
      /** 包层醒来台词（无覆盖回落内置文案） */
      const wakePool = optionsRef.current.packSleepPhrases?.sleepWake;
      if (wakePool && wakePool.length > 0) {
        optionsRef.current.onSay(pickPhrase(wakePool));
      }
      /** 唤醒段（与入睡同套的 end 段；未挑中睡姿套时直接回待机） */
      const end = pickedSetRef.current?.end;
      pickedSetRef.current = null;
      if (end) {
        optionsRef.current.getStage()?.play(end, {
          onEnded: () => playIdle(),
        });
      } else {
        playIdle();
      }
      return;
    }
    enterSleep();
  }, [clearIdleTimer, enterSleep, playIdle]);

  /** 启动待机轮播；卸载清理定时器 */
  useEffect(() => {
    if (!options.enabled) {
      return;
    }
    markInteraction();
    playIdle();
    return () => {
      clearIdleTimer();
      markAwake();
    };
    // info 仅按启用态启停；markInteraction/playIdle 引用稳定
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.enabled]);

  /** 控制器（引用稳定） */
  return useMemo(() => ({ phaseRef, toggleSleep }), [phaseRef, toggleSleep]);
};
