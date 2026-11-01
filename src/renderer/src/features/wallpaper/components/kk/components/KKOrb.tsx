import React, {
  useMemo,
  useState,
  useCallback,
  useRef,
  useImperativeHandle,
  useEffect,
} from 'react';
import styled from 'styled-components';
import { FluidOrb } from './FluidOrb';
import { LyricsOverlay } from './LyricsOverlay';
import type { FluidOrbProps, MoodType } from '../types/types';
import type { LyricsOverlayRef, LyricsMessage } from './LyricsOverlay';
import { IconSize } from '../../../themes/macos/consts/dock';
import { WhiteColor } from '../../../../../styles/Color';

/** KK球尺寸配置 */
const KK_ORB_SIZES: Record<IconSize, { size: number; fontSize: number }> = {
  [IconSize.Large]: { size: 100, fontSize: 14 },
  [IconSize.Medium]: { size: 80, fontSize: 12 },
  [IconSize.Small]: { size: 60, fontSize: 10 },
};

/** 无固定定位的KK球容器样式 */
const KKOrbContainerRelative = styled.div<{ $size: number }>`
  position: relative;
  width: ${({ $size }) => $size}px;
  height: ${({ $size }) => $size}px;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: visible;
`;

/** 固定定位的KK球容器样式 */
const KKOrbContainerFixed = styled.div<{ $size: number }>`
  position: fixed;
  width: ${({ $size }) => $size}px;
  height: ${({ $size }) => $size}px;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: visible;
`;

/** KK球包装器样式 */
const KKOrbWrapper = styled.div<{ $size: number }>`
  position: relative;
  width: ${({ $size }) => $size}px;
  height: ${({ $size }) => $size}px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: grab;
  user-select: none;

  &:active {
    cursor: grabbing;
  }
`;

/** KK球状态提示文字 */
const KKOrbStatus = styled.div<{ $fontSize: number }>`
  position: absolute;
  bottom: -24px;
  left: 50%;
  transform: translateX(-50%);
  font-size: ${({ $fontSize }) => $fontSize}px;
  color: ${WhiteColor.WhiteLucency};
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
  white-space: nowrap;
  pointer-events: none;
`;

/** KK球组件属性 */
export interface KKOrbProps extends Omit<FluidOrbProps, 'size'> {
  /** 图标大小 */
  iconSize?: IconSize;
  /** 是否显示状态文字 */
  showStatus?: boolean;
  /** 状态文字 */
  statusText?: string;
  /** 是否启用固定定位（固定在屏幕右侧） */
  enableFixedPosition?: boolean;
  /** 拖动位置 */
  position?: { x: number; y: number };
  /** 设置拖动位置 */
  setPosition?: (position: { x: number; y: number }) => void;
  /** 字幕组件引用 */
  lyricsRef?: React.RefObject<LyricsOverlayRef | null>;
  /** 位置变化回调 */
  onPositionChange?: (position: { x: number; y: number }) => void;
  /** 右键菜单标识（用于 contextMenu 事件冒泡匹配） */
  contextMenuKey?: string;
}

/** 点击回复消息池 */
const CLICK_REPLY_MESSAGES = [
  '我咻的一声就来了',
  '在呢在呢',
  '嘿嘿，你叫我呀',
  '来啦来啦',
  '有什么吩咐吗?',
  '主人找我?',
  '到!',
  '嗯？怎么了',
];

/** 心情状态文字映射 */
const MOOD_STATUS_MAP: Record<MoodType, string> = {
  offline: '离线中',
  idle: '待机中',
  happy: '开心',
  talking: '聊天中',
  thinking: '思考中',
  sleepy: '困倦',
  surprised: '惊讶',
  sad: '伤心',
  angry: '生气',
  fearful: '害怕',
  calm: '平静',
  excited: '兴奋',
  love: '喜欢',
  focused: '专注',
};

