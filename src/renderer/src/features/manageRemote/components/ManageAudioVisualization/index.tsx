import React, {
  useCallback,
  useEffect,
  useRef,
  type CSSProperties,
} from 'react';
import styled from 'styled-components';
import { AudioSourceProvider } from './hooks/useAudioSource';
import { useAudioFrequencyLoop } from './hooks/useAudioFrequencyLoop';
import { useVisualizationTheme } from '../../../wallpaper/components/AudioVisualization/hooks/useVisualizationTheme';
import { resolveThemeColor } from '../../../wallpaper/components/AudioVisualization/utils/themeColor';
import {
  AudioVisualizationVariantKeys,
  AudioFrequencySourceKeys,
  type AudioVisualizationProps,
  type AudioVisualizationVariant,
  type AudioFrequencySource,
} from '../../consts/audioConsts';

export type { AudioVisualizationVariant, AudioVisualizationProps };

// info 音频可视化组件属性扩展（增加audioSource）
export type ManageAudioVisualizationFullProps = AudioVisualizationProps & {
  // info 音频来源
  audioSource?: AudioFrequencySource;
};

// info Canvas渲染器属性类型
type CanvasRendererProps = {
  // info 可视化变体
  variant: AudioVisualizationVariantKeys;
  // info 自定义类名
  className?: string;
  // info 自定义样式
  style?: CSSProperties;
  // info 封面图片地址
  coverSrc?: string;
  // info 主题色
  themeColor: string;
  // info 渐变第二颜色
  themeGradientColor?: string;
};

// info 渲染柱状图效果
const renderBars = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  data: Uint8Array,
  rgb: string,
) => {
  // info 柱状图数量
  const barCount = 64;
  // info 每个柱子的宽度
  const barWidth = width / barCount;
  // info 数据采样间隔
  const step = Math.floor(data.length / barCount) || 1;

  ctx.fillStyle = `rgba(${rgb}, 0.95)`;
  for (let i = 0; i < barCount; i++) {
    // info 当前柱子的高度（基于频率数据）
    const barHeight = (data[i * step] / 255) * height * 0.8;
    // info 绘制柱子
    ctx.fillRect(
      i * barWidth + 1,
      height - barHeight,
      barWidth - 2,
      barHeight,
    );
  }
};

// info 渲染圆形波形效果
const renderCircularWave = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  data: Uint8Array,
  rgb: string,
) => {
  // info 圆心坐标
  const centerX = width / 2;
  const centerY = height / 2;
  // info 基础半径
  const baseRadius = Math.min(width, height) * 0.2;
  // info 采样点数量
  const pointCount = 128;
  // info 数据采样间隔
  const step = Math.floor(data.length / pointCount) || 1;

  ctx.strokeStyle = `rgba(${rgb}, 0.95)`;
  ctx.lineWidth = 2;
  ctx.beginPath();

  for (let i = 0; i <= pointCount; i++) {
    // info 当前角度
    const angle = (i / pointCount) * Math.PI * 2;
    // info 当前半径（基于频率数据）
    const radius = baseRadius + (data[(i % pointCount) * step] / 255) * baseRadius;
    // info 当前点坐标
    const x = centerX + Math.cos(angle) * radius;
    const y = centerY + Math.sin(angle) * radius;
    if (i === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  }

  ctx.closePath();
  ctx.stroke();
};

// info 根据变体选择对应的渲染函数
const renderByVariant = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  data: Uint8Array,
  variant: AudioVisualizationVariantKeys,
  rgb: string,
) => {
  ctx.clearRect(0, 0, width, height);

  if (variant === AudioVisualizationVariantKeys.D2_16) {
    renderCircularWave(ctx, width, height, data, rgb);
  } else {
    renderBars(ctx, width, height, data, rgb);
  }
};

// info Canvas渲染组件（使用频率数据绘制可视化效果）
const CanvasRenderer = ({
  variant,
  className,
  style,
  themeColor,
  themeGradientColor,
}: CanvasRendererProps) => {
  // info Canvas引用
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // info 频率数据帧回调
  const handleFrame = useCallback(
    (data: Uint8Array) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const color = resolveThemeColor(
        themeColor,
        performance.now() / 1000,
        0,
        themeGradientColor,
      );
      renderByVariant(ctx, canvas.width, canvas.height, data, variant, color.rgb);
    },
    [variant, themeColor, themeGradientColor],
  );

  // info 启动音频频率循环
  useAudioFrequencyLoop(handleFrame);

  // info Canvas尺寸自适应
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // info 调整Canvas尺寸
    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      canvas.width = parent.clientWidth;
      canvas.height = parent.clientHeight;
    };

    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  return <CanvasElement ref={canvasRef} className={className} style={style} />;
};

// info 音频可视化主组件
export const ManageAudioVisualization = ({
  variant = AudioVisualizationVariantKeys.D2_1,
  className,
  style,
  coverSrc,
  audioSource = AudioFrequencySourceKeys.Microphone,
}: ManageAudioVisualizationFullProps) => {
  // info 读取并监听音频可视化主题配置
  const { themeColor, gradientEnabled, gradientColor } =
    useVisualizationTheme();
  return (
    <AudioSourceProvider source={audioSource}>
      <CanvasRenderer
        variant={variant}
        className={className}
        style={style}
        coverSrc={coverSrc}
        themeColor={themeColor}
        themeGradientColor={gradientEnabled ? gradientColor : undefined}
      />
    </AudioSourceProvider>
  );
};

// info Canvas元素样式
const CanvasElement = styled.canvas`
  width: 100%;
  height: 100%;
  display: block;
`;
