import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  buildConsentSnapshot,
  effectivePermissions,
} from '../permissions';
import type { DownloadPluginInstallOptions } from './externalTypes';
import type {
  DownloadPluginInstallRecord,
  DownloadPluginInstallResult,
  DownloadPluginInstalledState,
} from './externalTypes';
import { assertEngineCompatibility } from './compatibility';
import { buildExternalPluginDefinition } from './definition';
import { readPluginPackage } from './packageReader';
import { pathExists, resolveTargetDir } from './paths';
import { normalizePluginOwner } from './recordStore';
import {
  buildPreview,
  PluginConsentRequiredError,
  warnUnsignedPlugin,
  type ExternalPluginLifecycleContext,
} from './lifecycleShared';

/**
 * 安装外部插件
 * @param context 生命周期上下文
 * @param sourcePath 来源路径
 * @param options 安装选项
 * @returns 安装结果
 */
export const installExternalPlugin = async (
  context: ExternalPluginLifecycleContext,
  sourcePath: string,
  options: DownloadPluginInstallOptions = {},
): Promise<DownloadPluginInstallResult> => {
  const { registry, store, stagingRoot, now, notify } = context;
  const pkg = await readPluginPackage({
    sourcePath,
    stagingRoot,
    signature: {
      required: !context.allowUnsigned,
      trustedKeys: context.trustedKeys ?? [],
    },
  });
  try {
    const { manifest } = pkg;
    assertEngineCompatibility(manifest);
    if (registry.has(manifest.id)) {
      throw new Error(`插件已安装：${manifest.id}`);
    }
    const state = store.load();
    if (state.plugins[manifest.id]) {
      throw new Error(`插件已安装：${manifest.id}`);
    }
    const preview = buildPreview({
      manifest,
      previousSnapshot: null,
      previousGrants: undefined,
      grantsPatch: options.grants,
    });
    if (
      options.requireConsent &&
      preview.requiresConfirmation &&
      !options.confirm
    ) {
      throw new PluginConsentRequiredError(preview);
    }
    const targetDir = resolveTargetDir(
      context.packageRoot,
      manifest.id,
      manifest.version,
    );
    if (await pathExists(targetDir)) {
      throw new Error(
        `插件版本目录已存在：${manifest.id}@${manifest.version}`,
      );
    }
    await fsp.mkdir(path.dirname(targetDir), { recursive: true });
    await fsp.rename(pkg.stagingDir, targetDir);

    const timestamp = now();
    const owner = normalizePluginOwner({
      ownerId: options.owner?.id,
      tenantId: options.owner?.tenantId,
    });
    const record: DownloadPluginInstallRecord = {
      id: manifest.id,
      version: manifest.version,
      sourceType: pkg.sourceType,
      sourcePath: pkg.sourcePath,
      packageDir: targetDir,
      digest: pkg.digest,
      signatureStatus: pkg.signatureStatus,
      signatureKeyId: pkg.signatureKeyId,
      ownerId: owner.ownerId,
      tenantId: owner.tenantId,
      installedAt: timestamp,
      updatedAt: timestamp,
      grants: preview.grants,
      consentSnapshot: buildConsentSnapshot(manifest),
    };
    const nextState: DownloadPluginInstalledState = {
      version: 1,
      plugins: { ...state.plugins, [manifest.id]: record },
    };
    try {
      store.save(nextState);
      registry.register(
        buildExternalPluginDefinition(manifest, {
          registry,
          packageDir: targetDir,
          baseDir: context.baseDir,
          now,
          notify,
          resolvePermissions: (target) =>
            effectivePermissions(
              target,
              store.load().plugins[manifest.id]?.grants,
            ),
        }),
      );
      warnUnsignedPlugin(context, pkg.signatureStatus, manifest.id, '安装');
    } catch (error) {
      await fsp.rm(targetDir, { recursive: true, force: true });
      store.save(state);
      throw error;
    }
    const plugin = registry.get(manifest.id);
    if (!plugin) {
      throw new Error(`插件注册失败：${manifest.id}`);
    }
    return { plugin, record };
  } finally {
    await fsp
      .rm(pkg.stagingDir, { recursive: true, force: true })
      .catch(() => undefined);
  }
};
