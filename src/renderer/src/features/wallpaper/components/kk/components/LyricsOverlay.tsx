import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useState,
  useRef,
} from 'react';
import {
  LyricsContainer,
  LyricLine,
  LyricSender,
  LyricText,
  SystemMessage,
} from './LyricsOverlayStyles';

/** 字幕消息类型 */
export type LyricsMessageType = 'user' | 'agent' | 'system';

/** 单条字幕消息 */
export interface LyricsMessage {
  /** 文本内容 */
  text: string;
  /** 消息类型 */
  type: LyricsMessageType;
  /** 发送者 */
  sender?: string;
  /** 显示时长（毫秒），0 则使用默认时长 */
  duration?: number;
}

/** 字幕行状态 */
interface LyricLineState {
  /** 消息数据 */
  message: LyricsMessage;
  /** 打字机索引 */
  charIndex: number;
  /** 打字机定时器 */
  typewriterTimer: ReturnType<typeof setInterval> | null;
  /** 唯一标识 - 用于打字机效果正确匹配 */
  id: number;
}

/** 字幕组件属性 */
export interface LyricsOverlayProps {
  /** 最大显示行数 */
  maxLines?: number;
  /** 默认显示时长（毫秒） */
  defaultDuration?: number;
  /** 打字机速度（毫秒/字） */
  typeSpeed?: number;
  /** 初始消息（如问候语） */
  initialMessage?: LyricsMessage;
  /** 是否禁用组件 */
  disabled?: boolean;
  /** 是否禁用自动问候语（由父组件控制问候语时设为 true） */
  disableAutoGreeting?: boolean;
  /** 组件类名 */
  className?: string;
}

/** 暴露给父组件的方法 */
export interface LyricsOverlayRef {
  showMessage: (message: LyricsMessage) => void;
}

/** 根据时间获取问候语 */
const getTimeBasedGreeting = (): string => {
  const hour = new Date().getHours();

  if (hour >= 5 && hour < 9) {
    return '早安～今天也元气满满的呢';
  }
  if (hour >= 9 && hour < 12) {
    return '上午好～工作顺利哦';
  }
  if (hour >= 12 && hour < 14) {
    return '中午好～记得休息一下';
  }
  if (hour >= 14 && hour < 18) {
    return '下午好～加油坚持住';
  }
  if (hour >= 18 && hour < 22) {
    return '晚上好～辛苦了';
  }
  return '夜深了～早点休息哦';
};

/** 字幕覆盖层组件 */
export const LyricsOverlay = React.forwardRef<
  LyricsOverlayRef,
  LyricsOverlayProps
