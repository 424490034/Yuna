// info Minidump 符号化工具：崩溃线程栈扫描 + Electron 官方符号服务器 breakpad .sym 解析
// info 背景：主进程 native crash 0xC0000005 @ 0x0（WebContentsView 收养后 ~3s），需要真实函数名定位
// info 用法: node scripts/symbolicate-dump.mjs <dump.dmp>
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import https from 'node:https';

const dumpPath = process.argv[2];
if (!dumpPath) {
  console.error('usage: node scripts/symbolicate-dump.mjs <dump.dmp>');
  process.exit(1);
}
const buf = fs.readFileSync(dumpPath);

const numStreams = buf.readUInt32LE(8);
const dirRva = buf.readUInt32LE(12);
const streams = {};
for (let i = 0; i < numStreams; i++) {
  const off = dirRva + i * 12;
  streams[buf.readUInt32LE(off)] = { size: buf.readUInt32LE(off + 4), rva: buf.readUInt32LE(off + 8) };
}

// info 模块列表
const modules = [];
{
  const { rva } = streams[4];
  const count = buf.readUInt32LE(rva);
  for (let i = 0; i < count; i++) {
    const mOff = rva + 4 + i * 108;
    const base = buf.readBigUInt64LE(mOff);
    const size = buf.readUInt32LE(mOff + 8);
    const nameRva = buf.readUInt32LE(mOff + 20);
    const nameLen = buf.readUInt32LE(nameRva);
    const name = buf.toString('utf16le', nameRva + 4, nameRva + 4 + nameLen);
    // info CV 记录位置（DataSize@76 Rva@80）
    const cvSize = buf.readUInt32LE(mOff + 76);
    const cvRva = buf.readUInt32LE(mOff + 80);
    modules.push({ base, size, name: path.basename(name), cvSize, cvRva });
  }
}

// info 异常线程
const excRva = streams[6].rva;
const crashTid = buf.readUInt32LE(excRva);
const excCode = buf.readBigUInt64LE(excRva + 8);
console.log(`ExceptionCode=0x${excCode.toString(16)}  crashTid=${crashTid}  modules=${modules.length}`);

// info 线程栈
let crashThread = null;
{
  const { rva } = streams[3];
  const count = buf.readUInt32LE(rva);
  for (let i = 0; i < count; i++) {
    const tOff = rva + 4 + i * 48;
    const tid = buf.readUInt32LE(tOff);
    if (tid === crashTid) {
      crashThread = {
        tid,
        stackStart: buf.readBigUInt64LE(tOff + 24),
        stackSize: buf.readUInt32LE(tOff + 32),
        stackRva: buf.readUInt32LE(tOff + 36),
      };
      break;
    }
  }
}
if (!crashThread) { console.error('crash thread not found'); process.exit(1); }

// info 扫描栈上模块内地址
const stackBegin = crashThread.stackRva;
const stackEnd = crashThread.stackRva + crashThread.stackSize;
const stackBaseAddr = crashThread.stackStart;
const hits = [];
for (let off = stackBegin; off < stackEnd; off += 8) {
  const v = buf.readBigUInt64LE(off);
  if (v < 0x10000n) continue;
  for (const m of modules) {
    if (v >= m.base && v < m.base + BigInt(m.size)) {
      hits.push({ stackAddr: stackBaseAddr + BigInt(off - stackBegin), v, mod: m });
      break;
    }
  }
}
// info 只保留最近 80 帧（低地址端 = 离崩溃最近）
const topHits = hits.slice(-80);
console.log(`栈上模块内地址: ${hits.length} 个（分析最近 ${topHits.length} 个）\n`);

// info ---------- 从本地 electron.exe 提取调试 GUID ----------
function readRsdsFromPe(exePath) {
  const b = fs.readFileSync(exePath);
  const peOff = b.readUInt32LE(0x3c);
  if (b.readUInt32LE(peOff) !== 0x00004550) throw new Error('bad PE');
  const coffOpt = peOff + 4 + 20;
  const magic = b.readUInt16LE(coffOpt);
  const isPe32Plus = magic === 0x20b;
  const ddOff = coffOpt + (isPe32Plus ? 112 : 96);
  const debugDirRva = b.readUInt32LE(ddOff + 6 * 8);
  const debugDirSize = b.readUInt32LE(ddOff + 6 * 8 + 4);
  // info RVA→文件偏移（按 section 映射）
  const numSections = b.readUInt16LE(peOff + 6);
  const optSize = b.readUInt16LE(peOff + 20);
  const secOff = peOff + 24 + optSize;
  const rvaToFile = (rva) => {
    for (let i = 0; i < numSections; i++) {
      const s = secOff + i * 40;
      const va = b.readUInt32LE(s + 12);
      const rawSize = b.readUInt32LE(s + 16);
      const rawPtr = b.readUInt32LE(s + 20);
      if (rva >= va && rva < va + rawSize) return rawPtr + (rva - va);
    }
    return -1;
  };
  let fileOff = rvaToFile(debugDirRva);
  for (let i = 0; i * 28 < debugDirSize; i++) {
    const d = fileOff + i * 28;
    const type = b.readUInt32LE(d + 12);
    const sizeOfData = b.readUInt32LE(d + 16);
    const ptrRaw = b.readUInt32LE(d + 24);
    if (type === 2 && sizeOfData > 24) { // info IMAGE_DEBUG_TYPE_CODEVIEW
      if (b.readUInt32LE(ptrRaw) === 0x53445352) { // info 'RSDS'
        const guid = b.subarray(ptrRaw + 4, ptrRaw + 20);
        const age = b.readUInt32LE(ptrRaw + 20);
        const pdb = b.toString('ascii', ptrRaw + 24, ptrRaw + sizeOfData).split('\0')[0];
        return { guid, age, pdb };
      }
    }
  }
  throw new Error('RSDS not found');
}

