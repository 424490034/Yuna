import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { PetStageGroup } from './PetStage';
import type { PetStageController } from './PetStage';
import { PeekEdge } from './PeekEdge';
import { usePetWindow, type PeekSide } from './hooks/usePetWindow';
import { usePetSettings } from './hooks/usePetSettings';
import { usePetAnimation } from './hooks/usePetAnimation';
import { usePetInteractions } from './hooks/usePetInteractions';
import {
  useIdeWorkEvents,
  type WorkEndResult,
} from './hooks/useIdeWorkEvents';
import { useTimeAwareness, type TimeScene } from './hooks/useTimeAwareness';
import { useLocalReminders, type LocalReminderSettings } from './hooks/useLocalReminders';
import { usePetEventHandlers } from './hooks/usePetEventHandlers';
import { useWorkOutputBubble } from './hooks/useWorkOutputBubble';
import { useFocusThread } from './hooks/useFocusThread';
import type { UsageReportPayload } from './hooks/useIdeWorkEvents';
import { UsageBoard } from './UsageBoard';
import { OrbPet } from '../OrbPet';

import { TaskPanelHost } from './TaskPanelHost';
import { PetContextMenu, type PetMenuItemId } from './PetContextMenu';
import {
  PET_BALANCE_REFRESH_EVENT,
  PET_CHAT_OPEN_EVENT,
  PET_TODOS_OPEN_EVENT,
  type PetChatOpenDetail,
  type PetRefreshDetail,
} from './petMenuModel';
import { ChatPanel } from '../ChatPanel';
import type { ChatPanelPetView } from '../ChatPanel/types';
import { TodoPanel } from './TodoPanel';
import { usePetTodoReminders } from './hooks/usePetTodoReminders';
import { usePetMenuItems } from './hooks/usePetMenuItems';
import { usePetTrayAction } from './hooks/usePetTrayAction';
import type { PetMenuActionHooks } from './hooks/usePetEventHandlers';
import { ANIMATION_GROUPS } from './consts/animations';
import { PET_PHRASES, pickPhrase } from './consts/phrases';
import { clamp } from './utils/schedule';
import { setClickSoundEnabled } from './utils/clickSound';
import { usePetSettingsUpdate, usePetDesktopHide, usePetDesktopClose, usePetDesktopOpenSettings, usePetDesktopUsageReport } from '../../../../apis/ai/petDesktop';
import { usePetVoiceInput } from './hooks/usePetVoiceInput';
import { usePetHitArea, type PetInstanceState } from './hooks/usePetHitArea';
import { usePetPhysicsDriver } from './hooks/usePetPhysicsDriver';
import { usePetHotkeys } from './hooks/usePetHotkeys';
import { usePetLocalLoop, type PetLocalPhase } from './hooks/usePetLocalLoop';
import { usePetBubbleRouter } from './hooks/usePetBubbleRouter';
import type { PetWhisperController } from './hooks/usePetWhisper';
import {
  usePetWhisperScheduler,
  type WhisperSchedulerEntry,
} from './hooks/usePetWhisperScheduler';
import { DEFAULT_WHISPER_INTERVAL_SEC } from './hooks/petWhisperSchedule';
import { WhisperRunner } from './components/WhisperRunner';
import { usePetApiEventBridge } from './hooks/usePetApiEventBridge';
import { usePetApiActionBridge } from './hooks/usePetApiActionBridge';
import { publishPetApiFacade } from './hooks/usePetApi';
import { usePetBalance } from './hooks/usePetBalance';
import { usePetWeather } from './hooks/usePetWeather';
import { usePetApiLockState } from './hooks/usePetApiLockState';
import { PEEK_VISIBLE_PX } from './hooks/petDriverInstance';
import { petWindowSize } from '../../../../../../main/utils/routerWin/kkDesktop/petWindowGeometry';
import {
  resolveInstanceAnimations,
  resolveMemeManifest,
  resolvePackMemes,
  resolvePackPersonaPrompt,
  resolvePackSleepPhrases,
  resolvePackWorkStatusTexts,
} from './hooks/packRegistry';
import { DEFAULT_ANIMATIONS, type SleepPhrasePools } from './consts/animationConfig';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { Radius } from '../../../../styles/Radius';

/** 宠物显示尺寸夹取区间（px，与设置存储/RPC 白名单一致），实际值取设置快照 */
const PET_SIZE_MIN = 40;
const PET_SIZE_MAX = 400;
/** 设置缺失时的兜底尺寸（px） */
const PET_SIZE_FALLBACK = 260;

/** 逐屏工作区形状（贴边锚定与最近显示器定位） */
type PetWorkDisplay = {
  id: number;
  bounds: { x: number; y: number; width: number; height: number };
  workArea: { x: number; y: number; width: number; height: number };
  scaleFactor: number;
};

/** 取离指定世界坐标最近的显示器（贴边时按宠物所在屏取边缘） */
const findNearestDisplay = (
  x: number,
  y: number,
  displays: readonly PetWorkDisplay[],
): PetWorkDisplay | null => {
  let best: PetWorkDisplay | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const display of displays) {
    const wa = display.workArea;
    const dx = Math.max(wa.x - x, 0, x - (wa.x + wa.width));
    const dy = Math.max(wa.y - y, 0, y - (wa.y + wa.height));
    const dist = dx * dx + dy * dy;
    if (dist < bestDist) {
      bestDist = dist;
      best = display;
    }
  }
  return best;
};

/** 实例配置最小切片（渲染侧多实例遍历消费；完整类型见 petSettingsSchema） */
type PetInstanceConfigLike = {
  /** 实例唯一 id */
  id: string;
  /** 实例尺寸（px；缺省回退全局 size） */
  size?: number;
  /** 素材包根目录名（已登记 pack 实例动画走静态路由；缺省内置表） */
  packRoot?: string;
  /** 展示面（desktop/both 渲染） */
  display?: 'web' | 'desktop' | 'both' | 'none';
  /** 固定位置开关（关闭后受重力/甩抛影响） */
  fixedEnabled?: boolean;
  /** 睡觉台词覆盖池（实例级三层文案来源；缺省回落 pack 层/默认层） */
  sleepPhrases?: {
    /** 梦话台词池覆盖 */
    sleepTalk?: string[];
    /** 被扰拒绝台词池覆盖 */
    disturbed?: string[];
    /** 愤怒唤醒台词池覆盖 */
    angryWake?: string[];
  };
};

/** 次实例舞台控制器注册表（petId → 控制器；模块级供 LocalLoopBinder 与快照上报消费） */
const localStageRegistry = new Map<string, PetStageController>();
/** 次实例本地阶段引用注册表（petId → 阶段引用；state-report sleeping 判定读实时值） */
const localPhaseRegistry = new Map<string, React.MutableRefObject<PetLocalPhase>>();
/** 次实例睡觉切换注册表（petId → toggle；悬停快捷键 S 路由） */
const localSleepToggles = new Map<string, () => void>();
/** 最近悬停实例 id（快捷键路由依据；pointerEnter 更新） */
let hotkeyHoverId = '';

/** 根容器（实体窗口内铺满；透明区不响应交互，窗口拖动仅经宠物本体） */
const PetRoot = styled.div`
  position: absolute;
  inset: 0;
  overflow: hidden;
  /* info 根层不响应点击：透明背景与底部空白交给窗口穿透守卫，交互元素各自恢复 auto */
  pointer-events: none;
  -webkit-app-region: no-drag;
`;

/** 宠物区（物理驱动实例坐标窗口内 absolute 定位；贴边时纵向铺满、横向裁切为边缘 40px 条） */
const PetLayer = styled.div<{
  $peekSide: PeekSide | null;
}>`
  position: absolute;
  top: 0;
  height: 100%;
  pointer-events: none;
  -webkit-app-region: no-drag;
  z-index: 10;
  ${({ $peekSide }) =>
    $peekSide
      ? `
        ${$peekSide === 'left' ? 'left: 0;' : 'right: 0;'}
        width: ${PEEK_VISIBLE_PX}px;
        overflow: hidden;
      `
      : `
        left: 0;
        width: 100%;
        overflow: visible;
      `}
`;

/** 看板外部点击遮罩（铺满窗口透明层；z-index 低于看板与宠物区、高于其余内容） */
const BoardBackdrop = styled.div`
  position: absolute;
  inset: 0;
  z-index: 5;
  pointer-events: auto;
  -webkit-app-region: no-drag;
`;

/** 贴边偷看热区（覆盖动画裁切层，点击唤出；也用于穿透守卫命中上报） */
const PeekHit = styled.div<{ $side: PeekSide; $y: number; $size: number }>`
  position: absolute;
  top: ${({ $y }) => $y}px;
  ${({ $side }) => ($side === 'left' ? 'left: 0;' : 'right: 0;')}
  width: ${PEEK_VISIBLE_PX}px;
  height: ${({ $size }) => $size}px;
  cursor: pointer;
  z-index: 30;
  pointer-events: auto;
  -webkit-app-region: no-drag;
`;

/** 🎤 语音输入按钮（主实例本体左上角小徽标；STT 不可用或空闲时隐藏） */
const MicToggle = styled.button`
  position: absolute;
  top: -6px;
  left: -6px;
  border: 1px solid ${Color.BorderPrimary};
  border-radius: ${Radius.Full};
  width: 26px;
  height: 26px;
  font-size: ${FontSize.Menu};
  color: ${Color.TextPrimary};
  cursor: pointer;
  background: ${Color.BackgroundPrimary};
  box-shadow: 0 2px 8px ${Color.CardHoverShadow};
  z-index: 15;
  pointer-events: auto;

  &:hover {
    background: ${Color.BackgroundSecondary};
  }
`;

/** 次实例本地循环绑定入参（模块级组件防父级重渲重挂） */
type LocalLoopBinderProps = {
  /** 实例 id */
  petId: string;
  /** 实例素材包根目录（pack 实例待机/睡姿池换包；内置实例传 'main'） */
  packRoot: string;
  /** 实例包级睡觉台词（随包接管入睡/醒来；缺省回落内置文案） */
  packSleepPhrases: SleepPhrasePools | null;
  /** 说话路由（梦话/入睡文案入实例气泡队列） */
  onSay: (petId: string, text: string) => void;
  /** 梦话周期毫秒 */
  sleepTalkMs: number;
};

/** 次实例本地循环绑定组件（渲染 null 不产出 DOM；睡觉切换/阶段写入模块级注册表） */
const LocalLoopBinder: React.FC<LocalLoopBinderProps> = ({
  petId,
  packRoot,
  packSleepPhrases,
  onSay,
  sleepTalkMs,
}) => {
  /** 说话路由引用（闭包读取最新值防依赖抖动） */
  const onSayRef = useRef(onSay);
  onSayRef.current = onSay;
  /** 本地循环（待机+睡觉+梦话；packRoot 变化即换包重建池） */
  const loop = usePetLocalLoop({
    enabled: true,
    getStage: useCallback(() => localStageRegistry.get(petId) ?? null, [petId]),
    onSay: useCallback((text: string) => onSayRef.current(petId, text), [petId]),
    packRoot,
    packSleepPhrases,
    sleepTalkMs,
  });
  /** 注册表登记（挂载写入、卸载注销：睡觉切换 + 阶段引用实时值） */
  useEffect(() => {
    localSleepToggles.set(petId, loop.toggleSleep);
    localPhaseRegistry.set(petId, loop.phaseRef);
    return () => {
      localSleepToggles.delete(petId);
      localPhaseRegistry.delete(petId);
    };
  }, [petId, loop]);
  return null;
};

