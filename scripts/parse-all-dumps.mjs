// 批量提取所有 dump 的异常地址与模块归属，验证崩溃确定性
import fs from 'node:fs';
import path from 'node:path';

const dir = path.join(process.env.APPDATA, 'Yuna', 'Crashpad', 'reports');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.dmp'));

const results = [];
for (const f of files) {
  const buf = fs.readFileSync(path.join(dir, f));
  const u32 = (o) => buf.readUInt32LE(o);
  const u64 = (o) => BigInt(buf.readUInt32LE(o + 4)) << 32n | BigInt(u32(o));
  const streamCount = u32(8);
  const dirRva = u32(12);
  const streams = {};
  for (let i = 0; i < streamCount; i++) {
    const e = dirRva + i * 12;
    streams[u32(e)] = { dataSize: u32(e + 4), rva: u32(e + 8) };
  }
  if (!streams[6] || !streams[4]) continue;
  const exRva = streams[6].rva;
  const code = u32(exRva + 8);
  const addr = u64(exRva + 24);
  // modules
  const modRva = streams[4].rva;
  const modCount = u32(modRva);
  let owner = 'UNKNOWN';
  for (let i = 0; i < modCount; i++) {
    const m = modRva + 4 + i * 108;
    const base = u64(m);
    const size = u32(m + 8);
    if (addr >= base && addr < base + BigInt(size)) {
      const nameRva = u32(m + 20);
      const nameLen = u32(nameRva);
      owner = buf.toString('utf16le', nameRva + 4, nameRva + 4 + nameLen);
      results.push({
        file: f,
        code: `0x${code.toString(16)}`,
        addr: `0x${addr.toString(16)}`,
        module: owner.split(/[\\/]/).pop(),
        offset: `0x${(addr - base).toString(16)}`,
      });
      break;
    }
  }
  if (owner === 'UNKNOWN') {
    results.push({ file: f, code: `0x${code.toString(16)}`, addr: `0x${addr.toString(16)}`, module: 'UNKNOWN', offset: '-' });
  }
}
results.forEach((r) => console.log(`${r.module.padEnd(22)} +${r.offset.padEnd(12)} ${r.code} ${r.file}`));
