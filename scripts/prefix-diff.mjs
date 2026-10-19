#!/usr/bin/env node
/**
 * prefix-diff — 请求前缀快照离线比对器（缓存漂移定位）。
 *
 * 用法：
 *   node scripts/prefix-diff.mjs --a <file|dir> --b <file|dir> [--mode all|tools|system|messages|params]
 *   node scripts/prefix-diff.mjs --matrix <dumpsRoot>      # 跨会话首轮两两对比
 *   node scripts/prefix-diff.mjs --inside <threadDir>      # 会话内逐轮「只追加」不变量校验
 *   node scripts/prefix-diff.mjs --list <dumpsRoot>        # 列出全部快照
 *   node scripts/prefix-diff.mjs --clean <dir>             # 清空 dump 目录
 *
 * 快照格式见 src/main/utils/aiRuntime/ide/chat/prefixDumpCore.ts（RequestSnapshot）。
 */
import { readdir, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

// ─── 基础工具 ───

/** 稳定序列化（递归键排序；与 prefixDumpCore 同算法，脚本侧独立实现避免打包依赖） */
function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map((v) => stableStringify(v)).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${k}:${stableStringify(v)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

function shortHash(input) {
  return createHash('sha1').update(input).digest('hex').slice(0, 10);
}

function parseArgs(argv) {
  const out = { mode: 'all', verbose: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--a') out.a = argv[++i];
    else if (a === '--b') out.b = argv[++i];
    else if (a === '--matrix') out.matrix = argv[++i];
    else if (a === '--inside') out.inside = argv[++i];
    else if (a === '--wire') out.wire = argv[++i];
    else if (a === '--list') out.list = argv[++i];
    else if (a === '--clean') out.clean = argv[++i];
    else if (a === '--mode') out.mode = argv[++i];
    else if (a === '-v') out.verbose = true;
  }
  return out;
}

/** 目录 → 快照文件列表（按 seq 排序） */
async function snapshotsFromDir(dir) {
  if (!existsSync(dir)) return [];
  const entries = (await readdir(dir)).filter((n) => n.endsWith('.json')).sort();
  const out = [];
  for (const name of entries) {
    const raw = await readFile(path.join(dir, name), 'utf8');
    try {
      out.push({ file: path.join(dir, name), snap: JSON.parse(raw) });
    } catch {
      console.error(`  [skip] 解析失败: ${name}`);
    }
  }
  return out;
}

async function loadTarget(p) {
  if (!p) throw new Error('缺少路径参数');
  const stat = await import('node:fs').then((fs) => fs.promises.stat(p));
  if (stat.isDirectory()) {
    const snaps = await snapshotsFromDir(p);
    if (snaps.length === 0) throw new Error(`目录无快照: ${p}`);
    return snaps;
  }
  const raw = await readFile(p, 'utf8');
  return [{ file: p, snap: JSON.parse(raw) }];
}

// ─── 段比对 ───

/** 深度首个差异 JSON 路径（值不同处；返回 null = 一致） */
function firstDiffPath(a, b, root = '') {
  if (a === b) return null;
  if (Array.isArray(a) && Array.isArray(b)) {
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) {
      if (i >= a.length) return `${root}[${i}] (仅 B 存在)`;
      if (i >= b.length) return `${root}[${i}] (仅 A 存在)`;
      const d = firstDiffPath(a[i], b[i], `${root}[${i}]`);
      if (d) return d;
    }
    return null;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
    for (const k of keys) {
      if (!(k in a)) return `${root}.${k} (仅 B 存在)`;
      if (!(k in b)) return `${root}.${k} (仅 A 存在)`;
      const d = firstDiffPath(a[k], b[k], `${root}.${k}`);
      if (d) return d;
    }
    return null;
  }
  return `${root} (${JSON.stringify(a)?.slice(0, 80)} ≠ ${JSON.stringify(b)?.slice(0, 80)})`;
}

/** 字符串首个差异偏移 + 上下文 */
function firstStringDiff(a, b, context = 200) {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  if (i === n && a.length === b.length) return null;
  const start = Math.max(0, i - context);
  return {
    offset: i,
    contextA: a.slice(start, i + context),
    contextB: b.slice(start, i + context),
  };
}

function diffTools(snapA, snapB) {
  console.log('── tools ──');
  const orderA = snapA.tools.order;
  const orderB = snapB.tools.order;
  if (JSON.stringify(orderA) !== JSON.stringify(orderB)) {
    console.log(`  ❌ 顺序不同: A=${orderA.length} B=${orderB.length}`);
    for (let i = 0; i < Math.max(orderA.length, orderB.length); i++) {
      if (orderA[i] !== orderB[i]) {
        console.log(`  首个顺序差异 @${i}: A=${orderA[i] ?? '(无)'} B=${orderB[i] ?? '(无)'}`);
        break;
      }
    }
  } else {
    console.log(`  ✅ 顺序一致 (${orderA.length})`);
  }
  const byNameA = new Map(snapA.tools.items.map((t) => [t.name, t]));
  const byNameB = new Map(snapB.tools.items.map((t) => [t.name, t]));
  const changed = [];
  for (const [name, ta] of byNameA) {
    const tb = byNameB.get(name);
    if (!tb) {
      console.log(`  ⚠️ 仅 A 存在: ${name}`);
      continue;
    }
    if (stableStringify(ta) !== stableStringify(tb)) {
      changed.push(name);
      if (changed.length <= 5) {
        console.log(`  ❌ 内容不同: ${name} → ${firstDiffPath(ta, tb, name)}`);
      }
    }
  }
  for (const name of byNameB.keys()) {
    if (!byNameA.has(name)) console.log(`  ⚠️ 仅 B 存在: ${name}`);
  }
  if (changed.length === 0 && JSON.stringify(orderA) === JSON.stringify(orderB)) {
    console.log('  ✅ 工具集逐字节一致');
  } else if (changed.length > 5) {
    console.log(`  … 共 ${changed.length} 个工具内容不同`);
  }
}

function diffSystem(snapA, snapB) {
  console.log('── system ──');
  const hA = shortHash(stableStringify(snapA.system));
  const hB = shortHash(stableStringify(snapB.system));
  if (snapA.system === snapB.system) {
    console.log(`  ✅ 逐字节一致 (len=${snapA.system.length})`);
    return;
  }
  const d = firstStringDiff(snapA.system, snapB.system);
  console.log(`  ❌ 不同: A.len=${snapA.system.length} B.len=${snapB.system.length} 首差异偏移=${d.offset}`);
  console.log(`  A 上下文: …${JSON.stringify(d.contextA)}…`);
  console.log(`  B 上下文: …${JSON.stringify(d.contextB)}…`);
}

function diffMessages(snapA, snapB) {
  console.log('── messages ──');
  const mA = snapA.messages;
  const mB = snapB.messages;
  console.log(`  条数: A=${mA.length} B=${mB.length}`);
  const n = Math.min(mA.length, mB.length);
  for (let i = 0; i < n; i++) {
    const hA = shortHash(stableStringify(mA[i]));
    const hB = shortHash(stableStringify(mB[i]));
    if (hA !== hB) {
      console.log(`  ❌ [${i}] ${mA[i]?.role} vs ${mB[i]?.role} → ${firstDiffPath(mA[i], mB[i], `messages[${i}]`)}`);
    } else if (snapA.hashes?.msgs?.[i] !== snapB.hashes?.msgs?.[i]) {
      console.log(`  ⚠️ [${i}] 快照内嵌 hash 与重算不一致（落盘后内容被改？）`);
    }
  }
  const tail = Math.abs(mA.length - mB.length);
  if (tail > 0) console.log(`  ℹ️ 末尾条数差 ${tail}（追加属正常）`);
}

function diffParams(snapA, snapB) {
  console.log('── params（请求级）──');
  const d = firstDiffPath(snapA.params ?? {}, snapB.params ?? {}, 'params');
  if (!d) {
    console.log(`  ✅ 一致 (${stableStringify(snapA.params ?? {}).slice(0, 120)})`);
  } else {
    console.log(`  ❌ ${d}`);
  }
  const mA = snapA.meta ?? {};
  const mB = snapB.meta ?? {};
  if (mA.modelId !== mB.modelId || mA.apiProtocol !== mB.apiProtocol) {
    console.log(`  ❌ meta 不同: model=${mA.modelId}/${mB.modelId} protocol=${mA.apiProtocol}/${mB.apiProtocol}`);
  }
}

/** 全量比对（mode 过滤） */
function compareSnaps(sa, fileA, sb, fileB, mode) {
  console.log(`\n========== A: ${fileA}`);
  console.log(`========== B: ${fileB}`);
  if (mode === 'all' || mode === 'tools') diffTools(sa, sb);
  if (mode === 'all' || mode === 'system') diffSystem(sa, sb);
  if (mode === 'all' || mode === 'messages') diffMessages(sa, sb);
  if (mode === 'all' || mode === 'params') diffParams(sa, sb);
}

// ─── 模式实现 ───

async function modePair(args) {
  const a = await loadTarget(args.a);
  const b = await loadTarget(args.b);
  const sa = a[a.length - 1];
  const sb = b[b.length - 1];
  compareSnaps(sa.snap, sa.file, sb.snap, sb.file, args.mode);
}

/** 跨会话首轮两两对比 */
async function modeMatrix(root) {
  const dirs = (await readdir(root, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => path.join(root, e.name));
  const firsts = [];
  for (const dir of dirs) {
    const snaps = await snapshotsFromDir(dir);
    if (snaps.length > 0) firsts.push(snaps[0]);
  }
  console.log(`跨会话首轮对比：${firsts.length} 个会话`);
  for (const s of firsts) {
    console.log(
      `  ${path.basename(path.dirname(s.file))} toolsHash=${s.snap.hashes?.tools} sysHash=${s.snap.hashes?.system} msgs=${s.snap.messages?.length} firstMsgHash=${s.snap.hashes?.msgs?.[0] ?? '-'}`,
    );
  }
  for (let i = 0; i < firsts.length; i++) {
    for (let j = i + 1; j < firsts.length; j++) {
      compareSnaps(firsts[i].snap, firsts[i].file, firsts[j].snap, firsts[j].file, 'all');
    }
  }
}

/** 会话内逐轮「只追加」不变量校验 */
async function modeInside(dir) {
  const snaps = await snapshotsFromDir(dir);
  console.log(`会话内逐轮校验：${snaps.length} 份快照`);
  for (let k = 1; k < snaps.length; k++) {
    const prev = snaps[k - 1].snap;
    const cur = snaps[k].snap;
    console.log(`--- 轮 ${k} → ${k + 1} ---`);
    const n = Math.min(prev.messages.length, cur.messages.length);
    let ok = true;
    for (let i = 0; i < n; i++) {
      if (shortHash(stableStringify(prev.messages[i])) !== shortHash(stableStringify(cur.messages[i]))) {
        console.log(`  ❌ 前缀断裂 @ messages[${i}]（历史回放漂移）→ ${firstDiffPath(prev.messages[i], cur.messages[i], `messages[${i}]`)}`);
        ok = false;
        break;
      }
    }
    if (ok) console.log(`  ✅ 前 ${n} 条逐字节一致，尾部追加 ${cur.messages.length - prev.messages.length} 条`);
    compareSnaps(prev, snaps[k - 1].file, cur, snaps[k].file, 'tools');
    compareSnaps(prev, snaps[k - 1].file, cur, snaps[k].file, 'params');
  }
}

async function modeList(root) {
  const dirs = (await readdir(root, { withFileTypes: true })).filter((e) => e.isDirectory());
  for (const d of dirs) {
    const idx = path.join(root, d.name, 'index.log');
    if (existsSync(idx)) {
      console.log(`\n### ${d.name}`);
      console.log((await readFile(idx, 'utf8')).trimEnd());
    }
  }
}

/** wire 层两两 body 首差异字节（Phase 2：线上字节证明） */
async function modeWire(wireDir) {
  const subDirs = (await readdir(wireDir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => path.join(wireDir, e.name));
  const all = [];
  for (const sub of subDirs) {
    const files = (await readdir(sub)).filter((f) => f.endsWith('.json')).sort();
    for (const f of files) {
      const raw = await readFile(path.join(sub, f), 'utf8');
      try {
        all.push({ label: path.basename(sub), file: path.join(sub, f), wire: JSON.parse(raw) });
      } catch {
        console.error(`  [skip] 解析失败: ${f}`);
      }
    }
  }
  console.log(`wire 快照：${all.length} 份`);
  for (const w of all) {
    console.log(`  [${w.label}] attempt=${w.wire.attempt} bodyHash=${w.wire.bodyHash} len=${w.wire.bodyLen}`);
  }
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const A = all[i].wire;
      const B = all[j].wire;
      if (A.bodyHash === B.bodyHash) {
        console.log(`\n== [${all[i].label}]#${A.attempt} vs [${all[j].label}]#${B.attempt}: ✅ body 逐字节一致 (hash=${A.bodyHash})`);
        continue;
      }
      const d = firstStringDiff(A.body, B.body);
      console.log(`\n== [${all[i].label}]#${A.attempt} vs [${all[j].label}]#${B.attempt}: ❌ 首差异字节 @${d.offset} (A.len=${A.bodyLen} B.len=${B.bodyLen})`);
      console.log(`  A 上下文: …${JSON.stringify(d.contextA.slice(0, 300))}…`);
      console.log(`  B 上下文: …${JSON.stringify(d.contextB.slice(0, 300))}…`);
    }
  }
}

async function modeClean(dir) {
  if (!existsSync(dir)) return;
  await rm(dir, { recursive: true, force: true });
  console.log(`已清空: ${dir}`);
}

// ─── 入口 ───

const args = parseArgs(process.argv);
try {
  if (args.clean) await modeClean(args.clean);
  else if (args.list) await modeList(args.list);
  else if (args.matrix) await modeMatrix(args.matrix);
  else if (args.inside) await modeInside(args.inside);
  else if (args.wire) await modeWire(args.wire);
  else if (args.a && args.b) await modePair(args);
  else {
    console.log('用法: --a/--b | --matrix <root> | --inside <threadDir> | --wire <root> | --list <root> | --clean <dir> [--mode all|tools|system|messages|params]');
    process.exit(1);
  }
} catch (err) {
  console.error(`[prefix-diff] ${err?.message ?? err}`);
  process.exit(1);
}
