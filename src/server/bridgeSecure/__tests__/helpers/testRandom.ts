// 测试使用的随机字节源

import { randomBytes as nodeRandomBytes } from 'node:crypto';

/** 生成测试随机字节 */
export const testRandom = (length: number): Uint8Array =>
  new Uint8Array(nodeRandomBytes(length));
