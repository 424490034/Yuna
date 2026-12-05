import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import type { AnimationName } from './consts/animations';
import { getAnimationUrl, shouldMirror } from './consts/animations';
import { lookupPetPack, resolveInstanceAnimUrl } from './hooks/packRegistry';
import { resolvePetAssetUrl } from './utils/assetUrl';
import { PetStageGroup, type PetStageGroupHandle, type PetStageGroupProps } from './components/PetStageGroup';

/** N 实例编排再导出（PetStageGroup 实现拆分至 components/ 保持单文件 ≤250 行） */
export { PetStageGroup };
export type { PetStageGroupHandle, PetStageGroupProps };

/** 播放选项 */
export type PetPlayOptions = {
  /** 是否循环播放 */
  loop?: boolean;
  /** 播放结束回调（非循环时触发） */
  onEnded?: () => void;
  /** 外部动画资源地址（给出时优先于名称查表） */
  url?: string;
};

/** 播放状态（对外 API 读取真实播放进度） */
export type PetPlaybackState = {
  /** 当前时间（秒） */
  currentTime: number;
  /** 总时长（秒；0=未知） */
  duration: number;
  /** 是否暂停 */
  paused: boolean;
  /** 是否缓冲中 */
  buffering: boolean;
  /** 是否已播完 */
  done: boolean;
};

/** 舞台控制器 */
export type PetStageController = {
  /** 播放指定动画（自动双缓冲切换） */
  play: (name: AnimationName, options?: PetPlayOptions) => void;
  /** 停止播放并清空画面 */
  stop: () => void;
  /** 当前播放动画名（未播放/无缓冲返回空串） */
  getAnim: () => string;
  /** 是否有新片源加载中（待 canplay 淡入） */
  hasPending: () => boolean;
  /** 当前朝向（left=默认画面，right=镜像） */
  getFacing: () => 'left' | 'right';
  /** 当前播放状态（无在播元素返回 null） */
  getPlayback: () => PetPlaybackState | null;
};

/** 舞台组件入参 */
type PetStageProps = {
  /** 舞台边长（正方形，等于宠物显示尺寸） */
  size: number;
  /** 素材包根目录名（已登记 pack 实例的动画按 /pet-asset/<packRoot>/ 名取源；缺省走内置表） */
  packRoot?: string;
  /** 是否朝右（配合走路动画镜像） */
  facingRight?: boolean;
  /** 挤压 scaleY（落地挤压演出；1=无挤压） */
  squashScaleY?: number;
  /** 指针按下 */
  onPointerDown?: (event: React.PointerEvent<HTMLDivElement>) => void;
  /** 指针移动 */
  onPointerMove?: (event: React.PointerEvent<HTMLDivElement>) => void;
  /** 指针抬起/取消 */
  onPointerUp?: (event: React.PointerEvent<HTMLDivElement>) => void;
  /** 指针取消 */
  onPointerCancel?: (event: React.PointerEvent<HTMLDivElement>) => void;
  /** 单击 */
  onClick?: (event: React.MouseEvent<HTMLDivElement>) => void;
  /** 双击 */
  onDoubleClick?: (event: React.MouseEvent<HTMLDivElement>) => void;
  /** 右键菜单 */
  onContextMenu?: (event: React.MouseEvent<HTMLDivElement>) => void;
  /** 指针进入（悬停快捷键门禁开启） */
  onPointerEnter?: () => void;
  /** 指针离开（悬停快捷键门禁关闭） */
  onPointerLeave?: () => void;
};

// info 舞台入参类型导出（PetInstance binder 精确构造消费，避免宽 Record 断言链）
export type { PetStageProps };

/** 播放停滞判定阈值（ms） */
const STALL_TIMEOUT_MS = 3000;
/** canplay 就绪兜底阈值（ms） */
const CANPLAY_TIMEOUT_MS = 5000;
/** 看门狗轮询间隔（ms） */
const WATCHDOG_TICK_MS = 500;
/** 起播失败后的重试间隔（ms） */
const PLAY_RETRY_INTERVAL_MS = 1000;

