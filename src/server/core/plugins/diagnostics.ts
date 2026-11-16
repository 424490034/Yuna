import { statSync } from 'node:fs';
import { computePackageDigestSync } from '../../../main/utils/downloadPlugins/external/packageDigest';
import { hostPermissionRisk } from '../../../main/utils/downloadPlugins/external/hostPermissions';
import type { TrustedPluginKey } from '../../../main/utils/downloadPlugins/external/trustKeys';
import { PLUGIN_SIGNATURE_FILE, verifyPluginSignatureSync } from './signature';
import type {
  PluginDiagnostics,
  PluginDiagnosticsItem,
  PluginIntegrityStatus,
  PluginRegistry,
  PluginSignaturePolicy,
  TrustRootStatus,
} from './types';

/** 完整性复核结果 */
interface IntegrityResult {
  /** 状态 */
  status: PluginIntegrityStatus;
  /** 实际摘要 */
  actualDigest?: string;
  /** 错误信息 */
  error?: string;
}

/**
 * 复核安装包完整性
 * @param packageDir 安装目录
 * @param expectedDigest 期望摘要
 * @returns 复核结果
 */
const verifyIntegrity = (
  packageDir: string,
  expectedDigest: string,
): IntegrityResult => {
  try {
    const stat = statSync(packageDir);
    if (!stat.isDirectory()) {
      return { status: 'missing' };
    }
  } catch {
    return { status: 'missing' };
  }
  try {
    const actualDigest = computePackageDigestSync(packageDir, {
      exclude: [PLUGIN_SIGNATURE_FILE],
    });
    return {
      status:
        actualDigest.toLowerCase() === expectedDigest.toLowerCase()
          ? 'ok'
          : 'mismatch',
      actualDigest,
    };
  } catch (error) {
    return {
      status: 'error',
      error: error instanceof Error ? error.message : String(error),
    };
  }
};

/**
 * 构造诊断快照
 * @param options 诊断参数
 * @returns 诊断快照
 */
export const buildPluginDiagnostics = ({
  registry,
  packagesRoot,
  now,
  trustRoot,
  signaturePolicy,
  trustedKeys,
}: {
  /** 插件注册表 */
  registry: PluginRegistry;
  /** 安装包根目录 */
  packagesRoot: string;
  /** 时间源 */
  now: () => number;
  /** 信任根状态 */
  trustRoot: TrustRootStatus;
  /** 签名策略 */
  signaturePolicy: PluginSignaturePolicy;
  /** 可信公钥 */
  trustedKeys: TrustedPluginKey[];
}): PluginDiagnostics => {
  const plugins: PluginDiagnosticsItem[] = registry.list().map((entry) => {
    const integrity = verifyIntegrity(
      entry.record.packageDir,
      entry.record.digest,
    );
    const signature = verifyPluginSignatureSync({
      packageDir: entry.record.packageDir,
      manifest: entry.manifest,
      digest: entry.record.digest,
      trustedKeys,
    });
    const hostPermissions = entry.manifest.hostPermissions ?? [];
    return {
      id: entry.manifest.id,
      name: entry.manifest.name,
      version: entry.manifest.version,
      enabled: entry.enabled,
      sourceType: entry.record.sourceType,
      sourcePath: entry.record.sourcePath,
      packageDir: entry.record.packageDir,
      digest: entry.record.digest,
      integrity: integrity.status,
      actualDigest: integrity.actualDigest,
      signature: signature.status,
      signatureKeyId: signature.keyId ?? entry.record.signatureKeyId,
      installedAt: entry.record.installedAt,
      updatedAt: entry.record.updatedAt,
      manifestErrors: [],
      loadError: entry.record.lastError,
      commands: (entry.manifest.commands ?? []).map((command) => command.id),
      hostPermissions,
      hostPermissionRisk:
        hostPermissions.length > 0
          ? hostPermissionRisk(hostPermissions)
          : 'low',
      recentLogs: registry.getLogs(entry.manifest.id, 20),
    };
  });
  return {
    generatedAt: now(),
    packagesRoot,
    trustRoot,
    signaturePolicy,
    totals: {
      installed: plugins.length,
      enabled: plugins.filter((item) => item.enabled).length,
      loadErrors: plugins.filter((item) => Boolean(item.loadError)).length,
    },
    plugins,
  };
};