/** KK球组件 - 固定在右侧的流体玻璃球（本地交互模式） */
export const KKOrb: React.FC<KKOrbProps> = ({
  iconSize = IconSize.Medium,
  showStatus = true,
  statusText,
  mood = 'idle',
  enableFixedPosition = false,
  position: externalPosition,
  setPosition: setExternalPosition,
  lyricsRef,
  onPositionChange,
  contextMenuKey,
  ...fluidOrbProps
}) => {
  /** 计算尺寸配置 */
  const sizeConfig = useMemo(() => KK_ORB_SIZES[iconSize], [iconSize]);

  /** 计算缩放比例 */
  const scale = useMemo(() => sizeConfig.size / 67, [sizeConfig.size]);

  /** 获取初始位置 */
  const getInitialPosition = useCallback(() => {
    if (
      externalPosition &&
      externalPosition.x !== 0 &&
      externalPosition.y !== 0
    ) {
      return externalPosition;
    }
    return {
      x: sizeConfig.size + 24,
      y: window.innerHeight / 2,
    };
  }, [externalPosition, sizeConfig.size]);

  /** 拖动相关状态 */
  const [position, setPosition] = useState(getInitialPosition);
  const isDraggingRef = useRef(false);
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  const positionRef = useRef(position);

  /** 点击回复索引（useRef 避免多实例共享） */
  const clickReplyIndexRef = useRef(0);

  /** 内部字幕 ref */
  const lyricsOverlayRef = useRef<LyricsOverlayRef>(null);

  /** 内部心情状态 */
  const [internalMood, setInternalMood] = useState<MoodType>('offline');

  /** 内部心情追踪引用 - 避免闭包陷阱 */
  const internalMoodRef = useRef<MoodType>(internalMood);
  internalMoodRef.current = internalMood;

  /** 复活标记（避免重复触发） */
  const revivedRef = useRef(false);

  /** 心情恢复定时器引用 */
  const moodRecoveryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  /** 庆祝动画触发器 - 值递增时触发 squish + 双倍粒子 */
  const [celebrateTrigger, setCelebrateTrigger] = useState(0);

  /** 挂载后延迟复活（本地模拟上线，复活动画：happy + 庆祝） */
  useEffect(() => {
    if (revivedRef.current) {
      return;
    }
    revivedRef.current = true;
    const timer = setTimeout(() => {
      if (internalMoodRef.current === 'offline') {
        setInternalMood('happy');
        setCelebrateTrigger((prev) => prev + 1);
        setTimeout(() => setInternalMood('idle'), 3000);
      }
    }, 1200);
    return () => clearTimeout(timer);
  }, []);

  /** 获取状态文字 */
  const displayStatusText = useMemo(() => {
    if (statusText) return statusText;
    return MOOD_STATUS_MAP[internalMood] || '待机中';
  }, [statusText, internalMood]);

  /** 同步外部 mood 到内部状态 */
  useEffect(() => {
    setInternalMood(mood);
  }, [mood]);

  /** 组件卸载时清理所有定时器 */
  useEffect(() => {
    return () => {
      if (moodRecoveryTimerRef.current) {
        clearTimeout(moodRecoveryTimerRef.current);
      }
    };
  }, []);

  /** 暴露 showMessage 方法给外部 */
  useImperativeHandle(
    lyricsRef,
    () => ({
      showMessage: (message: LyricsMessage) => {
        if (lyricsOverlayRef.current) {
          lyricsOverlayRef.current.showMessage(message);
        }
      },
    }),
    [],
  );

  /** 拖动开始 */
  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (!enableFixedPosition) return;
      e.preventDefault();
      isDraggingRef.current = true;
      dragOffsetRef.current = {
        x: e.clientX - positionRef.current.x,
        y: e.clientY - positionRef.current.y,
      };
    },
    [enableFixedPosition],
  );

  /** 拖动中 - 直接跟随鼠标 */
  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!isDraggingRef.current) return;

      const newPosition = {
        x: e.clientX - dragOffsetRef.current.x,
        y: e.clientY - dragOffsetRef.current.y,
      };

      setPosition(newPosition);

      if (onPositionChange) {
        onPositionChange(newPosition);
      }
    },
    [onPositionChange],
  );

  /** 拖动结束 - 保存位置 */
  const handleMouseUp = useCallback(() => {
    if (isDraggingRef.current && enableFixedPosition && setExternalPosition) {
      setExternalPosition(positionRef.current);
    }
    isDraggingRef.current = false;
  }, [enableFixedPosition, setExternalPosition]);

  /** 挂载/卸载全局鼠标事件 */
  useEffect(() => {
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [handleMouseMove, handleMouseUp]);

  /** 根据是否启用固定定位选择容器 */
  const Container = enableFixedPosition
    ? KKOrbContainerFixed
    : KKOrbContainerRelative;

  /** 固定定位容器样式 */
  const containerStyle: React.CSSProperties = enableFixedPosition
    ? {
        position: 'fixed',
        left: position.x,
        top: position.y,
        transform: 'translate(-50%, -50%)',
      }
    : {};

  /** 处理点击，显示字幕回复 */
  const handleContainerClick = useCallback(() => {
    if (isDraggingRef.current) return;
    if (lyricsOverlayRef.current) {
      const message =
        CLICK_REPLY_MESSAGES[
          clickReplyIndexRef.current % CLICK_REPLY_MESSAGES.length
        ];
      clickReplyIndexRef.current++;
      lyricsOverlayRef.current.showMessage({
        text: message,
        type: 'agent',
        sender: 'KK',
      });
      /** 点击回应：happy 2s 后恢复 idle */
      setInternalMood('happy');
      if (moodRecoveryTimerRef.current) {
        clearTimeout(moodRecoveryTimerRef.current);
      }
      moodRecoveryTimerRef.current = setTimeout(() => {
        setInternalMood('idle');
        moodRecoveryTimerRef.current = null;
      }, 2000);
    }
  }, []);

  return (
    <Container $size={sizeConfig.size} style={containerStyle} data-menu={contextMenuKey}>
      <LyricsOverlay ref={lyricsOverlayRef} disableAutoGreeting />
      <KKOrbWrapper
        $size={sizeConfig.size}
        onMouseDown={handleMouseDown}
        onClick={handleContainerClick}
      >
        <div
          style={{
            transform: `scale(${scale})`,
            transformOrigin: 'center center',
          }}
        >
          <FluidOrb
            mood={internalMood}
            detectedTone="neutral"
            celebrateTrigger={celebrateTrigger}
            {...fluidOrbProps}
          />
        </div>
      </KKOrbWrapper>

      {showStatus && (
        <KKOrbStatus $fontSize={sizeConfig.fontSize}>
          {displayStatusText}
        </KKOrbStatus>
      )}
    </Container>
  );
};
