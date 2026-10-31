import { useCallback, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type { PetSettings } from '../../../../../../../main/utils/petDesktop/petSettings';
import type { PetSettingsState } from './usePetSettings';
import type { LocalReminderSettings } from './useLocalReminders';
import type {
  WorkEndResult,
  SubTaskSettledPayload,
  WorkLongPayload,
  WaitingInputPayload,
} from './useIdeWorkEvents';
import { formatDuration } from './useIdeWorkEvents';
import type { WorkOutputBubbleState } from './useWorkOutputBubble';
import { useIdeVoiceSpeak } from '../../../../../apis/ai/ideVoice';
import { ANIMATION_GROUPS } from '../consts/animations';
import { PET_PHRASES, pickPhrase } from '../consts/phrases';
import { pickRandomAvoidRepeat } from '../utils/schedule';
import { playSuccess, playFail } from '../utils/sound';
import { formatTokens, formatCost } from '../utils/usageFormat';

/** ide 事件与本地提醒回调集合（依赖动画控制器与设置） */
export type PetEventHandlersOptions = {
  /** 动画控制器 */
  animation: {
    phaseRef: MutableRefObject<string>;
    isWorkingRef: MutableRefObject<boolean>;
    /** 显示气泡文案（可选跳转线程 id 透传给气泡点击层） */
    showMessage: (text: string, threadId?: string) => void;
    playIdleCycle: () => void;
    playSpecial: (name: string, bubble?: string) => void;
    startWorkLoop: () => void;
    stopWorkLoop: () => void;
    playWorkSpecial: (name: string) => void;
  };
  /** 设置订阅结果（含 ref） */
  settings: PetSettingsState;
  /** 提醒调度设置切片引用（供外部接入 useLocalReminders） */
  reminderSettingsRef: MutableRefObject<LocalReminderSettings | null>;
  /** 工作输出打字机控制器（index.tsx 单实例注入，渲染层消费同一实例） */
  workOutput: WorkOutputBubbleState;
};

/** ide 事件与本地提醒处理器集合 */
export type PetEventHandlers = {
  /** ide 开工 */
  handleWorkStart: (title: string) => void;
  /** ide 收工 */
  handleWorkEnd: (result: WorkEndResult) => void;
  /** ide 长任务超时 */
  handleWorkLong: (payload: WorkLongPayload) => void;
  /** ide 等待输入 */
  handleWaitingInput: (payload: WaitingInputPayload) => void;
  /** 子任务终态 */
  handleSubTaskSettled: (payload: SubTaskSettledPayload) => void;
  /** 工作输出打字机喂入 */
  handleWorkOutput: (text: string) => void;
  /** 本地提醒事件（'notice' 负载统一入口） */
  handleNotice: (kind: 'pomodoro' | 'night-care' | 'theater', text: string) => void;
  /** 番茄钟到点 */
  handlePomodoro: () => void;
  /** 深夜关怀到点 */
  handleNightCare: () => void;
  /** 随机小剧场到点 */
  handleTheater: () => void;
};

/** 提示音设置切片形状 */
type SoundOptions = { soundEnabled: boolean; soundVolume: number; soundDataUrl: string };

/** 读取提示音设置切片（总开关关闭时静默） */
const resolveSoundOptions = (settings: PetSettings | null): SoundOptions => {
  if (settings && settings.enabled) {
    return {
      soundEnabled: settings.soundEnabled,
      soundVolume: settings.soundVolume,
      soundDataUrl: settings.soundDataUrl,
    };
  }
  return { soundEnabled: false, soundVolume: 0, soundDataUrl: '' };
};

/** 失败摘要气泡截断长度（字符） */
const FAIL_SUMMARY_MAX_CHARS = 40;

/** ide 事件与本地提醒处理器（标题播报 + 打字机 + 子任务气泡 + 提示音） */
export const usePetEventHandlers = ({
  animation,
  settings,
  reminderSettingsRef,
  workOutput,
}: PetEventHandlersOptions): PetEventHandlers => {
  /** ide 系统语音播报（失败静默降级） */
  const [, ideVoiceSpeak] = useIdeVoiceSpeak();
  /** 播报引用（回调内读最新函数，避免依赖抖动） */
  const speakRef = useRef(ideVoiceSpeak);
  speakRef.current = ideVoiceSpeak;
  /** 语音播报封装（fire-and-forget） */
  const speak = useCallback(
    (text: string) => {
      void speakRef.current({ data: { text } }).catch(() => undefined);
    },
    [],
  );
  /** 提示音设置引用转发 */
  const { settingsRef } = settings;

  /** 工作输出气泡是否展示中（打字中或残留文本未清空） */
  const workOutputActive = workOutput.displayText.length > 0;

  /** ide 开工事件（播报任务标题） */
  const handleWorkStart = useCallback(
    (title: string) => {
      animation.isWorkingRef.current = true;
      animation.phaseRef.current = 'work-start';
      workOutput.stop();
      animation.showMessage('开工啦～我在旁边陪你！');
      speak(`开工啦，${title}，加油`);
      animation.stopWorkLoop();
      animation.startWorkLoop();
    },
    [animation, speak, workOutput],
  );

  /** ide 收工事件（多行标题气泡 + 标题 TTS + token/花费；气泡可点击跳转会话） */
  const handleWorkEnd = useCallback(
    (result: WorkEndResult) => {
      animation.isWorkingRef.current = false;
      animation.stopWorkLoop();
      workOutput.stop();
      animation.phaseRef.current = 'special';
      /** 提示音设置切片 */
      const soundOptions = resolveSoundOptions(settingsRef.current);
      const durationText = formatDuration(result.durationMs);
      // info 用量行（token 消耗 + 花费；ide 用量统计未启用或无数据时缺省）
      const usageLines =
        result.usage && result.usage.turnCount > 0
          ? `\n消耗 ${formatTokens(
              result.usage.inputTokens +
                result.usage.outputTokens +
                result.usage.cacheReadTokens +
                result.usage.cacheWriteTokens,
            )} tokens\n花费 ${formatCost(result.usage.total)}`
          : '';
      if (result.ok) {
        animation.showMessage(
          `任务完成啦！\n${result.title}\n用时 ${durationText}${usageLines}${
            result.summary ? `\n${result.summary}` : ''
          }`,
          result.threadId,
        );
        speak(
          `任务完成：${result.title}，用时${durationText}${
            result.usage && result.usage.turnCount > 0
              ? `，花费${formatCost(result.usage.total)}`
              : ''
          }`,
        );
        playSuccess(soundOptions);
      } else {
        animation.showMessage(
          `任务出错了…\n${result.title}\n${result.summary || '看看日志吧'}`,
          result.threadId,
        );
        speak(`任务失败：${result.title}`);
        playFail(soundOptions);
      }
      animation.playSpecial(
        result.ok ? ANIMATION_GROUPS.workEnd : ANIMATION_GROUPS.workDisturbed,
      );
    },
    [animation, settingsRef, speak, workOutput],
  );

  /** ide 长任务超时事件（气泡带标题） */
  const handleWorkLong = useCallback(
    (payload: WorkLongPayload) => {
      if (!animation.isWorkingRef.current) {
        return;
      }
      animation.showMessage(
        `${payload.title}\n已经工作 ${formatDuration(payload.durationMs)} 了，注意休息～`,
        payload.threadId,
      );
      speak('已经工作很久了，注意休息哦');
      animation.playWorkSpecial(ANIMATION_GROUPS.workTimeout);
    },
    [animation, speak],
  );

  /** ide 等待输入事件（气泡带标题；不打断动画，可点击跳转） */
  const handleWaitingInput = useCallback(
    (payload: WaitingInputPayload) => {
      if (!animation.isWorkingRef.current) {
        return;
      }
      animation.showMessage(`${payload.title} 在等你输入呢～`, payload.threadId);
      speak('我在等你输入呢');
    },
    [animation, speak],
  );

  /** ide 子任务终态事件（受 subagentBubble 开关；工作中用 playWorkSpecial 不打断工作轮播） */
  const handleSubTaskSettled = useCallback(
    (payload: SubTaskSettledPayload) => {
      // info 子任务气泡开关未开启时静默
      if (!settingsRef.current.subagentBubble) {
        return;
      }
      /** 用时（秒，向上取整保证至少 1 秒可读） */
      const secondsText = `${Math.max(1, Math.round(payload.durationMs / 1000))} 秒`;
      // info 用量尾注（token/花费；无数据缺省）
      const usageTail =
        payload.usage && payload.usage.turnCount > 0
          ? ` · ${formatTokens(
              payload.usage.inputTokens +
                payload.usage.outputTokens +
                payload.usage.cacheReadTokens +
                payload.usage.cacheWriteTokens,
            )} tokens ${formatCost(payload.usage.total)}`
          : '';
      /** 提示音设置切片 */
      const soundOptions = resolveSoundOptions(settingsRef.current);
      if (payload.ok) {
        animation.showMessage(
          `${payload.title} 搞定啦～ 用时 ${secondsText}${usageTail}`,
          payload.threadId,
        );
        playSuccess(soundOptions);
        if (animation.isWorkingRef.current) {
          animation.playWorkSpecial('女仆屈膝礼仪');
        } else {
          animation.playSpecial('女仆屈膝礼仪');
        }
      } else {
        /** 摘要头部（气泡截断 40 字） */
        const summaryHead = payload.summary.slice(0, FAIL_SUMMARY_MAX_CHARS);
        animation.showMessage(
          `${payload.title} 出错了${summaryHead ? `：${summaryHead}` : ''}`,
          payload.threadId,
        );
        playFail(soundOptions);
        if (animation.isWorkingRef.current) {
          animation.playWorkSpecial(ANIMATION_GROUPS.workDisturbed);
        } else {
          animation.playSpecial(ANIMATION_GROUPS.workDisturbed);
        }
      }
    },
    [animation, settingsRef],
  );

  /** ide 工作输出事件（打字机气泡喂入；workOutputBubble 开关内聚在控制器） */
  const handleWorkOutput = useCallback(
    (text: string) => {
      if (!animation.isWorkingRef.current) {
        return;
      }
      workOutput.pushText(text);
    },
    [animation, workOutput],
  );

  /** 本地提醒事件（番茄钟/深夜关怀/小剧场统一入口） */
  const handleNotice = useCallback(
    (kind: 'pomodoro' | 'night-care' | 'theater', text: string) => {
      // info 提醒气泡总开关未开启时静默
      if (!settingsRef.current.bubbleNotice) {
        return;
      }
      // info 工作态或打字机展示中不插入提醒，避免打断工作表达
      if (animation.isWorkingRef.current || workOutputActive) {
        return;
      }
      // info kind 仅作来源区分（文案由调用方生成）
      void kind;
      animation.playSpecial(pickRandomAvoidRepeat(ANIMATION_GROUPS.idlePool, null), text);
    },
    [animation, settingsRef, workOutputActive],
  );

  /** 番茄钟到点（本地调度入口，复用统一提醒通道） */
  const handlePomodoro = useCallback(() => {
    handleNotice('pomodoro', pickPhrase(PET_PHRASES.pomodoro));
  }, [handleNotice]);

  /** 深夜关怀到点（本地调度入口，复用统一提醒通道） */
  const handleNightCare = useCallback(() => {
    handleNotice('night-care', pickPhrase(PET_PHRASES.nightCare));
  }, [handleNotice]);

  /** 随机小剧场到点（本地调度入口，复用统一提醒通道） */
  const handleTheater = useCallback(() => {
    handleNotice('theater', pickPhrase(PET_PHRASES.theater));
  }, [handleNotice]);

  /** 提醒调度设置切片引用（settings 就绪后同步） */
  reminderSettingsRef.current = useMemo(
    () => {
      /** 当前设置 */
      const current = settings.settings;
      if (!current) {
        return null;
      }
      return {
        bubbleNotice: current.bubbleNotice,
        pomodoroEnabled: current.pomodoroEnabled,
        pomodoroMinutes: current.pomodoroMinutes,
        nightCareEnabled: current.nightCareEnabled,
        nightCareMinutes: current.nightCareMinutes,
        theaterEnabled: current.theaterEnabled,
      };
    },
    [settings.settings],
  );

  return {
    handleWorkStart,
    handleWorkEnd,
    handleWorkLong,
    handleWaitingInput,
    handleSubTaskSettled,
    handleWorkOutput,
    handleNotice,
    handlePomodoro,
    handleNightCare,
    handleTheater,
  };
};
