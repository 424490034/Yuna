import path from 'node:path';
import { buildPluginDiagnostics } from './diagnostics';
import {
  installPlugin,
  uninstallPlugin,
  updatePlugin,
  type PluginLifecycleContext,
} from './lifecycle';
import { resolvePluginPaths } from './paths';
import { createHeadlessPluginRegistry, toPluginDescriptor } from './registry';
import { createHeadlessPluginRuntime } from './runtime';
import { resolvePluginSource } from './sourceResolver';
import {
  createFilePluginStore,
  createMemoryPluginStore,
} from './store';
import { resolveHeadlessTrustRoot, toTrustRootStatus } from './trustRoot';
import type {
  HeadlessPluginManager,
  HeadlessPluginManagerOptions,
  PluginInstallSource,
  PluginSignaturePolicy,
  PluginStore,
} from './types';

/** 未签名兼容环境变量 */
export const ALLOW_UNSIGNED_ENV = 'YUNA_HEADLESS_PLUGIN_ALLOW_UNSIGNED';

/** 解析插件根目录 */
const resolveBaseDir = (baseDir?: string): string => {
  if (baseDir?.trim()) {
    return path.resolve(baseDir);
  }
  const home = process.env.YUNA_PLUGIN_HOME?.trim();
  if (home) {
    return path.resolve(home);
  }
  return path.resolve(
    process.env.YUNA_DATA_DIR?.trim() || 'data',
    'plugins',
  );
};

/**
 * 创建 Headless 插件管理器
 * @param options 管理器参数
 * @returns 插件管理器
 */
export const createHeadlessPluginManager = (
  options: HeadlessPluginManagerOptions = {},
): HeadlessPluginManager => {
  const now = options.now ?? (() => Date.now());
  const paths = resolvePluginPaths(resolveBaseDir(options.baseDir));
  const store: PluginStore =
    options.store ??
    (options.baseDir === undefined && process.env.NODE_ENV === 'test'
      ? createMemoryPluginStore()
      : createFilePluginStore(paths.stateFile));
  const registry = createHeadlessPluginRegistry({ store, now });
  const envAllowUnsigned = process.env[ALLOW_UNSIGNED_ENV] === '1';
  const allowUnsigned = options.allowUnsigned ?? envAllowUnsigned;
  const signaturePolicy: PluginSignaturePolicy = {
    allowUnsigned,
    source:
      options.allowUnsigned !== undefined
        ? 'option'
        : envAllowUnsigned
          ? 'environment'
          : 'default',
  };
  const trustRoot = options.trustedKeys
    ? {
        status: 'ok' as const,
        source: 'injected' as const,
        keyIds: options.trustedKeys.map((key) => key.keyId),
        keys: options.trustedKeys,
      }
    : resolveHeadlessTrustRoot({ anchor: options.trustAnchor });
  const lifecycle: PluginLifecycleContext = {
    registry,
    paths,
    now,
    hostVersion: options.hostVersion,
    allowUnsigned,
    trustRoot,
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.resolveHost ? { resolveHost: options.resolveHost } : {}),
    ...(options.marketplaceBaseDir
      ? { marketplaceBaseDir: options.marketplaceBaseDir }
      : {}),
    ...(options.maxSourceBytes !== undefined
      ? { maxSourceBytes: options.maxSourceBytes }
      : {}),
    ...(options.maxSourceRedirects !== undefined
      ? { maxSourceRedirects: options.maxSourceRedirects }
      : {}),
  };
  const runtime = createHeadlessPluginRuntime({
    registry,
    now,
    dataRoot: paths.dataRoot,
    timeoutMs: options.timeoutMs ?? 2000,
    memoryLimitBytes: options.memoryLimitBytes ?? 16 * 1024 * 1024,
    notify: options.notify,
    sandbox: options.sandbox,
    ffmpeg: options.ffmpeg,
    maxCommandDepth: options.maxCommandDepth ?? 4,
    commandRateLimit: options.commandRateLimit ?? {
      maxCalls: 30,
      windowMs: 10_000,
    },
  });

  return {
    ...runtime,
    list() {
      return registry.list().map((entry) => toPluginDescriptor(entry));
    },
    get(pluginId: string) {
      const entry = registry.get(pluginId);
      return entry ? toPluginDescriptor(entry) : undefined;
    },
    install(sourcePath, installOptions) {
      return installPlugin(lifecycle, sourcePath, installOptions);
    },
    async installSource(source: PluginInstallSource, installOptions) {
      const resolved = await resolvePluginSource(lifecycle, source);
      try {
        return await installPlugin(lifecycle, resolved.sourcePath, {
          ...installOptions,
          sourceLabel: resolved.sourceLabel,
          ...(resolved.expectedIdentity
            ? { expectedIdentity: resolved.expectedIdentity }
            : {}),
        });
      } finally {
        await resolved.cleanup();
      }
    },
    update(pluginId, sourcePath, installOptions) {
      return updatePlugin(lifecycle, pluginId, sourcePath, installOptions);
    },
    async updateSource(
      pluginId: string,
      source: PluginInstallSource,
      installOptions,
    ) {
      const resolved = await resolvePluginSource(lifecycle, source);
      try {
        return await updatePlugin(lifecycle, pluginId, resolved.sourcePath, {
          ...installOptions,
          sourceLabel: resolved.sourceLabel,
          ...(resolved.expectedIdentity
            ? { expectedIdentity: resolved.expectedIdentity }
            : {}),
        });
      } finally {
        await resolved.cleanup();
      }
    },
    uninstall(pluginId) {
      return uninstallPlugin(lifecycle, pluginId);
    },
    setEnabled(pluginId: string, enabled: boolean) {
      return registry.setEnabled(pluginId, enabled);
    },
    getDiagnostics() {
      return buildPluginDiagnostics({
        registry,
        packagesRoot: paths.packageRoot,
        now,
        trustRoot: toTrustRootStatus(trustRoot),
        signaturePolicy,
        trustedKeys: trustRoot.keys,
      });
    },
    getPaths() {
      return { ...paths };
    },
    getTrustRoot() {
      return toTrustRootStatus(trustRoot);
    },
    flush() {
      registry.flush();
    },
    dispose() {
      runtime.dispose();
    },
  };
};
