import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import type { AnimationName } from './consts/animations';
import { getAnimationUrl, shouldMirror } from './consts/animations';

/** 播放选项 */
export type PetPlayOptions = {
  /** 是否循环播放 */
  loop?: boolean;
  /** 播放结束回调（非循环时触发） */
  onEnded?: () => void;
};

/** 舞台控制器 */
export type PetStageController = {
  /** 播放指定动画（自动双缓冲切换） */
  play: (name: AnimationName, options?: PetPlayOptions) => void;
  /** 停止播放并清空画面 */
  stop: () => void;
};

/** 舞台组件入参 */
type PetStageProps = {
  /** 舞台边长（正方形，等于宠物显示尺寸） */
  size: number;
  /** 是否朝右（配合走路动画镜像） */
  facingRight?: boolean;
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
};

/** 缓冲状态（按宿主元素持有，兼容 StrictMode 双挂载） */
type BufferState = {
  videos: [HTMLVideoElement, HTMLVideoElement];
  active: 0 | 1;
};

/** 宿主元素到缓冲状态的弱引用表 */
const bufferMap = new WeakMap<HTMLDivElement, BufferState>();

/** 双缓冲视频桌宠舞台（closed shadow DOM，动画元素不进入文档扫描） */
export const PetStage = forwardRef<PetStageController, PetStageProps>(
  (props, ref) => {
    const {
      size,
      facingRight = false,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onClick,
      onDoubleClick,
      onContextMenu,
    } = props;
    /** 宿主元素引用 */
    const hostRef = useRef<HTMLDivElement>(null);
    /** 当前朝向引用（播放时读取） */
    const facingRightRef = useRef(facingRight);
    facingRightRef.current = facingRight;

    /** 建立closed shadow与双video缓冲 */
    useEffect(() => {
      const host = hostRef.current;
      if (!host) {
        return;
      }
      let state = bufferMap.get(host);
      if (state) {
        return;
      }
      const shadow = host.attachShadow({ mode: 'closed' });
      const style = document.createElement('style');
      style.textContent = `
        :host { display: block; width: 100%; height: 100%; }
        video {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          object-fit: contain;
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
        video.playsInline = true;
        video.preload = 'auto';
        shadow.appendChild(video);
      }
      state = { videos: [videoA, videoB], active: 0 };
      bufferMap.set(host, state);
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
        const url = getAnimationUrl(name);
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
        incoming.style.transform = shouldMirror(name, facingRightRef.current)
          ? 'scaleX(-1)'
          : '';
        incoming.loop = loop;
        incoming.onended = () => {
          options?.onEnded?.();
        };
        // info 先压暗再换源：旧动画保留至新视频 canplay（首帧就绪）才淡入，消除切换空窗
        incoming.style.opacity = '0';
        incoming.src = url;
        incoming.load();
        const reveal = () => {
          incoming.removeEventListener('canplay', reveal);
          incoming.style.opacity = '1';
          outgoing.style.opacity = '0';
          outgoing.onended = null;
          window.setTimeout(() => {
            outgoing.pause();
          }, 400);
        };
        incoming.addEventListener('canplay', reveal, { once: true });
        void incoming.play().catch(() => {
          options?.onEnded?.();
        });
        state.active = next;
      },
      stop: () => {
        const host = hostRef.current;
        const state = host ? bufferMap.get(host) : undefined;
        if (!state) {
          return;
        }
        for (const video of state.videos) {
          video.pause();
          video.style.opacity = '0';
        }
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
      />
    );
  },
);

PetStage.displayName = 'PetStage';
