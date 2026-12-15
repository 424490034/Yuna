/**
 * 主进程侧共享纹理 ingress 插件绑定：加载原生 ingress 插件并包装为带类型、
 * 可关闭的操作面，负责接收宿主帧与回传投递/结算回复。
 */
import { createRequire } from 'node:module';
import type {
  SharedTextureIngressBindings,
  SharedTextureIngressEvent,
  SharedTextureIngressReply,
} from './types';

/** 原生通道回复类型编码 */
const REPLY_KIND = { delivered: 1, failed: 2, released: 3, invalidated: 4 } as const;

/** 原生 ingress 插件导出面 */
interface IngressAddon {
  /** 打开仅接受指定 pid 的端点 */
  open(peerPid: number, onEvent: (event: SharedTextureIngressEvent) => void): { native: object; endpoint: string };
  /** 写入一条回复 */
  reply(native: object, requestId: number, kind: 1 | 2 | 3 | 4, noReferenceKept: boolean, error: string): void;
  /** 释放一帧句柄 */
  release(handle: Buffer): void;
  /** 关闭端点 */
  close(native: object): Promise<void>;
  /** 读取 Windows 纹理所属适配器 LUID */
  adapterLuid(handle: Buffer): string | null;
  /** 比较两个句柄是否指向同一纹理 */
  sameTexture(first: Buffer, second: Buffer): boolean;
}

/** 加载原生 ingress 插件 */
function loadIngressAddon(addonPath: string): IngressAddon {
  // 使用当前模块目录解析插件路径
  const requireFromHere = createRequire(__filename);
  return requireFromHere(addonPath) as IngressAddon;
}

/** 将 reply 联合类型映射到原生回复调用 */
function writeReply(addon: IngressAddon, native: object, requestId: number, reply: SharedTextureIngressReply): void {
  switch (reply.kind) {
    case 'delivered':
    case 'released':
    case 'invalidated':
      addon.reply(native, requestId, REPLY_KIND[reply.kind], false, '');
      return;
    case 'failed':
      addon.reply(native, requestId, REPLY_KIND.failed, !reply.referenceKept, reply.error);
      return;
  }
}

/**
 * 加载 ingress 原生插件并返回包装后的绑定。
 * @param addonPath - shared-texture-ingress.node 路径
 * @returns 插件操作面；插件缺失或平台不匹配时抛出
 */
export function loadSharedTextureIngressBindings(addonPath: string): SharedTextureIngressBindings {
  // 加载后的原生插件
  const addon = loadIngressAddon(addonPath);
  return {
    open(peerPid, onEvent) {
      // 打开原生端点
      const { native, endpoint } = addon.open(peerPid, onEvent);
      // 幂等关闭 Promise
      let closed: Promise<void> | undefined;
      return {
        endpoint,
        reply(requestId, reply) {
          writeReply(addon, native, requestId, reply);
        },
        close: () => (closed ??= addon.close(native)),
      };
    },
    release(handle) {
      addon.release(handle);
    },
    adapterLuid: (handle) => addon.adapterLuid(handle),
    sameTexture: (first, second) => addon.sameTexture(first, second),
  };
}
