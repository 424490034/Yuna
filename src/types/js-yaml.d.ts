/**
 * js-yaml 类型声明
 * js-yaml是gray-matter的间接依赖，无需新增依赖
 * 仅声明本项目使用的API子集
 */
declare module 'js-yaml' {
  /* JSON_SCHEMA常量，限制仅允许JSON兼容类型 */
  export const JSON_SCHEMA: Schema;

  /* Schema类型 */
  export interface Schema {
    name: string;
  }

  /* 安全加载YAML，支持schema选项 */
  export function load(
    content: string,
    options?: { schema?: Schema },
  ): unknown;

  /* 导出YAML字符串 */
  export function dump(
    obj: unknown,
    options?: Record<string, unknown>,
  ): string;
}
