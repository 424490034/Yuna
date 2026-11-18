/** 字节单位制 */
export type ByteUnitMode = 'binary' | 'decimal';

/** 当前字节单位制 */
let currentByteUnitMode: ByteUnitMode = 'binary';

/**
 * 设置字节单位制
 * @param mode 单位制
 */
export const setByteUnitMode = (mode: ByteUnitMode): void => {
  currentByteUnitMode = mode;
};

/**
 * 读取字节单位制
 * @returns 单位制
 */
export const getByteUnitMode = (): ByteUnitMode => currentByteUnitMode;

/**
 * 读取单位换算基数
 * @returns 1024 或 1000
 */
export const getByteUnitBase = (): number =>
  currentByteUnitMode === 'decimal' ? 1000 : 1024;
