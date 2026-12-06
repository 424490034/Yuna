/**
 * cordisPluginId — 插件运行时 id 派生（纯函数，无运行时依赖）。
 *
 * 口径保持一致官方：settings ns = loader entry id = 插件包名（官方 harness 的
 * settings 服务以 entry.options.id 为 ns），因此 id 首选包名原样；project 域
 * 追加 `#project` 后缀与 user 域区分（仍包含包名，兼容官方卡片按子串匹配 ns）。
 * 包名不可得（非 cordis 包形态/清单缺失）时回落安装目录哈希口径。
 *
 * 供激活编排与运行态聚合共用：同一安装目录在任何模块里都能算出同一个 id，
 * 从而把 cordis 运行时贡献归并回对应的磁盘插件视图（面板不出现重复插件卡片）。
 */
import crypto from 'node:crypto';
import path from 'node:path';

/** id 派生前缀（回落口径） */
const PLUGIN_ID_PREFIX = 'cordis-';

/** 摘要截取长度（12 位十六进制，碰撞概率与可读性平衡） */
const DIGEST_LENGTH = 12;

/** 插件 id 身份入参 */
export interface CordisPluginIdIdentity {
  /** 插件包名（来自 cordis 包清单；undefined 时回落哈希口径） */
  packageName?: string;
  /** 插件作用域（project 域追加后缀） */
  scope?: 'user' | 'project';
}

/**
 * 派生稳定插件 id（跨会话一致，同名不同域不冲突）
 *
 * @param installDir 插件安装目录
 * @param identity 身份入参（包名与作用域）
 * @returns 插件 id
 */
export function cordisPluginIdFor(installDir: string, identity?: CordisPluginIdIdentity): string {
  const packageName = identity?.packageName;
  if (typeof packageName === 'string' && packageName.length > 0) {
    return identity?.scope === 'project' ? `${packageName}#project` : packageName;
  }
  const digest = crypto
    .createHash('sha1')
    .update(path.resolve(installDir))
    .digest('hex')
    .slice(0, DIGEST_LENGTH);
  return `${PLUGIN_ID_PREFIX}${digest}`;
}
