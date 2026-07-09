import React from 'react';
import { useCallback, useEffect, useRef, useMemo, useState } from 'react';
import type {
  FluidOrbProps,
  AnimationState,
  InteractionState,
  MoodType,
} from '../types/types';
import { normalizeMood, getMoodConfig } from '../consts/moodConfig';
import { useMoodTransition } from '../hooks/useMoodTransition';
import { getExpressionConfig, getEyeState } from '../consts/expressionConfig';
import {
  ACTION_POOLS,
  TONE_TO_ACTION_POOL,
  type ActionPoolName,
  type ActionSequence,
} from '../consts/actionConfig';
import type { ToneType } from '../types/types';
import { SCENE_WEIGHTS } from '../consts/sceneWeights';
import { getTimeScene } from '../utils/timeScene';
import {
  calculateFloatPosition,
  calculateBreathScale,
  calculateFidget,
  calculateBounce,
  updateAnimationState,
  buildTransform,
  DEFAULT_PARTICLE_COLORS,
  calculateMouseTrackingOffset,
  getBoredomTime,
} from '../utils/animationUtils';
import {
  Container,
  OrbWrapper,
  FluidInnerContainer,
  FluidBlob,
  FluidBlobSecondary,
  GlassShell,
  Highlight,
  BottomHighlight,
  EyesContainer,
  Eye,
  BlushLeft,
  BlushRight,
  BubblesContainer,
  Bubble,
  ParticlesContainer,
} from './styles';

/** 眼睛状态类型 */
interface EyeStateInternal {
  w: number;
  h: number;
  br: string;
  tx: number;
  ty: number;
  sx: number;
  sy: number;
  rot: number;
}

