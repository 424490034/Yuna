import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type { PetSettings } from '../../../../../../../main/utils/petDesktop/petSettings';
import type { PetSettingsState } from './usePetSettings';
import type { LocalReminderSettings } from './useLocalReminders';
import type {
  WorkEndResult,
  SubTaskSettledPayload,
  WorkLongPayload,
  WaitingInputPayload,
  DownloadNoticePayload,
} from './useIdeWorkEvents';
import { formatDuration } from './useIdeWorkEvents';
import type { WorkOutputBubbleState } from './useWorkOutputBubble';
import { useIdeVoiceSpeak } from '../../../../../apis/ai/ideVoice';
import { ANIMATION_GROUPS } from '../consts/animations';
import type { PetAnimations } from '../consts/animationConfig';
import { PET_PHRASES, pickPhrase } from '../consts/phrases';
import { pickRandomAvoidRepeat } from '../utils/schedule';
import { selectIdleTheaterPool } from '../utils/packAnimationPools';
import { playSuccess, playFail } from '../utils/sound';
import { playVoiceCue } from '../utils/voiceCue';
import {
	announcePetVoice,
	type PetVoiceAnnounceInput,
	type PetVoiceSpeakOptions,
} from '../utils/voiceAnnounce';
import { formatTokens, formatCost } from '../utils/usageFormat';
import {
  PET_BALANCE_REFRESH_EVENT,
  PET_CHAT_OPEN_EVENT,
  PET_CHAT_SEND_EVENT,
  PET_MENU_ACTION_EVENT,
  PET_TODOS_OPEN_EVENT,
  PET_WEATHER_REFRESH_EVENT,
  type PetChatOpenDetail,
  type PetChatSendDetail,
  type PetMenuActionDetail,
  type PetRefreshDetail,
  type PetTodosOpenDetail,
} from '../petMenuModel';
import { PET_HOTKEY_CHAT_EVENT, PET_HOTKEY_TODOS_EVENT, type PetHotkeyDetail } from './usePetHotkeys';
import type { PetChatAttachment, PetChatReply } from './petChatModel';
import { usePetChatEntry, type PetChatEngine } from './usePetChatEntry';

/** 菜单动作分发注入回调（宿主已有动作入口复用；缺省静默） */
export type PetMenuActionHooks = {
  /** 睡觉切换（复用 interaction.toggleSleep） */
  onSleepToggle?: () => void;
  /** 回原位（实例位置重置 corner+margin 初始位置） */
  onResetPosition?: () => void;
  /** 宠物管理（复用既有 settings 跳转） */
  onOpenSettings?: () => void;
  /** 快捷键开聊消费路由（完整对话窗 Task 11 接线，本任务仅回调占位） */
  onHotkeyChat?: (detail: PetHotkeyDetail) => void;
};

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
    /** 结束整段工作（停轮播 + 重置工作状态台词计时与档位） */
    endWork: () => void;
    playWorkSpecial: (name: string) => void;
  };
  /** 设置订阅结果（含 ref） */
  settings: PetSettingsState;
  /** 提醒调度设置切片引用（供外部接入 useLocalReminders） */
  reminderSettingsRef: MutableRefObject<LocalReminderSettings | null>;
  /** 工作输出打字机控制器（index.tsx 单实例注入，渲染层消费同一实例） */
  workOutput: WorkOutputBubbleState;
  /** 解析后的 TTS 音量（pet 入口 profile，0-100；cue 与 TTS 共用） */
  voiceVolume: number;
  /** 菜单动作分发注入回调（缺省静默） */
  menuActionHooks?: PetMenuActionHooks;
  /** 对话内核（宿主注入 usePetChat().send；缺省由对话入口内部创建实例级内核） */
  chat?: PetChatEngine;
  /** 对话归属实例 id（记忆与专属线程；缺省 main） */
  chatPetId?: string;
  /** 对话人设（三层合并结果；空=内置默认） */
  chatPersona?: string;
  /** 对话 pack 条目级人设（三层第二层；来源见 usePetChatEntry 的 packPersona 说明） */
  chatPackPersona?: string;
  /** 对话 pack 内表情贴纸索引（名称 → 用途描述；非空优先于内置静态表） */
  chatPackMemes?: Record<string, string>;
  /** 对话 pack 内动画清单（动作标签随包；缺省用内置动作清单） */
  chatPackAnimations?: PetAnimations;
  /** 对话当下环境行（城市/天气；可空） */
  chatEnvLine?: string;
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
  /** 下载通知（气泡 + 音效 + 语音） */
  handleDownloadNotice: (payload: DownloadNoticePayload) => void;
  /** 番茄钟到点 */
  handlePomodoro: () => void;
  /** 深夜关怀到点 */
  handleNightCare: () => void;
  /** 随机小剧场到点 */
  handleTheater: () => void;
  /** 工具级事件（深度联动） */
  handleToolEvent: (payload: {
    threadId: string;
    phase: 'start' | 'done' | 'fail';
    toolLabel: string;
    summary: string;
    durationMs?: number;
  }) => void;
  /** 里程碑事件（git 提交/测试通过庆祝） */
  handleMilestone: (payload: { kind: 'git-commit' | 'tests-pass'; text: string; threadId: string | null }) => void;
  /** 等待人工交互（输入/审批门） */
  handleInteraction: (payload: { threadId: string; kind: 'input' | 'approval'; title: string }) => void;
  /** 轮次失败安慰 */
  handleTurnFailed: (payload: { threadId: string; title: string; error: string }) => void;
  /** 桌宠点击交互语音（播报气泡原文；门禁与节流由调用方处理） */
  handlePetInteractSpeech: (text: string) => void;
  /** 右键菜单动作分发（weather/balance/todos 派发类型化事件；sleep/home/manage 调注入回调） */
  handleMenuAction: (action: string, petId: string) => void;
  /** 执行一轮对话并返回本轮结果（对外 API 取回复正文；气泡/动作/念出与对话窗同链路） */
  executeChatTurn: (
    text: string,
    petId: string,
    attachment?: PetChatAttachment,
  ) => Promise<PetChatReply>;
};