>(
  (
    {
      maxLines = 3,
      defaultDuration = 6000,
      typeSpeed = 35,
      initialMessage,
      disabled = false,
      disableAutoGreeting = false,
      className,
    },
    ref,
  ) => {
    /** 字幕行状态列表 */
    const [lines, setLines] = useState<LyricLineState[]>([]);
    /** lines 引用 - 避免卸载清理闭包陈旧 */
    const linesRef = useRef<LyricLineState[]>([]);
    linesRef.current = lines;
    /** 容器是否可见 */
    const [containerVisible, setContainerVisible] = useState(false);
    /** 容器是否正在淡出 */
    const [containerFading, setContainerFading] = useState(false);

    /** 容器消失定时器 */
    const disappearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
      null,
    );

    /** 清理定时器 */
    const clearDisappearTimer = useCallback(() => {
      if (disappearTimerRef.current) {
        clearTimeout(disappearTimerRef.current);
        disappearTimerRef.current = null;
      }
    }, []);

    /** 淡出定时器引用 */
    const fadeOutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    /** 开始淡出容器 */
    const startContainerFadeOut = useCallback(() => {
      setContainerFading(true);
      fadeOutTimerRef.current = setTimeout(() => {
        setContainerVisible(false);
        setContainerFading(false);
        setLines([]);
        fadeOutTimerRef.current = null;
      }, 800);
    }, []);

    /** 显示消息 */
    const showMessage = useCallback(
      (message: LyricsMessage) => {
        if (disabled) return;

        const displayText =
          message.text.length > 80
            ? message.text.substring(0, 77) + '...'
            : message.text;

        const newMessage: LyricsMessage = {
          ...message,
          text: displayText,
          duration: message.duration || 0,
        };

        const duration = Math.max(newMessage.duration || defaultDuration, 3000);

        /** 判断是否为 system 消息 - system 消息立即显示 */
        const isSystemMessage = message.type === 'system';
        const lineId = Date.now() + Math.random();

        const newLine: LyricLineState = {
          message: newMessage,
          charIndex: isSystemMessage ? displayText.length : 0,
          typewriterTimer: null,
          id: lineId,
        };

        /** 非 system 消息使用打字机效果 */
        if (!isSystemMessage) {
          const typewriterTimer = setInterval(() => {
            setLines((prev) =>
              prev.map((line) => {
                if (line.id === lineId && line.charIndex < displayText.length) {
                  return { ...line, charIndex: line.charIndex + 1 };
                }
                if (
                  line.id === lineId &&
                  line.charIndex >= displayText.length
                ) {
                  clearInterval(line.typewriterTimer!);
                  return { ...line, typewriterTimer: null };
                }
                return line;
              }),
            );
          }, typeSpeed);

          newLine.typewriterTimer = typewriterTimer;
        }

        setLines((prev) => {
          const updated = [...prev];

          while (updated.length >= maxLines) {
            const old = updated.shift();
            if (old) {
              if (old.typewriterTimer) clearInterval(old.typewriterTimer);
            }
          }

          updated.push(newLine);
          return updated;
        });

        // 显示容器
        setContainerVisible(true);
        setContainerFading(false);

        // 重置消失定时器
        clearDisappearTimer();
        disappearTimerRef.current = setTimeout(() => {
          // 所有打字完成后开始淡出
          setTimeout(() => {
            startContainerFadeOut();
          }, 500);
        }, duration);
      },
      [
        disabled,
        defaultDuration,
        maxLines,
        typeSpeed,
        clearDisappearTimer,
        startContainerFadeOut,
      ],
    );

    /** 组件卸载时清理所有定时器 */
    useEffect(() => {
      return () => {
        linesRef.current.forEach((line) => {
          if (line.typewriterTimer) clearInterval(line.typewriterTimer);
        });
        if (fadeOutTimerRef.current) {
          clearTimeout(fadeOutTimerRef.current);
        }
        clearDisappearTimer();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    /** 暴露给父组件的方法 */
    useImperativeHandle(ref, () => ({ showMessage }), [showMessage]);

    /** 显示初始问候（禁用自动问候时跳过，由父组件控制） */
    useEffect(() => {
      if (disabled || disableAutoGreeting) return;

      const greeting = initialMessage || {
        text: getTimeBasedGreeting(),
        type: 'agent' as const,
        sender: 'KK',
      };

      const timer = setTimeout(() => {
        showMessage(greeting);
      }, 500);

      return () => clearTimeout(timer);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [disabled, disableAutoGreeting, initialMessage]);

    return (
      <LyricsContainer
        className={className}
        $visible={containerVisible}
        $fading={containerFading}
      >
        {containerVisible &&
          lines.map((line) => (
            <LyricLine key={line.id}>
              {line.message.type !== 'system' && line.message.sender && (
                <LyricSender>{line.message.sender}</LyricSender>
              )}
              {line.message.type === 'system' ? (
                <SystemMessage>{line.message.text}</SystemMessage>
              ) : (
                <LyricText>
                  {line.message.text.substring(0, line.charIndex)}
                </LyricText>
              )}
            </LyricLine>
          ))}
      </LyricsContainer>
    );
  },
);

LyricsOverlay.displayName = 'LyricsOverlay';

export default LyricsOverlay;