/** 素材相对路径改写工具再导出（气泡贴纸与舞台动画共用同一端口与前缀规则） */
export { resolvePetAssetUrl } from './utils/assetUrl';

/** 待决播放监听（切播/停止时统一摘除，避免旧回调压暗新画面） */
type PendingPlayback = {
  /** 监听挂载的 video 元素 */
  incoming: HTMLVideoElement;
  /** canplay 回调 */
  canplay: () => void;
  /** error 回调 */
  error: () => void;
  /** 所属播放代次 */
  token: number;
};

/** 缓冲状态（按宿主元素持有，兼容 StrictMode 双挂载） */
type BufferState = {
  videos: [HTMLVideoElement, HTMLVideoElement];
  active: 0 | 1;
  /** 停滞看门狗 timer（仅当前播放持有） */
  watchdog: ReturnType<typeof setInterval> | null;
  /** canplay 兜底 timer */
  revealFallback: ReturnType<typeof setTimeout> | null;
  /** 当前待决的 canplay/error 监听 */
  pending: PendingPlayback | null;
  /** 播放代次（用于丢弃旧回调） */
  playToken: number;
};

/** 宿主元素到缓冲状态的弱引用表 */
const bufferMap = new WeakMap<HTMLDivElement, BufferState>();

/** 摘除待决监听（token 传入时只摘当前代次） */
const clearPendingPlayback = (state: BufferState, token?: number): void => {
  const pending = state.pending;
  if (!pending || (token !== undefined && pending.token !== token)) {
    return;
  }
  pending.incoming.removeEventListener('canplay', pending.canplay);
  pending.incoming.removeEventListener('error', pending.error);
  state.pending = null;
};

/** 清理缓冲状态的看门狗、兜底定时器与待决监听 */
const clearBufferWatchdogs = (state: BufferState): void => {
  if (state.watchdog) {
    clearInterval(state.watchdog);
    state.watchdog = null;
  }
  if (state.revealFallback) {
    clearTimeout(state.revealFallback);
    state.revealFallback = null;
  }
  clearPendingPlayback(state);
};