/** 对话发送事件契约（菜单模型集中定义，此处透传既有导入方） */
export { PET_CHAT_SEND_EVENT, type PetChatSendDetail } from '../petMenuModel';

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
  voiceVolume,
  menuActionHooks,
  chat,
  chatPetId = 'main',
  chatPersona = '',
  chatPackPersona,
  chatPackMemes,
  chatPackAnimations,
  chatEnvLine = '',
}: PetEventHandlersOptions): PetEventHandlers => {
  /** ide 语音播报（失败静默降级） */
  const [, ideVoiceSpeak] = useIdeVoiceSpeak();
  /** 播报引用（回调内读最新函数，避免依赖抖动） */
  const speakRef = useRef(ideVoiceSpeak);
  speakRef.current = ideVoiceSpeak;
  /** 桌宠 TTS 调用（失败返回 false，不抛错；语音参数由 pet 入口 profile 决定） */
  const speakPetVoice = useCallback(
    async (text: string, options: PetVoiceSpeakOptions): Promise<boolean> => {
      try {
        const response = await speakRef.current({
          data: {
            text,
            entry: options.entry,
            awaitCompletion: options.awaitCompletion,
          },
        });
        return response?.data?.ok === true;
      } catch {
        return false;
      }
    },
    [],
  );
  /** 提示音设置引用转发 */
  const { settingsRef } = settings;

  /** 统一播报入口（按音源优先级选择预录或 TTS；音量取解析后的 TTS 音量） */
  const announce = useCallback(
    (input: PetVoiceAnnounceInput) => {
      announcePetVoice(input, settingsRef.current, {
        speak: speakPetVoice,
        playCue: playVoiceCue,
        volume: voiceVolume,
      });
    },
    [settingsRef, speakPetVoice, voiceVolume],
  );

  /** 桌宠点击交互语音（复用 interaction 分类门禁与 pet 入口音量） */
  const handlePetInteractSpeech = useCallback(
    (text: string) => {
      announce({ category: 'interaction', fallbackText: text });
    },
    [announce],
  );

  /** 菜单动作注入回调引用（宿主回调闭包读取免依赖抖动） */
  const menuHooksRef = useRef(menuActionHooks);
  menuHooksRef.current = menuActionHooks;

  /** 对话入口接线（内核实例 + 一轮处理：回复进气泡 + 动作点播 + 念出） */
  const { handleChatTurn, executeTurn } = usePetChatEntry({
    animation,
    settingsRef: settings.settingsRef,
    chat,
    petId: chatPetId,
    persona: chatPersona,
    packPersona: chatPackPersona,
    packMemes: chatPackMemes,
    packAnimations: chatPackAnimations,
    envLine: chatEnvLine,
    // info 对话回复念出：沿用交互分类门禁与音源优先级，总开关关闭时静默
    onSpeak: useCallback(
      (text: string) => {
        announce({ category: 'interaction', fallbackText: text });
      },
      [announce],
    ),
  });

  /** 天气/余额/待办事件负载构建（统一携带触发实例 id） */
  const dispatchPetEvent = useCallback((name: string, detail: PetRefreshDetail | PetTodosOpenDetail) => {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  }, []);

  /** 菜单动作分发（weather/balance/chat/todos 派发类型化事件，消费方 Task 11/12/13/14） */
  const handleMenuAction = useCallback(
    (action: string, petId: string) => {
      if (action === 'weather') {
        dispatchPetEvent(PET_WEATHER_REFRESH_EVENT, { petId });
        return;
      }
      if (action === 'balance') {
        dispatchPetEvent(PET_BALANCE_REFRESH_EVENT, { petId });
        return;
      }
      if (action === 'chat') {
        /** 对话窗打开负载 */
        const detail: PetChatOpenDetail = { petId };
        window.dispatchEvent(new CustomEvent<PetChatOpenDetail>(PET_CHAT_OPEN_EVENT, { detail }));
        return;
      }
      if (action === 'todos') {
        dispatchPetEvent(PET_TODOS_OPEN_EVENT, { petId });
        return;
      }
      if (action === 'sleep') {
        menuHooksRef.current?.onSleepToggle?.();
        return;
      }
      if (action === 'home') {
        menuHooksRef.current?.onResetPosition?.();
        return;
      }
      if (action === 'manage') {
        menuHooksRef.current?.onOpenSettings?.();
      }
    },
    [dispatchPetEvent],
  );

  /** 悬停快捷键消费路由（T6 发出 → 本任务消费；chat 完整对话窗 Task 11，todos 开待办面板 Task 14） */
  useEffect(() => {
    const handleHotkeyChat = (event: Event): void => {
      menuHooksRef.current?.onHotkeyChat?.((event as CustomEvent<PetHotkeyDetail>).detail);
    };
    const handleHotkeyTodos = (event: Event): void => {
      const detail = (event as CustomEvent<PetHotkeyDetail>).detail;
      dispatchPetEvent(PET_TODOS_OPEN_EVENT, { petId: detail.petId });
    };
    const handleMenuActionEvent = (event: Event): void => {
      const detail = (event as CustomEvent<PetMenuActionDetail>).detail;
      handleMenuAction(detail.action, detail.petId);
    };
    // info 对话入口（对话窗/第三方驱动）：按触发实例分派，回复进 FIFO 气泡 + 动作点播
    const handleChatSend = (event: Event): void => {
      const detail = (event as CustomEvent<PetChatSendDetail>).detail;
      // info 多实例路由：detail.petId 缺失时回落默认归属实例；附件随本轮派发
      void handleChatTurn(detail?.text ?? '', detail?.petId || chatPetId, detail?.attachment);
    };
    window.addEventListener(PET_HOTKEY_CHAT_EVENT, handleHotkeyChat);
    window.addEventListener(PET_HOTKEY_TODOS_EVENT, handleHotkeyTodos);
    window.addEventListener(PET_MENU_ACTION_EVENT, handleMenuActionEvent);
    window.addEventListener(PET_CHAT_SEND_EVENT, handleChatSend);
    return () => {
      window.removeEventListener(PET_HOTKEY_CHAT_EVENT, handleHotkeyChat);
      window.removeEventListener(PET_HOTKEY_TODOS_EVENT, handleHotkeyTodos);
      window.removeEventListener(PET_MENU_ACTION_EVENT, handleMenuActionEvent);
      window.removeEventListener(PET_CHAT_SEND_EVENT, handleChatSend);
    };
  }, [handleMenuAction, dispatchPetEvent, handleChatTurn, chatPetId]);

  /** 工作输出气泡是否展示中（打字中或残留文本未清空） */
  const workOutputActive = workOutput.displayText.length > 0;

  /** ide 开工事件（播报简短口令，不朗读任务详情） */
  const handleWorkStart = useCallback(
    (_title: string) => {
      // info 已在工作态时忽略重复 work-start（握手补发与 ready-to-show 兜底可能各推一次，避免重启工作轮播）
      if (animation.isWorkingRef.current === true) {
        return;
      }
      animation.isWorkingRef.current = true;
      animation.phaseRef.current = 'work-start';
      workOutput.stop();
      animation.showMessage('开工啦～我在旁边陪你！');
      announce({ category: 'workStart', fallbackText: '开工啦' });
      animation.stopWorkLoop();
      animation.startWorkLoop();
    },
    [animation, announce, workOutput],
  );

  /** ide 收工事件（多行标题气泡 + 标题 TTS + token/花费；气泡可点击跳转会话） */
  const handleWorkEnd = useCallback(
    (result: WorkEndResult) => {
      animation.isWorkingRef.current = false;
      // info 收工：结束整段工作（停轮播并重置工作状态台词计时/档位）
      animation.endWork();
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
            )} tokens\n花费 ${formatCost(result.usage.total, result.usage.currency)}`
          : '';
      if (result.ok) {
        animation.showMessage(
          `任务完成啦！\n${result.title}\n用时 ${durationText}${usageLines}${
            result.summary ? `\n${result.summary}` : ''
          }`,
          result.threadId,
        );
        announce({ category: 'workEnd', cue: 'complete', fallbackText: '完成啦' });
        playSuccess(soundOptions);
      } else {
        animation.showMessage(
          `任务出错了…\n${result.title}\n${result.summary || '看看日志吧'}`,
          result.threadId,
        );
        announce({ category: 'workEnd', cue: 'failed', fallbackText: '出错了' });
        playFail(soundOptions);
      }
      animation.playSpecial(
        result.ok ? ANIMATION_GROUPS.workEnd : ANIMATION_GROUPS.workDisturbed,
      );
    },
    [animation, settingsRef, announce, workOutput],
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
      announce({ category: 'longWork', cue: 'longWork', fallbackText: '注意休息' });
      animation.playWorkSpecial(ANIMATION_GROUPS.workTimeout);
    },
    [animation, announce],
  );

  /** ide 等待输入事件（气泡带标题；不打断动画，可点击跳转） */
  const handleWaitingInput = useCallback(
    (payload: WaitingInputPayload) => {
      if (!animation.isWorkingRef.current) {
        return;
      }
      animation.showMessage(`${payload.title} 在等你输入呢～`, payload.threadId);
      announce({ category: 'approval', cue: 'input', fallbackText: '等你输入' });
    },
    [animation, announce],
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
            )} tokens ${formatCost(payload.usage.total, payload.usage.currency)}`
          : '';
      /** 提示音设置切片 */
      const soundOptions = resolveSoundOptions(settingsRef.current);
      if (payload.ok) {
        animation.showMessage(
          `${payload.title} 搞定啦～ 用时 ${secondsText}${usageTail}`,
          payload.threadId,
        );
        playSuccess(soundOptions);
        announce({ category: 'subtask', cue: 'subtask', fallbackText: '子任务完成' });
        if (animation.isWorkingRef.current) {
          animation.playWorkSpecial(ANIMATION_GROUPS.workEnd);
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
        announce({ category: 'subtask', cue: 'failed', fallbackText: '子任务出错' });
        if (animation.isWorkingRef.current) {
          animation.playWorkSpecial(ANIMATION_GROUPS.workDisturbed);
        } else {
          animation.playSpecial(ANIMATION_GROUPS.workDisturbed);
        }
      }
    },
    [animation, settingsRef, announce],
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

  /** 工具节流表（同工具 start/done 气泡间隔 <1.2s 不重复播） */
  const lastToolBubbleAtRef = useRef(0);

  /** 工具级事件（工作中插播细节动画+简短气泡；节流防刷屏） */
  const handleToolEvent = useCallback(
    (payload: {
      threadId: string;
      phase: 'start' | 'done' | 'fail';
      toolLabel: string;
      summary: string;
      durationMs?: number;
    }) => {
      if (!animation.isWorkingRef.current) {
        return;
      }
      // info 节流：1.2s 内只播一次细节气泡（高频工具流防刷屏）
      const now = Date.now();
      if (now - lastToolBubbleAtRef.current < 1200) {
        return;
      }
      lastToolBubbleAtRef.current = now;
      if (payload.phase === 'start') {
        animation.showMessage(`${payload.toolLabel}…${payload.summary}`);
        return;
      }
      if (payload.phase === 'fail') {
        animation.showMessage(`${payload.toolLabel} 出问题了…`);
        animation.playWorkSpecial(ANIMATION_GROUPS.workDisturbed);
        return;
      }
      // info done：不播气泡（成功是常态），仅节流重置
    },
    [animation],
  );

  /** 里程碑庆祝（git 提交/测试通过；打断待机播庆祝动画+统计气泡） */
  const handleMilestone = useCallback(
    (payload: { kind: 'git-commit' | 'tests-pass'; text: string; threadId: string | null }) => {
      // info 总开关关闭时静默
      if (settingsRef.current && !settingsRef.current.enabled) {
        return;
      }
      /** 提示音设置切片 */
      const soundOptions = resolveSoundOptions(settingsRef.current);
      playSuccess(soundOptions);
      const head = payload.kind === 'git-commit' ? '提交完成！🎉\n' : '测试全过！🎉\n';
      const threadId = payload.threadId ?? undefined;
      animation.showMessage(`${head}${payload.text}`, threadId);
      announce({
        category: 'milestone',
        cue: payload.kind === 'git-commit' ? 'commit' : 'tests',
        fallbackText: payload.kind === 'git-commit' ? '提交完成' : '测试通过',
      });
      if (animation.isWorkingRef.current) {
        animation.playWorkSpecial(ANIMATION_GROUPS.workEnd);
      } else {
        animation.playSpecial(ANIMATION_GROUPS.workEnd);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [animation, settingsRef, announce],
  );

  /** 等待人工交互（输入/审批门；比轮询快，气泡可点击跳转） */
  const handleInteraction = useCallback(
    (payload: { threadId: string; kind: 'input' | 'approval'; title: string }) => {
      if (!animation.isWorkingRef.current) {
        return;
      }
      const text =
        payload.kind === 'approval'
          ? `${payload.title} 需要你确认工具执行～`
          : `${payload.title} 在等你输入呢～`;
      animation.showMessage(text, payload.threadId);
      announce({
        category: 'approval',
        cue: payload.kind === 'approval' ? 'approval' : 'input',
        fallbackText: payload.kind === 'approval' ? '需要确认' : '等你输入',
      });
    },
    [animation, announce],
  );

  /** 轮次失败安慰（错误摘要气泡+安慰台词） */
  const handleTurnFailed = useCallback(
    (payload: { threadId: string; title: string; error: string }) => {
      /** 提示音设置切片 */
      const soundOptions = resolveSoundOptions(settingsRef.current);
      playFail(soundOptions);
      const head = payload.error ? `：${payload.error.slice(0, 40)}` : '';
      animation.showMessage(`出错了…别灰心\n${payload.title}${head}`, payload.threadId);
      announce({ category: 'workEnd', cue: 'failed', fallbackText: '出错了' });
      if (animation.isWorkingRef.current) {
        animation.playWorkSpecial(ANIMATION_GROUPS.workDisturbed);
      } else {
        animation.playSpecial(ANIMATION_GROUPS.workDisturbed);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [animation, settingsRef, announce],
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
      /** 互动短句（按来源区分，均不朗读详细内容） */
      const noticeSpeech =
        kind === 'pomodoro' ? '休息一下' : kind === 'night-care' ? '早点休息' : '陪你聊会儿';
      announce({ category: 'interaction', fallbackText: noticeSpeech });
      animation.playSpecial(pickRandomAvoidRepeat(selectIdleTheaterPool(chatPackAnimations), null), text);
    },
    [animation, settingsRef, announce, workOutputActive, chatPackAnimations],
  );

  /** 下载通知：气泡展示完整内容，按结果播放音效并播报摘要 */
  const handleDownloadNotice = useCallback(
    (payload: DownloadNoticePayload) => {
      const current = settingsRef.current;
      if (!current?.enabled || !current.downloadNotice) {
        return;
      }
      const bubbleText = payload.body
        ? `${payload.title}\n${payload.body}`
        : payload.title;
      animation.showMessage(bubbleText);
      const soundOptions = resolveSoundOptions(current);
      if (payload.ok) {
        playSuccess(soundOptions);
      } else {
        playFail(soundOptions);
      }
      announce({
        category: 'download',
        fallbackText: payload.speech || payload.title,
      });
    },
    [animation, settingsRef, announce],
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
    handleDownloadNotice,
    handlePomodoro,
    handleNightCare,
    handleTheater,
    handleToolEvent,
    handleMilestone,
    handleInteraction,
    handleTurnFailed,
    handlePetInteractSpeech,
    handleMenuAction,
    executeChatTurn: executeTurn,
  };
};
