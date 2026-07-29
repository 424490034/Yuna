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
import { Toolbar } from './Toolbar';
import { InputBar } from './InputBar';
import type { FluidOrbProps, MoodType } from '../types/types';
import type { ToolbarButtonType } from '../types/types';
import type { ToneType } from '../types/types';
import type { LyricsOverlayRef, LyricsMessage } from './LyricsOverlay';
import { IconSize } from '../../../themes/macos/consts/dock';
import { useAikkListener, useConnectionStatus } from '../hooks';
import {
  useAIKKPetStatus,
  useAIKKVoiceSpeak,
  useAIKKVoiceConfigGet,
  useAIKKVoiceCacheGenerate,
  useAIKKVoiceCachePhrases,
  useAIKKChatSend,
  useAIKKVoiceToggle,
} from '../../../../../apis/ai/aiKK';
import type {
  VoiceCachePhrase,
  VoiceSpeakRequest,
} from '../../../../../apis/ai/aiKK';
import { emotionToMood, detectTone } from '../utils/toneDetection';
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

/** 点击回复消息池（与后端 click_reply 分类对应） */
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

/** KK球组件 - 固定在右侧的流体玻璃球 */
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

  /** 内部心情状态（初始 offline，等待连接检测复活） */
  const [internalMood, setInternalMood] = useState<MoodType>('offline');

  /** 内部心情追踪引用 - 避免闭包陷阱 */
  const internalMoodRef = useRef<MoodType>(internalMood);
  internalMoodRef.current = internalMood;

  /** 内部状态文字（用于 aiKK 状态显示） */
  const [internalStatusText, setInternalStatusText] = useState<string>('');

  /** 语音播报 */
  const [, voiceSpeakFetch] = useAIKKVoiceSpeak();

  /** 语音配置 */
  const [{ data: voiceConfig }, voiceConfigGetFetch] = useAIKKVoiceConfigGet();

  /** 语音缓存生成 */
  const [, voiceCacheGenerateFetch] = useAIKKVoiceCacheGenerate();

  /** 预设短语列表 */
  const [{ data: cachePhrases }] = useAIKKVoiceCachePhrases();

  /** 精灵球状态 */
  const [, fetchPetStatus] = useAIKKPetStatus();

  /** 发送聊天消息 */
  const [, chatSendFetch] = useAIKKChatSend();

  /** 语音开关切换 */
  const [, voiceToggleFetch] = useAIKKVoiceToggle();

  /** 初始化标记（避免 useEffect 死循环） */
  const initializedRef = useRef(false);

  /** 问候语播报标记（避免重复触发） */
  const greetingPlayedRef = useRef(false);

  /** 缓存生成标记（避免重复触发） */
  const cacheGeneratedRef = useRef(false);

  /** 工具栏可见性 */
  const [toolbarVisible, setToolbarVisible] = useState(false);

  /** 输入条可见性 */
  const [inputBarVisible, setInputBarVisible] = useState(false);

  /** 输入条可见性引用 - 避免闭包陷阱 */
  const inputBarVisibleRef = useRef(inputBarVisible);
  inputBarVisibleRef.current = inputBarVisible;

  /** 语音开关状态 - 默认 true，等待 voiceConfig 加载后同步 */
  const [voiceOn, setVoiceOn] = useState(true);

  /** voiceOn 引用 - 避免闭包陷阱 */
  const voiceOnRef = useRef(voiceOn);
  voiceOnRef.current = voiceOn;

  /** 球体 DOM 引用 - 用于模型切换闪变动画 */
  const orbWrapperRef = useRef<HTMLDivElement>(null);

  /** 语气状态 - 用于传递给 FluidOrb 进行语气优先动作选择 */
  const [detectedTone, setDetectedTone] = useState<ToneType>('neutral');

  /** 庆祝动画触发器 - 值递增时触发 squish + 双倍粒子 */
  const [celebrateTrigger, setCelebrateTrigger] = useState(0);

  /** 心情恢复定时器引用 - 避免多次 agent-response 创建重叠定时器 */
  const moodRecoveryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  /** 语气清理定时器引用 */
  const toneClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** 工具栏隐藏延迟定时器引用 - 鼠标移出时延迟隐藏 */
  const toolbarHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  /** 连接状态检测 */
  useConnectionStatus((connected) => {
    if (connected && internalMoodRef.current === 'offline') {
      /** 复活动画：happy + squish + 双倍粒子 */
      setInternalMood('happy');
      setCelebrateTrigger((prev) => prev + 1);
      setTimeout(() => setInternalMood('idle'), 3000);
    } else if (!connected) {
      setInternalMood('offline');
    }
  });

  /** 从缓存短语中获取指定分类的随机短语（含 emotion，确保缓存命中） */
  const getRandomCachedPhrase = useCallback(
    (category: VoiceCachePhrase['category']): VoiceCachePhrase | null => {
      if (!cachePhrases || cachePhrases.length === 0) return null;
      const filtered = cachePhrases.filter((p) => p.category === category);
      if (filtered.length === 0) return null;
      return filtered[Math.floor(Math.random() * filtered.length)];
    },
    [cachePhrases],
  );

  /** 获取状态文字 */
  const displayStatusText = useMemo(() => {
    if (statusText) return statusText;
    if (internalStatusText) return internalStatusText;
    return MOOD_STATUS_MAP[internalMood] || '待机中';
  }, [statusText, internalStatusText, internalMood]);

  /** 执行语音播报并处理失败状态 */
  const speakWithStatus = useCallback(
    async (data: VoiceSpeakRequest) => {
      try {
        await voiceSpeakFetch({ data });
      } catch {
        setInternalMood('sad');
        setInternalStatusText('语音播报失败，请检查语音配置');
      }
    },
    [voiceSpeakFetch],
  );

  /** Aikk 消息监听器 */
  useAikkListener({
    onMessage: (message) => {
      if (lyricsOverlayRef.current && message.payload.content) {
        lyricsOverlayRef.current.showMessage({
          text: message.payload.content,
          type: message.type === 'agent-response' ? 'agent' : 'user',
          sender: message.payload.sender || 'KK',
        });
      }
      if (
        message.type === 'agent-response' &&
        voiceOnRef.current &&
        message.payload.content
      ) {
        void speakWithStatus({
          text: message.payload.content,
          emotion: message.payload.emotion,
        });
      }
      if (message.payload.emotion) {
        const moodVal = emotionToMood(message.payload.emotion);
        setInternalMood(moodVal);
        /** 清除旧的心情恢复定时器 */
        if (moodRecoveryTimerRef.current) {
          clearTimeout(moodRecoveryTimerRef.current);
          moodRecoveryTimerRef.current = null;
        }
        /** 根据情绪类型设置差异化恢复时间 */
        const recoveryTimeMap: Record<string, number> = {
          thinking: 8000,
          sad: 7000,
          fearful: 6000,
        };
        const recoveryTime = recoveryTimeMap[moodVal] || 5000;
        moodRecoveryTimerRef.current = setTimeout(() => {
          setInternalMood('idle');
          moodRecoveryTimerRef.current = null;
        }, recoveryTime);
      }
      /** 语气检测 - 更新语气状态用于待机微表情 */
      if (message.type === 'agent-response' && message.payload.content) {
        const tone = detectTone(message.payload.content);
        if (tone !== 'neutral') {
          /** 清除旧的语气清理定时器 */
          if (toneClearTimerRef.current) {
            clearTimeout(toneClearTimerRef.current);
          }
          setDetectedTone(tone);
          /** 30秒后重置语气为 neutral，避免语气优先一直生效 */
          toneClearTimerRef.current = setTimeout(() => {
            setDetectedTone('neutral');
            toneClearTimerRef.current = null;
          }, 30000);
        }
      }
    },
    onMoodChange: (event) => {
      setInternalMood(event.mood as MoodType);
    },
    onStatusChange: (event) => {
      const statusToMoodMap: Record<string, MoodType> = {
        idle: 'idle',
        thinking: 'thinking',
        responding: 'talking',
        success: 'happy',
        error: 'sad',
        offline: 'offline',
      };
      setInternalMood(statusToMoodMap[event.status] || 'idle');
      setInternalStatusText(event.description || '');
    },
    /** 模型变更回调（暂不处理） */
    onModelChanged: () => {},
  });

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
      if (toneClearTimerRef.current) {
        clearTimeout(toneClearTimerRef.current);
      }
      if (toolbarHideTimerRef.current) {
        clearTimeout(toolbarHideTimerRef.current);
      }
    };
  }, []);

  /** 初始化获取精灵球状态、语音配置（仅一次） */
  useEffect(() => {
    if (!initializedRef.current) {
      initializedRef.current = true;
      fetchPetStatus();
      voiceConfigGetFetch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** voiceConfig 加载后同步 voiceOn 状态 */
  useEffect(() => {
    if (voiceConfig !== undefined) {
      setVoiceOn(voiceConfig.enabled);
    }
  }, [voiceConfig]);

  /** 初始化时触发语音缓存预生成（仅一次，语音启用后） */
  useEffect(() => {
    if (voiceConfig?.enabled && !cacheGeneratedRef.current) {
      cacheGeneratedRef.current = true;
      voiceCacheGenerateFetch({ data: { force: false } });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceConfig?.enabled]);

  /** 初始化问候语播报（仅一次，语音启用后延迟触发，等待缓存预生成完成） */
  useEffect(() => {
    if (voiceOn && !greetingPlayedRef.current) {
      greetingPlayedRef.current = true;
      const timer = setTimeout(() => {
        const greetingPhrase = getRandomCachedPhrase('greeting');
        if (greetingPhrase && lyricsOverlayRef.current) {
          lyricsOverlayRef.current.showMessage({
            text: greetingPhrase.text,
            type: 'agent',
            sender: 'KK',
          });
          void speakWithStatus({
            text: greetingPhrase.text,
            emotion: greetingPhrase.emotion,
          });
        }
      }, 2000);
      return () => clearTimeout(timer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceOn]);

  /** 同步 positionRef（依赖 position 状态） */
  useEffect(() => {
    positionRef.current = position;
  }, [position]);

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

  /** 处理点击，显示字幕回复并播报语音 */
  const handleContainerClick = useCallback(() => {
    if (isDraggingRef.current) return;
    if (lyricsOverlayRef.current) {
      /* 优先使用缓存短语（含 emotion），回退到硬编码消息池 */
      const cachedPhrase = getRandomCachedPhrase('click_reply');
      const message =
        cachedPhrase?.text ||
        CLICK_REPLY_MESSAGES[
          clickReplyIndexRef.current % CLICK_REPLY_MESSAGES.length
        ];
      const emotion = cachedPhrase?.emotion || 'happy';
      clickReplyIndexRef.current++;
      lyricsOverlayRef.current.showMessage({
        text: message,
        type: 'agent',
        sender: 'KK',
      });
      /* 语音播报点击回复（使用短语自带 emotion 确保缓存命中） */
      if (voiceOnRef.current) {
        void speakWithStatus({ text: message, emotion });
      }
    }
  }, [getRandomCachedPhrase, speakWithStatus]);

  /** 工具栏按钮点击处理 */
  const handleToolbarButtonClick = useCallback(
    (type: ToolbarButtonType) => {
      switch (type) {
        case 'chat':
          setInputBarVisible((prev) => !prev);
          break;
        case 'voice':
          voiceToggleFetch({ data: { enabled: !voiceOn } });
          setVoiceOn((prev) => !prev);
          /** 语音切换反馈：happy 1.5s */
          setInternalMood('happy');
          setTimeout(() => setInternalMood('idle'), 1500);
          break;
      }
    },
    [voiceOn, voiceToggleFetch],
  );

  /** 输入条消息发送处理 */
  const handleInputBarSend = useCallback(
    async (message: string) => {
      setInputBarVisible(false);
      setInternalMood('thinking');
      try {
        await chatSendFetch({ data: { message } });
      } catch {
        /** 发送失败回退到 idle */
        setInternalMood('idle');
      }
    },
    [chatSendFetch],
  );

  return (
    <Container
      $size={sizeConfig.size}
      style={containerStyle}
      data-menu={contextMenuKey}
      onMouseEnter={() => {
        /** 清除隐藏延迟定时器 */
        if (toolbarHideTimerRef.current) {
          clearTimeout(toolbarHideTimerRef.current);
          toolbarHideTimerRef.current = null;
        }
        setToolbarVisible(true);
      }}
      onMouseLeave={() => {
        /** 输入框打开时不隐藏，保持操作栏和输入框可见 */
        if (inputBarVisibleRef.current) return;
        /** 延迟隐藏工具栏 */
        toolbarHideTimerRef.current = setTimeout(() => {
          setToolbarVisible(false);
          toolbarHideTimerRef.current = null;
        }, 300);
      }}
    >
      <LyricsOverlay ref={lyricsOverlayRef} disableAutoGreeting />
      <KKOrbWrapper
        $size={sizeConfig.size}
        ref={orbWrapperRef}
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
            detectedTone={detectedTone}
            celebrateTrigger={celebrateTrigger}
            {...fluidOrbProps}
          />
        </div>
      </KKOrbWrapper>

      {/* 工具栏 */}
      <Toolbar
        visible={toolbarVisible}
        voiceOn={voiceOn}
        onButtonClick={handleToolbarButtonClick}
        onMouseEnter={() => {
          /** 鼠标进入工具栏，取消隐藏延迟 */
          if (toolbarHideTimerRef.current) {
            clearTimeout(toolbarHideTimerRef.current);
            toolbarHideTimerRef.current = null;
          }
        }}
        onMouseLeave={() => {
          /** 输入框打开时不隐藏，保持操作栏和输入框可见 */
          if (inputBarVisibleRef.current) return;
          /** 鼠标离开工具栏，延迟隐藏 */
          toolbarHideTimerRef.current = setTimeout(() => {
            setToolbarVisible(false);
            toolbarHideTimerRef.current = null;
          }, 300);
        }}
      />

      {/* 输入条 */}
      <InputBar
        show={inputBarVisible}
        onSend={handleInputBarSend}
        onMouseEnter={() => {
          /** 鼠标进入输入条，取消隐藏延迟 */
          if (toolbarHideTimerRef.current) {
            clearTimeout(toolbarHideTimerRef.current);
            toolbarHideTimerRef.current = null;
          }
        }}
        onMouseLeave={() => {
          /** 输入框打开时不隐藏，保持操作栏和输入框可见 */
          if (inputBarVisibleRef.current) return;
          /** 鼠标离开输入条，隐藏工具栏和输入条 */
          toolbarHideTimerRef.current = setTimeout(() => {
            setToolbarVisible(false);
            setInputBarVisible(false);
            toolbarHideTimerRef.current = null;
          }, 300);
        }}
      />

      {showStatus && (
        <KKOrbStatus $fontSize={sizeConfig.fontSize}>
          {displayStatusText}
        </KKOrbStatus>
      )}
    </Container>
  );
};
