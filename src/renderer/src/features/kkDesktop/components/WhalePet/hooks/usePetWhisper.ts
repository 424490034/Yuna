/**
 * usePetWhisper — 桌宠碎碎念（周期/手动 → LLM 优先、静态池兜底 → whisper 演出动画 + 气泡）。
 *
 * 复用 usePetChat 的 LLM 通道，但走独立碎碎念提示词与独立记忆命名空间（`<petId>#whisper`），
 * 避免碎碎念轮次污染闲聊记忆；手动触发才念出，周期自动静默；
 * 睡觉中、被第三方锁占用、页面隐藏时跳过本轮。
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type { PetSettings } from '../../../../../../../main/utils/petDesktop/petSettings';
import { useIdeVoiceSpeak } from '../../../../../apis/ai/ideVoice';
import type { PetAnimations } from '../consts/animationConfig';
import { PET_PHRASES, pickPhrase } from '../consts/phrases';
import { PET_MENU_ACTION_EVENT, type PetMenuActionDetail } from '../petMenuModel';
import { pickRandomAvoidRepeat } from '../utils/schedule';
import { playVoiceCue } from '../utils/voiceCue';
import { announceWhisperVoice, type PetVoiceSpeakOptions } from '../utils/voiceAnnounce';
import { selectWhisperPool } from '../utils/packAnimationPools';
import { PET_DEFAULT_PERSONA, resolvePetPersona } from './petChatModel';
import { usePetChat } from './usePetChat';

/** 手动碎碎念触发事件名 */
export const PET_WHISPER_TRIGGER_EVENT = 'pet-whisper:trigger';
/** 手动触发负载 */
export type PetWhisperTriggerDetail = { petId?: string };
/** 缺省周期（秒；设置未就绪时兜底）/ 正文上限 / 送给模型的输入 */
const DEFAULT_WHISPER_INTERVAL_SEC = 300;
const WHISPER_MAX_CHARS = 120;
const WHISPER_PROMPT_TEXT = '随便说一句日常碎碎念，一句就好，20 字以内。';

/** 两位补零 */
const pad2 = (value: number): string => String(value).padStart(2, '0');

/** 当下时间背景（日期/星期/时刻/时段/工作日或周末），注入碎碎念系统提示 */
export const buildPetTimeContext = (now: Date = new Date()): string => {
  /** 星期名 */
  const weekday = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()];
  /** 小时 */
  const hour = now.getHours();
  /** 时段 */
  const period =
    hour < 5 ? '凌晨' : hour < 9 ? '清晨' : hour < 12 ? '上午' : hour < 14 ? '中午' : hour < 18 ? '下午' : hour < 23 ? '晚上' : '深夜';
  /** 工作日/周末 */
  const dayKind = now.getDay() === 0 || now.getDay() === 6 ? '周末' : '工作日';
  return `现在是 ${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 ${weekday} ${pad2(hour)}:${pad2(now.getMinutes())}（${period}，${dayKind}）。`;
};

/** 碎碎念配图候选（名称 + 用途描述；随机抽一张让模型贴合情绪说话） */
export interface PetWhisperMeme {
  /** 表情包名称（气泡标记与图片路由依据） */
  name: string;
  /** 用途描述（交给模型贴合） */
  description: string;
}

/** 带图碎碎念输入：随机抽定的表情包作为本轮语境，图由调用方展示，模型只负责贴合说话 */
export const buildWhisperMemePrompt = (base: string, meme: PetWhisperMeme): string =>
  `${base}\n这次会配一张表情包一起显示，图的内容是：${meme.name}（${meme.description}）。\n请让这句话和这张图的情绪/场景自然契合，像是配合画面说出来的；不要描述画面本身。`;

/** LLM 通道最小契约 */
export interface PetWhisperEngine {
  send: (text: string) => Promise<{ ok: boolean; text: string }>;
}

/** 跳过判定场景与判定（任一命中即跳过本轮） */
export type PetWhisperSkipScene = { sleeping?: boolean; hidden?: boolean; locked?: boolean };

export const isWhisperSkipScene = (scene: PetWhisperSkipScene): boolean =>
  Boolean(scene.sleeping || scene.hidden || scene.locked);

/** 碎碎念系统提示词（人设 + 名字 + 当下时间背景 + 环境；功能指令走用户正文） */
export const buildWhisperInstruction = (
  persona: string,
  envLine = '',
  name = '',
  now: Date = new Date(),
): string => {
  /** 生效人设 */
  const effective = persona.trim() || PET_DEFAULT_PERSONA;
  /** 宠物名 */
  const petName = name.trim();
  /** 环境行 */
  const env = envLine.trim();
  return [
    effective,
    petName ? `你的名字是“${petName}”。` : '',
    buildPetTimeContext(now),
    env ? `当下：${env}` : '',
  ]
    .filter((line) => line.length > 0)
    .join('\n\n');
};

