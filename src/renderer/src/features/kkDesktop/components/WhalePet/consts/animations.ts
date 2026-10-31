/** 动画名称类型（对应 assets/animations 下的 webm 文件名，去掉扩展名） */
export type AnimationName = string;

/** 动画场景分组 */
export const ANIMATION_GROUPS = {
  /** 待机基底（循环播放） */
  idleBase: '待机呼吸休闲',
  /** 待机小剧场池（随机插播） */
  idlePool: [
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
  ],
  /** 单击回应池 */
  clickPool: [
    '点击回应 - 开心跃动',
    '点击回应 - 害羞惊讶',
    '点击回应 - 傲娇生气（侧身展示）',
  ],
  /** 双击摸头回应 */
  pat: '女仆屈膝礼仪',
  /** 拖拽悬空（循环） */
  drag: '被鼠标拖拽悬空反馈',
  /** 喂食池 */
  feedPool: ['偷吃Token', '吃小鱼干'],
  /** 入睡三段 */
  sleepEnter: '睡觉第一段',
  sleepLoop: '睡觉第二段',
  sleepWake: '睡觉第三段',
  /** 时间感知 */
  timeMorning: '睡眼惺忪',
  timeLunch: '吃盒饭',
  timeNight: '迷糊犯困',
  /** 漫游走路池 */
  roamPool: ['原地漂浮踏步', '螃蟹走路'],
  /** 工作链路（二期事件驱动，映射先就位） */
  workStart: '开始工作',
  workPool: ['认真工作', '工作思考', '工作摸鱼', '摸鱼被抓'],
  /** 工作插播池（轮播时不定时插入的生活化动画） */
  workBreakPool: [
    '喝奶茶',
    '鲸鱼吐泡泡特效',
    '哈欠连天',
    '原地敲击桌面互动',
    '超大伸懒腰',
  ],
  workEnd: '工作结束',
  workDisturbed: '工作被打扰',
  workTimeout: '长时间工作看表',
  workTimeoutShort: '看表叹气',
} as const;

/** 需要水平镜像的动画（仅朝右走时的走路动画，举牌类带字动画不镜像） */
const MIRRORED_WHEN_RIGHT = ['螃蟹走路'];

/** 判断指定动画在朝右时是否需要水平镜像 */
export const shouldMirror = (name: AnimationName, facingRight: boolean): boolean => {
  return facingRight && MIRRORED_WHEN_RIGHT.includes(name);
};

/** 动画资源 URL 表（import.meta.glob 注入） */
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