// info GUID → 符号服务器 id（Microsoft 风格不换序 + breakpad 风格换序，两种都试）
function guidHex(g, swap) {
  const hex = (n) => Array.from(n).map((x) => x.toString(16).padStart(2, '0')).join('');
  if (!swap) return hex(g);
  const d1 = hex(Buffer.from([g[3], g[2], g[1], g[0]]));
  const d2 = hex(Buffer.from([g[5], g[4]]));
  const d3 = hex(Buffer.from([g[7], g[6]]));
  return d1 + d2 + d3 + hex(g.subarray(8));
}

// info 下载（跟随重定向）
function download(url, dest) {
  return new Promise((resolve, reject) => {
    const get = (u) => {
      https.get(u, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          return get(res.headers.location);
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode} for ${u}`));
        }
        const f = fs.createWriteStream(dest);
        res.pipe(f);
        f.on('finish', () => f.close(resolve));
        f.on('error', reject);
      }).on('error', reject);
    };
    get(url);
  });
}

// info 符号化：FUNC <rva> <size> ... <name>
async function main() {
  const electronMod = modules.find((m) => m.name === 'electron.exe');
  const localExe = path.join(process.cwd(), 'node_modules', 'electron', 'dist', 'electron.exe');
  let ids = [];
  if (fs.existsSync(localExe)) {
    const { guid, age, pdb } = readRsdsFromPe(localExe);
    const base = path.basename(pdb);
    ids = [
      { id: guidHex(guid, false) + age.toString(16), mod: base },
      { id: guidHex(guid, true) + age.toString(16), mod: base },
    ];
    console.log(`本地 electron.exe pdb=${pdb} age=${age}`);
  } else {
    console.log('本地 electron.exe 未找到，尝试 dump CV 记录');
    if (electronMod && electronMod.cvSize >= 24) {
      const sig = buf.readUInt32LE(electronMod.cvRva);
      if (sig === 0x53445352) {
        const g = buf.subarray(electronMod.cvRva + 4, electronMod.cvRva + 20);
        const age = buf.readUInt32LE(electronMod.cvRva + 20);
        ids = [
          { id: guidHex(g, false) + age.toString(16), mod: 'electron.exe.pdb' },
          { id: guidHex(g, true) + age.toString(16), mod: 'electron.exe.pdb' },
        ];
      }
    }
  }
  if (!ids.length) { console.error('无法取得符号 id'); process.exit(1); }

  // info 下载 .sym（多 URL 兜底）
  const cacheDir = path.join(os.tmpdir(), 'yuna-electron-sym');
  fs.mkdirSync(cacheDir, { recursive: true });
  const symPath = path.join(cacheDir, `electron-${ids[0].id}.sym`);
  if (!fs.existsSync(symPath)) {
    const urls = [];
    for (const { id, mod } of ids) {
      urls.push(`https://symbols.electronjs.org/${mod}/${id}/${mod.replace(/\.pdb$/, '.sym')}`);
      urls.push(`https://symbols.electronjs.org/${mod}/${id}/${mod}`);
    }
    let ok = false;
    for (const u of urls) {
      try {
        console.log(`尝试下载符号: ${u}`);
        await download(u, symPath);
        const st = fs.statSync(symPath);
        console.log(`下载完成: ${(st.size / 1024 / 1024).toFixed(1)} MB`);
        ok = true;
        break;
      } catch (e) {
        console.log(`失败: ${e.message}`);
        if (fs.existsSync(symPath)) fs.rmSync(symPath);
      }
    }
    if (!ok) {
      console.error('符号下载全部失败，输出未符号化栈');
      for (const h of [...topHits].reverse()) {
        console.log(`  ${h.mod.name} + 0x${(h.v - h.mod.base).toString(16)}`);
      }
      process.exit(2);
    }
  }

  // info 解析 FUNC 表（rva 升序）
  console.log('解析符号表...');
  const funcs = [];
  {
    const data = fs.readFileSync(symPath);
    let start = 0;
    const text = data; // info 大文件逐行扫
    const n = text.length;
    while (start < n) {
      let end = start;
      while (end < n && text[end] !== 0x0a) end++;
      if (text[start] === 0x46) { // info 'F'(UNC)
        const line = text.toString('ascii', start, end);
        if (line.startsWith('FUNC ')) {
          const parts = line.split(' ');
          const rva = parseInt(parts[1], 16);
          const size = parseInt(parts[2], 16);
          const name = line.slice(line.indexOf(' ', 5 + parts[1].length + parts[2].length) + 1) || parts[4];
          funcs.push([rva, size, name]);
        }
      }
      start = end + 1;
    }
  }
  console.log(`FUNC 条目: ${funcs.length}`);

  const resolve = (rva) => {
    let lo = 0, hi = funcs.length - 1, best = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (funcs[mid][0] <= rva) { best = funcs[mid]; lo = mid + 1; } else { hi = mid - 1; }
    }
    if (!best) return `0x${rva.toString(16)}`;
    const [frva, size, name] = best;
    if (size === 0 || rva < frva + size) return `${name} + 0x${(rva - frva).toString(16)}`;
    return `?near ${name} + 0x${(rva - frva).toString(16)}`;
  };

  console.log('\n===== 符号化调用栈（从新到旧）=====');
  for (const h of [...topHits].reverse()) {
    const rva = Number(h.v - h.mod.base);
    const sym = h.mod.name === 'electron.exe' ? resolve(rva) : `0x${rva.toString(16)}`;
    console.log(`  ${sym}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
