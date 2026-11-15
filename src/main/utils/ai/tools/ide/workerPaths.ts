// info IDE worker 入口路径解析：生产 resources/ide/ide-tool-worker.js，开发回退仓库路径（binaryResolver 先例）

import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** 生产打包产物入口（electron-builder 资源目录 / bundle 脚本显式拷贝） */
function productionEntry(): string | null {
  const resourcesPath = process.resourcesPath;
  if (!resourcesPath) return null;
  const candidate = join(resourcesPath, 'ide', 'ide-tool-worker.js');
  return existsSync(candidate) ? candidate : null;
}

/** 开发环境入口：cwd 恒为 appRoot；优先 bundle 脚本产物，其次 staging 的 TS 源（Bun 直接跑），最后仓库 resources */
function devEntry(): string | null {
  const bundled = join(process.cwd(), 'build', 'ide', 'dist', 'ide-tool-worker.js');
  if (existsSync(bundled)) return bundled;
  const staged = join(process.cwd(), 'build', 'ide', 'worker', 'ideToolWorker.ts');
  if (existsSync(staged)) return staged;
  const repoResources = join(process.cwd(), 'resources', 'ide', 'ide-tool-worker.js');
  return existsSync(repoResources) ? repoResources : null;
}

/** 解析 IDE worker 入口；找不到时 fail-loud 提示打包脚本 */
export function resolveIdeToolWorkerEntry(): string {
  const entry = productionEntry() ?? devEntry();
  if (!entry) {
    throw new Error('IDE worker 入口缺失：请先执行 node scripts/bundle-ide-tool.mjs 生成 build/ide/dist/ide-tool-worker.js');
  }
  return entry;
}
