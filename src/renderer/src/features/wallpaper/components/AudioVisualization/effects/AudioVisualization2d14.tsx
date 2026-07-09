import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useAudioFrequencyLoop } from '../hooks/useAudioFrequencyLoop';
import { useCanvasResize } from '../hooks/useCanvasResize';
import type { CommonProps } from '../consts/types';
import { avgRange, energy01 } from '../utils/audio';
import { Canvas, CanvasWrapper } from '../styles';
import './AudioVisualization2d14.css';

type Rgb = { r: number; g: number; b: number };
type Phase = 'hidden' | 'revealing' | 'shown' | 'stopping' | 'hiding';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const approach = (current: number, target: number, speed: number, dt: number) =>
  current + (target - current) * (1 - Math.exp(-speed * dt));

const hexToRgb = (hex: string): Rgb => {
  const normalized = hex.trim().replace(/^#/, '');
  if (normalized.length !== 6) return { r: 255, g: 255, b: 255 };
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  return { r: clamp255(r), g: clamp255(g), b: clamp255(b) };
};

const mixRgb = (a: Rgb, b: Rgb, tRaw: number): Rgb => {
  const t = clamp01(tRaw);
  return {
    r: clamp255(lerp(a.r, b.r, t)),
    g: clamp255(lerp(a.g, b.g, t)),
    b: clamp255(lerp(a.b, b.b, t)),
  };
};

const darkenRgb = (c: Rgb, amountRaw: number): Rgb => {
  const amount = clamp01(amountRaw);
  return {
    r: clamp255(c.r * (1 - amount)),
    g: clamp255(c.g * (1 - amount)),
    b: clamp255(c.b * (1 - amount)),
  };
};

// 魔法阵音频可视化 - 移植自 magic.html
export const AudioVisualization2d14 = ({ className, style }: CommonProps) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const magicCircleRef = useRef<HTMLDivElement>(null);

  // 动画状态引用
  const animState = useRef({
    opacity: 0,
    rotation: 0,
    rotationVel: 0,
    reveal: 0,
    audioOn: false,
    phase: 'hidden' as Phase,
    holdUntilMs: 0,
    lastTime: Date.now(),
  });

  const [scale, setScale] = useState(0.8);

  const palette = useMemo<readonly string[]>(
    () => ['#B71D3F', '#2E86DE', '#20BF6B', '#F7B731', '#A55EEA'],
    [],
  );

  const getCycledRgb = useCallback(
    (now: number): Rgb => {
      const count = palette.length;
      if (count === 0) return { r: 255, g: 255, b: 255 };
      if (count === 1) return hexToRgb(palette[0]);
      const periodMs = 8000;
      const progress = ((now % periodMs) / periodMs) * count;
      const i = Math.floor(progress) % count;
      const j = (i + 1) % count;
      const t = progress - Math.floor(progress);
      return mixRgb(hexToRgb(palette[i]), hexToRgb(palette[j]), t);
    },
    [palette],
  );

  useCanvasResize(
    wrapperRef,
    canvasRef,
    useCallback((size) => {
      const cssWidth = size.width / size.dpr;
      const cssHeight = size.height / size.dpr;
      const minDim = Math.min(cssWidth, cssHeight);
      const base = Math.min(0.8, (minDim / 512) * 0.8);
      setScale(base * 2);
    }, []),
  );

  useAudioFrequencyLoop(
    useCallback(
      (voiceHigh) => {
        if (!magicCircleRef.current) return;

        const now = Date.now();
        const dt = Math.max(0, (now - animState.current.lastTime) / 1000);
        animState.current.lastTime = now;

        // 1. 分析音频
        const rawEnergy = avgRange(voiceHigh, 0, voiceHigh.length);
        const energy = energy01(rawEnergy);

        const rgb = getCycledRgb(now);
        const bg = darkenRgb(rgb, 0.88);
        magicCircleRef.current.style.setProperty(
          '--magic-color',
          `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`,
        );
        magicCircleRef.current.style.setProperty(
          '--magic-bg',
          `rgb(${bg.r}, ${bg.g}, ${bg.b})`,
        );

        // 2. 状态更新逻辑
        const startThreshold = 0.012;
        const endThreshold = 0.006;
        const rawNextAudioOn = animState.current.audioOn
          ? energy >= endThreshold
          : energy >= startThreshold;

        if (rawNextAudioOn) {
          animState.current.holdUntilMs = Math.max(
            animState.current.holdUntilMs,
            now + (animState.current.audioOn ? 350 : 1600),
          );
        }

        const nextAudioOn =
          rawNextAudioOn || now < animState.current.holdUntilMs;

        const wasAudioOn = animState.current.audioOn;
        animState.current.audioOn = nextAudioOn;

        if (nextAudioOn) {
          if (!wasAudioOn) {
            animState.current.reveal = 0;
            animState.current.opacity = 0;
            animState.current.rotationVel = 0;
            animState.current.phase = 'revealing';
          } else if (animState.current.phase === 'hiding') {
            animState.current.phase = 'revealing';
          }
        } else if (
          animState.current.phase === 'shown' ||
          animState.current.phase === 'revealing'
        ) {
          animState.current.phase = 'stopping';
        }

        const revealEps = 0.02;
        const velStopEps = 0.25;

        const updateRevealOpacity = (
          revealTarget: number,
          opacityTarget: number,
          revealSpeed: number,
          opacitySpeed: number,
        ) => {
          animState.current.reveal = approach(
            animState.current.reveal,
            revealTarget,
            revealSpeed,
            dt,
          );
          animState.current.opacity = approach(
            animState.current.opacity,
            opacityTarget,
            opacitySpeed,
            dt,
          );
        };

        const updateRotationVel = (targetVel: number, speed: number) => {
          animState.current.rotationVel = approach(
            animState.current.rotationVel,
            targetVel,
            speed,
            dt,
          );
        };

        const phase = animState.current.phase;

        if (phase === 'revealing') {
          updateRevealOpacity(1, 1, 4, 4.5);
          updateRotationVel(0, 6);
          if (
            1 - animState.current.reveal <= revealEps &&
            1 - animState.current.opacity <= revealEps
          ) {
            animState.current.phase = 'shown';
          }
        } else if (phase === 'shown') {
          updateRevealOpacity(1, 1, 6, 6);
          const baseRotationSpeed = 10;
          const energyRotationSpeed = energy * 100;
          updateRotationVel(baseRotationSpeed + energyRotationSpeed, 3.5);
        } else if (phase === 'stopping') {
          updateRevealOpacity(1, 1, 6, 6);
          updateRotationVel(0, 2.2);
          if (Math.abs(animState.current.rotationVel) <= velStopEps) {
            animState.current.rotationVel = 0;
            animState.current.phase = 'hiding';
          }
        } else if (phase === 'hiding') {
          updateRotationVel(0, 6);
          updateRevealOpacity(0, 0, 2.5, 2.2);
          if (
            animState.current.reveal <= revealEps &&
            animState.current.opacity <= revealEps
          ) {
            animState.current.reveal = 0;
            animState.current.opacity = 0;
            animState.current.rotationVel = 0;
            animState.current.phase = 'hidden';
          }
        } else {
          updateRotationVel(0, 6);
          updateRevealOpacity(0, 0, 6, 6);
        }

        animState.current.rotation += animState.current.rotationVel * dt;

        // 3. 应用样式
        // 只有当不完全透明时才更新 transform/filter 以节省性能（可选优化，这里为了平滑可以一直更）

        const currentOpacity = clamp01(animState.current.opacity);
        const reveal = clamp01(animState.current.reveal);

        magicCircleRef.current.style.opacity = currentOpacity.toFixed(3);
        magicCircleRef.current.style.setProperty(
          '--reveal-pct',
          `${(reveal * 100).toFixed(2)}%`,
        );

        if (currentOpacity > 0.01) {
          if (nextAudioOn) {
            const shadowSize = 5 + energy * 50;
            const color = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${currentOpacity})`;
            magicCircleRef.current.style.filter = `drop-shadow(0 0 ${shadowSize}px ${color})`;
          } else {
            magicCircleRef.current.style.filter = '';
          }

          const beatScale = scale * (1 + energy * 0.06);
          magicCircleRef.current.style.transform = `scale(${beatScale}) rotate(${animState.current.rotation % 360}deg)`;
        } else {
          magicCircleRef.current.style.filter = '';
          magicCircleRef.current.style.transform = `scale(${scale}) rotate(${animState.current.rotation % 360}deg)`;
        }
      },
      [getCycledRgb, scale],
    ),
  );

  return (
    <CanvasWrapper
      className={className}
      style={{
        ...style,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      ref={wrapperRef}
    >
      <Canvas ref={canvasRef} style={{ opacity: 0 }} />
      <div className="MagicCircle" ref={magicCircleRef}>
        {/* 从外数第一个圈 */}
        <div className="circle1"></div>

        {/* 从外数第二个圈 */}
        <div className="circle2"></div>

        {/* 第二个圈和第三个圈之间的二十四个连线 */}
        <div className="c-line-container">
          <div className="c-line c-line-rotate1"></div>
          <div className="c-line c-line-rotate2"></div>
          <div className="c-line c-line-rotate3"></div>
          <div className="c-line c-line-rotate4"></div>
          <div className="c-line c-line-rotate5"></div>
          <div className="c-line c-line-rotate6"></div>
          <div className="c-line c-line-rotate7"></div>
          <div className="c-line c-line-rotate8"></div>
          <div className="c-line c-line-rotate9"></div>
          <div className="c-line c-line-rotate10"></div>
          <div className="c-line c-line-rotate11"></div>
          <div className="c-line c-line-rotate12"></div>
          <div className="c-line c-line-rotate13"></div>
          <div className="c-line c-line-rotate14"></div>
          <div className="c-line c-line-rotate15"></div>
          <div className="c-line c-line-rotate16"></div>
          <div className="c-line c-line-rotate17"></div>
          <div className="c-line c-line-rotate18"></div>
          <div className="c-line c-line-rotate19"></div>
          <div className="c-line c-line-rotate20"></div>
          <div className="c-line c-line-rotate21"></div>
          <div className="c-line c-line-rotate22"></div>
          <div className="c-line c-line-rotate23"></div>
          <div className="c-line c-line-rotate24"></div>
        </div>

        {/* 从外数第三个圈 */}
        <div className="circle3"></div>

        {/* 第三个圈和第四个圈之间的矩形 */}
        <div className="rectangle-container">
          <div className="rectangle1"> </div>
          <div className="rectangle2"> </div>

          <div className="rectangle3"> </div>
          <div className="rectangle4"> </div>

          <div className="rectangle5"> </div>
          <div className="rectangle6"> </div>
        </div>

        {/* 从外数第四个圈 */}
        <div className="circle4"></div>

        {/* 右边菱形的组合 */}
        <div className="rhombus-container">
          <div className="rhombus1"> </div>
          <div className="rhombus2"> </div>

          <div className="rhombus3"> </div>
          <div className="rhombus4"> </div>

          {/* 菱形中间的线 */}
          <div className="r-line-container">
            <div className="r-line r-line-rotate1"> </div>
            <div className="r-line r-line-rotate2"> </div>
            <div className="r-line r-line-rotate3"> </div>
            <div className="r-line r-line-rotate4"> </div>
          </div>

          {/* 覆盖在菱形上的圆形 */}
          <div className="r-circle1"> </div>
          <div className="r-circle2"> </div>
        </div>

        <div className="star-back-rotate-container">
          {/* 靠后的五角星，也就是看上去中间有线的五角星 */}
          <div className="star-back">
            <div className="triangle star-back-rotate1"></div>
            <div className="triangle star-back-rotate2"></div>
            <div className="triangle star-back-rotate3"></div>

            <div className="triangle-small star-back-rotate4"></div>
            <div className="triangle-small star-back-rotate5"></div>
            <div className="triangle-small star-back-rotate6"></div>
          </div>

          {/* 十二星座 */}
          <div className="constellation">
            <div className="ARI">♈︎</div>
            <div className="TAU">♉︎</div>
            <div className="GEM">♊︎</div>
            <div className="CAN">♋︎</div>
            <div className="LEO">♌︎</div>
            <div className="VIR">♍︎</div>
            <div className="LIB">♎︎</div>
            <div className="SCO">♏︎</div>
            <div className="SAG">♐︎</div>
            <div className="CAP">♑︎</div>
            <div className="AQU">♒︎</div>
            <div className="PIS">♓︎</div>
          </div>

          {/* 靠后的五角星上的线 */}
          <div className="s-line-container">
            <div className="s-line s-line-rotate1"> </div>
            <div className="s-line s-line-rotate2"> </div>
            <div className="s-line s-line-rotate3"> </div>
            <div className="s-line s-line-rotate4"> </div>
            <div className="s-line s-line-rotate5"> </div>
          </div>
        </div>

        {/* 左边像月亮的圆 */}
        <div className="circle1-Left"> </div>
        <div className="circle2-Left"> </div>

        {/* 靠前的五角星 */}
        <div className="star-front">
          <div className="triangle star-front-rotate1"></div>
          <div className="triangle star-front-rotate2"></div>
          <div className="triangle star-front-rotate3"></div>

          <div className="triangle-small star-front-rotate4"></div>
          <div className="triangle-small star-front-rotate5"></div>
          <div className="triangle-small star-front-rotate6"></div>
        </div>

        {/* 四边的方向 */}
        <div className="direction">
          <div className="d-circle d-top">南</div>
          <div className="d-circle d-bottom">北</div>
          <div className="d-circle d-left">西</div>
          <div className="d-circle d-right">东</div>
        </div>
      </div>
    </CanvasWrapper>
  );
};
