/** 音符类型 */
export type Note = {
  /** 赛道索引 */
  trackIndex: number;
  /** Z轴深度 0(远)到1(近) */
  z: number;
  /** 移动速度 */
  speed: number;
  /** 赛道主色 */
  color: string;
  /** 赛道降亮度色 */
  dimColor: string;
  /** 赛道暗面色 */
  darkColor: string;
  /** 音符类型: 普通/强音/低音 */
  type: 'normal' | 'strong' | 'bass';
  /** 拖尾位置历史 */
  trail: Array<{ x: number; y: number }>;
  /** 是否激活 */
  active: boolean;
};

/** 击打特效类型 */
export type HitEffect = {
  /** 赛道索引 */
  trackIndex: number;
  /** 生命值 1.0到0.0 */
  life: number;
  /** 击打等级: 普通/强力/完美 */
  type: 'normal' | 'strong' | 'perfect';
  /** 赛道色 */
  color: string;
  /** 是否激活 */
  active: boolean;
};

/** 粒子类型 */
export type Particle = {
  /** X坐标 */
  x: number;
  /** Y坐标 */
  y: number;
  /** X速度 */
  vx: number;
  /** Y速度 */
  vy: number;
  /** 生命值 1.0到0.0 */
  life: number;
  /** 颜色 */
  color: string;
  /** 大小 */
  size: number;
  /** 拖尾位置历史 */
  trail: Array<{ x: number; y: number }>;
  /** 是否激活 */
  active: boolean;
};

/** 星空点类型 */
export type StarPoint = {
  /** X坐标(0~1比例) */
  x: number;
  /** Y坐标(0~1比例) */
  y: number;
  /** 大小 */
  size: number;
  /** 基础透明度 */
  baseAlpha: number;
  /** X漂移速度 */
  driftX: number;
  /** Y漂移速度 */
  driftY: number;
  /** 是否激活 */
  active: boolean;
};

/** 渲染状态类型 */
export type RenderState = {
  /** 设备像素比 */
  dpr: number;
  /** 音符对象池 */
  notes: Note[];
  /** 击打特效对象池 */
  hits: HitEffect[];
  /** 粒子对象池 */
  particles: Particle[];
  /** 星空点对象池 */
  stars: StarPoint[];
  /** 每条赛道上次生成时间 */
  lastSpawnTime: number[];
  /** 网格偏移量 */
  gridOffset: number;
  /** 屏幕闪白强度 */
  screenFlash: number;
  /** 赛道亮度(0~1) */
  trackBrightness: number[];
  /** 是否已初始化星空 */
  initialized: boolean;
  /** 性能预设 */
  quality: QualityPreset;
};

/** 性能预设类型 */
export type QualityPreset = {
  /** 最大粒子数 */
  maxParticles: number;
  /** 是否启用伪泛光 */
  enablePseudoBloom: boolean;
  /** 是否启用扫描线 */
  enableScanlines: boolean;
  /** 是否启用星空 */
  enableStarfield: boolean;
  /** 是否启用雾气 */
  enableFog: boolean;
  /** 阴影模糊缩放 */
  shadowBlurScale: number;
};

/** 投影结果类型 */
export type ProjectResult = {
  /** X坐标 */
  x: number;
  /** Y坐标 */
  y: number;
  /** 缩放因子 */
  scale: number;
};

/** 投影函数类型 */
export type ProjectFn = (u: number, z: number) => ProjectResult;
