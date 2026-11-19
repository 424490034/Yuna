import { aria2Logger } from '../../logger';
import type { DownloadPluginRegistry } from '../registryTypes';
import type { DownloadPluginNotifyEvent } from '../types';
import { effectivePermissions } from '../permissions';
import { assertEngineCompatibility } from './compatibility';
import { buildExternalPluginDefinition } from './definition';
import type { DownloadPluginSyncResult } from './externalTypes';
import {
  verifyPackageIntegrity,
  type PackageIntegrityResult,
} from './packageIntegrity';
import { readInstalledManifest } from './packageReader';
import { assertRecordDir } from './paths';
import type { ExternalPluginRecordStore } from './recordStore';
import {
  verifyPluginSignatureSync,
  type PackageSignatureResult,
  type TrustedPluginKey,
} from './signature';

/** 构建完整性校验失败信息 */
const buildIntegrityError = (result: PackageIntegrityResult): string => {
  if (result.status === 'mismatch') {
    return '插件包完整性校验失败：包摘要与安装记录不一致';
  }
  if (result.status === 'missing') {
    return '插件包完整性校验失败：安装目录不存在';
  }
  return `插件包完整性校验失败：${result.error ?? '未知错误'}`;
};

/** 构建签名校验失败信息 */
const buildSignatureError = (result: PackageSignatureResult): string => {
  if (result.status === 'untrusted') {
    return `插件签名密钥不受信任：${result.keyId ?? 'unknown'}`;
  }
  if (result.status === 'invalid') {
    return '插件签名校验失败：签名与包内容不匹配';
  }
  return `插件签名校验失败：${result.error ?? result.status}`;
};

/** 同步已安装的外部插件 */
export const syncInstalledPlugins = async ({
  registry,
  store,
  packageRoot,
  notify,
  trustedKeys = [],
  allowUnsigned = false,
}: {
  /** 插件注册表 */
  registry: DownloadPluginRegistry;
  /** 安装记录存储 */
  store: ExternalPluginRecordStore;
  /** 插件包根目录 */
  packageRoot: string;
  /** 通知投递 */
  notify?: (pluginId: string, event: DownloadPluginNotifyEvent) => void;
  /** 可信公钥 */
  trustedKeys?: TrustedPluginKey[];
  /** 是否允许未签名插件（显式兼容开关，默认关闭） */
  allowUnsigned?: boolean;
}): Promise<DownloadPluginSyncResult> => {
  const state = store.load();
  const loaded: string[] = [];
  const failed: Array<{ id: string; error: string }> = [];
  let changed = false;

  for (const [id, record] of Object.entries(state.plugins)) {
    try {
      assertRecordDir(packageRoot, record);
      if (registry.getManifest(id)?.builtin) {
        continue;
      }
      const integrity = await verifyPackageIntegrity(
        record.packageDir,
        record.digest,
      );
      if (integrity.status !== 'ok') {
        throw new Error(buildIntegrityError(integrity));
      }
      if (registry.has(id)) {
        throw new Error(`插件标识与已注册插件冲突：${id}`);
      }
      const manifest = await readInstalledManifest(record.packageDir);
      if (manifest.id !== id) {
        throw new Error(`安装记录与插件清单标识不一致：${id}`);
      }
      assertEngineCompatibility(manifest);
      const signature = verifyPluginSignatureSync({
        packageDir: record.packageDir,
        manifest,
        digest: record.digest,
        trustedKeys,
      });
      if (
        signature.status === 'missing' &&
        record.signatureStatus === 'verified'
      ) {
        throw new Error('插件签名校验失败：已签名插件缺少 plugin.sig');
      }
      if (signature.status === 'missing' && !allowUnsigned) {
        throw new Error(
          '插件签名缺失：默认失败关闭（未显式启用 allowUnsigned 兼容开关）',
        );
      }
      if (signature.status !== 'verified' && signature.status !== 'missing') {
        throw new Error(buildSignatureError(signature));
      }
      if (
        record.signatureStatus !== signature.status ||
        record.signatureKeyId !== signature.keyId
      ) {
        record.signatureStatus = signature.status;
        record.signatureKeyId = signature.keyId;
        changed = true;
      }
      registry.register(
        buildExternalPluginDefinition(manifest, {
          registry,
          packageDir: record.packageDir,
          notify,
          resolvePermissions: (target) =>
            effectivePermissions(
              target,
              store.load().plugins[id]?.grants,
            ),
        }),
      );
      if (signature.status === 'missing') {
        registry.appendLog(
          id,
          'warn',
          '插件未签名，已按显式 allowUnsigned 兼容开关加载',
        );
      }
      if (record.lastError !== undefined) {
        record.lastError = undefined;
        changed = true;
      }
      loaded.push(id);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : String(error);
      failed.push({ id, error: message });
      if (record.lastError !== message) {
        record.lastError = message;
        changed = true;
      }
      aria2Logger.warn(
        '[Yuna-Aria2] load external download plugin failed:',
        id,
        message,
      );
    }
  }

  if (changed) {
    store.save(state);
  }
  return { loaded, failed };
};
