import fsp from 'node:fs/promises';
import path from 'node:path';
import semver from 'semver';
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
import { assertRecordDir, pathExists, resolveTargetDir } from './paths';
import { normalizePluginOwner } from './recordStore';
import {
  buildPreview,
  PluginConsentRequiredError,
  resolvePreviousSnapshot,
  warnUnsignedPlugin,
  type ExternalPluginLifecycleContext,
} from './lifecycleShared';

/**
 * 更新外部插件
 * @param context 生命周期上下文
 * @param input 更新参数
 * @returns 更新结果
 */
export const updateExternalPlugin = async (
  context: ExternalPluginLifecycleContext,
  input: {
    id: string;
    sourcePath: string;
    options?: DownloadPluginInstallOptions;
  },
): Promise<DownloadPluginInstallResult> => {
  const { id, sourcePath, options = {} } = input;
  const { registry, store, stagingRoot, now, notify } = context;
  const state = store.load();
  const previous = state.plugins[id];
  if (!previous) {
    throw new Error(`插件未安装：${id}`);
  }
  assertRecordDir(context.packageRoot, previous);
  if (registry.getManifest(id)?.builtin) {
    throw new Error(`内置插件不能更新：${id}`);
  }
  const pkg = await readPluginPackage({
    sourcePath,
    stagingRoot,
    signature: {
      required: !context.allowUnsigned,
      trustedKeys: context.trustedKeys ?? [],
    },
  });
  try {
    if (pkg.manifest.id !== id) {
      throw new Error(`更新包标识不匹配：${pkg.manifest.id} ≠ ${id}`);
    }
    assertEngineCompatibility(pkg.manifest);
    if (!semver.gt(pkg.manifest.version, previous.version)) {
      throw new Error(
        `更新版本必须高于已安装版本：${pkg.manifest.version} ≤ ${previous.version}`,
      );
    }
    const preview = buildPreview({
      manifest: pkg.manifest,
      previousSnapshot: resolvePreviousSnapshot(registry, previous),
      previousGrants: previous.grants,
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
      id,
      pkg.manifest.version,
    );
    if (await pathExists(targetDir)) {
      throw new Error(`插件版本目录已存在：${id}@${pkg.manifest.version}`);
    }
    await fsp.mkdir(path.dirname(targetDir), { recursive: true });
    await fsp.rename(pkg.stagingDir, targetDir);

    const owner = normalizePluginOwner(previous);
    const record: DownloadPluginInstallRecord = {
      ...previous,
      ownerId: owner.ownerId,
      tenantId: owner.tenantId,
      version: pkg.manifest.version,
      sourceType: pkg.sourceType,
      sourcePath: pkg.sourcePath,
      packageDir: targetDir,
      digest: pkg.digest,
      signatureStatus: pkg.signatureStatus,
      signatureKeyId: pkg.signatureKeyId,
      updatedAt: now(),
      grants: preview.grants,
      consentSnapshot: buildConsentSnapshot(pkg.manifest),
      lastError: undefined,
    };
    const nextState: DownloadPluginInstalledState = {
      version: 1,
      plugins: { ...state.plugins, [id]: record },
    };
    const previousDefinition = registry.getDefinition(id);
    try {
      store.save(nextState);
      registry.unregister(id);
      registry.register(
        buildExternalPluginDefinition(pkg.manifest, {
          registry,
          packageDir: targetDir,
          baseDir: context.baseDir,
          now,
          notify,
          resolvePermissions: (target) =>
            effectivePermissions(target, store.load().plugins[id]?.grants),
        }),
      );
      warnUnsignedPlugin(context, pkg.signatureStatus, id, '更新');
    } catch (error) {
      await fsp.rm(targetDir, { recursive: true, force: true });
      store.save(state);
      if (previousDefinition && !registry.has(id)) {
        registry.register(previousDefinition);
      }
      throw error;
    }
    await fsp
      .rm(previous.packageDir, { recursive: true, force: true })
      .catch(() => undefined);
    const plugin = registry.get(id);
    if (!plugin) {
      throw new Error(`插件注册失败：${id}`);
    }
    return { plugin, record };
  } finally {
    await fsp
      .rm(pkg.stagingDir, { recursive: true, force: true })
      .catch(() => undefined);
  }
};