/** 流体玻璃球组件 */
export function FluidOrb(props: FluidOrbProps) {
  const {
    mood = 'idle',
    mouseTracking = true,
    enableDeepBreath = true,
    showBubbles = true,
    enableIdleExpression = true,
    onClick,
    onTripleClick,
    detectedTone,
    celebrateTrigger,
    className,
    style,
  } = props;

  /** 球体引用 */
  const orbRef = useRef<HTMLDivElement>(null);

  /** 动画状态 - 现在使用内部 ref，不再需要 state */
  const [animationState] = useState<AnimationState>({
    t: 0,
    squishing: false,
    targetScale: 1,
    curScale: 1,
    breathExtra: 0,
    deepBreathPhase: 0,
    fidgetSeed: Math.random() * 100,
  });

  /** 互动状态 */
  const [interactionState, setInteractionState] = useState<InteractionState>({
    lastInteraction: Date.now(),
    isDragging: false,
    clickCount: 0,
    mouseTracking: true,
  });

  /** 当前眼睛表情状态 */
  const [currentEyeState, setCurrentEyeState] = useState<{
    left: EyeStateInternal;
    right: EyeStateInternal;
  }>(() => {
    const config = getExpressionConfig('normal');
    const { left, right } = getEyeState(config);
    return { left, right };
  });

  /** 当前心情状态 */
  const [currentMoodState, setCurrentMoodState] = useState<MoodType>(mood);

  /** 腮红状态 */
  const [blushState, setBlushState] = useState<{
    visible: boolean;
    color: string;
  }>({
    visible: false,
    color: 'rgba(255,130,130,0.25)',
  });

  /** 是否正在悬停 */
  const [isHovering, setIsHovering] = useState(false);

  /** 鼠标位置 */
  const [mouseOffset, setMouseOffset] = useState({ dx: 0, dy: 0 });

  /** 点击计数 */
  const clickCountRef = useRef(0);

  /** 点击计时器 */
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** 粒子容器引用 */
  const particlesRef = useRef<HTMLDivElement>(null);

  /** 当前心情状态引用 - 避免循环依赖 */
  const currentMoodStateRef = useRef<MoodType>(currentMoodState);
  currentMoodStateRef.current = currentMoodState;

  /** 互动状态引用 - 避免循环依赖 */
  const interactionStateRef = useRef(interactionState);
  interactionStateRef.current = interactionState;

  /** 动画状态引用 - 避免循环依赖 */
  const animationStateRef = useRef(animationState);
  animationStateRef.current = animationState;

  /** 获取心情配置 */
  const moodConfig = useMemo(() => {
    return getMoodConfig(currentMoodState);
  }, [currentMoodState]);

  /** 心情配置引用 - 避免循环依赖 */
  const moodConfigRef = useRef(moodConfig);
  moodConfigRef.current = moodConfig;

  /** 流体内层引用 - 用于心情过渡动画 */
  const fluidInnerRef = useRef<HTMLDivElement>(null);
  /** 流体层1引用 */
  const blob1Ref = useRef<HTMLDivElement>(null);
  /** 流体层2引用 */
  const blob2Ref = useRef<HTMLDivElement>(null);
  /** 玻璃外壳引用 */
  const glassShellRef = useRef<HTMLDivElement>(null);

  /** 心情过渡动画 */
  const { transitionTo } = useMoodTransition(
    fluidInnerRef,
    blob1Ref,
    blob2Ref,
    glassShellRef,
  );

  /** 语气状态追踪 - 用于语气优先动作选择 */
  const lastToneRef = useRef<ToneType>('neutral');

  /** 监听外部传入的语气状态，更新 lastToneRef */
  useEffect(() => {
    if (detectedTone && detectedTone !== 'neutral') {
      lastToneRef.current = detectedTone;
    }
  }, [detectedTone]);

  /** 粒子动画函数 */
  const spawnParticles = useCallback(() => {
    if (!particlesRef.current) return;

    const colors = DEFAULT_PARTICLE_COLORS;
    const particlesEl = particlesRef.current;

    // 清除旧粒子
    particlesEl.innerHTML = '';

    for (let i = 0; i < 8; i++) {
      const p = document.createElement('div');
      const sz = 2 + Math.random() * 3;
      const a = ((Math.PI * 2) / 8) * i + Math.random() * 0.4;
      const dist = 15 + Math.random() * 25;

      p.style.cssText = `position:absolute;border-radius:50%;pointer-events:none;
          width:${sz}px;height:${sz}px;
          background:${colors[Math.floor(Math.random() * colors.length)]};
          left:50%;top:50%;opacity:1;
          transform:translate(-50%,-50%);
          transition:transform 0.4s ease-out,opacity 0.4s ease-out;`;

      particlesEl.appendChild(p);

      requestAnimationFrame(() => {
        p.style.transform = `translate(${Math.cos(a) * dist}px,${Math.sin(a) * dist}px) translate(-50%,-50%)`;
        p.style.opacity = '0';
      });

      setTimeout(() => {
        if (p.parentNode) {
          p.parentNode.removeChild(p);
        }
      }, 450);
    }
  }, []);

  /** 监听庆祝动画触发器 - 执行 squish + 双倍粒子 */
  useEffect(() => {
    /** 庆祝动画定时器列表 */
    const timers: ReturnType<typeof setTimeout>[] = [];

    if (celebrateTrigger && celebrateTrigger > 0) {
      /** 触发 squish 动画 */
      animInternalRef.current.squishing = true;
      animInternalRef.current.targetScale = 0.85;
      timers.push(
        setTimeout(() => {
          animInternalRef.current.targetScale = 1.1;
          timers.push(
            setTimeout(() => {
              animInternalRef.current.squishing = false;
              animInternalRef.current.targetScale = 1;
            }, 200),
          );
        }, 200),
      );

      /** 触发双倍粒子 */
      spawnParticles();
      timers.push(setTimeout(() => spawnParticles(), 150));
    }

    return () => {
      timers.forEach((t) => clearTimeout(t));
    };
  }, [celebrateTrigger, spawnParticles]);

  /** 设置眼睛表情 */
  const setExpression = useCallback((expressionName: string) => {
    const config = getExpressionConfig(expressionName);
    const { left, right } = getEyeState(config);
    setCurrentEyeState({ left, right });
  }, []);

  /** 执行动作序列 - 按序列中的 delay 逐步执行 setEyes/setScale/setBlush/setDeepBreath 等动作 */
  const executeActionSequence = useCallback(
    (sequence: ActionSequence) => {
      sequence.forEach((step) => {
        /** 步骤延迟时间，默认为0立即执行 */
        const delay = step.delay || 0;
        setTimeout(() => {
          switch (step.type) {
            case 'setEyes':
              if (step.expression) setExpression(step.expression);
              break;
            case 'setScale':
              if (step.scale !== undefined) {
                animInternalRef.current.targetScale = step.scale;
              }
              break;
            case 'setBlush':
              if (step.clearBlush) {
                setBlushState({ visible: false, color: '' });
              } else if (step.blushColor) {
                setBlushState({ visible: true, color: step.blushColor });
              }
              break;
            case 'setDeepBreath':
              if (step.deepBreath) {
                animInternalRef.current.deepBreathPhase = 0.01;
              }
              break;
            case 'delay':
              break;
          }
        }, delay);
      });
    },
    [setExpression],
  );

  /** 应用心情眼睛表情 */
  useEffect(() => {
    if (moodConfig.eyes) {
      setExpression(moodConfig.eyes);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moodConfig]);

  /** 处理心情变化 */
  useEffect(() => {
    const normalizedMood = normalizeMood(mood);
    const config = getMoodConfig(normalizedMood);

    if (config.eyes) {
      setExpression(config.eyes);
    }

    setCurrentMoodState(normalizedMood);

    /** 执行心情过渡动画 */
    transitionTo(config);

    if (
      normalizedMood === 'happy' ||
      normalizedMood === 'excited' ||
      normalizedMood === 'love'
    ) {
      setBlushState({
        visible: true,
        color:
          normalizedMood === 'love'
            ? 'rgba(255,90,120,0.5)'
            : 'rgba(255,120,120,0.4)',
      });
    } else {
      setBlushState({ visible: false, color: '' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mood]);

  /** 处理鼠标跟踪 */
  useEffect(() => {
    if (!mouseTracking) return;

    /** 鼠标移动处理函数 */
    const handleMouseMove = (e: MouseEvent) => {
      if (!interactionState.mouseTracking) return;

      const rect = orbRef.current?.getBoundingClientRect();
      if (!rect) return;

      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;

      const offset = calculateMouseTrackingOffset(
        e.clientX,
        e.clientY,
        cx,
        cy,
        window.innerWidth,
        window.innerHeight,
      );

      setMouseOffset({ dx: offset.dx, dy: offset.dy });
    };

    window.addEventListener('mousemove', handleMouseMove);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
    };
  }, [mouseTracking, interactionState.mouseTracking]);

  /** 重置点击状态 */
  const resetClick = useCallback(() => {
    if (moodConfig.eyes) {
      setExpression(moodConfig.eyes);
    }
    setBlushState({ visible: false, color: '' });
    setInteractionState((prev) => ({
      ...prev,
      lastInteraction: Date.now(),
      mouseTracking: true,
    }));
  }, [moodConfig, setExpression]);

  /** 处理鼠标进入 */
  const handleMouseEnter = useCallback(() => {
    if (currentMoodState === 'sleepy' || currentMoodState === 'offline') return;

    setIsHovering(true);
  }, [currentMoodState]);

  /** 处理鼠标离开 */
  const handleMouseLeave = useCallback(() => {
    setIsHovering(false);
  }, []);

  /** 处理点击事件 */
  const handleClick = useCallback(() => {
    if (interactionState.isDragging) return;

    if (orbRef.current) {
      orbRef.current.style.animation =
        'squish 0.35s cubic-bezier(0.34, 1.56, 0.64, 1)';
      orbRef.current.style.filter = 'brightness(1.15)';
    }

    animInternalRef.current.squishing = true;

    spawnParticles();

    setTimeout(() => {
      if (orbRef.current) {
        orbRef.current.style.animation = '';
        orbRef.current.style.filter = '';
      }
      animInternalRef.current.squishing = false;
    }, 350);

    clickCountRef.current += 1;

    if (clickTimerRef.current) {
      clearTimeout(clickTimerRef.current);
    }

    if (clickCountRef.current >= 3) {
      /** 三击处理 */
      setExpression('superHappy');
      setBlushState({
        visible: true,
        color: 'rgba(255,100,100,0.6)',
      });
      animInternalRef.current.targetScale = 1.1;

      if (onTripleClick) {
        onTripleClick();
      }

      setTimeout(() => {
        resetClick();
        clickCountRef.current = 0;
      }, 1200);
    } else {
      /** 单击处理 */
      const clickExpressions = [
        'happy',
        'wink',
        'winkR',
        'surprised',
        'curious',
        'giggle',
        'sparkle',
        'wow',
      ];
      const randomExpression =
        clickExpressions[Math.floor(Math.random() * clickExpressions.length)];

      setExpression(randomExpression);
      setBlushState({
        visible: true,
        color: 'rgba(255,100,100,0.6)',
      });

      if (onClick) {
        onClick();
      }

      clickTimerRef.current = setTimeout(() => {
        resetClick();
        clickCountRef.current = 0;
      }, 800);
    }

    setInteractionState((prev) => ({
      ...prev,
      lastInteraction: Date.now(),
    }));
  }, [
    interactionState.isDragging,
    onClick,
    onTripleClick,
    resetClick,
    setExpression,
    spawnParticles,
  ]);

  /** 动画内部状态引用 - 避免每帧触发重新渲染 */
  const animInternalRef = useRef({
    t: 0,
    squishing: false,
    targetScale: 1,
    curScale: 1,
    breathExtra: 0,
    deepBreathPhase: 0,
    fidgetSeed: Math.random() * 100,
  });

  /** 60fps 动画循环 */
  useEffect(() => {
    let animationFrameId: number;

    /** 动画帧函数 */
    const animate = () => {
      const prev = animInternalRef.current;
      const newState = updateAnimationState(prev);

      const floatPos = calculateFloatPosition(newState.t);
      const fidget = calculateFidget(newState.t, newState.fidgetSeed);
      const breathScale = calculateBreathScale(
        newState.t,
        newState.deepBreathPhase,
      );
      const bounce = calculateBounce(newState.t, newState.breathExtra);

      const transform = buildTransform(
        fidget.fidgetX,
        floatPos.floatY + bounce,
        floatPos.floatR,
        fidget.fidgetR,
        newState.curScale * breathScale,
        0,
      );

      if (!newState.squishing && orbRef.current) {
        orbRef.current.style.transform = transform;
      }

      animInternalRef.current = newState;

      animationFrameId = requestAnimationFrame(animate);
    };

    animationFrameId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(animationFrameId);
    };
  }, []);

  /** 深呼吸定时器 */
  useEffect(() => {
    if (!enableDeepBreath) return;

    const timer = setInterval(
      () => {
        const moodState = currentMoodStateRef.current;
        const animState = animationStateRef.current;

        if (moodState === 'talking' || moodState === 'thinking') return;

        if (animState.deepBreathPhase === 0 && Math.random() < 0.5) {
          animInternalRef.current.deepBreathPhase = 0.01;
        }
      },
      20000 + Math.random() * 20000,
    );

    return () => {
      clearInterval(timer);
    };
  }, [enableDeepBreath]);

  /** 眨眼定时器 */
  useEffect(() => {
    /** 调度眨眼 */
    const scheduleBlink = () => {
      if (currentMoodState === 'sleepy' || currentMoodState === 'happy') {
        return 2500 + Math.random() * 5000;
      }

      setInteractionState((prev) => ({ ...prev, mouseTracking: false }));
      setExpression('blink');

      const r = Math.random();

      if (r < 0.15) {
        /** 连眨两下 */
        setTimeout(
          () => {
            setExpression('normal');
            setTimeout(() => {
              setExpression('blink');
              setTimeout(() => {
                if (moodConfig.eyes) setExpression(moodConfig.eyes);
                setInteractionState((prev) => ({
                  ...prev,
                  mouseTracking: true,
                }));
              }, 70);
            }, 100);
          },
          70 + Math.random() * 30,
        );
      } else if (r < 0.3) {
        /** 半眨到全眨 */
        setTimeout(() => {
          setExpression('halfBlink');
          setTimeout(
            () => {
              setExpression('blink');
              setTimeout(() => {
                if (moodConfig.eyes) setExpression(moodConfig.eyes);
                setInteractionState((prev) => ({
                  ...prev,
                  mouseTracking: true,
                }));
              }, 80);
            },
            120 + Math.random() * 40,
          );
        }, 250);
      } else {
        /** 正常快速眨 */
        setTimeout(
          () => {
            if (moodConfig.eyes) setExpression(moodConfig.eyes);
            setInteractionState((prev) => ({ ...prev, mouseTracking: true }));
          },
          70 + Math.random() * 30,
        );
      }

      return 2500 + Math.random() * 5000;
    };

    const base =
      Math.random() < 0.2
        ? 800 + Math.random() * 1500
        : 2500 + Math.random() * 5000;
    const timer = setTimeout(scheduleBlink, base);

    return () => {
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMoodState, moodConfig]);

  /** 待机微表情定时器 */
  useEffect(() => {
    if (!enableIdleExpression || currentMoodState !== 'idle') return;

    const timer = setInterval(() => {
      const interaction = interactionStateRef.current;
      const moodState = currentMoodStateRef.current;

      if (moodState !== 'idle' || !interaction.mouseTracking) return;

      const idleTime = (Date.now() - interaction.lastInteraction) / 1000;
      const boredomLevel = getBoredomTime(idleTime);

      if (boredomLevel === 'severe' && Math.random() < 0.25) {
        /** 严重无聊 - 打哈欠或伸懒腰 */
        setInteractionState((prev) => ({ ...prev, mouseTracking: false }));

        const r = Math.random();
        if (r < 0.4) {
          setExpression('wow');
          animInternalRef.current.targetScale = 1.06;
          setTimeout(() => {
            setExpression('sleepy');
            animInternalRef.current.targetScale = 1;
          }, 800);
          setTimeout(() => {
            setExpression('drowsy');
          }, 1500);
          setTimeout(() => {
            setExpression('normal');
            setInteractionState((prev) => ({ ...prev, mouseTracking: true }));
          }, 2500);
        } else {
          setExpression('drowsy');
          setTimeout(() => setExpression('halfBlink'), 1200);
          setTimeout(() => {
            setExpression('normal');
            setInteractionState((prev) => ({ ...prev, mouseTracking: true }));
          }, 2500);
        }
      } else if (boredomLevel === 'mild' && Math.random() < 0.3) {
        /** 轻微无聊 - 叹气或张望 */
        setInteractionState((prev) => ({ ...prev, mouseTracking: false }));

        const r = Math.random();
        if (r < 0.3) {
          animInternalRef.current.deepBreathPhase = 0.01;
          setExpression('halfBlink');
          setTimeout(() => {
            setExpression('normal');
            setInteractionState((prev) => ({ ...prev, mouseTracking: true }));
          }, 1500);
        } else {
          setExpression('lookLeft');
          setTimeout(() => setExpression('lookUp'), 500);
          setTimeout(() => setExpression('lookRight'), 1000);
          setTimeout(() => {
            setExpression('normal');
            setInteractionState((prev) => ({ ...prev, mouseTracking: true }));
          }, 1500);
        }
      } else if (Math.random() < 0.3) {
        /** 常规待机微表情 - 语气优先 + 场景加权双重选择 */
        setInteractionState((prev) => ({ ...prev, mouseTracking: false }));

        /** 语气优先：最近有明确语气时 70% 概率按语气选 */
        const tonePool = TONE_TO_ACTION_POOL[lastToneRef.current];
        let selectedCat: ActionPoolName | null = null;

        if (tonePool && ACTION_POOLS[tonePool] && Math.random() < 0.7) {
          selectedCat = tonePool;
          lastToneRef.current = 'neutral';
        }

        /** 否则按时间场景加权随机 */
        if (!selectedCat) {
          const scene = getTimeScene();
          const weights = SCENE_WEIGHTS[scene] || SCENE_WEIGHTS.afternoon;
          const entries: ActionPoolName[] = [];

          for (const [cat, w] of Object.entries(weights)) {
            if (ACTION_POOLS[cat as ActionPoolName]) {
              for (let i = 0; i < w; i++) {
                entries.push(cat as ActionPoolName);
              }
            }
          }

          if (entries.length > 0) {
            selectedCat = entries[Math.floor(Math.random() * entries.length)];
          }
        }

        if (selectedCat) {
          const pool = ACTION_POOLS[selectedCat];

          if (pool && pool.length > 0) {
            /** 从动作池中随机选一个动作序列并执行 */
            const sequence = pool[Math.floor(Math.random() * pool.length)];
            executeActionSequence(sequence);
          }
        }

        /** 动作序列执行完毕后恢复默认状态 */
        setTimeout(() => {
          const currentMoodConfig = moodConfigRef.current;
          if (currentMoodConfig.eyes) setExpression(currentMoodConfig.eyes);
          animInternalRef.current.targetScale = currentMoodConfig.scale || 1;
          setBlushState({ visible: false, color: '' });
          setInteractionState((prev) => ({ ...prev, mouseTracking: true }));
        }, 2500);
      }
    }, 4000);

    return () => {
      clearInterval(timer);
    };
  }, [
    enableIdleExpression,
    currentMoodState,
    setExpression,
    executeActionSequence,
  ]);

  /** 待机眼神游走定时器 */
  useEffect(() => {
    if (!enableIdleExpression || currentMoodState !== 'idle') return;

    const timer = setInterval(() => {
      const interaction = interactionStateRef.current;
      const moodState = currentMoodStateRef.current;

      if (moodState !== 'idle' || !interaction.mouseTracking) return;

      if (Math.random() < 0.35) {
        const dx = (Math.random() - 0.5) * 4;
        const dy = (Math.random() - 0.5) * 3;

        setMouseOffset({ dx, dy });

        setTimeout(
          () => {
            setMouseOffset({ dx: 0, dy: 0 });
          },
          1500 + Math.random() * 2000,
        );
      }
    }, 5000);

    return () => {
      clearInterval(timer);
    };
  }, [enableIdleExpression, currentMoodState]);

  /** 处理说话状态 */
  useEffect(() => {
    if (currentMoodState !== 'talking') return;

    let tog = false;

    const interval = setInterval(() => {
      tog = !tog;
      setExpression(tog ? 'talkBig' : 'talking');
    }, 250);

    return () => {
      clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMoodState]);

  /** 更新互动时间 */
  const updateLastInteraction = useCallback(() => {
    setInteractionState((prev) => ({ ...prev, lastInteraction: Date.now() }));
  }, []);

  /** 记录互动时间 */
  useEffect(() => {
    const handleKeyDown = () => updateLastInteraction();

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 构建眼睛变换样式 */
  const buildEyeTransformStyle = useCallback(
    (eye: EyeStateInternal, offset?: { dx: number; dy: number }): string => {
      const tx = offset?.dx ?? eye.tx;
      const ty = offset?.dy ?? eye.ty;
      return `translate(${tx}px, ${ty}px) scale(${eye.sx}, ${eye.sy}) rotate(${eye.rot}deg)`;
    },
    [],
  );

  /** 获取过渡样式 */
  const transitionStyle = useMemo(() => {
    const config = getExpressionConfig(moodConfig.eyes);
    return `width ${config.speed ? '0.3s' : '0.18s'}, height ${config.speed ? '0.3s' : '0.18s'}, border-radius ${config.speed ? '0.3s' : '0.18s'}, transform ${config.speed ? '0.3s' : '0.18s'} cubic-bezier(0.25, 1, 0.5, 1)`;
  }, [moodConfig.eyes]);

  /** 计算 Hover 时眼睛缩放 */
  const hoverEyeScale = isHovering ? 1.08 : 1;

  /** 计算 Hover 时球体亮度 */
  const hoverBrightness = isHovering ? 1.05 : 1;

  /** 渲染 */
  return (
    <Container className={className} style={style}>
      <OrbWrapper
        ref={orbRef}
        $brightness={hoverBrightness}
        onClick={handleClick}
        onMouseDown={updateLastInteraction}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        {/* 流体内层 */}
        <FluidInnerContainer ref={fluidInnerRef}>
          <FluidBlob
            ref={blob1Ref}
            $animationDuration={moodConfig.speed}
            $opacity={
              currentMoodState === 'sleepy' || currentMoodState === 'sad'
                ? 0.6
                : 1
            }
            style={{ background: moodConfig.b1 }}
          />
          <FluidBlobSecondary
            ref={blob2Ref}
            style={{ background: moodConfig.b2 }}
          />
        </FluidInnerContainer>

        {/* 玻璃外壳 */}
        <GlassShell ref={glassShellRef} $glow={moodConfig.glow}>
          {/* 主高光 */}
          <Highlight
            style={{ top: '12%', left: '18%', width: '28%', height: '14%' }}
          />
          {/* 底部高光 */}
          <BottomHighlight
            style={{ bottom: '22%', right: '20%', width: '16%', height: '10%' }}
          />
        </GlassShell>

        {/* 眼睛 */}
        <EyesContainer>
          <Eye
            $transition={transitionStyle}
            $scale={hoverEyeScale}
            style={{
              width: currentEyeState.left.w,
              height: currentEyeState.left.h,
              borderRadius: currentEyeState.left.br,
              transform: buildEyeTransformStyle(
                currentEyeState.left,
                interactionState.mouseTracking ? mouseOffset : undefined,
              ),
            }}
          />
          <Eye
            $transition={transitionStyle}
            $scale={hoverEyeScale}
            style={{
              width: currentEyeState.right.w,
              height: currentEyeState.right.h,
              borderRadius: currentEyeState.right.br,
              transform: buildEyeTransformStyle(
                currentEyeState.right,
                interactionState.mouseTracking ? mouseOffset : undefined,
              ),
            }}
          />
        </EyesContainer>

        {/* 腮红 */}
        {blushState.visible && (
          <>
            <BlushLeft $color={blushState.color} />
            <BlushRight $color={blushState.color} />
          </>
        )}

        {/* 气泡装饰 */}
        {showBubbles && (
          <BubblesContainer>
            <Bubble $delay={0} $size={5} $left={-5} $top={60} />
            <Bubble $delay={2} $size={3} $left={67} $top={40} />
          </BubblesContainer>
        )}

        {/* 粒子效果 - 通过 ref 动态控制 */}
        <ParticlesContainer ref={particlesRef} />
      </OrbWrapper>
    </Container>
  );
}
