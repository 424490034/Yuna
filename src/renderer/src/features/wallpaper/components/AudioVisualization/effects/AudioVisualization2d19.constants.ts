import type { QualityPreset } from './AudioVisualization2d19.types';

/** 霓虹深渊色彩体系 */
export const NEON_ABYSS_COLORS = {
  /** 最深背景 */
  BACKGROUND_DEEP: '#0A0A12',
  /** 赛道区域背景 */
  BACKGROUND_TRACK: '#0D0D1A',
  /** 雾气色调 */
  BACKGROUND_FOG: '#0F1023',
  /** 猩红(低频) */
  TRACK_0: '#FF1744',
  /** 猩红降亮度 */
  TRACK_0_DIM: '#991A33',
  /** 猩红暗面 */
  TRACK_0_DARK: '#661122',
  /** 电光青(中低频) */
  TRACK_1: '#00E5FF',
  /** 电光青降亮度 */
  TRACK_1_DIM: '#008A99',
  /** 电光青暗面 */
  TRACK_1_DARK: '#005566',
  /** 荧光绿(中高频) */
  TRACK_2: '#76FF03',
  /** 荧光绿降亮度 */
  TRACK_2_DIM: '#479A02',
  /** 荧光绿暗面 */
  TRACK_2_DARK: '#2D6601',
  /** 琥珀金(高频) */
  TRACK_3: '#FFD600',
  /** 琥珀金降亮度 */
  TRACK_3_DIM: '#998000',
  /** 琥珀金暗面 */
  TRACK_3_DARK: '#665500',
  /** 击打线核心白 */
  HITLINE_CORE: '#FFFFFF',
  /** 击打线辉光青 */
  HITLINE_GLOW: '#00E5FF',
  /** 纯白 */
  WHITE: '#FFFFFF',
} as const;

/** 赛道主色数组 */
export const TRACK_COLORS = [
  NEON_ABYSS_COLORS.TRACK_0,
  NEON_ABYSS_COLORS.TRACK_1,
  NEON_ABYSS_COLORS.TRACK_2,
  NEON_ABYSS_COLORS.TRACK_3,
] as const;

/** 赛道降亮度色数组 */
export const TRACK_DIM_COLORS = [
  NEON_ABYSS_COLORS.TRACK_0_DIM,
  NEON_ABYSS_COLORS.TRACK_1_DIM,
  NEON_ABYSS_COLORS.TRACK_2_DIM,
  NEON_ABYSS_COLORS.TRACK_3_DIM,
] as const;

/** 赛道暗面色数组 */
export const TRACK_DARK_COLORS = [
  NEON_ABYSS_COLORS.TRACK_0_DARK,
  NEON_ABYSS_COLORS.TRACK_1_DARK,
  NEON_ABYSS_COLORS.TRACK_2_DARK,
  NEON_ABYSS_COLORS.TRACK_3_DARK,
] as const;

/** 对数频段划分比例(低频5%/中低10%/中高20%/高频25%) */
export const BAND_RANGES = [
  { start: 0, end: 0.05 },
  { start: 0.05, end: 0.15 },
  { start: 0.15, end: 0.35 },
  { start: 0.35, end: 0.6 },
] as const;

/** 性能预设配置 */
export const QUALITY_PRESETS: Record<string, QualityPreset> = {
  low: {
    maxParticles: 100,
    enablePseudoBloom: false,
    enableScanlines: false,
    enableStarfield: false,
    enableFog: false,
    shadowBlurScale: 0.5,
  },
  medium: {
    maxParticles: 200,
    enablePseudoBloom: false,
    enableScanlines: true,
    enableStarfield: true,
    enableFog: true,
    shadowBlurScale: 0.75,
  },
  high: {
    maxParticles: 400,
    enablePseudoBloom: true,
    enableScanlines: true,
    enableStarfield: true,
    enableFog: true,
    shadowBlurScale: 1.0,
  },
};
