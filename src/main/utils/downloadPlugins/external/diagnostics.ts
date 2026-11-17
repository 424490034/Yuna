import type { DownloadPluginDefinition } from '../types';
import type { DownloadPluginRegistry } from '../registryTypes';
import type {
  DownloadPluginDiagnostics,
  DownloadPluginDiagnosticsItem,
  DownloadPluginGraphEdge,
  DownloadPluginGraphNode,
  DownloadPluginHookContribution,
  DownloadPluginInstallRecord,
} from './externalTypes';
import { hostPermissionRisk } from './hostPermissions';
import {
  verifyPackageIntegritySync,
  type PackageIntegrityResult,
} from './packageIntegrity';
import { describeRule } from './ruleValidator';
import type { ExternalPluginRecordStore } from './recordStore';
import {
  verifyPluginSignatureSync,
  type PackageSignatureResult,
  type TrustedPluginKey,
} from './signature';
import {
  loadTrustRootStatus,
  type PluginTrustRootStatus,
  type TrustRootResolution,
} from './trustRoot';

/** 复核外部插件包完整性 */
const resolveIntegrity = (
  record?: DownloadPluginInstallRecord,
  builtin?: boolean,
): PackageIntegrityResult | undefined => {
  if (!record || builtin) {
    return undefined;
  }
  try {
    return verifyPackageIntegritySync(record.packageDir, record.digest);
  } catch (error) {
    return {
      status: 'error',
      expectedDigest: record.digest,
      error: error instanceof Error ? error.message : String(error),
    };
  }
};

/** 复核外部插件签名 */
const resolveSignature = (
  record: DownloadPluginInstallRecord | undefined,
  manifest: DownloadPluginDefinition['manifest'] | undefined,
  trustedKeys: TrustedPluginKey[],
): PackageSignatureResult | undefined => {
  if (!record || manifest?.builtin) {
    return undefined;
  }
  try {
    return verifyPluginSignatureSync({
      packageDir: record.packageDir,
      manifest: manifest ?? { id: record.id, version: record.version },
      digest: record.digest,
      trustedKeys,
    });
  } catch (error) {
    return {
      status: 'error',
      error: error instanceof Error ? error.message : String(error),
    };
  }
};

/** 构造诊断条目 */
const buildDiagnosticsItem = ({
  registry,
  definition,
  enabled,
  record,
  loadError,
  trustedKeys,
}: {
  registry: DownloadPluginRegistry;
  definition?: DownloadPluginDefinition;
  enabled: boolean;
  record?: DownloadPluginInstallRecord;
  loadError?: string;
  trustedKeys: TrustedPluginKey[];
}): DownloadPluginDiagnosticsItem => {
  const manifest = definition?.manifest;
  const id = manifest?.id ?? record?.id ?? '';
  const rules = manifest?.rules ?? [];
  const contributions: DownloadPluginHookContribution[] = (
    manifest?.hooks ?? []
  ).map((hook) => ({
    hook,
    rules: rules.map((rule) => ({
      id: rule.id,
      type: rule.type,
      summary: describeRule(rule),
    })),
  }));
  const integrity = resolveIntegrity(record, manifest?.builtin);
  const signature = resolveSignature(record, manifest, trustedKeys);
  const hostPermissions = manifest?.hostPermissions ?? [];
  return {
    id,
    name: manifest?.name ?? record?.id ?? id,
    version: manifest?.version ?? record?.version ?? '',
    builtin: manifest?.builtin ?? false,
    enabled,
    sourceType:
      record?.sourceType ?? (manifest?.builtin ? 'builtin' : 'directory'),
    sourcePath: record?.sourcePath,
    digest: record?.digest,
    integrity: integrity?.status,
    actualDigest: integrity?.actualDigest,
    signature: signature?.status,
    signatureKeyId: signature?.keyId,
    installedAt: record?.installedAt,
    updatedAt: record?.updatedAt,
    manifestErrors: loadError ? [loadError] : [],
    loadError,
    contributions,
    ruleCount: rules.length,
    hostPermissions,
    hostPermissionRisk:
      manifest && hostPermissions.length > 0
        ? hostPermissionRisk(hostPermissions)
        : undefined,
    recentLogs: id ? registry.getLogs(id, 20) : [],
  };
};

