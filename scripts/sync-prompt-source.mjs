/**
 * 提示词源库存同步脚本。
 *
 * 从本地已安装的引擎包把提示词 md 拷贝到 resources/prompt-source/，做品牌/协议脱敏，
 * 并生成 manifest.json 记录来源、分类、脱敏情况与接线状态（初始 staged）。
 * 仅产出源库存，不注入运行期、不注册目录；接线由后续阶段按 manifest 分批完成。
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';

/** 引擎包根（本地安装产物） */
const SRC_ROOT = join(process.cwd(), 'build', 'omp', 'node_modules', '@oh-my-pi');
/** 源库存输出根 */
const DEST_ROOT = join(process.cwd(), 'resources', 'prompt-source');

/** 参与同步的包 */
const PACKAGES = ['pi-coding-agent', 'pi-agent-core', 'pi-ai', 'snapcompact'];

/**
 * 由源相对路径推断分类。
 * @param relPath 相对包 src 的路径（分隔符统一为 /）
 */
function categorize(relPath) {
  const p = relPath.replace(/\\/g, '/');
  // info 先判特定链路（这些链路内部可能仍带 prompts/ 子目录，避免被通用规则吞掉）
  if (p.includes('compaction/prompts/')) return 'compaction';
  if (p.includes('commit/')) return 'commit';
  if (p.includes('compress/')) return 'compress';
  if (p.includes('cleanse/')) return 'cleanse';
  if (p.includes('autoresearch/')) return 'autoresearch';
  if (p.includes('if-bench/')) return 'if-bench';
  if (p.includes('live/')) return 'live';
  if (p.includes('edit/')) return 'edit';
  if (p.includes('builtin-rules/')) return 'builtin-rules';
  if (p.includes('dialect/')) return 'dialect';
  if (p.includes('judgment/')) return 'judgment';
  if (p.includes('snapcompact/')) return 'snapcompact';
  // info 再判 prompts 各子域
  if (p.includes('prompts/system/')) return 'system';
  if (p.includes('prompts/tools/')) return 'tools';
  if (p.includes('prompts/agents/')) return 'agents';
  if (p.includes('prompts/memories/')) return 'memories';
  if (p.includes('prompts/goals/')) return 'goals';
  if (p.includes('prompts/security/')) return 'security';
  if (p.includes('prompts/steering/')) return 'steering';
  if (p.includes('prompts/skills/')) return 'skills';
  if (p.includes('prompts/advisor/')) return 'advisor';
  if (p.includes('prompts/bench/')) return 'bench';
  // info src/prompts 根目录下的直挂片段
  const afterPrompts = p.startsWith('prompts/') ? p.slice('prompts/'.length) : '';
  if (afterPrompts && !afterPrompts.includes('/')) return 'prompts-extra';
  return 'misc';
}

/** 品牌/协议脱敏（只替换明确的引擎标识，不误伤单词） */
function sanitize(text) {
  return text
    .replace(/Oh My Pi/gi, 'Yuna')
    .replace(/oh-my-pi/gi, 'yuna')
    .replace(/omp:\/\//gi, 'ide://')
    .replace(/\bOMP\b/g, 'Yuna')
    .replace(/(^|[^A-Za-z0-9_])omp(?=[^A-Za-z0-9_]|$)/g, '$1yuna')
    .replace(/~\/\.omp\b/g, '~/.yuna')
    .replace(/\.omp\//g, '.yuna/');
}

/** 脱敏后仍残留的可疑品牌标识 */
function findResidualBrand(text) {
  const patterns = [/Oh My Pi/i, /oh-my-pi/i, /\bOMP\b/, /omp:\/\//i, /~\/\.omp\b/];
  const hits = [];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m) hits.push(m[0]);
  }
  return hits;
}

/** 递归枚举目录下 md 文件 */
function listMarkdown(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      out.push(...listMarkdown(full));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      if (/^(CHANGELOG|README)\.md$/i.test(entry.name)) continue;
      // info 已下线的自研桌面工具提示词不再进入源库存
      const normalized = full.replace(/\\/g, '/');
      if (/\/prompts\/(tools\/computer|system\/computer-safety)\.md$/i.test(normalized)) continue;
      out.push(full);
    }
  }
  return out;
}

/** 主流程 */
function main() {
  if (!existsSync(SRC_ROOT)) {
    console.error(`源根不存在: ${SRC_ROOT}`);
    process.exit(1);
  }
  if (existsSync(DEST_ROOT)) {
    rmSync(DEST_ROOT, { recursive: true, force: true });
  }
  mkdirSync(DEST_ROOT, { recursive: true });

  const manifest = [];
  const byCategory = new Map();
  for (const pkg of PACKAGES) {
    const srcDir = join(SRC_ROOT, pkg, 'src');
    for (const file of listMarkdown(srcDir)) {
      const rel = relative(srcDir, file);
      const category = categorize(rel);
      const safeRel = `${pkg}${sep}${rel}`;
      const dest = join(DEST_ROOT, category, safeRel);
      const raw = readFileSync(file, 'utf8');
      const cleaned = sanitize(raw);
      const residual = findResidualBrand(cleaned);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, cleaned, 'utf8');
      manifest.push({
        category,
        source: `@oh-my-pi/${pkg}/src/${rel.replace(/\\/g, '/')}`,
        dest: relative(process.cwd(), dest).replace(/\\/g, '/'),
        sourceBytes: statSync(file).size,
        outBytes: Buffer.byteLength(cleaned, 'utf8'),
        residualBrand: residual,
        status: 'staged',
      });
      byCategory.set(category, (byCategory.get(category) ?? 0) + 1);
    }
  }

  manifest.sort((a, b) => (a.category + a.dest < b.category + b.dest ? -1 : 1));
  writeFileSync(join(DEST_ROOT, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  const residualFiles = manifest.filter((m) => m.residualBrand.length > 0);
  console.log(`同步完成: ${manifest.length} 个提示词 -> resources/prompt-source`);
  for (const [cat, count] of [...byCategory.entries()].sort()) {
    console.log(`  ${cat}: ${count}`);
  }
  console.log(`残留品牌待人工确认: ${residualFiles.length} 个文件`);
  for (const m of residualFiles.slice(0, 20)) {
    console.log(`  [${m.residualBrand.join(',')}] ${m.dest}`);
  }
}

main();