/** hook 入参 */
export interface UsePetWhisperOptions {
  /** 实例 id（气泡定向与记忆命名空间归属） */
  petId: string;
  /** 启用态（缺省读实例 whisperEnabled + 总开关） */
  enabled?: boolean;
  /** 周期秒（缺省读 eventsRefreshSec.whisper） */
  intervalSec?: number;
  /** 当前素材包动画清单（碎碎念演出池按包选择） */
  animations?: PetAnimations | null;
  /** 表情包候选池（非空时随机抽一张作为碎碎念配图） */
  memes?: PetWhisperMeme[];
  /** pack 级人设（实例级 whisperPrompt 优先） */
  persona?: string;
  /** 当下环境行（城市/天气；可空） */
  envLine?: string;
  /** 设置快照与引用（周期/开关/人设/念出门禁来源） */
  settings: PetSettings;
  settingsRef: MutableRefObject<PetSettings>;
  /** 解析后的 TTS 音量（0-100） */
  voiceVolume?: number;
  /** 气泡 / 演出动画 / 念出出口 */
  onSay: (text: string) => void;
  playAnimation: (name: string) => void;
  announce?: (text: string) => void;
  /** 睡眠判定 / 锁占用 / LLM 通道注入 */
  phaseRef?: MutableRefObject<string>;
  isLocked?: () => boolean;
  chat?: PetWhisperEngine;
}

/** hook 控制器 */
export type PetWhisperController = {
  /** 触发一次碎碎念（含演出与气泡；manual=true 时念出） */
  triggerWhisper: (manual?: boolean) => Promise<void>;
  /** 仅生成正文（LLM 优先、静态池兜底；供对外 API 取文本后自行呈现） */
  generateWhisperText: () => Promise<string>;
};

/** 默认跳过判定（睡觉/锁占用/页面隐藏） */
const resolveSkip = (options: UsePetWhisperOptions): boolean =>
  isWhisperSkipScene({
    sleeping: (options.phaseRef?.current ?? 'idle').startsWith('sleep'),
    hidden: typeof document !== 'undefined' && document.visibilityState === 'hidden',
    locked: options.isLocked ? options.isLocked() : false,
  });

