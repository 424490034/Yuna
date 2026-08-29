// info Minidump 轻量分析工具：解析异常 + 模块列表 + 崩溃线程栈扫描（返回地址 → 模块!基址+偏移）
// info 背景：主进程 native crash（exit 4294930435 / 0xC0000005 @ 0x0），无 cdb/windbg 环境下的取证手段
// info 用法: node scripts/analyze-dump.mjs <path.dmp>
import fs from 'node:fs';
import path from 'node:path';

const dumpPath = process.argv[2];
if (!dumpPath) {
  console.error('usage: node scripts/analyze-dump.mjs <dump.dmp>');
  process.exit(1);
}
const buf = fs.readFileSync(dumpPath);

// info minidump 头：Signature(4) Version(4) NumberOfStreams(4) StreamDirectoryRva(4)
const numStreams = buf.readUInt32LE(8);
const dirRva = buf.readUInt32LE(12);

const streams = {}; // info type -> { size, rva }
for (let i = 0; i < numStreams; i++) {
  const off = dirRva + i * 12;
  const type = buf.readUInt32LE(off);
  const dataSize = buf.readUInt32LE(off + 4);
  const rva = buf.readUInt32LE(off + 8);
  streams[type] = { size: dataSize, rva };
}

// info ---------- ModuleListStream(4)：模块基址/大小/路径 ----------
const modules = [];
if (streams[4]) {
  const { rva } = streams[4];
  const count = buf.readUInt32LE(rva);
  for (let i = 0; i < count; i++) {
    // info MINIDUMP_MODULE（x64）= 108 字节：BaseOfImage(8) SizeOfImage(4) CheckSum(4)
    // info TimeDateStamp(4) ModuleNameRva(4) VS_FIXEDFILEINFO(52) CvRecord(8) MiscRecord(8) Reserved0(8) Reserved1(8)
    const mOff = rva + 4 + i * 108;
    const baseOfImage = buf.readBigUInt64LE(mOff);
    const sizeOfImage = buf.readUInt32LE(mOff + 8);
    const nameRva = buf.readUInt32LE(mOff + 20);
    const nameLen = buf.readUInt32LE(nameRva);
    const name = buf.toString('utf16le', nameRva + 4, nameRva + 4 + nameLen);
    modules.push({ base: baseOfImage, size: sizeOfImage, name: path.basename(name) });
  }
  console.log(`模块数: ${count}`);
}

// info ---------- ExceptionStream(6)：异常码与崩溃线程 ----------
let crashTid = -1;
if (streams[6]) {
  const { rva } = streams[6];
  crashTid = buf.readUInt32LE(rva);
  const code = buf.readBigUInt64LE(rva + 8);
  const addr = buf.readBigUInt64LE(rva + 16);
  console.log(`崩溃线程: ${crashTid}  ExceptionCode=0x${code.toString(16)}  ExceptionAddress=0x${addr.toString(16)}`);
}

// info ---------- ThreadListStream(3)：线程栈内存范围 ----------
const threads = [];
if (streams[3]) {
  const { rva } = streams[3];
  const count = buf.readUInt32LE(rva);
  for (let i = 0; i < count; i++) {
    // info MINIDUMP_THREAD = 48 字节：Id(4) SuspendCount(4) PriorityClass(4) Priority(4)
    // info Teb(8) Stack{StartOfMemoryRange(8) DataSize(4) Rva(4)} ThreadContext{DataSize(4) Rva(4)}
    const tOff = rva + 4 + i * 48;
    const tid = buf.readUInt32LE(tOff);
    const stackStart = buf.readBigUInt64LE(tOff + 24);
    const stackSize = buf.readUInt32LE(tOff + 32);
    const stackRva = buf.readUInt32LE(tOff + 36);
    threads.push({ tid, stackStart, stackSize, stackRva });
  }
}

const crashThread = threads.find((t) => t.tid === crashTid);
if (!crashThread) {
  console.error('未找到崩溃线程栈');
  process.exit(1);
}

// info 崩溃线程栈内存直接内嵌在 Thread stream 的 stackRva 处（无需再查 Memory 流）
const stackBegin = crashThread.stackRva;
const stackEnd = crashThread.stackRva + crashThread.stackSize;
const stackBaseAddr = crashThread.stackStart; // info 栈内存起始虚拟地址（低地址端）

// info 在栈上扫描疑似返回地址（落入模块可执行范围内），从高地址到低地址输出（近似调用栈，从早到晚）
const hits = [];
for (let off = stackEnd - 8; off >= stackBegin; off -= 8) {
  const v = buf.readBigUInt64LE(off);
  if (v < 0x10000n) continue;
  for (const m of modules) {
    if (v >= m.base && v < m.base + BigInt(m.size)) {
      hits.push({
        addr: stackBaseAddr + BigInt(off - stackBegin),
        mod: m.name,
        offset: `0x${(v - m.base).toString(16)}`,
      });
      break;
    }
  }
  if (hits.length > 200) break;
}

console.log(`\n崩溃线程栈上的模块内返回地址（近似调用栈，地址从小到大 = 从新到旧）:`);
for (const h of hits.slice(0, 60).reverse()) {
  console.log(`  ${h.mod} + ${h.offset}  (stack 0x${h.addr.toString(16)})`);
}
