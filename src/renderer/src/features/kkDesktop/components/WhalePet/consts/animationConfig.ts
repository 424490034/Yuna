/** 移动触发参数（与实例尺寸无关的全局默认值） */
export interface MoveDefaultConfig {
  /** 触发移动的最小拖动距离（px） */
  minDist: number;
  /** 触发移动的最大拖动距离（px） */
  maxDist: number;
  /** 移动目标与屏幕边缘的安全边距（px） */
  margin: number;
  /** 移动动画的前导时长（秒） */
  leadSec: number;
  /** 移动动画的收尾时长（秒） */
  tailSec: number;
}

/** 动画分类池（key 供消费侧按语义取池，noMirror 表示该池动画不做水平镜像） */
export interface AnimationCategory {
  /** 分类标识 */
  key: string;
  /** 该分类动画朝右行走时是否免镜像 */
  noMirror?: boolean;
  /** 该分类下的动画名池 */
  items: string[];
}

/** 一套完整的睡觉动画（入睡/睡循环/醒来各一段或多段） */
export interface SleepAnimationSet {
  /** 入睡段动画池 */
  start: string[];
  /** 睡眠循环段动画池 */
  loop: string[];
  /** 醒来段动画池 */
  end: string[];
}

/** 睡觉台词覆盖池（pack 条目级与实例级共用同构；空/缺省字段回落默认层） */
export interface SleepPhrasePools {
  /** 梦话台词池 */
  sleepTalk?: string[];
  /** 被扰拒绝台词池（按打扰次数三层递进切片消费） */
  disturbed?: string[];
  /** 愤怒唤醒台词池 */
  angryWake?: string[];
}

/** 桌宠动画清单结构（默认池与用户覆盖池同构） */
export interface PetAnimations {
  /** 待机轮换池 */
  idle: string[];
  /** 朝向切换动画池 */
  turn: string[];
  /** 拖拽悬空循环池 */
  drag: string[];
  /** 单击回应池 */
  clicks: string[];
  /** 移动动画配置 */
  moves: { default: MoveDefaultConfig; actions: string[] };
  /** 分类池（喂食/时间感知/工作等语义池） */
  categories: AnimationCategory[];
  /** 事件动画池：余额 6 档 / 碎碎念 3 段 / 工作状态 6 档 */
  events: { balance: string[]; whisper: string[]; workStatus: string[][] };
  /** 睡觉动画套数组（可多套睡姿，缺省表示不支持睡觉） */
  sleep?: SleepAnimationSet[];
  /** 睡觉台词覆盖池（三层文案的 pack 条目级来源；缺省回落默认层台词） */
  sleepPhrases?: SleepPhrasePools;
}

/** 单只桌宠实例的动画包（与 PetAnimations 同构，供第三方 pack 配置复用） */
export type PackAnimations = PetAnimations;

/** 内置桌宠种类标识 */
export type BuiltinPackRoot = 'main' | 'whale' | 'orb';

