/**
 * Skills 页面组件内部类型定义
 */

/* 来源筛选类型 */
export type SourceFilter = 'all' | 'built-in' | 'marketplace';

/* 环境变量项类型 */
export interface EnvVarItem {
  /* 变量键名 */
  key: string;
  /* 变量值 */
  value: string;
}
