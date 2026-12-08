/**
 * pluginDshGate — dsh 插件安装闸门（保持一致官方 dsh 安装语义）。
 *
 * 校验项（不满足直接拒绝，不执行包内脚本、不落位；旧安装保持原样）：
 *   1. engines.dsh：semver 满足宿主 dsh 版本线
 *      （锚点 = 宿主 node_modules/@deepseek-ai/dsh-llm 的版本）；
 *   2. peerDependencies：`@deepseek-ai/*` 必须可在宿主树解析（不下载不物化）；
 *   3. `dsh.compatibility.dshReleases` 声明并入拒绝错误消息。
 *
 * 非 dsh 插件（无 engines/peerDependencies/dsh 字段）直接放行；
 * 宿主版本线不可读时跳过 engines 校验（无锚点不误伤），peer 解析仍强制。
 */
import fs from 'node:fs';
import path from 'node:path';

import * as semver from 'semver';

import { findHostPackageDirSync } from './pluginDependencyMaterializeCore';
import { resolveHostBase } from './pluginDependencyMaterialize';

/** 宿主 dsh 版本线锚点包 */
const DSH_HOST_LINE_PACKAGE = '@deepseek-ai/dsh-llm';

/**
 * 幽灵 peer 白名单：插件圈沿袭声明但官方从未发行的 dsh-client 模块名。
 *
 * 背景：dsh-connect-* 系插件的 `dsh.client.inject` 与 peerDependencies 沿袭
 * 声明 `@deepseek-ai/dsh-client-ui-settings-plugins`，而官方 dsh-client 82 包
 * 中不存在该包（npm 亦无发布）——真实机制是 `settings.section` 槽位，声明属
 * 历史残留。这类包：
 *   - 渲染层模块壳已注册空占位（dshModuleRegistry.sharedModules），bundle
 *     实际零 require（bundle 静态分析实锤），不参与运行时解析；
 *   - 安装闸门若按包名硬查宿主 node_modules 会误报「缺 peer」拒绝安装。
 * 故闸门对此白名单跳过 peer 解析（官方宿主语义本就是运行时解析而非安装期硬闸）。
 */
const GHOST_PEER_PACKAGES: ReadonlySet<string> = new Set([
  '@deepseek-ai/dsh-client-ui-settings-plugins',
]);

/** 宽松对象守卫 */
function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * 读取宿主 dsh 版本线（锚点包缺失或不可读返回 null；豁免登记与 RPC 消费）
 *
 * @param hostBase 宿主基准目录
 * @returns 宿主 dsh 版本；不可用 null
 */
export function readHostDshVersionLine(hostBase?: string): string | null {
  const base = hostBase ?? resolveHostBase();
  const dir = findHostPackageDirSync(DSH_HOST_LINE_PACKAGE, base);
  if (!dir) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const version = asRecord(parsed)?.version;
    return typeof version === 'string' && version.trim() ? version.trim() : null;
  } catch {
    return null;
  }
}

/**
 * 构造闸门拒绝错误消息（dsh.compatibility.dshReleases 声明并入）
 *
 * @param message 基础消息
 * @param dshField 插件 package.json 的 dsh 字段
 * @returns 完整错误消息
 */
function buildGateError(message: string, dshField: Record<string, unknown> | null): string {
  const compatibility = asRecord(dshField?.compatibility);
  const releases = typeof compatibility?.dshReleases === 'string' ? compatibility.dshReleases.trim() : '';
  return releases ? `${message} (dsh.compatibility.dshReleases: ${releases})` : message;
}

/**
 * 计算 dsh 插件安装闸门结果。
 *
 * @param pluginDir 待安装插件目录（stage 或目标目录，须含 package.json）
 * @param params 宿主基准目录（缺省取应用根）；exemptedVersions 为 `pkg@version`
 *   （全小写）豁免键集合，命中时放行 engines.dsh 判定（peer 解析仍强制）
 * @returns 拒绝错误消息；放行 null
 */
export function resolveDshInstallGateError(
  pluginDir: string,
  params: { hostBase?: string; exemptedVersions?: ReadonlySet<string> } = {},
): string | null {
  let pkg: unknown;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(pluginDir, 'package.json'), 'utf8'));
  } catch {
    // info 非 npm 形态插件（无 package.json 或不可解析）不适用闸门
    return null;
  }
  const pkgRecord = asRecord(pkg);
  if (!pkgRecord) {
    return null;
  }
  const engines = asRecord(pkgRecord.engines);
  const peers = asRecord(pkgRecord.peerDependencies);
  const dshField = asRecord(pkgRecord.dsh);
  if (!engines && !peers && !dshField) {
    return null;
  }

  const hostBase = params.hostBase ?? resolveHostBase();

  // info 闸门 1：engines.dsh 与宿主版本线（includePrerelease 保持一致 dsh 全 alpha 发布线）
  const enginesDsh = typeof engines?.dsh === 'string' ? engines.dsh.trim() : '';
  if (enginesDsh) {
    const hostLine = readHostDshVersionLine(hostBase);
    // info 版本豁免（官方 compatibility.json 语义）：显式 acceptRisk 的 pkg@version 放行 engines 判定
    const identity = `${String(pkgRecord.name ?? '').trim().toLowerCase()}@${String(pkgRecord.version ?? '').trim().toLowerCase()}`;
    const exempted = params.exemptedVersions?.has(identity) === true;
    if (hostLine && !exempted && !semver.satisfies(hostLine, enginesDsh, { includePrerelease: true })) {
      return buildGateError(
        `Plugin requires dsh ${enginesDsh}, but the host provides dsh ${hostLine}.`,
        dshField,
      );
    }
    // info 宿主版本线不可读：无锚点，跳过 engines 校验（不误伤），peer 解析仍强制
  }

  // info 闸门 2：peerDependencies 的 @deepseek-ai/* 必须在宿主树可解析
  //      （幽灵 peer 白名单除外：官方未发行的声明残留，模块壳占位兜底）
  if (peers) {
    const missing: string[] = [];
    for (const name of Object.keys(peers)) {
      if (!name.startsWith('@deepseek-ai/')) {
        continue;
      }
      if (GHOST_PEER_PACKAGES.has(name)) {
        continue;
      }
      if (!findHostPackageDirSync(name, hostBase)) {
        missing.push(name);
      }
    }
    if (missing.length > 0) {
      return buildGateError(
        `Plugin requires unresolvable dsh peer dependencies: ${missing.join(', ')}.`,
        dshField,
      );
    }
  }

  return null;
}
