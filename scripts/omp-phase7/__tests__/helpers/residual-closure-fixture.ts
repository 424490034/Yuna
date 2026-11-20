import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Phase7Residual, Phase7Unit } from '../../types';

/** 临时目录清单。 */
const TEMP_ROOTS: string[] = [];

/** 创建临时目录并登记。 */
export function createTempRoot(): string {
  /** 新建目录。 */
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'omp-phase7-residual-closure-'));
  TEMP_ROOTS.push(root);
  return root;
}

/** 写入文件并创建父目录。 */
export function writeFile(root: string, relativePath: string, content = 'x'): void {
  /** 目标路径。 */
  const target = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
}

/** 创建空目录。 */
export function ensureDir(root: string, relativePath: string): void {
  fs.mkdirSync(path.join(root, relativePath), { recursive: true });
}

/** 递归删除文件或目录。 */
function removeTree(target: string): void {
  /** 目标状态。 */
  const stat = fs.statSync(target);
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(target)) {
      removeTree(path.join(target, entry));
    }
    fs.rmdirSync(target);
    return;
  }
  fs.unlinkSync(target);
}

/** 清理全部临时目录。 */
export function removeTempRoots(): void {
  for (const root of TEMP_ROOTS.splice(0)) {
    removeTree(root);
  }
}

/** 构造残余登记项。 */
export function makeResidual(
  overrides: Partial<Phase7Residual> & { id: string },
): Phase7Residual {
  return {
    type: '形态适配',
    owner: 'WS-71',
    closeCondition: '测试关闭条件',
    ...overrides,
  };
}

/** 构造基线单元。 */
export function makeUnit(overrides: Partial<Phase7Unit> & { id: string }): Phase7Unit {
  return {
    kind: 'phase7-workflow',
    title: overrides.id,
    domain: 'core',
    localCandidates: [],
    evidencePaths: [],
    status: 'planned',
    ...overrides,
  };
}
