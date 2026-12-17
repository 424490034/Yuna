const { execFileSync } = require('node:child_process');
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

/** 读取 package.json 的 pnpm.patchedDependencies 映射：{ 包名: 补丁相对路径 } */
function readPatchedDependencies(rootDir) {
  const pkgJson = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf-8'));
  const entries = pkgJson && pkgJson.pnpm && pkgJson.pnpm.patchedDependencies;
  if (!entries || typeof entries !== 'object') return {};
  const result = {};
  for (const [pkgName, patchPath] of Object.entries(entries)) {
    if (typeof patchPath === 'string' && patchPath) result[pkgName] = patchPath;
  }
  return result;
}

/**
 * 解析 patch 文件头部声明的目标文件列表。
 * 同时支持 git diff（diff --git a/<path> b/<path>）与 pnpm 补丁（仅 --- a/<path> / +++ b/<path> 成对头）两种格式。
 */
function readPatchTargetFiles(patchAbsPath) {
  const content = readFileSync(patchAbsPath, 'utf-8');
  const targets = [];
  const seen = new Set();
  // 按行扫描，避免 hunk 内容中的伪 diff 头干扰
  const lines = content.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const gitMatch = line.match(/^diff --git a\/(.+?) b\/(.+)$/);
    if (gitMatch) {
      const path = gitMatch[2] || gitMatch[1];
      if (path && !seen.has(path)) {
        seen.add(path);
        targets.push(path);
      }
      continue;
    }
    // pnpm 生成的补丁不带 diff --git 头，用连续的 --- a/<old> 与 +++ b/<new> 识别目标文件
    const oldMatch = line.match(/^--- a\/(.+)$/);
    if (oldMatch) {
      const nextLine = lines[index + 1] ?? '';
      const newMatch = nextLine.match(/^\+\+\+ b\/(.+)$/);
      if (newMatch) {
        const path = newMatch[1] || oldMatch[1];
        if (path && !seen.has(path)) {
          seen.add(path);
          targets.push(path);
        }
        index += 1;
      }
    }
  }
  return targets;
}

/** 从补丁文件名解析包名（含版本）：openclaw@1.0.0.patch → openclaw@1.0.0；@a__b@1.0.0.patch → @a/b@1.0.0 */
function parsePkgNameFromPatchPath(patchRelPath) {
  const base = patchRelPath.split(/[\\/]/).pop() || '';
  const name = base.replace(/\.patch$/i, '');
  if (!name) return null;
  // pnpm scoped 补丁命名：@scope__name@version → @scope/name@version
  const scoped = name.match(/^(@[^_]+)__(.+)$/);
  if (scoped) return `${scoped[1]}/${scoped[2]}`;
  return name;
}

/** 去掉包名中的版本尾缀：openclaw@1.0.0 → openclaw；@a/b@1.0.0 → @a/b */
function stripPkgVersion(pkgNameWithVersion) {
  const at = pkgNameWithVersion.lastIndexOf('@');
  return at > 0 ? pkgNameWithVersion.slice(0, at) : pkgNameWithVersion;
}

/**
 * 用 git apply --reverse --check 判断补丁是否已应用（ground truth）：
 *   反向应用校验通过（exit 0）= 目标文件已包含补丁内容
 *   反向应用失败（exit 非 0）= 目标文件是未打补丁的原始版本
 * @returns {boolean} true = 补丁已应用
 */
function isPatchApplied(rootDir, patchRelPath) {
  const patchAbsPath = join(rootDir, patchRelPath);
  if (!existsSync(patchAbsPath)) return false;
  const targets = readPatchTargetFiles(patchAbsPath);
  if (targets.length === 0) return false;
  // 通过补丁文件名解析包目录（pnpm 顶层 node_modules 对依赖透明解析）
  const pkgNameWithVersion = parsePkgNameFromPatchPath(patchRelPath);
  if (!pkgNameWithVersion) return false;
  const pkgDir = join(rootDir, 'node_modules', ...stripPkgVersion(pkgNameWithVersion).split('/'));
  if (!existsSync(pkgDir)) return false;
  // 只预检存在的目标文件（补丁可能声明包中不存在的文件，由 git apply 自身裁决）
  const hasExistingTarget = targets.some((target) => existsSync(join(pkgDir, ...target.split('/'))));
  if (!hasExistingTarget) return false;
  try {
    execFileSync('git', ['apply', '--reverse', '--check', patchAbsPath], {
      cwd: pkgDir,
      stdio: 'pipe',
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * 校验全部声明补丁在 node_modules 中真实生效，防止打包携带未打补丁的依赖产物
 * @returns {{ ok: boolean, failures: Array<{ pkg: string, reason: string }> }}
 */
function verifyPatchesApplied(rootDir) {
  const failures = [];
  const patched = readPatchedDependencies(rootDir);

  if (Object.keys(patched).length === 0) {
    return { ok: true, failures };
  }

  for (const [pkgName, patchRelPath] of Object.entries(patched)) {
    const patchAbsPath = join(rootDir, patchRelPath);
    if (!existsSync(patchAbsPath)) {
      failures.push({ pkg: pkgName, reason: `补丁文件缺失: ${patchRelPath}` });
      continue;
    }
    if (!isPatchApplied(rootDir, patchRelPath)) {
      failures.push({
        pkg: pkgName,
        reason: '补丁未应用（git apply --reverse 校验失败）。请运行 pnpm install 重新应用补丁；若仍不生效，删除 node_modules/.pnpm 中该包目录后重试',
      });
    }
  }

  return { ok: failures.length === 0, failures };
}

module.exports = {
  readPatchedDependencies,
  readPatchTargetFiles,
  parsePkgNameFromPatchPath,
  stripPkgVersion,
  isPatchApplied,
  verifyPatchesApplied,
};