/** 双缓冲视频桌宠舞台（closed shadow DOM，动画元素不进入文档扫描） */
export const PetStage = forwardRef<PetStageController, PetStageProps>(
  (props, ref) => {
    const {
      size,
      packRoot,
      facingRight = false,
      squashScaleY = 1,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onClick,
      onDoubleClick,
      onContextMenu,
      onPointerEnter,
      onPointerLeave,
    } = props;
    /** 宿主元素引用 */
    const hostRef = useRef<HTMLDivElement>(null);
    /** 素材包根目录引用（play 闭包读取免重挂） */
    const packRootRef = useRef(packRoot);
    packRootRef.current = packRoot;
    /** 当前朝向引用（播放时读取） */
    const facingRightRef = useRef(facingRight);
    facingRightRef.current = facingRight;
    /** 挤压 scaleY 引用（切换播放时叠加写入） */
    const squashRef = useRef(squashScaleY);
    squashRef.current = squashScaleY;

    /** 当前在播元素同步挤压变形（落地挤压 scaleY 叠加朝向 scaleX，不破坏镜像） */
    useEffect(() => {
      const host = hostRef.current;
      const state = host ? bufferMap.get(host) : undefined;
      if (!state) {
        return;
      }
      const video = state.videos[state.active];
      // 无缩放时清空 transform，保留镜像语义由 dataset 驱动重写
      if (squashScaleY === 1) {
        video.style.transform = shouldMirror(video.dataset.anim ?? '', facingRightRef.current)
          ? 'scaleX(-1)'
          : '';
        return;
      }
      video.style.transform = `scaleY(${squashScaleY}) ${
        shouldMirror(video.dataset.anim ?? '', facingRightRef.current) ? 'scaleX(-1)' : ''
      }`.trim();
    }, [squashScaleY]);

    /** 建立closed shadow与双video缓冲 */
    useEffect(() => {
      const host = hostRef.current;
      if (!host) {
        return;
      }
      let state = bufferMap.get(host);
      if (!state) {
        const shadow = host.attachShadow({ mode: 'closed' });
        const style = document.createElement('style');
        style.textContent = `
        :host { display: block; width: 100%; height: 100%; overflow: hidden; }
        video {
          position: absolute;
          top: 0;
          left: 50%;
          height: 100%;
          width: auto;
          min-width: 100%;
          translate: -50% 0;
          object-fit: cover;
          opacity: 0;
          transition: opacity 0.35s ease;
          pointer-events: none;
          touch-action: none;
          background: transparent;
        }
      `;
        shadow.appendChild(style);
        const videoA = document.createElement('video');
        const videoB = document.createElement('video');
        for (const video of [videoA, videoB]) {
          video.muted = true;
          // info 显式开启自动播放：窗口隐藏启动时 play() 可能被拒绝，配合 canplay 重播保证首帧后继续动
          video.autoplay = true;
          video.playsInline = true;
          video.setAttribute('playsinline', '');
          video.preload = 'auto';
          shadow.appendChild(video);
        }
        state = {
          videos: [videoA, videoB],
          active: 0,
          watchdog: null,
          revealFallback: null,
          pending: null,
          playToken: 0,
        };
        bufferMap.set(host, state);
      }
      // info 复用既有缓冲：cleanup 只清看门狗定时器、不删 WeakMap 条目，
      // info 否则 StrictMode setup→cleanup→setup 会二次 attachShadow 抛 NotSupportedError
      const bound = state;
      return () => {
        clearBufferWatchdogs(bound);
      };
    }, []);

  /** 暴露播放控制器 */
  useImperativeHandle(
    ref,
    () => ({
      play: (name: AnimationName, options?: PetPlayOptions) => {
        const host = hostRef.current;
        const state = host ? bufferMap.get(host) : undefined;
        if (!state) {
          return;
        }
        // info 切换代次并摘除上一段播放的监听/定时器，旧 canplay/error 不得影响新画面
        clearBufferWatchdogs(state);
        state.playToken += 1;
        /** 本次播放代次 */
        const token = state.playToken;
        // info 外部资源地址优先（对外 API 可指定任意地址播放）
        const root = packRootRef.current;
        /** 动画源地址（已登记 pack 缺该动画时保持当前画面，不借用内置皮肤） */
        let source = options?.url ?? '';
        if (!source) {
          if (root && lookupPetPack(root)) {
            source = resolveInstanceAnimUrl(root, name) ?? '';
            if (!source) {
              options?.onEnded?.();
              return;
            }
          } else {
            source = getAnimationUrl(name) ?? '';
          }
        }
        // info 素材相对路径统一改写为 nodeServer 绝对地址
        const url = resolvePetAssetUrl(source);
        if (!url) {
          options?.onEnded?.();
          return;
        }
        // info 同动画重入（连点喂食等）直接复用在播实例，避免双缓冲互切闪空
        const current = state.videos[state.active];
        if (current.dataset.anim === name && !current.paused) {
          current.onended = () => options?.onEnded?.();
          return;
        }
        const next: 0 | 1 = state.active === 0 ? 1 : 0;
        const incoming = state.videos[next];
        const outgoing = state.videos[state.active];
        const loop = options?.loop ?? false;
        incoming.dataset.anim = name;
        // 朝向镜像 + 挤压 scaleY 叠加（落地挤压进行中切换动画不丢形变）
        incoming.style.transform = `${squashRef.current !== 1 ? `scaleY(${squashRef.current}) ` : ''}${
          shouldMirror(name, facingRightRef.current) ? 'scaleX(-1)' : ''
        }`.trim();
        incoming.loop = loop;
        incoming.onended = () => {
          options?.onEnded?.();
        };
        // info 先压暗再换源：旧动画保留至新视频 canplay（首帧就绪）才淡入，消除切换空窗
        incoming.style.opacity = '0';
        incoming.src = url;
        incoming.load();
        /** 加载失败标记（兜底与 error 事件只回退一次） */
        let failed = false;
        /** 加载失败回退：保持旧画面并结束本次播放，避免淡入空白视频 */
        const fallback = () => {
          if (failed || state.playToken !== token) {
            return;
          }
          failed = true;
          // info 失败即推进代次：本轮看门狗/监听即使已排队也不得再触发结束回调
          state.playToken += 1;
          clearBufferWatchdogs(state);
          incoming.style.opacity = '0';
          incoming.removeAttribute('src');
          incoming.load();
          options?.onEnded?.();
        };
        /** 视频源错误（404/解码失败）直接回退旧画面 */
        const handleError = () => {
          if (state.playToken !== token) {
            return;
          }
          fallback();
        };
        const reveal = () => {
          if (failed || state.playToken !== token) {
            return;
          }
          // info 首帧就绪：先摘本代次监听与兜底定时器，再淡入
          clearPendingPlayback(state, token);
          if (state.revealFallback) {
            clearTimeout(state.revealFallback);
            state.revealFallback = null;
          }
          incoming.style.opacity = '1';
          outgoing.style.opacity = '0';
          // info 首帧就绪后才切换 active：失败回退时仍指向当前可见视频，避免下一次切换把旧画面也淡出
          state.active = next;
          outgoing.onended = null;
          // info 首帧就绪后再发起播放：窗口隐藏启动时早于就绪的 play() 会被丢弃
          void incoming.play().catch(() => undefined);
          window.setTimeout(() => {
            // info 切播代次已变化：该 outgoing 可能已成为新一轮 incoming，禁止清理其新片源
            if (state.playToken !== token) {
              return;
            }
            outgoing.pause();
            // info 释放已切走的旧片源缓冲：仅清 src 与解码器，保留元素用于下次双缓冲切回，
            // info 不影响当前播放，也不改变 canplay 切换时序
            outgoing.removeAttribute('src');
            outgoing.load();
          }, 400);
        };
        /** canplay 监听（代次不匹配时丢弃旧回调） */
        const handleCanPlay = () => {
          if (state.playToken !== token) {
            return;
          }
          reveal();
        };
        state.pending = {
          incoming,
          canplay: handleCanPlay,
          error: handleError,
          token,
        };
        incoming.addEventListener('canplay', handleCanPlay, { once: true });
        incoming.addEventListener('error', handleError, { once: true });
        // info canplay 兜底：到点仍无首帧或已报错时保留旧画面，禁止淡入空白
        state.revealFallback = setTimeout(() => {
          state.revealFallback = null;
          if (state.playToken !== token) {
            return;
          }
          if (incoming.style.opacity === '1') {
            return;
          }
          if (incoming.error || incoming.readyState < 2) {
            fallback();
            return;
          }
          reveal();
        }, CANPLAY_TIMEOUT_MS);
        // info 停滞看门狗：每 500ms 对比 currentTime，连续无进度且在播即视为卡死；
        // info 已就绪但仍 paused（起播被拒）时按间隔重试 play()，避免必须点击一次才动
        let lastTime = incoming.currentTime;
        let stalledMs = 0;
        let pausedMs = 0;
        let lastPlayRetryAt = 0;
        /** 本代次看门狗句柄（代次变化时只清理自己，避免误清新播放） */
        let watchdogTimer: ReturnType<typeof setInterval> | null = null;
        watchdogTimer = setInterval(() => {
          if (state.playToken !== token) {
            if (watchdogTimer) {
              clearInterval(watchdogTimer);
            }
            if (state.watchdog === watchdogTimer) {
              state.watchdog = null;
            }
            return;
          }
          const now = incoming.currentTime;
          if (incoming.ended) {
            // info 正常结束走原生 onended 链路，看门狗退出
            clearBufferWatchdogs(state);
            return;
          }
          if (now > lastTime) {
            // info 进度前进则复位停滞/起播计数
            lastTime = now;
            stalledMs = 0;
            pausedMs = 0;
            return;
          }
          if (incoming.paused) {
            // info 首帧未就绪：交给 canplay 兜底，不重试也不判死
            if (incoming.readyState < 2) {
              return;
            }
            const stamp = Date.now();
            if (stamp - lastPlayRetryAt >= PLAY_RETRY_INTERVAL_MS) {
              lastPlayRetryAt = stamp;
              void incoming.play().catch(() => undefined);
            }
            pausedMs += WATCHDOG_TICK_MS;
            if (pausedMs >= STALL_TIMEOUT_MS) {
              // info 起播长期失败：转交 onended 让上层续播下一段动画
              clearBufferWatchdogs(state);
              const handleEnded = incoming.onended;
              incoming.onended = null;
              handleEnded?.call(incoming, new Event('ended'));
            }
            return;
          }
          stalledMs += WATCHDOG_TICK_MS;
          if (stalledMs >= STALL_TIMEOUT_MS) {
            // info 卡死兜底：清定时器并转交 onended（先置空防重复触发）
            clearBufferWatchdogs(state);
            const handleEnded = incoming.onended;
            incoming.onended = null;
            handleEnded?.call(incoming, new Event('ended'));
          }
        }, WATCHDOG_TICK_MS);
        state.watchdog = watchdogTimer;
        // info 起播失败不立即判死：交给看门狗在就绪后重试，避免隐藏窗口启动即卡首帧
        void incoming.play().catch(() => undefined);
      },
      stop: () => {
        const host = hostRef.current;
        const state = host ? bufferMap.get(host) : undefined;
        if (!state) {
          return;
        }
        // info 停止时推进代次并清理看门狗/待决监听，旧回调不得再点亮画面
        state.playToken += 1;
        clearBufferWatchdogs(state);
        for (const video of state.videos) {
          video.pause();
          video.style.opacity = '0';
          // info 停止即释放片源缓冲（桌宠被隐藏/切换形态时不再占用解码器与网络缓冲）
          video.removeAttribute('src');
          video.load();
        }
      },
      // info 当前播放动画名（状态快照上报用；读在播元素的动画标记）
      getAnim: () => {
        const host = hostRef.current;
        const state = host ? bufferMap.get(host) : undefined;
        if (!state) {
          return '';
        }
        return state.videos[state.active].dataset.anim ?? '';
      },
      // info 是否有新片源正在等待 canplay（待机补播用于避免重复起播）
      hasPending: () => {
        const host = hostRef.current;
        const state = host ? bufferMap.get(host) : undefined;
        return Boolean(state?.pending);
      },
      // info 当前朝向（状态快照上报用；镜像播放即为朝右）
      getFacing: () => (facingRightRef.current ? 'right' : 'left'),
      // info 当前播放状态（对外 API 读取真实进度；读在播元素的媒体属性）
      getPlayback: () => {
        const host = hostRef.current;
        const state = host ? bufferMap.get(host) : undefined;
        if (!state) {
          return null;
        }
        /** 在播元素 */
        const video = state.videos[state.active];
        return {
          currentTime: video.currentTime,
          duration: Number.isFinite(video.duration) ? video.duration : 0,
          paused: video.paused,
          buffering: video.readyState < 3,
          done: video.ended,
        };
      },
    }),
    [],
  );

    return (
      <div
        ref={hostRef}
        style={{ width: size, height: size, position: 'relative' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel ?? onPointerUp}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        onContextMenu={onContextMenu}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
      />
    );
  },
);

PetStage.displayName = 'PetStage';
