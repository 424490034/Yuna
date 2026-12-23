/**
 * find 语义检索结果的公共出口：视图类型、details 解析与格式化纯函数。
 *
 * 只消费 details 中真实存在的字段：字段缺失即隐藏，不补造默认值。
 */
export * from './findResultTypes';
export * from './findResultParse';
export * from './findResultFormat';
