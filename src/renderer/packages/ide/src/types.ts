/** ide 独立页面根类型定义（组织架构对齐 src/renderer/src/types.ts） */

/** 通用响应错误结构 */
export type ResponseError = {
  code: string;
  message: string;
};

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
