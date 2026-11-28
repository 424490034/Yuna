/**
 * OVNFS 检出传输解析
 *
 * 职责：优先使用统一 daemon 的 unit/lease 传输通道，缺失时显式回退进程内
 * 检出客户端，保证无 daemon 环境下仍可建立真实检出。
 */
import {
  createInProcessOvnfsClient,
  type InProcessOvnfsOptions,
  type NewReply,
  type OvnfsCheckoutInfo,
  type OvnfsClient,
} from './checkouts';
import { negotiateNewCheckoutSession } from './ovnfsSessionOwnership';

/** daemon 传输契约，对应统一 daemon 的 socket 调用 */
export interface OvnfsDaemonTransport {
  /** 调用一个操作 */
  call<T>(op: string, args: Record<string, unknown>): Promise<T>;
  /** 读取对端可选特性；缺省视为不支持会话归属 */
  features?(): Promise<ReadonlySet<string>>;
}

/**
 * 把 daemon 传输包装为检出客户端
 *
 * @param transport 统一 daemon 传输
 * @returns 检出客户端
 */
export function createDaemonOvnfsClient(transport: OvnfsDaemonTransport): OvnfsClient {
  return {
    async newCheckout(input) {
      // 对端声明的可选特性；未提供时按不支持处理
      const features = transport.features ? await transport.features() : undefined;
      // 协商后的新建参数
      const negotiated = negotiateNewCheckoutSession({
        args: {
          dir: input.dir,
          name: input.name,
          ...(input.rev === undefined ? {} : { rev: input.rev }),
        },
        ...(input.session === undefined ? {} : { session: input.session }),
        ...(features === undefined ? {} : { features }),
      });
      return transport.call<NewReply>('new', negotiated.args);
    },
    async removeCheckout(input) {
      await transport.call<unknown>('rm', {
        checkout: input.checkout,
        keep_commits: input.keepCommits === true,
      });
    },
    async listCheckouts() {
      const reply = await transport.call<{ checkouts: OvnfsCheckoutInfo[] | null }>('ls', {});
      return reply.checkouts ?? [];
    },
  };
}

/** 客户端解析选项 */
export interface ResolveOvnfsClientOptions {
  /** 可用的统一 daemon 传输；缺失时回退进程内 */
  daemon?: OvnfsDaemonTransport;
  /** 进程内回退目录 */
  inProcess: InProcessOvnfsOptions;
}

/**
 * 解析检出客户端：有 daemon 走 unit/lease 通道，否则进程内回退
 *
 * @param options 解析选项
 * @returns 检出客户端
 */
export function resolveOvnfsClient(options: ResolveOvnfsClientOptions): OvnfsClient {
  return options.daemon
    ? createDaemonOvnfsClient(options.daemon)
    : createInProcessOvnfsClient(options.inProcess);
}
