/**
 * OVNFS 检出操作
 *
 * 职责：定义检出客户端契约与统一移除语义；daemon 缺失时提供进程内检出，
 * 以真实目录复制保证可用，不在无 daemon 时伪装成功。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { copyTreeWithReflink } from '../worktree/cloneBackend';
import { runGit } from '../worktree/worktreeGit';
import {
  CHECKOUT_META_FILE,
  releaseCheckoutTarget,
  reserveCheckoutTarget,
} from './ovnfsSessionOwnership';

/** 检出信息 */
export interface OvnfsCheckoutInfo {
  /** 检出名 */
  name: string;
  /** 检出绝对路径 */
  path: string;
  /** 派生基线 */
  base: string;
  /** 创建时间 */
  created: string;
  /** 派生来源 */
  source?: string;
  /** 打开检出的会话标识；对端未协商时缺省 */
  session?: string;
}

/** 新建检出返回 */
export interface NewReply {
  /** 检出信息 */
  checkout: OvnfsCheckoutInfo;
  /** 捕获来源；快照检出时缺省 */
  capture?: { root: string; repos: string[] | null };
}

/** 检出客户端契约 */
export interface OvnfsClient {
  /** 新建检出 */
  newCheckout(input: {
    dir: string;
    name: string;
    rev?: string;
    /** 打开检出的会话标识，用于写入归属 */
    session?: string;
  }): Promise<NewReply>;
  /** 移除检出 */
  removeCheckout(input: { checkout: string; keepCommits?: boolean }): Promise<void>;
  /** 列出检出；daemon 不可用时返回 null */
  listCheckouts(): Promise<OvnfsCheckoutInfo[] | null>;
}

/** 检出操作错误 */
export class OvnfsError extends Error {
  constructor(
    /** 稳定错误码 */
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'OvnfsError';
  }
}

/** 检出名合法模式 */
const CHECKOUT_NAME_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/**
 * 将文本转为合法检出名片段
 *
 * @param text 原始文本
 * @param max 最大长度
 * @returns 小写检出名片段；无字母数字时为空
 */
export function checkoutStem(text: string, max: number): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .slice(0, max);
}

/**
 * 移除检出；已不存在视为成功
 *
 * @param client 检出客户端
 * @param checkout 检出名
 * @param options 保留提交选项
 */
export async function removeCheckout(
  client: OvnfsClient,
  checkout: string,
  options: { keepCommits?: boolean } = {},
): Promise<void> {
  try {
    await client.removeCheckout({ checkout, keepCommits: options.keepCommits });
  } catch (error) {
    if (error instanceof OvnfsError && error.code === 'not_found') return;
    throw error;
  }
}

/** 进程内检出选项 */
export interface InProcessOvnfsOptions {
  /** 检出根目录 */
  baseDir: string;
}

/**
 * 创建进程内检出客户端
 *
 * 真实复制源目录并在检出内切换基线；不依赖外部 daemon。
 *
 * @param options 检出根目录
 * @returns 检出客户端
 */
export function createInProcessOvnfsClient(options: InProcessOvnfsOptions): OvnfsClient {
  const baseDir = path.resolve(options.baseDir);
  return {
    async newCheckout(input) {
      const name = input.name.trim();
      if (!CHECKOUT_NAME_RE.test(name)) {
        throw new OvnfsError('invalid', `检出名非法：${name}`);
      }
      const target = path.join(baseDir, name);
      const session = input.session?.trim() || undefined;
      await fs.mkdir(baseDir, { recursive: true });
      const reserved = await reserveCheckoutTarget({
        target,
        name,
        ...(session === undefined ? {} : { session }),
      });
      if (!reserved.ok) throw new OvnfsError(reserved.code, reserved.message);
      const source = path.resolve(input.dir);
      const copied = await copyTreeWithReflink({ sourceRoot: source, destRoot: target });
      if (!copied.ok) {
        await fs.rm(target, { recursive: true, force: true }).catch(() => undefined);
        throw new OvnfsError('copy_failed', copied.reason ?? '检出复制失败');
      }
      if (input.rev) {
        try {
          await runGit(target, ['checkout', '--force', '--detach', input.rev]);
        } catch (error) {
          await fs.rm(target, { recursive: true, force: true }).catch(() => undefined);
          throw new OvnfsError('checkout_failed', `检出切换基线失败：${String(error)}`);
        }
      }
      const info: OvnfsCheckoutInfo = {
        name,
        path: target,
        base: input.rev ?? '',
        created: new Date().toISOString(),
        source,
        ...(session === undefined ? {} : { session }),
      };
      try {
        await fs.writeFile(path.join(target, CHECKOUT_META_FILE), JSON.stringify(info), 'utf8');
        await releaseCheckoutTarget(target);
      } catch (error) {
        await fs.rm(target, { recursive: true, force: true }).catch(() => undefined);
        throw error;
      }
      return { checkout: info, capture: { root: source, repos: null } };
    },

    async removeCheckout(input) {
      const target = path.join(baseDir, input.checkout.trim());
      const meta = await readCheckoutMeta(target);
      if (!meta) throw new OvnfsError('not_found', `检出不存在：${input.checkout}`);
      if (input.keepCommits && meta.source) await preserveBranches(target, meta.source);
      await fs.rm(target, { recursive: true, force: true });
    },

    async listCheckouts() {
      const names = await fs.readdir(baseDir).catch(() => [] as string[]);
      const result: OvnfsCheckoutInfo[] = [];
      for (const name of names) {
        const meta = await readCheckoutMeta(path.join(baseDir, name));
        if (meta) result.push(meta);
      }
      return result;
    },
  };
}

/**
 * 读取检出元数据
 *
 * @param checkoutDir 检出目录
 * @returns 合法元数据；缺失或非法时 undefined
 */
async function readCheckoutMeta(checkoutDir: string): Promise<OvnfsCheckoutInfo | undefined> {
  const raw = await fs.readFile(path.join(checkoutDir, CHECKOUT_META_FILE), 'utf8').catch(() => undefined);
  if (raw === undefined) return undefined;
  try {
    const value: unknown = JSON.parse(raw);
    if (
      typeof value !== 'object' ||
      value === null ||
      typeof (value as OvnfsCheckoutInfo).name !== 'string' ||
      typeof (value as OvnfsCheckoutInfo).path !== 'string' ||
      typeof (value as OvnfsCheckoutInfo).created !== 'string' ||
      ((value as OvnfsCheckoutInfo).session !== undefined &&
        typeof (value as OvnfsCheckoutInfo).session !== 'string')
    ) {
      return undefined;
    }
    return value as OvnfsCheckoutInfo;
  } catch {
    return undefined;
  }
}

/**
 * 移除前把检出内分支推回来源仓库
 *
 * @param checkoutDir 检出目录
 * @param source 来源仓库
 */
async function preserveBranches(checkoutDir: string, source: string): Promise<void> {
  const refs = await runGit(checkoutDir, ['for-each-ref', '--format=%(refname)', 'refs/heads']);
  for (const ref of refs.split('\n').map((line) => line.trim()).filter(Boolean)) {
    await runGit(checkoutDir, ['push', source, `${ref}:${ref}`]);
  }
}