/** WhalePet 入参（一窗一宠：每窗只承载一个实例） */
export type WhalePetProps = {
  /** 本窗口承载的实例 id（主进程按 ?petId= 建窗；缺省回退首个可见实例） */
  petId?: string;
};

/** DeepSeek 娘桌宠（独立窗口点击穿透 + 世界坐标漫游 + 贴边偷看） */
export const WhalePet: React.FC<WhalePetProps> = ({ petId: selfPetIdOption }) => {
  /** 设置快照订阅（'settings' 事件维护；含 ref 供回调读最新值） */
  const petSettingsState = usePetSettings();
  const { settings, settingsRef, pets, packs } = petSettingsState;

  /** 同步点击音效开关到音效模块（点击本体时按此决定是否播放内置鸭子音） */
  useEffect(() => {
    setClickSoundEnabled(settings?.clickSoundEnabled !== false);
  }, [settings?.clickSoundEnabled]);

  /** 动画编排（待机轮播/单次插播/工作轮播；显式消费 packs 快照避免晚到时停留内置皮肤） */
  const animation = usePetAnimation(packs);
  const {
    stageRef,
    phaseRef,
    isWorkingRef,
    bubbleMessage,
    playIdleCycle,
    playSpecial,
    showMessage,
  } = animation;

  /** 每实例气泡路由（次实例/梦话文案 map；主实例走编排 bubbleMessage） */
  const bubbleRouter = usePetBubbleRouter();

  /** 语音输入（挂载自检 TTS/STT；麦克风录音 → ide 转写） */
  const voiceInput = usePetVoiceInput();

  /** 语音能力提醒已展示标记（每次会话仅提醒一次） */
  const voiceNoticeShownRef = useRef(false);
  /** 组件挂载标记（异步轮询回调内判活，卸载即停止空转） */
  const mountedRef = useRef(true);
  /** 挂载标记维护（卸载置假；回调内不再触碰已卸载实例） */
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  /** 最近一次转写文本引用（气泡点击复制源） */
  const lastTranscriptRef = useRef('');
  /** 首次待机是否已启动（选中外部素材包时等待 packs 快照，避免先闪默认皮） */
  const idleStartedRef = useRef(false);
  /** STT 自检结果变化：不可用时气泡提醒一次（内置语音播报不依赖 TTS 引擎） */
  useEffect(() => {
    const status = voiceInput.voiceStatus;
    if (!status || voiceNoticeShownRef.current) {
      return;
    }
    voiceNoticeShownRef.current = true;
    if (!status.stt.ok) {
      showMessage('语音输入未就绪，可在 ide 设置 → 语音中配置');
    }
  }, [voiceInput.voiceStatus, showMessage]);

  /** 宠物显示尺寸（从设置夹取 240-400；缺失时兜底 260） */
  const petSize = useMemo(
    () => clamp(settings?.size ?? PET_SIZE_FALLBACK, PET_SIZE_MIN, PET_SIZE_MAX),
    [settings],
  );

  /** 桌面世界坐标工作区（显示器工作区并集；多屏物理边界，一窗一宠共享） */
  const [worldWorkArea, setWorldWorkArea] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  }>({
    x: 0,
    y: 0,
    width: window.screen.availWidth || window.innerWidth,
    height: window.screen.availHeight || window.innerHeight,
  });

  /** 屏幕几何是否已拉取（物理启动门控：避免几何到达前用当前屏兜底边界夹取错位） */
  const [geometryReady, setGeometryReady] = useState(false);

  /** 逐屏工作区（贴边锚定按宠物所在显示器取边） */
  const [worldDisplays, setWorldDisplays] = useState<
    Array<{
      id: number;
      bounds: { x: number; y: number; width: number; height: number };
      workArea: { x: number; y: number; width: number; height: number };
      scaleFactor: number;
    }>
  >([]);

  /** 拉取屏幕几何（多屏工作区并集；物理世界坐标基准） */
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve(window.electron?.pet?.getScreenGeometry?.())
      .then((geo) => {
        if (!cancelled && geo?.workArea) {
          setWorldWorkArea(geo.workArea);
          setWorldDisplays(Array.isArray(geo.displays) ? geo.displays : []);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) {
          setGeometryReady(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /** 世界坐标物理边界（多显示器工作区并集） */
  const worldBounds = useMemo(
    () => ({
      minX: worldWorkArea.x,
      minY: worldWorkArea.y,
      maxX: worldWorkArea.x + worldWorkArea.width,
      maxY: worldWorkArea.y + worldWorkArea.height,
    }),
    [worldWorkArea],
  );

  /** 世界边界引用（对外 API 归一化坐标换算实时读取，避免回调依赖抖动） */
  const worldBoundsRef = useRef(worldBounds);
  worldBoundsRef.current = worldBounds;

  /** 本窗口实例 id（URL 指定优先；不存在时回退首个可见实例） */
  const selfPetId = useMemo(() => {
    /** 桌面可见实例（display 含 desktop 渲染） */
    const visible = pets.filter((pet) => pet.display !== 'none' && pet.display !== 'web');
    if (selfPetIdOption && visible.some((pet) => pet.id === selfPetIdOption)) {
      return selfPetIdOption;
    }
    return visible[0]?.id ?? pets[0]?.id ?? 'main';
  }, [pets, selfPetIdOption]);

  /** 本窗实例列表（仅本实例；一窗一宠，物理与状态均单实例化） */
  const petInstances = useMemo<PetInstanceConfigLike[]>(() => {
    /** 本窗实例配置（响应式快照，主进程推送增删即重算） */
    const config = pets.find((pet) => pet.id === selfPetId);
    if (config && config.display !== 'none' && config.display !== 'web') {
      return [config];
    }
    // info 兜底：配置缺失/隐藏时回退全局 size 单实例（单实例行为零回退）
    return [{ id: selfPetId, size: petSize }];
  }, [pets, selfPetId, petSize]);

  /** 本窗是否主实例窗口（首个桌面可见实例；全局行为/碎碎念编排/天气/提醒仅主实例执行，避免多窗重复） */
  const isPrimaryWindow = useMemo(() => {
    /** 桌面可见实例 */
    const visible = pets.filter((pet) => pet.display !== 'none' && pet.display !== 'web');
    /** 主实例 id（首个可见实例，缺省首只/ main） */
    const firstId = visible[0]?.id ?? pets[0]?.id ?? 'main';
    return selfPetId === firstId;
  }, [pets, selfPetId]);

  /** 移除实例气泡清理（实例删除后清空路由队列残留，防上报与渲染残留过期文案） */
  useEffect(() => {
    /** 存活实例 id 集合 */
    const aliveIds = new Set(petInstances.map((pet) => pet.id));
    for (const petId of Object.keys(bubbleRouter.messages)) {
      if (!aliveIds.has(petId)) {
        bubbleRouter.clear(petId);
      }
    }
  }, [petInstances, bubbleRouter]);

  /** 主实例 id（编排实例 = 可见列表首只） */
  const primaryPetId = petInstances[0]?.id ?? 'main';

  /** 存活实例 id 清单（对话残留清理依据；内容变化才影响面板重取） */
  const alivePetIds = useMemo(() => petInstances.map((pet) => pet.id), [petInstances]);

  /** 对话面板宠物视图（标签名/包根/实例人设） */
  const chatPetViews = useMemo<ChatPanelPetView[]>(
    () =>
      petInstances.map((pet) => {
        /** 实例配置（取展示名/人设） */
        const config = pets.find((item) => item.id === pet.id);
        return {
          id: pet.id,
          label: config?.name?.trim() || (pet.id === primaryPetId ? '主宠物' : pet.id),
          packRoot: pet.packRoot ?? 'main',
          whisperPrompt: config?.whisperPrompt,
        };
      }),
    [petInstances, pets, primaryPetId],
  );

  /** 对话面板实例 → 包级人设（三层第二层） */
  const chatPackPersonas = useMemo(() => {
    /** 输出映射 */
    const out: Record<string, string> = {};
    for (const pet of petInstances) {
      out[pet.id] = resolvePackPersonaPrompt(pet.packRoot ?? 'main', packs);
    }
    return out;
  }, [petInstances, packs]);

  /** 主实例素材包根（人设/台词/贴纸按包自动接管；缺省 main 走内置） */
  const primaryPackRoot = useMemo(
    () => pets.find((pet) => pet.id === primaryPetId)?.packRoot ?? 'main',
    [pets, primaryPetId],
  );

  // info 主实例素材包切换（右键/设置页写入 packRoot 后）：编排池整表换包，热生效
  useEffect(() => {
    animation.syncPrimaryPackRoot(primaryPackRoot);
  }, [primaryPackRoot, animation]);

  /** 主实例包级人设提示词（三层第二层；实例级 whisperPrompt 在消费 hook 内优先） */
  const packPersonaPrompt = useMemo(
    () => resolvePackPersonaPrompt(primaryPackRoot, packs),
    [primaryPackRoot, packs],
  );

  /** 主实例包级睡觉台词覆盖池（入睡/醒来/被扰拒绝；无覆盖回落内置文案） */
  const packSleepPhrases = useMemo(
    () => resolvePackSleepPhrases(primaryPackRoot, packs),
    [primaryPackRoot, packs],
  );

  /** 主实例包级工作状态台词（6 档；空数组表示无包层覆盖） */
  const packWorkStatusTexts = useMemo(
    () => resolvePackWorkStatusTexts(primaryPackRoot, packs),
    [primaryPackRoot, packs],
  );

  /** 主实例包内表情贴纸索引（名称 → 用途描述；空对象回落内置静态表） */
  const packMemes = useMemo(
    () => resolvePackMemes(primaryPackRoot, packs),
    [primaryPackRoot, packs],
  );

  /** 碎碎念配图候选池（包内 memes 优先，否则内置 27 张；随机抽一张让模型贴合情绪） */
  const whisperMemes = useMemo(
    () =>
      resolveMemeManifest(packMemes).entries.map((entry) => ({
        name: entry.name,
        description: entry.description,
      })),
    [packMemes],
  );

  /** 主实例包内动画清单（动作标签/睡姿等随包接管；未登记包回落内置清单） */
  const packAnimations = useMemo(
    () => resolveInstanceAnimations(primaryPackRoot, DEFAULT_ANIMATIONS, packs),
    [primaryPackRoot, packs],
  );

  // info 工作状态台词接线：主实例开关关闭时不下发（不冒泡），开启时随皮肤包换台词池
  const workStatusEnabled =
    pets.find((pet) => pet.id === primaryPetId)?.workStatusEnabled ?? true;
  useEffect(() => {
    animation.syncWorkStatusTexts(workStatusEnabled ? packWorkStatusTexts : []);
  }, [animation, workStatusEnabled, packWorkStatusTexts]);

  /** 第三方占用锁状态（锁占用期间余额播报与周期碎碎念让路） */
  const apiLock = usePetApiLockState();

  /** 天气与环境行（右键查询 + 启动静默预热；环境行注入对话与碎碎念提示词） */
  const weather = usePetWeather({
    petId: primaryPetId,
    playSpecial: useCallback((name: string) => animation.playSpecial(name), [animation]),
    // info 主实例气泡由编排状态承载（路由 map 渲染时会被编排文本覆盖），定向播报按实例分流
    say: useCallback(
      (petId: string, text: string) => {
        if (petId === primaryPetId) {
          animation.showMessage(text);
          return;
        }
        bubbleRouter.say(petId, text);
      },
      [primaryPetId, animation, bubbleRouter],
    ),
    phaseRef,
    // info 多窗口仅主实例窗口预热天气，避免各窗各查一份
    enabled: isPrimaryWindow,
  });

  /** 贴边偷看状态（本体隐藏、动画暂停；与拖动互斥） */
  const [peekSide, setPeekSide] = useState<PeekSide | null>(null);

  /** 提醒调度设置切片引用（useLocalReminders 每 tick 读取） */
  const reminderSettingsRef = useRef<LocalReminderSettings | null>(null);

  /** 用量报表状态（📊 看板数据源；随收工推送刷新） */
  const [usageReport, setUsageReport] = useState<UsageReportPayload | null>(null);
  /** 📊 看板弹层开关 */
  const [boardOpen, setBoardOpen] = useState(false);
  /** 🗂 任务列表弹层开关（与看板互斥） */
  const [tasksOpen, setTasksOpen] = useState(false);
  /** 💬 对话窗弹层开关（与看板/任务列表互斥） */
  const [chatOpen, setChatOpen] = useState(false);
  /** 💬 对话归属实例 id（打开事件负载决定） */
  const [chatPetId, setChatPetId] = useState('main');
  /** ✅ 待办面板开关（与看板/任务列表互斥） */
  const [todosOpen, setTodosOpen] = useState(false);

  /** 右键菜单状态（null=关闭；坐标为窗口内视口坐标；petId 为右键目标实例） */
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; petId: string } | null>(null);

  /** 菜单/快捷键动作桥引用（字段在 interaction/driver 声明后写入；hook 内 ref 转发读取） */
  const menuActionHooksBridgeRef = useRef<PetMenuActionHooks>({});

  /** 第三方菜单项（pet:menu-items 推送订阅；主进程通道未就绪时空数组不渲染「更多」） */
  const thirdPartyMenuItems = usePetMenuItems();

  /** 托盘动作订阅（托盘「睡觉/起来」「回到原位」转 pet-menu:action 总线分发） */
  usePetTrayAction();

  /** 工作输出打字机气泡（单实例：handlers 喂入，渲染层消费同一实例） */
  const workOutput = useWorkOutputBubble({
    enabled: settings?.workOutputBubble ?? true,
  });

  /** ide 事件与本地提醒处理器 */
  const {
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
    handleToolEvent,
    handleMilestone,
    handleInteraction,
    handleTurnFailed,
    handlePetInteractSpeech,
    executeChatTurn,
  } = usePetEventHandlers({
    animation,
    // info 实例列表订阅为状态上报专用，事件处理器仅消费设置切片
    settings: petSettingsState,
    reminderSettingsRef,
    workOutput,
    // info 自检未完成时静音，避免按默认 100 误播；拿到状态后再恢复解析音量
    voiceVolume: voiceInput.voiceStatus?.tts.volume ?? 0,
    // info 菜单/快捷键动作桥：字段在 interaction/driver 声明后写入（回调延迟执行无 TDZ）
    menuActionHooks: menuActionHooksBridgeRef.current,
    // info 对话背景行（城市/天气）随天气查询结果注入，未查到时为空串
    chatEnvLine: weather.envLine,
    // info 三层人设第二层：包内人设优先（随皮肤自动接管），未配包人设时回落设置页全局默认
    chatPackPersona: packPersonaPrompt || (settings?.ai?.whisperPromptDefault ?? ''),
    // info 包内贴纸索引：随皮肤换包，对话选图优先用包内清单
    chatPackMemes: packMemes,
    // info 包内动作池：回复解析出的动作标签需落在该包清单内
    chatPackAnimations: packAnimations,
  });

  /** 位置记忆写入（形态/开关等设置写入，fire-and-forget） */
  const [, updatePetSettings] = usePetSettingsUpdate();

  /** 窗口位置代理（鲸鱼娘拖拽改走渲染层世界坐标物理 + 窗口跟随；精灵球整窗拖动） */
  const petWindow = usePetWindow({
    follow: (settings?.skin ?? 'whale') !== 'orb',
    onDragStart: useCallback(() => {
      setPeekSide(null);
      // info 拖动开始收起弹层，避免面板模式窗口与拖动会话状态互相覆盖
      setBoardOpen(false);
      setTasksOpen(false);
      setTodosOpen(false);
      setChatOpen(false);
    }, []),
    onDragSettle: useCallback(
      (settle) => {
        /** 固定位置实例落定后保存绝对屏幕坐标，重启仍回到自定义位置 */
        if (settle.petX === null || settle.petY === null) {
          return;
        }
        const current = settingsRef.current.pets;
        const target = current.find((item) => item.id === primaryPetId);
        if (!target || target.fixedEnabled === false) {
          return;
        }
        if (target.position.screenX === settle.petX && target.position.screenY === settle.petY) {
          return;
        }
        const next = current.map((item) =>
          item.id === primaryPetId
            ? {
                ...item,
                position: {
                  ...item.position,
                  screenX: settle.petX ?? undefined,
                  screenY: settle.petY ?? undefined,
                },
              }
            : item,
        );
        void updatePetSettings({ data: { pets: next } }).catch(() => undefined);
      },
      [primaryPetId, settingsRef, updatePetSettings],
    ),
  });

  /** 当前形态（settings 未就绪时默认鲸鱼娘） */
  const skin = settings?.skin ?? 'whale';
  /** 是否精灵球形态 */
  const isOrb = skin === 'orb';

  /** 形态/尺寸变化 → 同步窗口边界（主进程按 skin 取对应 petEdge 重建宠物模式窗口） */
  useEffect(() => {
    petWindow.syncSize(petSize);
    // info syncSize 引用稳定，按尺寸值与形态触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [petSize, skin]);

  /** 面板开关（看板/任务列表/待办/对话面板互斥）→ 同步窗口边界（仅开关值触发） */
  useEffect(() => {
    if (chatOpen) {
      // info 对话面板独立窗口规格（720x600，容纳标签/历史/输入区）
      petWindow.syncChat(true);
    } else if (tasksOpen) {
      petWindow.syncTasks(true);
    } else if (boardOpen || todosOpen) {
      // info 待办面板尺寸接近看板，复用看板窗口规格（任务面板窗口过大）
      petWindow.syncBoard(true);
    } else {
      petWindow.syncBoard(false);
    }
    // info syncBoard/syncTasks/syncChat 引用稳定，仅按开关值触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardOpen, tasksOpen, todosOpen, chatOpen]);

  /** 对话窗打开事件消费（T 键与右键「对话」统一派发，此处落地开关与归属实例） */
  useEffect(() => {
    const handleChatOpen = (event: Event): void => {
      /** 打开负载（petId 缺失时回落主实例） */
      const detail = (event as CustomEvent<PetChatOpenDetail>).detail;
      setChatPetId(detail?.petId || primaryPetId);
      setBoardOpen(false);
      setTasksOpen(false);
      setTodosOpen(false);
      setChatOpen(true);
    };
    window.addEventListener(PET_CHAT_OPEN_EVENT, handleChatOpen);
    return () => {
      window.removeEventListener(PET_CHAT_OPEN_EVENT, handleChatOpen);
    };
  }, [primaryPetId]);

  /** 智能跳转控制器（clickToIde 开关与防重复点击在控制器内判定） */
  const { focusThread } = useFocusThread({ settingsRef });

  /** 气泡点击转发到既有复制/跳转链路（原 handleBubbleCopy 逻辑） */
  const handleBubbleCopy = useCallback(() => {
    const threadId = animation.bubbleActionRef.current;
    if (threadId) {
      focusThread(threadId);
      animation.showMessage('');
      return;
    }
    const text = lastTranscriptRef.current;
    if (text) {
      void navigator.clipboard?.writeText(text).catch(() => undefined);
    }
  }, [animation, focusThread]);

  /** 气泡点击（无跳转目标时复制最近转写文本到剪贴板；多实例路由签名适配） */
  const handleBubbleClick = useCallback(
    (_petId: string) => {
      handleBubbleCopy();
    },
    [handleBubbleCopy],
  );

  /** 转写文本变化 → 气泡展示（可复制，8s 自动消退） */
  useEffect(() => {
    if (!voiceInput.transcript) {
      return;
    }
    lastTranscriptRef.current = voiceInput.transcript;
    showMessage(`${voiceInput.transcript}\n（已识别，点击气泡可复制）`);
    // info 转写文本展示后即清（气泡层复制走 PetBubble onClick 的 threadId 分支外的复制路径）
    voiceInput.clearTranscript();
  }, [voiceInput.transcript, showMessage, voiceInput]);

  /** 隐藏桌宠请求（走 nodeServer 隐藏窗口，控制中心磁贴可再唤出） */
  const [, fetchPetHide] = usePetDesktopHide();
  /** 退出桌宠请求（彻底销毁窗口） */
  const [, fetchPetClose] = usePetDesktopClose();
  /** 桌宠设置跳转请求（主进程聚焦 ide 并广播 openSettingsNav） */
  const [, fetchOpenSettings] = usePetDesktopOpenSettings();
  /** 用量报表即时构建请求（主进程构建后经事件桥推送） */
  const [, fetchUsageReport] = usePetDesktopUsageReport();

  /** 挂载即拉取一次用量报表（窗口重建后看板前置数据兜底） */
  const mountReportRef = useRef(fetchUsageReport);
  mountReportRef.current = fetchUsageReport;
  useEffect(() => {
    void mountReportRef.current().catch(() => undefined);
  }, []);

  /** 菜单关闭 */
  const handleMenuClose = useCallback(() => {
    setContextMenu(null);
  }, []);

  /** 看板/任务面板/待办面板/对话面板外部点击关闭 */
  const handleBoardClose = useCallback(() => {
    setBoardOpen(false);
    setTasksOpen(false);
    setTodosOpen(false);
    setChatOpen(false);
  }, []);

  /** 任务面板关闭 */
  const handleTasksClose = useCallback(() => {
    setTasksOpen(false);
  }, []);

  /** 对话窗关闭 */
  const handleChatClose = useCallback(() => {
    setChatOpen(false);
  }, []);

  /** 待办面板关闭 */
  const handleTodosClose = useCallback(() => {
    setTodosOpen(false);
  }, []);

  /** 形态宠物边长（精灵球固定 112（与主进程 ORB_PET_SIZE 一致），鲸鱼娘取设置尺寸） */
  const petEdge = isOrb ? 112 : petSize;

  /** 兜底初始中心（世界坐标；主进程铺放窗口 + 窗口内坐标换算；(0,0) 为合法贴角铺放非未推送） */
  const initialCenter = useMemo(() => {
    const pushed = petWindow.layout?.pet;
    if (pushed) {
      return {
        x: window.screenX + pushed.x + petEdge / 2,
        y: window.screenY + pushed.y + petEdge / 2,
      };
    }
    return {
      x: window.screenX + window.innerWidth / 2,
      y: window.screenY + window.innerHeight - petEdge / 2,
    };
  }, [petWindow.layout, petEdge]);

  /** 驱动器挂起条件（看板/任务列表/对话窗打开时暂停物理，避免宠物跑动遮挡浮层） */
  const driverSuspend = boardOpen || tasksOpen || chatOpen;

  /** 上次下发的窗口内容区（去重：位置未变不重复 IPC，降低 60fps 跟随开销） */
  const lastSentContentRef = useRef<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  /** 窗口跟随：每帧把本体世界坐标换算为本窗内容区边界，经 IPC 让窗口贴合本体（贴边时贴屏幕缘） */
  const handleDriverTick = useCallback(
    (snapshots: { id: string; x: number; y: number; size: number; vx?: number; vy?: number }[]) => {
      // info 面板模式/精灵球形态不跟随（面板由主进程规划窗口，精灵球整窗拖动）
      if (driverSuspend) {
        return;
      }
      const snap = snapshots.find((item) => item.id === primaryPetId);
      if (!snap) {
        return;
      }
      const edge = snap.size;
      // info 目标窗口尺寸按宠物边长推导（与主进程建窗公式一致），不依赖 window.innerWidth（首帧可能未稳定）
      const { width: winW, height: winH } = petWindowSize(edge);
      const boxX = snap.x - edge / 2;
      const boxY = snap.y - edge / 2;
      /** 目标窗口左上角（默认窗口居中贴合本体；贴边时贴屏缘只露 40px 条） */
      let winX: number;
      if (peekSide) {
        /** 宠物所在显示器（贴边按该屏取边缘） */
        const display = findNearestDisplay(snap.x, snap.y, worldDisplays);
        const wa = display?.workArea ?? worldWorkArea;
        winX = peekSide === 'left' ? wa.x : wa.x + wa.width - winW;
      } else {
        winX = boxX - (winW - edge) / 2;
      }
      const winY = boxY - (winH - edge);
      const next = {
        x: Math.round(winX),
        y: Math.round(winY),
        width: winW,
        height: winH,
      };
      // info 内容区未变则跳过 IPC（静止/贴边冻结时不再每帧空刷）
      const last = lastSentContentRef.current;
      if (
        last &&
        last.x === next.x &&
        last.y === next.y &&
        last.width === next.width &&
        last.height === next.height
      ) {
        return;
      }
      lastSentContentRef.current = next;
      window.electron?.pet?.setContentBounds?.({
        x: next.x,
        y: next.y,
        width: next.width,
        height: next.height,
        boxX: Math.round(boxX),
        boxY: Math.round(boxY),
        size: edge,
        bottomPad: winH - edge,
        vx: Math.round(snap.vx ?? 0),
        vy: Math.round(snap.vy ?? 0),
      });
    },
    [driverSuspend, primaryPetId, peekSide, worldDisplays, worldWorkArea],
  );

  /** 远端实例碰撞站场（其他窗口上报的世界坐标包围盒与速度；跨窗碰撞数据源） */
  const remoteStatesRef = useRef<
    Record<string, { x: number; y: number; vx: number; vy: number; size: number; bottomPad: number }>
  >({});

  /** 物理驱动器（rAF 循环 + 拖拽弹簧/甩抛/弹弓/贴边收起；orb 形态禁用；世界坐标 + 窗口跟随） */
  const driver = usePetPhysicsDriver({
    instances: isOrb
      ? null
      : petInstances.map((pet) => ({
          id: pet.id,
          size: pet.size ?? petEdge,
          fixed: pet.fixedEnabled !== false,
        })),
    initialCenter,
    worldBounds,
    ready: petWindow.layout !== null && geometryReady,
    // info 待办面板不冻结物理：面板独立于拖拽，拖宠物时面板保持打开
    suspend: driverSuspend,
    getPhysics: useCallback(() => settingsRef.current?.physics, [settingsRef]),
    phaseRef,
    onLocomotion: animation.setLocomotionSpeed,
    onPeek: setPeekSide,
    onTick: handleDriverTick,
    // info 跨窗碰撞：读取其他窗口站场 + 发起方回传动量
    remoteStates: useCallback(() => remoteStatesRef.current, []),
    onCollide: useCallback((targetId: string, vx: number, vy: number) => {
      window.electron?.pet?.collideResult?.({ targetId, vx, vy });
    }, []),
  });

  /** 跨窗碰撞站场订阅 + 被撞动量注入 */
  const applyImpulseRef = useRef(driver.applyImpulse);
  applyImpulseRef.current = driver.applyImpulse;
  useEffect(() => {
    const offStates = window.electron?.pet?.onFlightStates?.((states) => {
      /** 过滤掉自身，避免自撞 */
      const next: Record<
        string,
        { x: number; y: number; vx: number; vy: number; size: number; bottomPad: number }
      > = {};
      for (const [id, state] of Object.entries(states ?? {})) {
        if (id === selfPetId) {
          continue;
        }
        const raw = state as
          | {
              x?: unknown;
              y?: unknown;
              vx?: unknown;
              vy?: unknown;
              size?: unknown;
              bottomPad?: unknown;
            }
          | undefined;
        const size = Number(raw?.size);
        if (!raw || !Number.isFinite(size) || size <= 0) {
          continue;
        }
        next[id] = {
          x: Number(raw.x) || 0,
          y: Number(raw.y) || 0,
          vx: Number(raw.vx) || 0,
          vy: Number(raw.vy) || 0,
          size,
          bottomPad: Number(raw.bottomPad) || 0,
        };
      }
      remoteStatesRef.current = next;
    });
    const offHit = window.electron?.pet?.onHit?.((payload) => {
      applyImpulseRef.current(selfPetId, Number(payload?.vx) || 0, Number(payload?.vy) || 0);
    });
    return () => {
      offStates?.();
      offHit?.();
    };
  }, [selfPetId]);

  /** 主进程窗口拖动切片（鲸鱼娘物理拖拽与精灵球共用跨屏迁移） */
  const windowDrag = useMemo(
    () => ({
      begin: petWindow.dragStart,
      move: petWindow.dragMove,
      end: petWindow.dragEnd,
    }),
    [petWindow.dragStart, petWindow.dragMove, petWindow.dragEnd],
  );

  /** 最新驱动器引用（布局变化时直接落位，避免快照更新触发每帧重跑） */
  const driverRef = useRef(driver);
  driverRef.current = driver;

  /** 面板/尺寸布局变化时把主实例落到主进程规划的窗口内位置（实体小窗会移动/扩缩） */
  useEffect(() => {
    if (isOrb || !petWindow.layout) {
      return;
    }
    /** 主实例边长（多实例时优先取主实例自身尺寸） */
    const edge = petInstances.find((pet) => pet.id === primaryPetId)?.size ?? petEdge;
    /** 主进程规划的主实例左上角窗口内坐标 */
    const { pet } = petWindow.layout;
    // info 世界坐标 = 窗口屏幕原点 + 窗口内坐标；窗口由跟随通道贴合本体
    driverRef.current.moveToApi({
      petId: primaryPetId,
      x: window.screenX + pet.x + edge / 2,
      y: window.screenY + pet.y + edge / 2,
      mode: 'direct',
    });
  }, [isOrb, petInstances, petEdge, petWindow.layout, primaryPetId]);

  /** 驱动器首实例渲染快照（贴边冻结几何与主实例坐标事实源） */
  const driverSnapshot = !isOrb ? driver.getSnapshot() : null;

  /** 贴边冻结坐标（driverSnapshot 为世界坐标，换算为窗口内相对坐标——容器宽 40 锚定屏幕缘） */
  const peekLayout = useMemo<{ x: number; y: number }>(() => {
    // 容器左缘的窗口 x（right 贴边容器锚定窗口右缘，left 锚定 0）
    const originX = peekSide === 'right' ? window.innerWidth - PEEK_VISIBLE_PX : 0;
    if (driverSnapshot) {
      return {
        x: Math.round(driverSnapshot.x - window.screenX - petEdge / 2) - originX,
        y: Math.round(driverSnapshot.y - window.screenY - petEdge / 2),
      };
    }
    return {
      x: peekSide === 'left' ? PEEK_VISIBLE_PX - petEdge : 0,
      y: 0,
    };
  }, [driverSnapshot, peekSide, petEdge]);

  /** 宠物左上角窗口内坐标（跟随模式本体固定在窗口底部居中；面板/精灵球取主进程规划坐标） */
  const petLayout = useMemo<{ x: number; y: number }>(() => {
    /** 铺放布局（面板模式给窗口内坐标；宠物模式 board 为 null） */
    const pushed = petWindow.layout?.pet;
    /** 是否面板模式（窗口临时扩大） */
    const panelOpen = petWindow.layout?.board != null;
    // info 鲸鱼娘宠物模式窗口跟随：本体固定窗口底部居中（窗口移动即本体在屏幕移动）
    if (!isOrb && !panelOpen) {
      // info 窗口尺寸按宠物边长推导（与主进程建窗公式一致），避免用可能未稳定的 innerWidth
      const { width: winW, height: winH } = petWindowSize(petEdge);
      return { x: Math.round((winW - petEdge) / 2), y: winH - petEdge };
    }
    if (pushed) {
      return { x: pushed.x, y: pushed.y };
    }
    const { width: winW, height: winH } = petWindowSize(petEdge);
    return { x: Math.round((winW - petEdge) / 2), y: winH - petEdge };
  }, [isOrb, petWindow.layout, petEdge]);

  /** 面板铺放坐标（看板/任务列表/待办/对话面板互斥，共用主进程推送槽） */
  const panelLayout =
    boardOpen || tasksOpen || todosOpen || chatOpen ? petWindow.layout?.board ?? null : null;

  /** 实例视图数据（窗口跟随下本体固定在窗口内坐标；贴边时按 40px 条裁切露出边缘；朝向/挤压来自世界坐标物理快照） */
  const instanceViews = useMemo(
    () =>
      petInstances.map((pet) => {
        /** 该实例边长 */
        const edge = pet.size ?? petEdge;
        /** 该实例驱动器快照（世界坐标；用于朝向/挤压，位置由窗口跟随承载） */
        const snap = driver.getSnapshot(pet.id);
        // info packRoot 为 main 等内置种类时不传（走内置资源表），非内置且已登记 pack 时透传
        const packRoot = pet.packRoot && pet.packRoot !== 'main' ? pet.packRoot : undefined;
        /** 朝向 */
        const facing = (snap?.facing ?? 'left') as 'left' | 'right';
        /** 挤压 */
        const scaleY = snap?.scaleY ?? 1;
        // info 贴边：PetLayer 收为 40px 条（左贴露右缘、右贴露左缘），本体按条内局部坐标摆放
        if (peekSide && !isOrb) {
          return {
            id: pet.id,
            x: peekSide === 'left' ? PEEK_VISIBLE_PX - edge : 0,
            y: petLayout.y,
            size: edge,
            facing,
            scaleY,
            packRoot,
          };
        }
        return {
          id: pet.id,
          x: petLayout.x,
          y: petLayout.y,
          size: edge,
          facing,
          scaleY,
          packRoot,
        };
      }),
    [petInstances, driver, petLayout, petEdge, peekSide, isOrb],
  );

  /** 多实例气泡文案 map（主实例合成编排/打字机文本，次实例读路由 map） */
  const bubbleMessagesRender = useMemo<Record<string, string>>(() => {
    /** 输出 map（主实例文本覆盖写入） */
    const merged: Record<string, string> = { ...bubbleRouter.messages };
    /** 打字机文本非空时替换常规气泡（保留后写覆盖语义） */
    merged[primaryPetId] = workOutput.displayText || bubbleMessage;
    return merged;
  }, [bubbleRouter.messages, workOutput.displayText, bubbleMessage, primaryPetId]);

  /** 打字机覆盖路由（非空时主实例显示 override，其余实例保持各自队列文案） */
  const overridePetId = workOutput.displayText ? primaryPetId : '';
  /** 打字机覆盖内容 */
  const overrideText = workOutput.displayText;

  /** 组装全部实例状态快照（500ms 上报负载 instances[]；贴边实例跳过） */
  const getPetStates = useCallback((): PetInstanceState[] => {
    /** 输出数组 */
    const out: PetInstanceState[] = [];
    /** 编排阶段（睡觉链路阶段视为睡觉中） */
    const phase = animation.phaseRef.current;
    for (const pet of petInstances) {
      /** 该实例驱动器快照 */
      const snap = driver.getSnapshot(pet.id);
      // info 实例贴边冻结（peeked）时跳过上报（本体不可见）
      if (snap?.peeked) {
        continue;
      }
      /** 该实例边长 */
      const edge = pet.size ?? petEdge;
      /** 是否编排主实例 */
      const isPrimary = pet.id === primaryPetId;
      /** 次实例本地阶段（注册表存引用，读 .current 实时值） */
      const localPhase = localPhaseRegistry.get(pet.id)?.current ?? 'idle';
      /** 是否睡中（主实例读编排阶段，次实例读本地阶段实时值） */
      const sleeping = isPrimary
        ? phase === 'sleep-enter' || phase === 'sleep-loop'
        : localPhase === 'sleep-enter' || localPhase === 'sleep-loop';
      out.push({
        id: pet.id,
        // info 对外状态上报世界坐标（多窗口可统一换算）；未就绪用窗口屏幕原点 + 窗口内坐标兜底
        x: snap ? Math.round(snap.x - edge / 2) : Math.round(window.screenX + petLayout.x),
        y: snap ? Math.round(snap.y - edge / 2) : Math.round(window.screenY + petLayout.y),
        facing: snap?.facing ?? 'left',
        anim: isPrimary
          ? animation.stageRef.current?.getAnim() ?? ''
          : localStageRegistry.get(pet.id)?.getAnim() ?? '',
        sleeping,
        bubble: isPrimary
          ? workOutput.displayText || bubbleMessage || null
          : bubbleRouter.messages[pet.id] ?? null,
      });
    }
    return out;
  }, [animation, petInstances, primaryPetId, driver, petEdge, petLayout, workOutput, bubbleMessage, bubbleRouter.messages]);

  /** 快照组装器引用（定时器闭包读取最新实现，避免 interval 随依赖重建） */
  const getPetStatesRef = useRef(getPetStates);
  getPetStatesRef.current = getPetStates;

  /** 多实例快照上报（500ms 周期推送 instances[]；仅挂载建一次 interval 防每帧清理） */
  useEffect(() => {
    /** 周期上报闭包（读 ref 拿最新组装器） */
    const report = (): void => {
      window.electron?.pet?.reportState?.({ instances: getPetStatesRef.current() });
    };
    report();
    /** 定时器句柄 */
    const timer = setInterval(report, 500);
    return () => {
      clearInterval(timer);
    };
  }, []);

  /**
   * 穿透守卫命中区上报（pet:hit-area 数据源恢复）：
   * 本体矩形按多实例形态逐实例收集（driver 快照换算左上角 + 各自边长），
   * 气泡/看板/菜单/角标等 data-pet-hit 元素由 hook 动态扫描纳入；
   * skipStateReport 置位防与上方 instances[] 周期上报双通道重复。
   */
  usePetHitArea({
    // info 贴边时本体隐藏（peekSide 置位），矩形仅保留 data-pet-hit 热区与弹层
    // info 命中区为窗口内坐标：窗口跟随时本体固定窗口内位置，直接用 petLayout
    getPetRects: useCallback(
      () =>
        petInstances.map((pet) => ({
          x: petLayout.x,
          y: petLayout.y,
          size: pet.size ?? petEdge,
        })),
      [petInstances, petEdge, petLayout],
    ),
    peekSide,
    boardOpen,
    tasksOpen,
    contextMenuOpen: contextMenu !== null,
    // info 气泡可点击语义保留：主实例编排文案或打字机非空、次实例路由 map 有文案均视为可见
    bubbleVisible: Object.keys(bubbleMessagesRender).some((key) => bubbleMessagesRender[key]),
    // info instances[] 上报由上方独立周期承担，此处只上报命中矩形
    skipStateReport: true,
  });

  /** 待办面板打开事件（右键「待办事项」与悬停快捷键 D 共用；同开关态互斥看板/任务列表） */
  useEffect(() => {
    /** 打开待办面板（关闭其他面板，避免窗口模式冲突） */
    const handleTodosOpen = (): void => {
      setBoardOpen(false);
      setTasksOpen(false);
      setTodosOpen(true);
    };
    window.addEventListener(PET_TODOS_OPEN_EVENT, handleTodosOpen);
    return () => {
      window.removeEventListener(PET_TODOS_OPEN_EVENT, handleTodosOpen);
    };
  }, []);

  /** 待办梯度提醒（轮询到档位 → 气泡 + 念出 + 标记已触发；睡中/面板打开时静默念出） */
  usePetTodoReminders({
    petId: primaryPetId,
    settingsRef,
    say: bubbleRouter.say,
    announce: handlePetInteractSpeech,
    paused: useCallback(() => todosOpen, [todosOpen]),
    sleeping: useCallback(
      () => phaseRef.current === 'sleep-enter' || phaseRef.current === 'sleep-loop',
      [phaseRef],
    ),
  });

  /** 待机循环最新引用（保持舞台挂载回调稳定，避免动画池变化引发 ref 抖动） */
  const playIdleCycleRef = useRef(playIdleCycle);
  playIdleCycleRef.current = playIdleCycle;

  /** 全实例舞台挂载（主实例桥接编排 stageRef，次实例进注册表） */
  const handleAllStages = useCallback(
    (id: string, controller: PetStageController | null) => {
      if (id === primaryPetId) {
        stageRef.current = controller;
        // info 舞台重挂后补一次待机：旧循环可能因 stageRef/host 短暂为空而断掉
        if (controller && phaseRef.current === 'idle' && !controller.getAnim()) {
          window.setTimeout(() => {
            if (
              stageRef.current === controller &&
              phaseRef.current === 'idle' &&
              !controller.getAnim() &&
              !controller.hasPending()
            ) {
              playIdleCycleRef.current();
            }
          }, 0);
        }
        return;
      }
      if (controller) {
        localStageRegistry.set(id, controller);
      } else {
        localStageRegistry.delete(id);
      }
    },
    [primaryPetId, stageRef, phaseRef],
  );

  /** 主实例梦话出口（与次实例 LocalLoopBinder 同语义：睡中冒泡进编排气泡） */
  const handlePrimarySleepTalk = useCallback(
    (text: string) => {
      animation.showMessage(text);
    },
    [animation],
  );

  /** 指针/睡眠/拖动交互（拖拽改实例坐标：物理弹簧跟手，松手甩抛/贴边；睡中点击走三层拒绝） */
  const interaction = usePetInteractions({
    animation,
    driver,
    animations: packAnimations,
    windowDrag,
    // info 交互语音：单击/双击命中 + 喂食/工作打扰统一走 announce 层
    speakInteraction: handlePetInteractSpeech,
    // info 三层台词覆盖：pack 层取当前皮肤包（无则回落内置 main 包同名条目）；实例层取主实例配置
    packSleepPhrases,
    instanceSleepPhrases: petInstances.find((pet) => pet.id === primaryPetId)?.sleepPhrases ?? null,
    // info 主实例梦话接线：睡中按 settings.eventsRefreshSec.sleepTalk 周期冒泡（缺省 60s）
    onSleepTalk: handlePrimarySleepTalk,
    sleepTalkMs: (settings?.eventsRefreshSec.sleepTalk ?? 60) * 1000,
  });

  /** 悬停快捷键（T 开聊/D 待办事件分发；S 调睡觉切换并按悬停实例路由；消费方 Task 8/9/14 接线） */
  const hotkeys = usePetHotkeys({
    petId: primaryPetId,
    onSleepToggle: useCallback(() => {
      /** 悬停实例睡觉切换（次实例查注册表，主实例走编排 toggleSleep） */
      const localToggle = localSleepToggles.get(hotkeyHoverId);
      if (localToggle) {
        localToggle();
        return;
      }
      interaction.toggleSleep();
    }, [interaction]),
  });

  /** 碎碎念执行器注册表（逐实例；固定拍调度器与对外 API 共用） */
  const whisperControllersRef = useRef(new Map<string, PetWhisperController>());
  /** 注册/注销实例碎碎念控制器 */
  const handleWhisperRegister = useCallback(
    (petId: string, controller: PetWhisperController | null) => {
      if (controller) {
        whisperControllersRef.current.set(petId, controller);
      } else {
        whisperControllersRef.current.delete(petId);
      }
    },
    [],
  );
  /** 取实例碎碎念控制器（未注册返回 null） */
  const getWhisperController = useCallback(
    (petId: string) => whisperControllersRef.current.get(petId) ?? null,
    [],
  );
  /** 逐实例睡眠判定（主实例编排阶段 / 次实例本地阶段） */
  const isPetSleeping = useCallback(
    (petId: string): boolean => {
      const phase =
        petId === primaryPetId
          ? phaseRef.current
          : localPhaseRegistry.get(petId)?.current ?? 'idle';
      return phase === 'sleep-enter' || phase === 'sleep-loop';
    },
    [phaseRef, primaryPetId],
  );
  /** 碎碎念气泡路由（主实例编排气泡 / 次实例路由队列） */
  const sayWhisper = useCallback(
    (petId: string, text: string) => {
      if (petId === primaryPetId) {
        animation.showMessage(text);
        return;
      }
      bubbleRouter.say(petId, text);
    },
    [primaryPetId, animation, bubbleRouter],
  );
  /** 碎碎念演出动画路由（主实例编排 / 次实例舞台注册表） */
  const playWhisperAnimation = useCallback(
    (petId: string, name: string) => {
      if (petId === primaryPetId) {
        animation.playSpecial(name);
        return;
      }
      localStageRegistry.get(petId)?.play(name);
    },
    [primaryPetId, animation],
  );
  /** 调度条目：仅主实例窗口编排全部桌面实例（其余窗口不跑调度）；周期优先实例覆盖、缺省回落全局 */
  const whisperEntries = useMemo<WhisperSchedulerEntry[]>(() => {
    if (!isPrimaryWindow) {
      return [];
    }
    return pets.flatMap((config) => {
      if (config.display === 'none' || config.display === 'web') {
        return [];
      }
      return [
        {
          petId: config.id,
          enabled: settings.enabled !== false && config.whisperEnabled !== false,
          periodSec:
            config.whisperIntervalSec ??
            settings.eventsRefreshSec.whisper ??
            DEFAULT_WHISPER_INTERVAL_SEC,
          visible: true,
          isSleeping: () => isPetSleeping(config.id),
          isLocked: () => apiLock.isLocked(config.id),
        },
      ];
    });
  }, [isPrimaryWindow, pets, settings, isPetSleeping, apiLock]);

  /** 逐实例触发：本实例走本地执行器，远程实例经主进程转发到目标窗口执行 */
  const getWhisperTrigger = useCallback(
    (petId: string): (() => Promise<void> | void) | null => {
      if (petId === selfPetId) {
        const controller = getWhisperController(petId);
        return controller ? () => controller.triggerWhisper(false) : null;
      }
      return () => window.electron?.pet?.triggerWhisper?.(petId);
    },
    [selfPetId, getWhisperController],
  );

  /** 固定拍碎碎念调度（主实例窗口编排全部实例，远程经 IPC 转发；次实例窗口 entries 为空不调度） */
  usePetWhisperScheduler({
    entries: whisperEntries,
    getController: getWhisperController,
    getTrigger: getWhisperTrigger,
  });

  /** 接收主实例调度器转发的碎碎念触发（次实例窗口执行本实例碎碎念） */
  useEffect(() => {
    const unsubscribe = window.electron?.pet?.onWhisperTrigger?.((payload) => {
      if (!payload || payload.petId !== selfPetId) {
        return;
      }
      getWhisperController(selfPetId)?.triggerWhisper(false);
    });
    return () => {
      unsubscribe?.();
    };
  }, [selfPetId, getWhisperController]);
  /** 逐实例执行器视图（可见实例；动画/人设按包解析） */
  const whisperRunnerViews = useMemo(
    () =>
      petInstances.flatMap((pet) => {
        /** 该实例设置配置（缺失视为不参与） */
        const config = pets.find((item) => item.id === pet.id);
        if (!config || config.display === 'none' || config.display === 'web') {
          return [];
        }
        return [
          {
            petId: pet.id,
            animations: resolveInstanceAnimations(pet.packRoot ?? 'main', packAnimations, packs),
            persona:
              resolvePackPersonaPrompt(pet.packRoot ?? 'main', packs) ||
              (settings?.ai?.whisperPromptDefault ?? ''),
          },
        ];
      }),
    [petInstances, pets, packAnimations, packs, settings?.ai?.whisperPromptDefault],
  );
  /** 对外 API 取碎碎念正文（默认主实例） */
  const generateWhisperText = useCallback(
    () => getWhisperController(primaryPetId)?.generateWhisperText() ?? Promise.resolve(''),
    [getWhisperController, primaryPetId],
  );

  /** 对外 API 事件消费（主进程 pet-api:event → 气泡/动画/对话执行 → 回执） */
  usePetApiEventBridge({
    primaryPetId,
    // info 主实例气泡由编排状态承载（路由 map 会被编排文本覆盖），次实例走路由队列
    say: useCallback(
      (petId: string, text: string) => {
        if (petId === primaryPetId) {
          animation.showMessage(text);
          return;
        }
        bubbleRouter.say(petId, text);
      },
      [primaryPetId, animation, bubbleRouter],
    ),
    clear: useCallback(
      (petId: string) => {
        if (petId === primaryPetId) {
          // info 主实例气泡可能来自打字机覆盖，需一并停止，否则清理后仍显示工作输出
          workOutput.stop();
          animation.showMessage('');
          return;
        }
        bubbleRouter.clear(petId);
      },
      [primaryPetId, animation, bubbleRouter, workOutput],
    ),
    playAnimation: useCallback((name: string) => animation.playSpecial(name), [animation]),
    announce: handlePetInteractSpeech,
    generateWhisper: generateWhisperText,
    chatTurn: executeChatTurn,
  });

  /** 对外 API 动作消费（动画/播放查询/位置/抛掷/睡眠/余额 → 回执） */
  usePetApiActionBridge({
    primaryPetId,
    // info 主实例走编排动画（含工作/待机链路门禁），次实例走各自舞台控制器
    playAnimation: useCallback(
      (petId: string, name: string, url?: string) => {
        if (petId === primaryPetId) {
          if (url) {
            stageRef.current?.play(name, { url });
            return Boolean(stageRef.current);
          }
          animation.playSpecial(name);
          return true;
        }
        /** 次实例舞台控制器 */
        const stage = localStageRegistry.get(petId);
        if (!stage) {
          return false;
        }
        stage.play(name, url ? { url } : undefined);
        return true;
      },
      [primaryPetId, animation, stageRef],
    ),
    // info 播放状态读取：轮询在播元素媒体属性，wait 为真时挂起到播完或超时
    readPlayback: useCallback(
      async (petId: string, _playbackId: string, wait: boolean, timeoutMs: number) => {
        /** 目标舞台控制器（主实例编排 / 次实例注册表） */
        const stage = petId === primaryPetId ? stageRef.current : localStageRegistry.get(petId);
        if (!stage) {
          return undefined;
        }
        /** 读取一次当前状态 */
        const read = () => stage.getPlayback();
        /** 初始状态（未在播即返回） */
        const first = read();
        if (!wait || !first || first.done) {
          return first ?? undefined;
        }
        /** 轮询截止时刻 */
        const deadline = Date.now() + timeoutMs;
        /** 最近一次可读状态（用于超时且无状态时兜底） */
        let latest = first;
        return new Promise<NonNullable<ReturnType<typeof read>>>((resolve) => {
          /** 轮询定时器 */
          const timer = setInterval(() => {
            // info 卸载后停止轮询并收口，避免空转定时器调用已卸载实例
            if (!mountedRef.current) {
              clearInterval(timer);
              resolve(latest);
              return;
            }
            /** 最新状态 */
            const state = read();
            if (state) {
              latest = state;
            }
            if (state?.done || Date.now() >= deadline) {
              clearInterval(timer);
              // info 兜底：末帧读不到时用最近一次状态收口，避免 Promise 悬挂
              resolve(state ?? latest);
            }
          }, 100);
        });
      },
      [primaryPetId, stageRef],
    ),
    moveTo: driver.moveToApi,
    throwPet: driver.throwApi,
    // info 睡下：已睡时视为成功（幂等），未睡走编排睡眠链路
    sleep: useCallback(
      (petId: string) => {
        if (petId !== primaryPetId) {
          /** 次实例睡觉切换 */
          const localToggle = localSleepToggles.get(petId);
          const localPhase = localPhaseRegistry.get(petId)?.current ?? 'idle';
          if (localPhase !== 'idle') {
            return true;
          }
          localToggle?.();
          return Boolean(localToggle);
        }
        /** 主实例阶段 */
        const phase = phaseRef.current;
        if (phase === 'sleep-enter' || phase === 'sleep-loop') {
          return true;
        }
        interaction.toggleSleep();
        return true;
      },
      [primaryPetId, phaseRef, interaction],
    ),
    wake: useCallback(
      (petId: string) => {
        if (petId !== primaryPetId) {
          const localToggle = localSleepToggles.get(petId);
          const localPhase = localPhaseRegistry.get(petId)?.current ?? 'idle';
          if (localPhase !== 'idle') {
            localToggle?.();
          }
          return;
        }
        const phase = phaseRef.current;
        if (phase === 'sleep-enter' || phase === 'sleep-loop') {
          interaction.toggleSleep();
        }
      },
      [primaryPetId, phaseRef, interaction],
    ),
    refreshBalance: useCallback(
      (petId: string) => {
        window.dispatchEvent(
          new CustomEvent<PetRefreshDetail>(PET_BALANCE_REFRESH_EVENT, { detail: { petId } }),
        );
      },
      [],
    ),
  });

  /** 进程内能力登记依赖桥（effect 仅挂载登记一次，闭包经 ref 读最新值防每帧重复注销/登记） */
  const facadeDepsRef = useRef({
    primaryPetId,
    animation,
    stageRef,
    phaseRef,
    driver,
    interaction,
    bubbleRouter,
    workOutput,
    handlePetInteractSpeech,
    getPetStates,
  });
  facadeDepsRef.current = {
    primaryPetId,
    animation,
    stageRef,
    phaseRef,
    driver,
    interaction,
    bubbleRouter,
    workOutput,
    handlePetInteractSpeech,
    getPetStates,
  };

  /** 进程内能力登记（其他 feature 经 usePetApi 零网络驱动；卸载注销；仅挂载执行一次） */
  useEffect(() => {
    /** 当前依赖快照引用（回调内实时读取） */
    const deps = () => facadeDepsRef.current;
    publishPetApiFacade({
      say: (options) => {
        /** 配图名追加到气泡尾部标示 */
        const text = options.image ? `${options.text}\n（配图：${options.image}）` : options.text;
        deps().animation.showMessage(text);
        if (options.anim) {
          deps().animation.playSpecial(options.anim);
        }
        if (options.speak) {
          deps().handlePetInteractSpeech(options.text);
        }
        if (typeof options.durationMs === 'number' && options.durationMs > 0) {
          setTimeout(() => deps().animation.showMessage(''), options.durationMs);
        }
      },
      sayAt: (petId, options) => {
        if (petId === deps().primaryPetId) {
          const text = options.image ? `${options.text}\n（配图：${options.image}）` : options.text;
          deps().animation.showMessage(text);
          return;
        }
        deps().bubbleRouter.say(petId, options.image ? `${options.text}\n（配图：${options.image}）` : options.text);
      },
      clearBubble: (petId) => {
        if (petId === deps().primaryPetId) {
          deps().workOutput.stop();
          deps().animation.showMessage('');
          return;
        }
        deps().bubbleRouter.clear(petId);
      },
      anim: (petId, name, url) => {
        /** 目标舞台控制器（主实例编排 / 次实例注册表） */
        const stage =
          petId === deps().primaryPetId ? deps().stageRef.current : localStageRegistry.get(petId);
        if (!stage) {
          return false;
        }
        if (petId === deps().primaryPetId && !url) {
          deps().animation.playSpecial(name);
          return true;
        }
        stage.play(name, url ? { url } : undefined);
        return true;
      },
      playback: (petId) => {
        const stage =
          petId === deps().primaryPetId ? deps().stageRef.current : localStageRegistry.get(petId);
        return stage?.getPlayback() ?? null;
      },
      position: (petId, x, y, mode) => {
        /** 归一化坐标换算为世界坐标像素（跨显示器并集） */
        const world = worldBoundsRef.current;
        return deps().driver.moveToApi({
          petId,
          x: world.minX + Math.min(1, Math.max(0, x)) * (world.maxX - world.minX),
          y: world.minY + Math.min(1, Math.max(0, y)) * (world.maxY - world.minY),
          mode,
        });
      },
      throw: (petId, angle, power) => deps().driver.throwApi({ petId, angle, power }),
      sleep: (petId) => {
        if (petId !== deps().primaryPetId) {
          /** 次实例本地阶段与切换入口 */
          const localPhase = localPhaseRegistry.get(petId)?.current ?? 'idle';
          const localToggle = localSleepToggles.get(petId);
          if (localPhase !== 'idle') {
            return true;
          }
          localToggle?.();
          return Boolean(localToggle);
        }
        const phase = deps().phaseRef.current;
        if (phase === 'sleep-enter' || phase === 'sleep-loop') {
          return true;
        }
        deps().interaction.toggleSleep();
        return true;
      },
      wake: (petId) => {
        if (petId !== deps().primaryPetId) {
          const localPhase = localPhaseRegistry.get(petId)?.current ?? 'idle';
          if (localPhase !== 'idle') {
            localSleepToggles.get(petId)?.();
          }
          return;
        }
        const phase = deps().phaseRef.current;
        if (phase === 'sleep-enter' || phase === 'sleep-loop') {
          deps().interaction.toggleSleep();
        }
      },
      readState: () => deps().getPetStates(),
      refreshBalance: (petId) => {
        window.dispatchEvent(
          new CustomEvent<PetRefreshDetail>(PET_BALANCE_REFRESH_EVENT, { detail: { petId } }),
        );
      },
    });
    return () => {
      publishPetApiFacade(null);
    };
    // info 仅挂载登记一次：全部动态依赖经 facadeDepsRef 实时读取
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 右键「查看余额」六档播报（本地用量优先 + 外部服务商额度可选；睡觉/锁占用跳过） */
  usePetBalance({
    petId: primaryPetId,
    settings,
    settingsRef,
    playSpecial,
    // info 主实例气泡由编排状态承载（路由 map 渲染时会被编排文本覆盖），定向播报按实例分流
    say: useCallback(
      (petId: string, text: string) => {
        if (petId === primaryPetId) {
          animation.showMessage(text);
          return;
        }
        bubbleRouter.say(petId, text);
      },
      [primaryPetId, animation, bubbleRouter],
    ),
    phaseRef,
    // info 第三方占用锁期间让路（联动演出独占实例）
    isLocked: useCallback(() => apiLock.isLocked(primaryPetId), [apiLock, primaryPetId]),
  });

  /** 右键事件（宠物区原生 contextmenu；记录窗口内视口坐标 + 右键目标实例 id） */
  const handleStageContextMenu = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    setContextMenu({ x: event.clientX, y: event.clientY, petId: hotkeyHoverId || 'main' });
  }, []);

  /** 逐实例透传的舞台事件绑定（指针/单击/双击/右键菜单；全部实例共用同一组回调） */
  const stageBinders = useMemo(
    () => ({
      onPointerDown: interaction.onPointerDown,
      onPointerMove: interaction.onPointerMove,
      onPointerUp: interaction.onPointerUp,
      onPointerCancel: interaction.onPointerCancel,
      onClick: interaction.onClick,
      onDoubleClick: interaction.onDoubleClick,
      onContextMenu: handleStageContextMenu,
    }),
    [
      interaction.onPointerDown,
      interaction.onPointerMove,
      interaction.onPointerUp,
      interaction.onPointerCancel,
      interaction.onClick,
      interaction.onDoubleClick,
      handleStageContextMenu,
    ],
  );

  /** 悬停进入实例（更新快捷键路由目标并开启门禁） */
  const handlePointerEnterAt = useCallback(
    (id: string) => {
      hotkeyHoverId = id;
      hotkeys.onPointerEnter();
    },
    [hotkeys],
  );

  // info 菜单/快捷键动作桥字段写入（回调延迟执行；睡觉按悬停实例路由与快捷键 S 同链路）
  menuActionHooksBridgeRef.current.onSleepToggle = useCallback(() => {
    /** 悬停实例睡觉切换（次实例查注册表，主实例走编排 toggleSleep） */
    const localToggle = localSleepToggles.get(hotkeyHoverId);
    if (localToggle) {
      localToggle();
      return;
    }
    interaction.toggleSleep();
  }, [interaction]);
  // info 回到原位：全部实例重置回 initialCenter（解 resting 置初速，铺放坐标语义）
  menuActionHooksBridgeRef.current.onResetPosition = useCallback(() => {
    driver.resetToInitial();
  }, [driver]);
  // info 宠物管理：复用既有设置跳转链路（聚焦 ide 并广播 openSettingsNav）
  menuActionHooksBridgeRef.current.onOpenSettings = useCallback(() => {
    void fetchOpenSettings().catch(() => undefined);
  }, [fetchOpenSettings]);
  // info 快捷键 T 开聊：派发对话窗打开事件（对话窗消费；pet-chat:send 通道保留给文本发送）
  menuActionHooksBridgeRef.current.onHotkeyChat = useCallback(
    (detail: { petId: string }) => {
      /** 对话窗打开负载 */
      const payload: PetChatOpenDetail = { petId: detail.petId };
      window.dispatchEvent(
        new CustomEvent<PetChatOpenDetail>(PET_CHAT_OPEN_EVENT, { detail: payload }),
      );
    },
    [],
  );

  /** 贴边偷看唤醒（驱动器贴边实例回窗口内侧并恢复物理） */
  const handlePeekWake = useCallback(() => {
    setPeekSide(null);
    driver.wake();
  }, [driver]);

  /** 驱动器朝向快照变化 → 同步动画镜像（moves 池朝右行走时 scaleX 翻转） */
  useEffect(() => {
    if (driverSnapshot) {
      animation.setFacingRight(driverSnapshot.facing === 'right');
    }
  }, [driverSnapshot, animation]);

  /** 时间感知（仅空闲阶段消费；贴边期间或总开关关闭时不触发） */
  useTimeAwareness({
    onTrigger: useCallback(
      (scene: TimeScene) => {
        // info 工作中只允许工作链路动画；时间感知等普通插播不触发
        if (phaseRef.current !== 'idle' || peekSide || isWorkingRef.current) {
          return;
        }
        // info 总开关关闭时静默（禁用全部自动行为）
        if (settings && !settings.enabled) {
          return;
        }
        if (scene === 'morning') {
          playSpecial(ANIMATION_GROUPS.timeMorning, pickPhrase(PET_PHRASES.morning));
        } else if (scene === 'lunch') {
          playSpecial(ANIMATION_GROUPS.timeLunch, pickPhrase(PET_PHRASES.lunch));
        } else {
          playSpecial(ANIMATION_GROUPS.timeNight, pickPhrase(PET_PHRASES.night));
        }
      },
      [phaseRef, peekSide, isWorkingRef, playSpecial, settings],
    ),
  });

  /** 订阅主进程 ide 工作事件：全部窗口订阅（设置/用量/语音状态需同步），但工作反应仅主实例窗口执行，避免多窗重复冒泡/语音 */
  useIdeWorkEvents({
    onWorkStart: (title: string) => {
      if (!isPrimaryWindow) {
        return;
      }
      // info 总开关关闭时静默工作链路表达（动画轮播仍由本地状态驱动，不播气泡/语音）
      if (settingsRef.current && !settingsRef.current.enabled) {
        return;
      }
      workOutput.stop();
      handleWorkStart(title);
    },
    onWorkEnd: (result: WorkEndResult) => {
      if (!isPrimaryWindow) {
        return;
      }
      if (settingsRef.current && !settingsRef.current.enabled) {
        return;
      }
      workOutput.stop();
      handleWorkEnd(result);
    },
    onWorkLong: (payload) => {
      if (isPrimaryWindow) {
        handleWorkLong(payload);
      }
    },
    onWaitingInput: (payload) => {
      if (isPrimaryWindow) {
        handleWaitingInput(payload);
      }
    },
    onSubTaskSettled: (payload) => {
      if (isPrimaryWindow) {
        handleSubTaskSettled(payload);
      }
    },
    onWorkOutput: (text) => {
      if (isPrimaryWindow) {
        handleWorkOutput(text);
      }
    },
    onNotice: (kind, text) => {
      if (isPrimaryWindow) {
        handleNotice(kind, text);
      }
    },
    onDownloadNotice: (payload) => {
      if (isPrimaryWindow) {
        handleDownloadNotice(payload);
      }
    },
    onUsageReport: useCallback((report: UsageReportPayload) => {
      setUsageReport(report);
    }, []),
    onSettings: () => undefined,
    onVoiceSettingsChanged: voiceInput.refreshVoiceStatus,
    onToolEvent: (payload) => {
      if (isPrimaryWindow) {
        handleToolEvent(payload);
      }
    },
    onMilestone: (payload) => {
      if (isPrimaryWindow) {
        handleMilestone(payload);
      }
    },
    onInteraction: (payload) => {
      if (isPrimaryWindow) {
        handleInteraction(payload);
      }
    },
    onTurnFailed: (payload) => {
      if (isPrimaryWindow) {
        handleTurnFailed(payload);
      }
    },
  });

  /** 本地提醒调度（interval + 时间戳判定；仅主实例窗口调度，避免多窗重复提醒） */
  useLocalReminders({
    callbacks: {
      onPomodoro: handlePomodoro,
      onNightCare: handleNightCare,
    },
    settingsRef: reminderSettingsRef,
    workingState: { isWorking: () => isWorkingRef.current },
    enabled: isPrimaryWindow,
  });

  /** 挂载启动待机轮播（非内置包等 packs 快照到达后再启动） */
  useEffect(() => {
    if (idleStartedRef.current) {
      return;
    }
    if (primaryPackRoot !== 'main' && packs.length === 0) {
      return;
    }
    idleStartedRef.current = true;
    playIdleCycle();
  }, [playIdleCycle, primaryPackRoot, packs.length]);

  /** 切换形态（写入设置即推送全链路：窗口尺寸、渲染层 skin 分流） */
  const handleSkinToggle = useCallback(() => {
    void updatePetSettings({ data: { skin: isOrb ? 'whale' : 'orb' } }).catch(() => undefined);
  }, [isOrb, updatePetSettings]);

  /** 「切换皮肤」子菜单选项（内置默认 + 已扫描市场素材包；packs 随快照推送刷新） */
  const packOptions = useMemo(
    () => [
      { root: 'main', label: '默认鲸鱼娘' },
      ...packs
        .filter((pack) => pack.root !== 'main')
        .map((pack) => ({ root: pack.root, label: pack.root })),
    ],
    [packs],
  );

  /** 右键切换皮肤（写目标实例 packRoot 即推送热生效；settingsRef 读最新实例数组免闭包过期） */
  const handlePackSelect = useCallback(
    (packRoot: string) => {
      /** 右键目标实例 id（菜单打开时记录） */
      const targetId = contextMenu?.petId ?? 'main';
      /** 最新实例列表（ref 读避免 settings 闭包过期） */
      const current = settingsRef.current.pets;
      if (current.length === 0) {
        return;
      }
      /** 仅替换目标实例 packRoot */
      const next = current.map((pet) =>
        pet.id === targetId ? { ...pet, packRoot } : pet,
      );
      void updatePetSettings({ data: { pets: next } }).catch(() => undefined);
    },
    [contextMenu, settingsRef, updatePetSettings],
  );

  /** 菜单项动作分发（形态无关部分；feed 在 orb 形态由 KKOrb 自身点击回应兜底） */
  const handleMenuSelect = useCallback(
    (id: PetMenuItemId) => {
      if (id === 'board') {
        setTasksOpen(false);
        setChatOpen(false);
        setTodosOpen(false);
        setBoardOpen((prev) => {
          if (!prev) {
            void fetchUsageReport().catch(() => undefined);
          }
          return !prev;
        });
        return;
      }
      if (id === 'tasks') {
        setBoardOpen(false);
        setChatOpen(false);
        setTodosOpen(false);
        setTasksOpen((prev) => !prev);
        return;
      }
      if (id === 'chat') {
        // info 右键「对话」打开对话窗：动作经 pet-menu:action 总线由 usePetEventHandlers 派发打开事件，
        // info 此处不再直改开关，避免同一次点击被事件与开关双写
        return;
      }
      if (id === 'voice') {
        if (voiceInput.sttAvailable) {
          // info 菜单直达：未录音则开始录音，录音中则结束并转写
          if (voiceInput.recording) {
            voiceInput.stopAndTranscribe();
          } else {
            void voiceInput.startRecording();
          }
        }
        return;
      }
      if (id === 'voiceAnnounce') {
        void updatePetSettings({
          data: { voiceAnnounceEnabled: !(settings?.voiceAnnounceEnabled ?? true) },
        }).catch(() => undefined);
        return;
      }
      if (id === 'feed') {
        // info 菜单显式喂食跳过冷却（双击保留冷却防连点）
        interaction.feed({ force: true });
        return;
      }
      if (id === 'settings') {
        void fetchOpenSettings().catch(() => undefined);
        return;
      }
      if (id === 'skin') {
        handleSkinToggle();
        return;
      }
      if (id === 'hide') {
        void fetchPetHide().catch(() => undefined);
        return;
      }
      if (id === 'quit') {
        void fetchPetClose().catch(() => undefined);
        return;
      }
      // info weather/balance/todos/sleep/home/manage 动作经 pet-menu:action 总线分发（usePetEventHandlers 路由），此处无需分支
    },
    [voiceInput, interaction, fetchOpenSettings, fetchPetHide, fetchPetClose, fetchUsageReport, handleSkinToggle, settings, updatePetSettings],
  );

  /** 右键菜单项列表（切换项按当前形态显示目标名） */
  const menuItems = useMemo(
    () => [
      { id: 'board' as const, label: boardOpen ? '收起用量看板' : '用量看板' },
      { id: 'tasks' as const, label: tasksOpen ? '收起任务列表' : '任务列表' },
      ...(isOrb
        ? []
        : [{ id: 'voice' as const, label: '语音输入', disabled: !voiceInput.sttAvailable }]),
      {
        id: 'voiceAnnounce' as const,
        label: settings?.voiceAnnounceEnabled !== false ? '关闭语音播报' : '开启语音播报',
      },
      ...(isOrb
        ? []
        : [{ id: 'feed' as const, label: '喂食' }]),
      { id: 'weather' as const, label: '查询天气' },
      { id: 'balance' as const, label: '查看余额' },
      { id: 'settings' as const, label: '桌宠设置', separatedBefore: true },
      ...(packs.length > 0 ? [{ id: 'pack' as const, label: '切换皮肤' }] : []),
      { id: 'skin' as const, label: isOrb ? '切换为鲸鱼娘' : '切换为精灵球' },
      { id: 'hide' as const, label: '隐藏桌宠' },
      { id: 'quit' as const, label: '退出桌宠' },
    ],
    [boardOpen, tasksOpen, voiceInput.sttAvailable, isOrb, settings, packs.length],
  );

  /** 🎤 麦克风角标插槽内容（仅主实例窗口挂载；贴边/STT 不可用/空闲隐藏时不挂载） */
  const micCorner =
    isPrimaryWindow && !peekSide && voiceInput.sttAvailable && voiceInput.micVisible ? (
      <MicToggle
        key="pet-mic"
        onClick={(e) => {
          e.stopPropagation();
          voiceInput.toggleRecording();
        }}
        title={voiceInput.recording ? '停止并识别' : '语音输入'}
        data-pet-hit
      >
        {voiceInput.recording ? '⏹' : voiceInput.transcribing ? '…' : '🎤'}
      </MicToggle>
    ) : null;

  /**
   * 气泡自动选位：头顶空间够（≥ 90px 气泡高估值）→ top；
   * 否则左右选空间更大一侧（≥ 160px）；兜底 bottom。
   * 依据宠物窗口位置与窗口尺寸，永不遮挡宠物本体（四方位均不含宠物矩形）。
   */
  const bubblePlacement = useMemo<'top' | 'bottom' | 'left' | 'right'>(() => {
    /** 气泡高度估值（多行文案约 90px）与侧向最小空间 */
    const estBubbleH = 90;
    const spaceTop = petLayout.y;
    const spaceLeft = petLayout.x;
    const spaceRight = window.innerWidth - (petLayout.x + petEdge);
    if (spaceTop >= estBubbleH) {
      return 'top';
    }
    if (Math.max(spaceLeft, spaceRight) >= 160) {
      return spaceLeft >= spaceRight ? 'left' : 'right';
    }
    return 'bottom';
  }, [petLayout, petEdge]);

  /** 精灵球贴边态：保持现有静态偷看图（鲸鱼娘走下方动画裁切） */
  if (isOrb && peekSide) {
    return (
      <PetRoot>
        <PeekEdge
          side={peekSide}
          size={petEdge}
          onWake={handlePeekWake}
        />
      </PetRoot>
    );
  }

  return (
    <PetRoot>
      {/* 📊 看板/任务面板/待办面板打开时的外部点击遮罩（data-pet-hit：模态化并集窗口，点击面板与宠物以外区域即关闭） */}
      {(boardOpen || tasksOpen || todosOpen || chatOpen) && (
        <BoardBackdrop onClick={handleBoardClose} data-pet-hit />
      )}
      {/* 📊 用量看板弹层（主进程规划铺放坐标：头顶→左右→脚下） */}
      {boardOpen && usageReport && panelLayout && (
        <UsageBoard
          currency={usageReport.currency}
          hours={usageReport.hours}
          days={usageReport.days}
          recent24h={usageReport.recent24h}
          today={usageReport.today}
          cacheHitRate={usageReport.cacheHitRate}
          $x={panelLayout.x}
          $y={panelLayout.y}
          onClose={() => setBoardOpen(false)}
        />
      )}
      {/* 🗂 任务列表弹层（跨工作区会话 + 只读详情 + 打开 ide / 终止会话） */}
      {tasksOpen && (
        <TaskPanelHost
          x={panelLayout?.x ?? 0}
          y={panelLayout?.y ?? 0}
          onClose={handleTasksClose}
        />
      )}
      {/* 💬 对话面板（桌宠窗内挂载，禁止挂 body；主进程 chat 面板窗口规格 + 铺放坐标） */}
      {chatOpen && panelLayout && (
        <ChatPanel
          open={chatOpen}
          x={panelLayout.x}
          y={panelLayout.y}
          petViews={chatPetViews}
          initialPetId={chatPetId}
          alivePetIds={alivePetIds}
          memoryRounds={settings?.ai?.chatMemoryRounds ?? 10}
          packPersonas={chatPackPersonas}
          voiceEnabled={settings?.enabled !== false && settings?.voiceAnnounceEnabled !== false}
          onClose={handleChatClose}
        />
      )}
      {/* ✅ 待办面板弹层（新增 + 两行滚动列表 + 勾选 + 两次确认删除） */}
      {todosOpen && panelLayout && (
        <TodoPanel
          x={panelLayout.x}
          y={panelLayout.y}
          petId={primaryPetId}
          onClose={handleTodosClose}
        />
      )}
      {/* 🐳 鲸鱼娘本体（orb 形态不渲染；PetStageGroup 遍历实例视图，物理快照定位，贴边用冻结几何） */}
      {!isOrb && (
        <PetLayer $peekSide={peekSide}>
          <PetStageGroup
            instances={instanceViews}
            bubbleMessages={bubbleMessagesRender}
            bubbleOverridePetId={overridePetId}
            bubbleOverrideText={overrideText}
            bubblePlacements={
              peekSide ? undefined : { [primaryPetId]: bubblePlacement }
            }
            font={settings?.font ?? 13}
            onBubbleClick={handleBubbleClick}
            onStageReady={handleAllStages}
            onPointerDownAt={interaction.setActivePet}
            onPointerEnterAt={handlePointerEnterAt}
            onPointerLeave={hotkeys.onPointerLeave}
            stageBinders={stageBinders}
            cornerSlot={micCorner}
            cornerSlotPetId={primaryPetId}
          />
          {/* 碎碎念执行器挂载（每只可见实例一个执行器；渲染 null 不产出 DOM） */}
          {whisperRunnerViews.map((view) => (
            <WhisperRunner
              key={`whisper-${view.petId}`}
              petId={view.petId}
              settings={settings}
              settingsRef={settingsRef}
              // info 自检未完成时音量为 0（门禁内静默），拿到状态后恢复解析音量
              voiceVolume={voiceInput.voiceStatus?.tts.volume ?? 0}
              animations={view.animations}
              memes={whisperMemes}
              persona={view.persona}
              envLine={weather.envLine}
              isSleeping={isPetSleeping}
              isLocked={apiLock.isLocked}
              onSay={sayWhisper}
              playAnimation={playWhisperAnimation}
              onRegister={handleWhisperRegister}
            />
          ))}
          {/* 次实例自主循环挂载（每只一个 binder；渲染 null 不产出 DOM） */}
          {petInstances.filter((pet) => pet.id !== primaryPetId).map((pet) => (
            <LocalLoopBinder
              key={`loop-${pet.id}`}
              petId={pet.id}
              packRoot={pet.packRoot ?? 'main'}
              // info 次实例同样随包接管人设台词（未装包/无该包台词时回落内置文案）
              packSleepPhrases={resolvePackSleepPhrases(pet.packRoot ?? 'main', packs)}
              onSay={bubbleRouter.say}
              sleepTalkMs={(settings?.eventsRefreshSec.sleepTalk ?? 60) * 1000}
            />
          ))}
        </PetLayer>
      )}
      {!isOrb && peekSide && (
        <PeekHit
          $side={peekSide}
          $y={peekLayout.y}
          $size={petEdge}
          title="唤出桌宠"
          data-pet-hit
          onClick={handlePeekWake}
        />
      )}
      {/* ⚪ 精灵球形态（复用同一套本地交互；菜单与鲸鱼娘同口径） */}
      {isOrb && (
        <OrbPet
          layout={petLayout}
          petWindow={petWindow}
          boardOpen={boardOpen}
          tasksOpen={tasksOpen}
          onBoardClose={handleBoardClose}
          menuItems={menuItems}
          onMenuSelect={handleMenuSelect}
          thirdPartyItems={thirdPartyMenuItems}
          petId={primaryPetId}
          sleeping={phaseRef.current === 'sleep-enter' || phaseRef.current === 'sleep-loop'}
        />
      )}
      {!peekSide && contextMenu && (
        <PetContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={menuItems}
          onSelect={handleMenuSelect}
          onClose={handleMenuClose}
          thirdPartyItems={thirdPartyMenuItems}
          petId={contextMenu.petId}
          sleeping={phaseRef.current === 'sleep-enter' || phaseRef.current === 'sleep-loop'}
          packOptions={packOptions}
          activePackRoot={pets.find((pet) => pet.id === contextMenu.petId)?.packRoot ?? 'main'}
          onSelectPack={handlePackSelect}
        />
      )}
    </PetRoot>
  );
};
