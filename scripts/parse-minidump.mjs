// Minidump 异常线程栈解析器：提取异常线程栈上的模块名序列（定位 native crash 归属模块）
// 用法: node scripts/parse-minidump.mjs <path-to.dmp>
import fs from 'node:fs';

const file = process.argv[2];
if (!file) {
  console.error('usage: node parse-minidump.mjs <dump.dmp>');
  process.exit(1);
}
const buf = fs.readFileSync(file);

// ---- helpers ----
const u32 = (o) => buf.readUInt32LE(o);
const u64 = (o) => {
  const lo = buf.readUInt32LE(o);
  const hi = buf.readUInt32LE(o + 4);
  return BigInt(hi) << 32n | BigInt(lo);
};

// ---- stream directory ----
const streamCount = u32(8);
const dirRva = u32(12);
const streams = {};
for (let i = 0; i < streamCount; i++) {
  const e = dirRva + i * 12;
  const type = u32(e);
  streams[type] = { dataSize: u32(e + 4), rva: u32(e + 8) };
}

// exception stream (6)
if (!streams[6]) {
  console.error('no exception stream');
  process.exit(1);
}
// debug: 打印全部流
for (const [t, s] of Object.entries(streams)) console.log(`stream ${t}: size=${s.dataSize} rva=${s.rva}`);
const exRva = streams[6].rva;
const threadId = u32(exRva);
const code = u32(exRva + 16);
const addr = u64(exRva + 24);
const paramsCount = u32(exRva + 32);
// MINIDUMP_EXCEPTION_STREAM: ThreadId u32 @0, __alignment u32 @4, ExceptionRecord u64@8? 
// 实际布局: ThreadId@0, alignment@4, ExceptionRecord{ExceptionCode u32@8, ExceptionFlags u32@12, ExceptionRecord u64@16, ExceptionAddress u64@24, NumberParameters u32@32, __unusedAlignment u32@36, ExceptionInformation[15] u64@40}, ThreadContext MINIDUMP_LOCATION_DESCRIPTOR @160
const exCode = u32(exRva + 8);
const exAddr = u64(exRva + 24);
const nParams = u32(exRva + 32);
const p0 = nParams > 0 ? u64(exRva + 40) : 0n;
const p1 = nParams > 1 ? u64(exRva + 48) : 0n;
console.log(`exception thread=${threadId} code=0x${exCode.toString(16)} addr=0x${exAddr.toString(16)} nParams=${nParams} p0=0x${p0.toString(16)} p1=0x${p1.toString(16)}`);

// module list (4)
const modRva = streams[4].rva;
const modCount = u32(modRva);
const mods = [];
for (let i = 0; i < modCount; i++) {
  const m = modRva + 4 + i * 108;
  const base = u64(m);
  const size = u32(m + 8);
  const nameRva = u32(m + 20);
  const nameLen = u32(nameRva);
  const name = buf.toString('utf16le', nameRva + 4, nameRva + 4 + nameLen);
  mods.push({ base, size, name });
}
console.log(`modules=${modCount}`);
const findMod = (a) => mods.find((m) => a >= m.base && a < m.base + BigInt(m.size));

// thread list (3)
// MINIDUMP_THREAD 大小 = 48；但首元素前有 numberOfThreads u32
const thRva = streams[3].rva;
const thCount = u32(thRva);
console.log(`threads=${thCount}`);
let target = null;
for (let i = 0; i < thCount; i++) {
  const t = thRva + 4 + i * 48;
  if (u32(t) === threadId) {
    // MINIDUMP_THREAD: Id@0, SuspendCount@4, PriorityClass@8, Priority@12, Teb@16(8), Stack{StartOfMemoryRange u64@24, DataSize u32@32, Rva u32@36}, Context@40{DataSize u32, Rva u32}
    target = {
      stackStart: u64(t + 24),
      stackSize: u32(t + 32),
      stackRva: u32(t + 36),
      ctxSize: u32(t + 40),
      ctxRva: u32(t + 44),
    };
    break;
    }
}
if (!target) { console.error('thread not found'); process.exit(1); }

// x64 CONTEXT: Rsp at offset 0x98, Rip at offset 0xF8
const ctx = target.ctxRva;
const rsp = u64(ctx + 0x98);
const rip = u64(ctx + 0xF8);
console.log(`rip=0x${rip.toString(16)} rsp=0x${rsp.toString(16)}`);
const ripMod = findMod(rip);
console.log(`RIP module: ${ripMod ? `${ripMod.name}+0x${(rip - ripMod.base).toString(16)}` : 'UNKNOWN'}`);
const exMod = findMod(exAddr);
console.log(`ExceptionAddress module: ${exMod ? `${exMod.name}+0x${(exAddr - exMod.base).toString(16)}` : 'UNKNOWN'}`);

const stackTop = u64(streams[3].rva + 4 + 0 * 48 + 24); // only for log
console.log('--- stack scan (return addresses -> modules) ---');
const stackBytes = target.stackSize;
let count = 0;
const moduleHit = {};
for (let off = 0; off + 8 <= stackBytes && count < 4096; off += 8) {
  const v = u64(target.stackRva + off);
  if (v === 0n) continue;
  const m = findMod(v);
  if (m) {
    count++;
    const short = m.name.split(/[\\/]/).pop();
    moduleHit[short] = (moduleHit[short] || 0) + 1;
    if (count <= 60) {
      const offsetInMod = v - m.base;
      console.log(`${off.toString().padStart(5)}  ${short}+0x${offsetInMod.toString(16)}`);
    }
  }
}
console.log('--- module histogram ---');
Object.entries(moduleHit).sort((a, b) => b[1] - a[1]).slice(0, 12).forEach(([n, c]) => console.log(`${c}\t${n}`));
