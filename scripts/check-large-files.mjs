// 大文件入库禁令校验：扫描 git 暂存区全部待提交条目，单文件 ≥50MB 即拦截
// 配套规则见 AGENTS.md「Never 规则」大文件条目与 docs/rules/branch.md 第八章；
// 背景：2026-12-19 有 142MB 构建产物经 stash 往返混入历史，Gitee 静默收下，
// GitHub 因 100MB 上限拒收整段推送且无法在不改历史的前提下移除。
// 命中即输出明细并退出码 1。
import { execFileSync } from 'node:child_process';

// 大小阈值（字节）：50MB，低于 GitHub 100MB 硬限制一半，留出余量
const THRESHOLD_BYTES = 50 * 1024 * 1024;

/** 读取暂存区全部条目（mode blob path 零终止转义路径） */
function readStagedEntries() {
  const raw = execFileSync('git', ['ls-files', '--stage', '-z'], {
    encoding: 'buffer',
    maxBuffer: 64 * 1024 * 1024,
  });
  const text = raw.toString('utf8');
  const entries = [];
  for (const record of text.split('\0')) {
    if (!record) {
      continue;
    }
    // 转义路径还原（git 对特殊字符输出 \" 与 \\ 形式）；格式：<mode> <blob> <stage>\t<path>
    const m = record.match(/^(\d+) (\S+) (\d+)\t(.+)$/s);
    if (m) {
      entries.push({ mode: m[1], blob: m[2], path: m[4].replace(/\\"/g, '"').replace(/\\\\/g, '\\') });
    }
  }
  return entries;
}

/** 主流程：批量查询全部 blob 大小，收集违规项 */
function main() {
  const entries = readStagedEntries();
  if (entries.length === 0) {
    console.log('[check-large-files] 暂存区为空，跳过大文件校验。');
    return;
  }
  // 单次 batch-check 批量取全部 blob 大小（逐条 spawn 在万级条目下不可接受）；
  // 输出形如 "<oid> <type> <size>\n"，缺失对象为 "<oid> missing"
  const query = entries.filter((entry) => entry.mode !== '160000').map((entry) => entry.blob).join('\n');
  let sizeByBlob = new Map();
  try {
    const out = execFileSync('git', ['cat-file', '--batch-check'], {
      input: `${query}\n`,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    for (const line of out.split('\n')) {
      if (!line) {
        continue;
      }
      const [oid, , size] = line.trim().split(/\s+/);
      if (size && /^\d+$/.test(size)) {
        sizeByBlob.set(oid, Number(size));
      }
    }
  } catch (err) {
    console.error(`[check-large-files] git cat-file --batch-check 失败：${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }
  const violations = [];
  for (const entry of entries) {
    // gitlink（子模块引用）无 blob 大小，跳过
    if (entry.mode === '160000') {
      continue;
    }
    const size = sizeByBlob.get(entry.blob) ?? 0;
    if (size >= THRESHOLD_BYTES) {
      violations.push({ path: entry.path, size });
    }
  }
  if (violations.length === 0) {
    console.log(`[check-large-files] PASS：已检查 ${entries.length} 个暂存条目，无 ≥50MB 文件。`);
    return;
  }
  console.error(`[check-large-files] FAIL：暂存区存在 ${violations.length} 个 ≥50MB 文件：`);
  for (const v of violations) {
    console.error(`  - ${v.path}（${(v.size / 1024 / 1024).toFixed(1)}MB）`);
  }
  console.error('构建产物二进制一律走 .gitignore + 打包期生成；确认无误需移出暂存区后重新提交。');
  process.exit(1);
}

main();