/** 桌宠碎碎念（周期 LLM + 静态池兜底 + whisper 演出 + 手动念出） */
export const usePetWhisper = (options: UsePetWhisperOptions): PetWhisperController => {
  /** 最新入参引用（定时器/事件闭包读取免依赖抖动） */
  const optionsRef = useRef(options);
  optionsRef.current = options;
  /** 实例 id 与设置 */
  const { petId, settings, settingsRef } = options;
  /** 目标实例配置、启用态、周期秒、生效人设与提示词 */
  const instance = settings.pets.find((item) => item.id === petId);
  const enabled = options.enabled ?? (instance?.whisperEnabled !== false && settings.enabled !== false);
  const intervalSec = Math.max(
    1,
    options.intervalSec ?? settings.eventsRefreshSec.whisper ?? DEFAULT_WHISPER_INTERVAL_SEC,
  );
  const persona = resolvePetPersona({ instance: instance?.whisperPrompt, pack: options.persona ?? '' });
  /** 宠物名（人设追加「你的名字是…」，缺省用实例 id） */
  const petName = instance?.name?.trim() || petId;
  const whisperInstruction = useMemo(
    () => buildWhisperInstruction(persona, options.envLine ?? '', petName),
    [persona, options.envLine, petName],
  );
  /** 内置 LLM 通道（独立记忆命名空间；0 轮历史） */
  const innerChat = usePetChat({
    petId: `${petId}#whisper`,
    persona: whisperInstruction,
    envLine: '',
    memoryRounds: 0,
    imageEnabled: false,
  });
  /** 实际 LLM 通道（测试可注入） */
  const engine = options.chat ?? innerChat;
  /** ide TTS 调用与引用 */
  const [, ideVoiceSpeak] = useIdeVoiceSpeak();
  const speakRef = useRef(ideVoiceSpeak);
  speakRef.current = ideVoiceSpeak;
  /** 音量引用（闭包读最新解析音量） */
  const volumeRef = useRef(options.voiceVolume ?? 0);
  volumeRef.current = options.voiceVolume ?? 0;

  /** 桌宠 TTS 调用（失败返回 false，不抛错） */
  const speakPetVoice = useCallback(
    async (text: string, speakOptions: PetVoiceSpeakOptions): Promise<boolean> => {
      try {
        const response = await speakRef.current({
          data: { text, entry: speakOptions.entry, awaitCompletion: speakOptions.awaitCompletion },
        });
        return response?.data?.ok === true;
      } catch {
        return false;
      }
    },
    [],
  );
  /** 缺省念出入口（分类门禁与音源优先级在 announceWhisperVoice 内） */
  const announceVoice = useCallback(
    (text: string) => {
      announceWhisperVoice({ text, manual: true }, settingsRef.current, {
        speak: speakPetVoice,
        playCue: playVoiceCue,
        volume: volumeRef.current,
      });
    },
    [settingsRef, speakPetVoice],
  );
  /** 触发中标记（防周期与手动并发） */
  const busyRef = useRef(false);
  /** 挂载标记（卸载后在途轮次结果直接丢弃，不再回调出口） */
  const mountedRef = useRef(true);
  /** 上一次演出动画（避重复） */
  const lastAnimRef = useRef<string | null>(null);

  /** 挂载态维护（卸载时置否，供在途轮次检查） */
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /** 生成一句碎碎念正文（LLM 优先，失败回落静态池；随机抽图后单行 + 截断） */
  const generateContent = useCallback(async (): Promise<{ text: string; memeName: string }> => {
    /** 本轮表情包候选池（whisperImageEnabled 关闭时不配图） */
    const memesEnabled = optionsRef.current.settingsRef?.current?.ai?.whisperImageEnabled !== false;
    const memes = memesEnabled ? optionsRef.current.memes ?? [] : [];
    // info 碎碎念没有对话上下文可依，随机抽一张再让模型贴合该图情绪
    const picked = memes.length > 0 ? memes[Math.floor(Math.random() * memes.length)] : null;
    /** 送给模型的输入（带图时附带该图内容说明） */
    const prompt = picked ? buildWhisperMemePrompt(WHISPER_PROMPT_TEXT, picked) : WHISPER_PROMPT_TEXT;
    /** LLM 生成正文（失败不打扰，回落静态池） */
    let generated = '';
    try {
      const reply = await engine.send(prompt);
      generated = reply.ok ? reply.text.trim() : '';
    } catch {
      generated = '';
    }
    const text = (generated || pickPhrase(PET_PHRASES.theater))
      .replace(/\s+/g, ' ')
      .slice(0, WHISPER_MAX_CHARS)
      .trim();
    return { text, memeName: picked?.name ?? '' };
  }, [engine]);

  /** 仅取正文（对外 API 用；睡觉/锁占用/页面隐藏时返回空串） */
  const generateWhisperText = useCallback(async (): Promise<string> => {
    if (resolveSkip(optionsRef.current)) {
      return '';
    }
    const { text } = await generateContent();
    return text;
  }, [generateContent]);

  /** 触发一次碎碎念（manual=true 时念出；周期自动静默） */
  const triggerWhisper = useCallback(
    async (manual = false): Promise<void> => {
      if (busyRef.current) {
        return;
      }
      // info 睡觉/锁占用/页面隐藏跳过本轮（手动同样跳过，避免睡中出声）
      if (resolveSkip(optionsRef.current)) {
        return;
      }
      busyRef.current = true;
      try {
        /** 归一化正文（含随机抽中的配图名） */
        const { text: content, memeName } = await generateContent();
        if (!content) {
          return;
        }
        // info 卸载后不再触发出演/气泡/念出（在途轮次静默丢弃）
        if (!mountedRef.current) {
          return;
        }
        /** 演出动画（events.whisper 池随机一段） */
        const nextAnim = pickRandomAvoidRepeat(selectWhisperPool(optionsRef.current.animations), lastAnimRef.current);
        if (nextAnim) {
          lastAnimRef.current = nextAnim;
          optionsRef.current.playAnimation(nextAnim);
        }
        // info 气泡带配图标记（PetBubble 解析为贴纸图）；念出只念正文不带标记
        optionsRef.current.onSay(memeName ? `${content}\n（配图：${memeName}）` : content);
        /** 手动才念出；周期自动静默 */
        if (manual) {
          (optionsRef.current.announce ?? announceVoice)(content);
        }
      } finally {
        busyRef.current = false;
      }
    },
    [generateContent, announceVoice],
  );

  /** 周期触发（enabled=false 不启动；周期变更重启；卸载清理） */
  useEffect(() => {
    if (!enabled) {
      return;
    }
    const timer = setInterval(() => {
      void triggerWhisper(false);
    }, intervalSec * 1000);
    return () => {
      clearInterval(timer);
    };
  }, [enabled, intervalSec, triggerWhisper]);

  /** 手动入口（专用触发事件 + 菜单动作总线 whisper 动作） */
  useEffect(() => {
    /** 专用触发事件 */
    const handleTrigger = (event: Event): void => {
      const detail = (event as CustomEvent<PetWhisperTriggerDetail>).detail;
      if (detail?.petId && detail.petId !== petId) {
        return;
      }
      void triggerWhisper(true);
    };
    /** 菜单动作总线（动作名未纳入菜单 id 联合，按字符串收窄） */
    const handleMenuAction = (event: Event): void => {
      const detail = (event as CustomEvent<PetMenuActionDetail>).detail;
      if (!detail || String(detail.action) !== 'whisper' || (detail.petId && detail.petId !== petId)) {
        return;
      }
      void triggerWhisper(true);
    };
    window.addEventListener(PET_WHISPER_TRIGGER_EVENT, handleTrigger);
    window.addEventListener(PET_MENU_ACTION_EVENT, handleMenuAction);
    return () => {
      window.removeEventListener(PET_WHISPER_TRIGGER_EVENT, handleTrigger);
      window.removeEventListener(PET_MENU_ACTION_EVENT, handleMenuAction);
    };
  }, [petId, triggerWhisper]);

  /** 控制器（引用稳定） */
  return useMemo(
    () => ({ triggerWhisper, generateWhisperText }),
    [triggerWhisper, generateWhisperText],
  );
};
