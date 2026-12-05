// info 桌宠内置素材根目录解析：打包态 assets 经 extraResources 落在 resourcesPath 下，开发态回退 appPath

import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

/** 解析应用 assets 根目录（优先打包态 resources/assets，缺失时回退 appPath/assets） */
export function resolveAppAssetsRoot(): string {
  const resourcesPath = (process as unknown as NodeJS.Process).resourcesPath;
  if (typeof resourcesPath === 'string' && resourcesPath) {
    const packagedAssets = path.join(resourcesPath, 'assets');
    if (fs.existsSync(packagedAssets)) {
      return packagedAssets;
    }
  }
  return path.join(app.getAppPath(), 'assets');
}

/** 内置桌宠包目录（assets/pet） */
export function resolvePetBuiltinAssetsRoot(): string {
  return path.join(resolveAppAssetsRoot(), 'pet');
}

/** 素材包市场内置 config/avatar 目录（assets/pet-packs/ai-sisters） */
export function resolvePetMarketAssetsRoot(): string {
  return path.join(resolveAppAssetsRoot(), 'pet-packs', 'ai-sisters');
}
