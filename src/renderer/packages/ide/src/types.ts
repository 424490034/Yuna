/** ide 独立页面根类型定义（组织架构与主应用 src/renderer/src/types.ts 一致） */
import { RuleObject } from 'antd/lib/form';

/** 通用响应错误结构 */
export type ResponseError = {
  code: string;
  message: string;
};

/** 表单校验器类型 */
export type Validator = NonNullable<RuleObject['validator']>;

/** 通用请求参数 */
export type BaseRequest = Record<string, unknown>;

/** 通用分页请求参数 */
export type PageRequest = {
  page: number;
  pageSize: number;
};

/** 通用分页响应结构 */
export type PageResponse<T> = {
  total: number;
  list: T[];
};

/** Tab 配置项 */
export type TabOption<T> = {
  label: string;
  value: T;
  tooltip?: string;
};

/** 单选配置项 */
export type RadioOption<T> = {
  label: string;
  value: T;
  disabled?: boolean;
};
