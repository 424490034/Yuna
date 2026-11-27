import { DEFAULT_ANIMATIONS } from './animationConfig';

/** 动画名称类型（对应 assets/animations 下的 webm 文件名，去掉扩展名） */
export type AnimationName = string;

/** 清单类型与合并/分档工具统一从 animationConfig 取（URL 表仅保留资源解析职责） */
export {
  animationWeights,
  balanceTierIndex,
  BUILTIN_PACKS,
  DEFAULT_ANIMATIONS,
  mergeAnimations,
  resolveAnimationWeights,
} from './animationConfig';
export type {
  AnimationCategory,
  BuiltinPackRoot,
  MoveDefaultConfig,
  PackAnimations,
  PetAnimations,
  SleepAnimationSet,
} from './animationConfig';

/** 按分类 key 取语义动画池（无该分类时给空数组） */
const categoryItems = (key: string): string[] => {
  return DEFAULT_ANIMATIONS.categories.find((category) => category.key === key)?.items ?? [];
};

/** 兼容既有消费方的场景分组（清单本体已迁至 animationConfig，此处仅派生引用） */
export const ANIMATION_GROUPS = {
  /** 待机基底（循环播放） */
  idleBase: '待机呼吸休闲',
  /** 待机小剧场池（随机插播；不含基底，基底由加权池单独追加） */
  idlePool: DEFAULT_ANIMATIONS.idle.filter((name) => name !== '待机呼吸休闲'),
  /** 单击回应池 */
  clickPool: DEFAULT_ANIMATIONS.clicks,
  /** 双击摸头回应 */
  pat: '女仆屈膝礼仪',
  /** 拖拽悬空（循环） */
  drag: '被鼠标拖拽悬空反馈',
  /** 喂食池 */
  feedPool: categoryItems('feed'),
  /** 入睡三段 */
  sleepEnter: '睡觉第一段',
  sleepLoop: '睡觉第二段',
  sleepWake: '睡觉第三段',
  /** 时间感知 */
  timeMorning: '睡眼惺忪',
  timeLunch: '吃盒饭',
  timeNight: '迷糊犯困',
  /** 漫游走路池 */
  roamPool: DEFAULT_ANIMATIONS.moves.actions,
  /** 工作链路（二期事件驱动，映射先就位） */
  workStart: '开始工作',
  workPool: categoryItems('work'),
  /** 工作插播池（轮播时不定时插入的生活化动画） */
  workBreakPool: categoryItems('work-break'),
  workEnd: '工作结束',
  workDisturbed: '工作被打扰',
  workTimeout: '长时间工作看表',
} as const;

/** 需要水平镜像的动画（仅朝右走时的走路动画，举牌类带字动画不镜像） */
const MIRRORED_WHEN_RIGHT: string[] = ['螃蟹走路'];

/** 判断指定动画在朝右时是否需要水平镜像 */
export const shouldMirror = (name: AnimationName, facingRight: boolean): boolean => {
  return facingRight && MIRRORED_WHEN_RIGHT.includes(name);
};

/** 动画资源 URL 表（import.meta.glob 注入，仅 main 种类本地素材） */
const ANIMATION_URL_MAP: Record<string, string> = import.meta.glob(
  '../../../assets/animations/*.webm',
  {
    query: '?url',
    import: 'default',
    eager: true,
  },
);

/** 按动画名取资源 URL */
export const getAnimationUrl = (name: AnimationName): string | null => {
  const entry = Object.entries(ANIMATION_URL_MAP).find(([path]) =>
    path.endsWith(`/${name}.webm`),
  );
  return entry ? entry[1] : null;
};

/** 已注册动画名清单（用于运行时核对） */
export const REGISTERED_ANIMATION_NAMES: string[] = Object.keys(
  ANIMATION_URL_MAP,
).map((path) => path.replace(/^.*\//, '').replace(/\.webm$/, ''));
