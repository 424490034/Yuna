/**
 * skillIndexPolicy — 技能索引口径唯一真源
 *
 * 口径唯一真源语义：
 * 技能索引渲染的全部预算/上限/压缩口径只允许在本文件定义一份。
 * 生产调用点必须缺省不传 options（走本策略默认），禁止在调用点写死字面量，
 * 避免历史上「模块默认 4KB/100」与「调用点 3KB/80」双口径不一致导致过紧截断。
 * 测试可显式传参以验证覆盖行为，属合法用法。
 *
 * 预算口径：默认不限制——技能清单是模型路由依据，
 * 按条数/字节截断会让尾部技能对模型不可见，正是历史「发现不到技能」的根因。
 * 显式传 budgetBytes/maxItems 时仍按传值护栏（测试与极端场景可用）。
 */

/** 不限制的哨兵值（字节预算与条目上限缺省值；比较时恒不触发截断） */
export const SKILL_INDEX_UNLIMITED = Number.POSITIVE_INFINITY;

/**
 * 技能索引策略对象：索引渲染与相关性排序的口径唯一真源。
 * 渲染消费 descriptionCap/budgetBytes/maxItems；
 * hintMaxWords/hintMaxChars 供描述压缩消费；
 */
export const SKILL_INDEX_POLICY = {
  /** 单条描述字符上限（短描述原样保留，压缩结果同此上限） */
  descriptionCap: 160,
  /** 索引字节预算（缺省不限制；技能清单是路由依据，不得按字节静默丢弃尾部） */
  budgetBytes: SKILL_INDEX_UNLIMITED,
  /** 索引条目上限（缺省不限制；同上） */
  maxItems: SKILL_INDEX_UNLIMITED,
  /** 长描述压缩词数上限 */
  hintMaxWords: 12,
  /** 长描述压缩字符上限 */
  hintMaxChars: 160,
} as const;

/**
 * 相关性打分权重对象（溢出补发排序消费；默认不截断时仅在显式启用预算的场景生效）。
 * 得分 = 命中维度权重求和，分高者优先保留/补发。
 */
export const RELEVANCE_WEIGHTS = {
  /** slug 精确命中 */
  nameExact: 4,
  /** slug 词重叠 */
  nameToken: 3,
  /** 描述词重叠 */
  descToken: 2,
  /** 近 7 日使用 */
  recentUse: 1,
  /** 曾使用 */
  everUsed: 1,
} as const;

/**
 * 技能索引渲染选项（缺省走 SKILL_INDEX_POLICY 策略默认，即不限制）；
 * 测试可显式传参验证覆盖行为。
 */
export interface SkillsIndexOptions {
  /** 单条描述字符上限（缺省走策略默认） */
  descriptionCap?: number;
  /** 索引字节预算（缺省不限制；显式传值启用护栏） */
  budgetBytes?: number;
  /** 条目上限（缺省不限制；显式传值启用护栏） */
  maxItems?: number;
  /** 路由提示（key → 压缩 hint；命中条目以 hint 替代原描述，缺省全部用原描述零变化） */
  hints?: ReadonlyMap<string, string>;
}
