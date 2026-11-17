/**
 * 会话包格式常量
 *
 * 口径：
 * - 版本头标识包格式，载荷结构版本单独演进；
 * - 常量独立成文件，供密封、导入与校验共用，避免循环依赖。
 */

/** 包格式标识 */
export const SESSION_PACK_MAGIC = 'yuna-session-pack';

/** 包格式版本 */
export const SESSION_PACK_VERSION = 1;

/** 载荷结构版本 */
export const SESSION_PACK_SCHEMA_VERSION = 1;
