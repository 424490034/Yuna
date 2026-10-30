/** 开发态标记：由构建工具注入；Jest（CJS）无法解析 import.meta，测试侧 mock 本模块 */
export const isDevEnv = import.meta.env.DEV;
