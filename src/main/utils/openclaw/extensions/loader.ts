import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { app } from 'electron';
import { extensionRegistry } from './registry';
import type { Extension } from './types';

/** 扩展清单接口 */
interface ExtensionManifest {
  extensions?: {
    main?: string[];
  };
}

/** 内建模块工厂注册表 */
const builtinModules = new Map<string, () => Extension>();

/** 注册内建扩展工厂 */
export function registerBuiltinExtension(id: string, factory: () => Extension): void {
  builtinModules.set(id, factory);
}

/** 解析清单文件路径 */
function resolveManifestPath(): string {
  if (app.isPackaged) {
    return join(process.resourcesPath, 'clawx-extensions.json');
  }
  return join(app.getAppPath(), 'clawx-extensions.json');
}

/** 从清单加载扩展 */
export async function loadExtensionsFromManifest(): Promise<void> {
  const manifestPath = resolveManifestPath();
  let manifest: ExtensionManifest = {};

  if (existsSync(manifestPath)) {
    try {
      manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as ExtensionManifest;
      console.log(`[extensions] 已加载清单 ${manifestPath}`);
    } catch (err) {
      console.warn(`[extensions] 解析 ${manifestPath} 失败，使用默认值:`, err);
    }
  } else {
    console.debug('[extensions] 未找到 clawx-extensions.json，加载所有内建扩展');
  }

  const mainExtensions = manifest.extensions?.main;

  if (!mainExtensions || mainExtensions.length === 0) {
    for (const [id, factory] of builtinModules) {
      extensionRegistry.register(factory());
      console.debug(`[extensions] 自动注册内建扩展 "${id}"`);
    }
    return;
  }

  for (const extensionId of mainExtensions) {
    if (builtinModules.has(extensionId)) {
      extensionRegistry.register(builtinModules.get(extensionId)!());
      continue;
    }

    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require(extensionId) as { default?: Extension; extension?: Extension };
      const ext = mod.default ?? mod.extension;
      if (ext && typeof ext.setup === 'function') {
        extensionRegistry.register(ext);
      } else {
        console.warn(`[extensions] 模块 "${extensionId}" 未导出有效 Extension`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes('Cannot find module')) {
        console.debug(`[extensions] "${extensionId}" 运行时不可加载（ext-bridge 预期行为）`);
      } else {
        console.warn(`[extensions] 加载扩展 "${extensionId}" 失败: ${message}`);
      }
    }
  }
}