/** main 种类默认动画清单（55 条既有动画按新结构重排归类；基底动画重复 3 次保持原有待机权重） */
export const DEFAULT_ANIMATIONS: PetAnimations = {
  // 待机轮换池（基底 + 原待机小剧场池）
  idle: [
    '东张西望',
    '举牌不是大肥鱼',
    '原地专心玩魔方',
    '原地敲击桌面互动',
    '原地跳跃抓碎头顶物品',
    '原地蹲下玩玩具汽车',
    '原地重力下蹲压缩',
    '哈欠连天',
    '喝奶茶',
    '女仆屈膝礼仪',
    '女仆扫除',
    '小幅度原地 360 度旋转展示',
    '悠闲哼歌',
    '打喷嚏',
    '打瞌睡被惊醒',
    '玩游戏气急败坏',
    '用鲸鱼尾巴拍打地面',
    '空白举牌',
    '被吓一跳（炸毛）',
    '超大伸懒腰',
    '闲得无聊打游戏',
    '鲸鱼吐泡泡特效',
    '原地漂浮踏步',
    '原地小憩沉眠',
    '偷吃零食被抓住',
    '待机呼吸休闲',
    '待机呼吸休闲',
    '待机呼吸休闲',
  ],
  // 朝向切换动画池（本期暂无专用素材）
  turn: [],
  // 拖拽悬空循环池
  drag: ['被鼠标拖拽悬空反馈'],
  // 单击回应池
  clicks: [
    '点击回应 - 开心跃动',
    '点击回应 - 害羞惊讶',
    '点击回应 - 傲娇生气（侧身展示）',
  ],
  // 移动动画配置
  moves: {
    default: { minDist: 60, maxDist: 240, margin: 20, leadSec: 2, tailSec: 2 },
    actions: ['原地漂浮踏步', '螃蟹走路'],
  },
  // 语义分类池
  categories: [
    // 喂食池
    { key: 'feed', items: ['偷吃Token', '吃小鱼干'] },
    // 时间感知池（早/午/晚）
    { key: 'time', items: ['睡眼惺忪', '吃盒饭', '迷糊犯困'] },
    // 双击摸头回应
    { key: 'pat', items: ['女仆屈膝礼仪'] },
    // 工作轮播池
    { key: 'work', items: ['认真工作', '工作思考', '工作摸鱼', '摸鱼被抓'] },
    // 工作轮播插播池（生活化动画）
    {
      key: 'work-break',
      items: ['喝奶茶', '鲸鱼吐泡泡特效', '哈欠连天', '原地敲击桌面互动', '超大伸懒腰'],
    },
    // 工作链路单次动画（开工/收工/被打扰/超时）
    { key: 'work-flow', items: ['开始工作', '工作结束', '工作被打扰', '长时间工作看表'] },
  ],
  // 事件动画池
  events: {
    // 余额分档动画（现仅有钱包素材，消费侧按档位夹取）
    balance: ['翻钱包'],
    // 碎碎念演出 3 段
    whisper: ['看天气', '看表叹气', '翻钱包'],
    // 工作状态 6 档（专注 → 疲惫渐进）
    workStatus: [
      ['认真工作'],
      ['工作思考'],
      ['工作摸鱼'],
      ['摸鱼被抓'],
      ['看表叹气'],
      ['长时间工作看表'],
    ],
  },
  // 睡觉动画套（本期单套）
  sleep: [{ start: ['睡觉第一段'], loop: ['睡觉第二段'], end: ['睡觉第三段'] }],
};

/** 空缺动画包（全部名称池给空数组，仅保留移动参数与结构） */
const EMPTY_PACK_ANIMATIONS: PetAnimations = {
  idle: [],
  turn: [],
  drag: [],
  clicks: [],
  moves: {
    default: { minDist: 60, maxDist: 240, margin: 20, leadSec: 2, tailSec: 2 },
    actions: [],
  },
  categories: [],
  events: { balance: [], whisper: [], workStatus: [] },
  sleep: undefined,
  sleepPhrases: undefined,
};

/** 内置桌宠种类动画包（whale/orb 本期无独立素材，空缺池给空数组） */
export const BUILTIN_PACKS: Record<BuiltinPackRoot, PackAnimations> = {
  main: DEFAULT_ANIMATIONS,
  whale: EMPTY_PACK_ANIMATIONS,
  orb: EMPTY_PACK_ANIMATIONS,
};

/** 合并动画清单：用户配置给出的顶层字段整段替换默认值，未给字段回落默认 */
export const mergeAnimations = (
  defaults: PetAnimations,
  user?: Partial<PetAnimations>,
): PetAnimations => ({
  idle: user?.idle ?? defaults.idle,
  turn: user?.turn ?? defaults.turn,
  drag: user?.drag ?? defaults.drag,
  clicks: user?.clicks ?? defaults.clicks,
  moves: user?.moves ?? defaults.moves,
  categories: user?.categories ?? defaults.categories,
  events: user?.events ?? defaults.events,
  sleep: user?.sleep ?? defaults.sleep,
  sleepPhrases: user?.sleepPhrases ?? defaults.sleepPhrases,
});

/** 余额分档下标：p 夹取 0-100 后按 20% 分段，满值归第 5 档（第 6 档） */
export const balanceTierIndex = (p: number): 0 | 1 | 2 | 3 | 4 | 5 => {
  // 先夹取到 0-100，防止异常数值导致下标越界
  const clamped = Math.max(0, Math.min(100, p));
  return (clamped === 100 ? 5 : Math.floor(clamped / 20)) as 0 | 1 | 2 | 3 | 4 | 5;
};

/** 动画池抽取权重（fixedEnabled 固定实例不漫游，turn/move 权重按 0） */
export const animationWeights = { idle: 10, turn: 5, move: 5 } as const;

/** 按实例是否固定解析动画池权重 */
export const resolveAnimationWeights = (
  fixedEnabled: boolean,
): { idle: number; turn: number; move: number } => ({
  idle: animationWeights.idle,
  turn: fixedEnabled ? 0 : animationWeights.turn,
  move: fixedEnabled ? 0 : animationWeights.move,
});
