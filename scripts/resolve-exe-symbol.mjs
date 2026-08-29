// 解析指定 electron.exe 的导出表，定位 RVA 最近的导出符号（版本无关的通用工具）
// 用法: node scripts/resolve-exe-symbol.mjs <rva-hex> [exe-path]
import fs from 'node:fs';

const rva = BigInt(process.argv[2] || '0x0');
const exePath = process.argv[3] || 'node_modules/electron/dist/electron.exe';
const buf = fs.readFileSync(exePath);
const u16 = (o) => buf.readUInt16LE(o);
const u32 = (o) => buf.readUInt32LE(o);

const peOff = u32(0x3c);
const numSections = u16(peOff + 6);
const optSize = u16(peOff + 20);
const sectionsOff = peOff + 24 + optSize;
const sections = [];
for (let i = 0; i < numSections; i++) {
  const s = sectionsOff + i * 40;
  sections.push({
    name: buf.toString('ascii', s, s + 8).replace(/\0+$/, ''),
    vSize: u32(s + 8),
    vAddr: u32(s + 12),
    rawSize: u32(s + 16),
    rawPtr: u32(s + 20),
  });
}
const rvaToFile = (r) => {
  const sec = sections.find((s) => r >= BigInt(s.vAddr) && r < BigInt(s.vAddr + Math.max(s.vSize, s.rawSize)));
  return sec ? sec.rawPtr + Number(r - BigInt(sec.vAddr)) : null;
};

const optOff = peOff + 24;
const edRva = u32(optOff + 112);
const edOff = rvaToFile(BigInt(edRva));
const numNames = u32(edOff + 24);
const nameTableOff = rvaToFile(BigInt(u32(edOff + 32)));
const addrTableOff = rvaToFile(BigInt(u32(edOff + 28)));
const ordinalTableOff = rvaToFile(BigInt(u32(edOff + 36)));

const exports = [];
for (let i = 0; i < numNames; i++) {
  const nOff = rvaToFile(BigInt(u32(nameTableOff + i * 4)));
  let len = 0;
  while (buf[nOff + len] !== 0 && len < 300) len++;
  const name = buf.toString('ascii', nOff, nOff + len);
  const ord = u16(ordinalTableOff + i * 2);
  exports.push({ name, rva: BigInt(u32(addrTableOff + ord * 4)) });
}
exports.sort((a, b) => (a.rva < b.rva ? -1 : 1));

const sec = sections.find((s) => rva >= BigInt(s.vAddr) && rva < BigInt(s.vAddr + s.vSize));
let prev = null;
for (const e of exports) {
  if (e.rva <= rva) prev = e;
  else break;
}
console.log(`exe: ${exePath}`);
console.log(`section: ${sec ? sec.name : 'UNKNOWN'}`);
console.log(`prev export: ${prev ? `${prev.name} +0x${(rva - prev.rva).toString(16)}` : 'none'}`);