/** 构建调用关系图 */
const buildGraph = (items: DownloadPluginDiagnosticsItem[]) => {
  const nodes: DownloadPluginGraphNode[] = [];
  const edges: DownloadPluginGraphEdge[] = [];
  const hookNodes = new Set<string>();
  items.forEach((item) => {
    const pluginNode = `plugin:${item.id}`;
    nodes.push({
      id: pluginNode,
      label: `${item.name}@${item.version}`,
      kind: 'plugin',
    });
    item.contributions.forEach((contribution) => {
      const hookNode = `hook:${contribution.hook}`;
      if (!hookNodes.has(hookNode)) {
        hookNodes.add(hookNode);
        nodes.push({
          id: hookNode,
          label: contribution.hook,
          kind: 'hook',
        });
      }
      edges.push({ from: hookNode, to: pluginNode, label: 'invokes' });
      contribution.rules.forEach((rule) => {
        const ruleNode = `rule:${item.id}:${rule.id}`;
        nodes.push({ id: ruleNode, label: rule.id, kind: 'rule' });
        edges.push({ from: pluginNode, to: ruleNode, label: rule.type });
      });
    });
  });
  return { nodes, edges };
};

/** 构建外部插件诊断快照 */
export const buildExternalDiagnostics = ({
  registry,
  store,
  packageRoot,
  now,
  trustedKeys = [],
  trustRoot,
  allowUnsigned = false,
  allowUnsignedSource = 'default',
}: {
  /** 插件注册表 */
  registry: DownloadPluginRegistry;
  /** 安装记录存储 */
  store: ExternalPluginRecordStore;
  /** 插件包根目录 */
  packageRoot: string;
  /** 时间源 */
  now: () => number;
  /** 可信公钥 */
  trustedKeys?: TrustedPluginKey[];
  /** 信任根解析结果 */
  trustRoot?: TrustRootResolution;
  /** 是否允许未签名插件 */
  allowUnsigned?: boolean;
  /** 未签名开关来源 */
  allowUnsignedSource?: 'option' | 'environment' | 'default';
}): DownloadPluginDiagnostics => {
  const trustRootStatus: PluginTrustRootStatus =
    trustRoot ?? loadTrustRootStatus();
  const state = store.load();
  const items: DownloadPluginDiagnosticsItem[] = registry
    .list()
    .map((descriptor) =>
      buildDiagnosticsItem({
        registry,
        definition: registry.getDefinition(descriptor.manifest.id),
        enabled: descriptor.enabled,
        record: state.plugins[descriptor.manifest.id],
        trustedKeys,
      }),
    );
  const registered = new Set(items.map((item) => item.id));
  Object.values(state.plugins).forEach((record) => {
    if (registered.has(record.id)) {
      return;
    }
    items.push(
      buildDiagnosticsItem({
        registry,
        enabled: false,
        record,
        loadError: record.lastError ?? '插件未注册',
        trustedKeys,
      }),
    );
  });
  const { nodes, edges } = buildGraph(items);
  return {
    generatedAt: now(),
    packagesRoot: packageRoot,
    trustRoot: {
      status: trustRootStatus.status,
      source: trustRootStatus.source,
      keyIds: trustRootStatus.keyIds,
      error: trustRootStatus.error,
    },
    signaturePolicy: { allowUnsigned, source: allowUnsignedSource },
    totals: {
      installed: items.length,
      enabled: items.filter((item) => item.enabled).length,
      loadErrors: items.filter((item) => Boolean(item.loadError)).length,
    },
    plugins: items,
    nodes,
    edges,
  };
};
