/**
 * 共享纹理原生插件路径解析：统一在开发与打包环境下定位三个 Node-API 插件。
 */
import path from 'node:path';
import { getBundledBinariesDir } from '../binary/binaryResolver';

/** 可通过环境变量覆盖的原生目录键 */
const NATIVE_DIR_ENV = 'YUNA_CUA_NATIVE_DIR';

/** 解析共享纹理原生插件所在目录 */
export function resolveSharedTextureNativeDir(): string {
  // 环境变量优先（测试或自定义部署）
  const override = process.env[NATIVE_DIR_ENV];
  if (override && override.trim().length > 0) {
    return path.resolve(override.trim());
  }
  // 优先命中真正包含插件的目录
  const located = getBundledBinariesDir(['shared-texture-hop.node']);
  if (located) {
    return located;
  }
  // 兜底使用当前平台目录
  return path.resolve(
    process.cwd(),
    'resources',
    'binaries',
    `${process.platform}-${process.arch}`,
  );
}

/** 宿主侧 hop 插件路径 */
export function sharedTextureHopAddonPath(): string {
  return path.join(resolveSharedTextureNativeDir(), 'shared-texture-hop.node');
}

/** 主进程侧 ingress 插件路径 */
export function sharedTextureIngressAddonPath(): string {
  return path.join(resolveSharedTextureNativeDir(), 'shared-texture-ingress.node');
}

/** 帧转发接收器插件路径 */
export function frameForwardingReceiverAddonPath(): string {
  return path.join(resolveSharedTextureNativeDir(), 'frame-forwarding.node');
}
