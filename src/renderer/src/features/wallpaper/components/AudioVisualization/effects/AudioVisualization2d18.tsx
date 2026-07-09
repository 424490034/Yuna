import React, { useCallback, useMemo, useRef } from 'react';
import type { CommonProps } from '../consts/types';
import { useAudioFrequencyLoop } from '../hooks/useAudioFrequencyLoop';
import { useCanvasResize } from '../hooks/useCanvasResize';
import { avgRange, energy01 } from '../utils/audio';
import { Canvas, CanvasWrapper } from '../styles';
import './AudioVisualization2d18.css';

type Props = CommonProps;

export const AudioVisualization2d18 = ({ className, style }: Props) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const stateRef = useRef({
    dpr: window.devicePixelRatio || 1,
    phase: 0,
    gradient: undefined as CanvasGradient | undefined,
    width: 0,
    height: 0,
    diag: 0, // 对角线长度
    // 缓存一些随机相位偏移，使每根线都略有不同
    lineOffsets: [] as number[],
    // 当前透明度，用于静音淡出
    currentAlpha: 0,
  });

  // 初始化/Resize
  useCanvasResize(
    wrapperRef,
    canvasRef,
    useCallback((size) => {
      const s = stateRef.current;
      s.dpr = size.dpr;
      s.width = size.width;
      s.height = size.height;
      // 计算对角线长度，确保旋转后覆盖全屏
      s.diag = Math.hypot(size.width, size.height);

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // 创建全屏水平渐变: 橙(左) -> 紫(中) -> 青(右)
      // 渐变范围从 -diag/2 到 diag/2，匹配旋转后的坐标系
      const g = ctx.createLinearGradient(-s.diag / 2, 0, s.diag / 2, 0);
      g.addColorStop(0.0, '#FF8A5B'); // 暖橙
      g.addColorStop(0.2, '#FF5E78'); // 红粉
      g.addColorStop(0.5, '#A450E0'); // 紫
      g.addColorStop(0.8, '#4D82E6'); // 蓝
      g.addColorStop(1.0, '#36EAEF'); // 青
      s.gradient = g;

      // 初始化随机相位
      if (s.lineOffsets.length === 0) {
        s.lineOffsets = new Array(100)
          .fill(0)
          .map(() => Math.random() * Math.PI * 2);
      }
    }, []),
  );

  // 绘制循环
  useAudioFrequencyLoop(
    useCallback((voiceHigh) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const s = stateRef.current;
      const { width, height, dpr, gradient, diag } = s;

      // 清空画布
      ctx.clearRect(0, 0, width, height);

      // 分析音频能量
      const len = voiceHigh.length;
      // 整体能量
      const globalEnergy = energy01(avgRange(voiceHigh, 0, len));
      // 低频能量
      const bassEnergy = energy01(
        avgRange(voiceHigh, 0, Math.floor(len * 0.15)),
      );

      // --- 静音检测与淡入淡出 ---
      // 阈值设为 0.01，低于此值视为静音
      const isSilent = globalEnergy < 0.01;
      const targetAlpha = isSilent ? 0 : 1;
      // 平滑过渡 alpha
      s.currentAlpha += (targetAlpha - s.currentAlpha) * 0.1;

      // 如果完全消失，则停止绘制以节省性能
      if (s.currentAlpha < 0.001) {
        return;
      }

      // 相位推进速度随能量变化
      s.phase += 0.02 + bassEnergy * 0.05;

      // --- 准备旋转坐标系 ---
      ctx.save();
      // 移动到画布中心
      ctx.translate(width / 2, height / 2);
      // 旋转 -30 度 (左下到右上)
      ctx.rotate(-Math.PI / 6);

      // 此时坐标系中心在画布中心 (0,0)，X轴指向右上方
      // 我们在 X 轴范围 [-diag/2, diag/2] 绘制

      // --- 1. 绘制背景频谱 (Fine-line Background Spectrum) ---
      if (gradient) {
        ctx.fillStyle = gradient;
        ctx.strokeStyle = gradient;
      }

      ctx.globalAlpha = 0.15 * s.currentAlpha; // 极淡背景，受 currentAlpha 控制
      const specBars = 120; // 增加密度
      const specStep = Math.floor(len / specBars);
      const startX = -diag / 2;

      ctx.beginPath();
      for (let i = 0; i < specBars; i++) {
        const val = voiceHigh[i * specStep] || 0;
        const percent = val / 255;
        // 频谱高度
        // 限制最大高度: percent(1) * 0.2 * (1 + 1) = 0.4 * height < 0.5 * height
        const h = percent * height * 0.2 * (1 + bassEnergy);

        const x = startX + (diag / specBars) * i;

        // 绘制垂直线 (相对于旋转后的X轴垂直)
        // Y 轴是以 0 为中心
        ctx.moveTo(x, -h / 2);
        ctx.lineTo(x, h / 2);
      }
      ctx.lineWidth = 1 * dpr;
      ctx.stroke();

      // --- 2. 绘制高密度光带 (High Density Ribbon) ---
      // 核心算法：叠加两个主波群，每个波群包含几十根细线

      ctx.globalCompositeOperation = 'screen'; // 叠加发光

      // 波形参数配置
      const waveGroups = [
        {
          // 波群 1: 主导波，幅度大，低频
          count: 50, // 线条数量
          baseAmp: height * 0.06, // 基础振幅 (降低以限制总高度)
          freq: 0.004, // x轴频率 (拉高密度)
          speed: 1.0, // 移动方向和速度
          phaseSpread: 0.02, // 线条间的相位紧密度 (越小越像一束)
          colorAlpha: 1, // 单线透明度
          yOffset: 0,
        },
        {
          // 波群 2: 副波，与主波反相或交错，形成双螺旋感
          count: 50,
          baseAmp: height * 0.06, // 基础振幅 (降低以限制总高度)
          freq: 0.004, // x轴频率 (拉高密度)
          speed: 1.0, // 同向移动，但相位不同
          phaseSpread: 0.02,
          colorAlpha: 1,
          yOffset: Math.PI, // 这里的 Offset 加在正弦波相位里，相当于反相 180度
        },
      ];

      const time = s.phase;

      waveGroups.forEach((group) => {
        // 音频响应增强振幅
        const dynamicAmp = group.baseAmp * (0.8 + bassEnergy * 1.5);

        for (let i = 0; i < group.count; i++) {
          ctx.beginPath();

          // 线条归一化索引 (-1 到 1)
          const normI = (i / group.count) * 2 - 1;

          // 透明度随索引边缘衰减，使光带边缘柔和
          const alphaFade = 1 - Math.abs(normI) * 0.5;
          ctx.globalAlpha = group.colorAlpha * alphaFade * s.currentAlpha;

          if (gradient) ctx.strokeStyle = gradient;
          else ctx.strokeStyle = '#fff';

          // 线宽极细，产生丝绸感
          ctx.lineWidth = 0.5 * dpr;

          // 每个点的 x 步长
          // 密度增加后，步长稍微减小以保持平滑
          const xStep = 10 * dpr;

          // 预计算该线条的相位偏移
          const linePhase = group.yOffset + i * group.phaseSpread;

          // 绘制整条线
          // 从 -diag/2 开始画到 diag/2
          for (let x = startX; x < diag / 2 + xStep; x += xStep) {
            // 1. 基础正弦波
            // x 本身很大(负到正)，需要加上偏移让波形移动自然
            // x * group.freq + time * group.speed
            const baseWave = Math.sin(
              x * group.freq + time * group.speed + linePhase,
            );

            // 2. 振幅调制 (Envelope)
            // 增加空间频率 (0.0005 -> 0.002) 让起伏更多
            const envelope = Math.sin(x * 0.002 + time * 0.2) * 0.5 + 1.0;

            // 3. 叠加高频噪声/细节
            const noise = Math.sin(x * 0.01 + time + i) * (5 * dpr);

            // 最终 Y 坐标 (相对于旋转后的中心轴)
            const y = baseWave * dynamicAmp * envelope + noise;

            if (x === startX) ctx.moveTo(x, y);
            else {
              ctx.lineTo(x, y);
            }
          }
          ctx.stroke();
        }
      });

      // 恢复混合模式
      ctx.globalCompositeOperation = 'source-over';
      // 恢复坐标系
      ctx.restore();
    }, []),
  );

  const stageClassName = useMemo(() => {
    const classNames = ['AudioVisualization2d18'];
    if (className) classNames.push(className);
    return classNames.join(' ');
  }, [className]);

  return (
    <CanvasWrapper ref={wrapperRef} className={stageClassName} style={style}>
      <Canvas ref={canvasRef} />
    </CanvasWrapper>
  );
};
