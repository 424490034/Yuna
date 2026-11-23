import { resolve } from 'node:path';

/**
 * 从引擎目录解析随包 CA 证书链路径
 * 引擎目录位于 assets/aria2/<platform>/<arch>/engine，证书位于 assets/aria2/
 * @param engineDir 引擎目录
 * @returns CA 证书链路径
 */
export const resolveAria2CaCertPath = (engineDir: string): string =>
  resolve(engineDir, '../../../ca-bundle.crt');
