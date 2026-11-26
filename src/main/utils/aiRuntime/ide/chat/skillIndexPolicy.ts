/**
 * skillIndexPolicy — 技能索引口径唯一真源
 *
 * 口径唯一真源语义：
 * 技能索引渲染的全部预算/上限/压缩口径只允许在本文件定义一份。
 * 生产调用点必须缺省不传 options（走本策略默认），禁止在调用点写死字面量，
 * 避免历史上「模块默认 4KB/100」与「调用点 3KB/80」双口径不一致导致过紧截断。
 * 测试可显式传参以验证覆盖行为，属合法用法。
 *
 * budgetBytes 取历史两口径（4KB 与 3KB）中较大者 4KB，消除 3KB 过紧截断。
 */

/**
 * 技能索引策略对象：索引渲染与相关性排序的口径唯一真源。
 * 渲染消费 descriptionCap/budgetBytes/maxItems；
 * hintMaxWords/hintMaxChars 供 W2 描述压缩消费；
 */
export const SKILL_INDEX_POLICY = {
  /** 单条描述字符上限 */
  descriptionCap: 80,
  /** 索引字节预算（取两口径中较大者，消除 3KB 过紧截断） */
  budgetBytes: 4 * 1024,
  /** 索引条目上限 */
  maxItems: 100,
  /** 长描述压缩词数上限（W2 消费） */
  hintMaxWords: 12,
  /** 长描述压缩字符上限（W2 消费） */
  hintMaxChars: 160,
} as const;

/**
 * 相关性打分权重对象（W3 溢出补发排序消费，本波次仅导出定义）。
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
 * 技能索引渲染选项（缺省走 SKILL_INDEX_POLICY 策略默认）；
 * 测试可显式传参验证覆盖行为。
 */
export interface SkillsIndexOptions {
  /** 单条描述字符上限（缺省走策略默认） */
  descriptionCap?: number;
  /** 索引字节预算（缺省走策略默认） */
  budgetBytes?: number;
  /** 条目上限（缺省走策略默认） */
  maxItems?: number;
  /** 路由提示（key → 压缩 hint；命中条目以 hint 替代原描述，缺省全部用原描述零变化） */
  hints?: ReadonlyMap<string, string>;
}
