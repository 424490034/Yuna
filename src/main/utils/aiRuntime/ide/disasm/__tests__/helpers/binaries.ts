/** 构造最小 64 位小端 ELF 头 */
export function minimalElf(): Buffer {
  const buffer = Buffer.alloc(64);
  buffer[0] = 0x7f;
  buffer[1] = 0x45;
  buffer[2] = 0x4c;
  buffer[3] = 0x46;
  buffer[4] = 2;
  buffer[5] = 1;
  buffer[6] = 1;
  buffer.writeUInt16LE(2, 16);
  buffer.writeUInt16LE(62, 18);
  buffer.writeUInt32LE(1, 20);
  buffer.writeBigUInt64LE(0x401000n, 24);
  buffer.writeBigUInt64LE(0n, 32);
  buffer.writeBigUInt64LE(0n, 40);
  buffer.writeUInt32LE(0, 48);
  buffer.writeUInt16LE(64, 52);
  buffer.writeUInt16LE(56, 54);
  buffer.writeUInt16LE(0, 56);
  buffer.writeUInt16LE(64, 58);
  buffer.writeUInt16LE(0, 60);
  buffer.writeUInt16LE(0, 62);
  return buffer;
}

/** 构造最小 PE32 可执行文件 */
export function minimalPe(): Buffer {
  const peoff = 0x40;
  const optionalSize = 96;
  const buffer = Buffer.alloc(peoff + 24 + optionalSize);
  buffer[0] = 0x4d;
  buffer[1] = 0x5a;
  buffer.writeUInt32LE(peoff, 60);
  buffer.writeUInt32LE(0x4550, peoff);
  buffer.writeUInt16LE(0x8664, peoff + 4);
  buffer.writeUInt16LE(0, peoff + 6);
  buffer.writeUInt16LE(optionalSize, peoff + 20);
  buffer.writeUInt16LE(0x2, peoff + 22);
  const optional = peoff + 24;
  buffer.writeUInt16LE(0x10b, optional);
  buffer.writeUInt32LE(0x1000, optional + 16);
  buffer.writeUInt32LE(0x400000, optional + 28);
  buffer.writeUInt32LE(0x5000, optional + 56);
  buffer.writeUInt16LE(3, optional + 68);
  return buffer;
}

/** 构造最小 64 位小端 Mach-O 头 */
export function minimalMachO(): Buffer {
  const buffer = Buffer.alloc(32);
  buffer.writeUInt32BE(0xcffaedfe, 0);
  buffer.writeUInt32LE(0x01000007, 4);
  buffer.writeUInt32LE(3, 8);
  buffer.writeUInt32LE(2, 12);
  buffer.writeUInt32LE(0, 16);
  buffer.writeUInt32LE(0, 20);
  buffer.writeUInt32LE(0, 24);
  return buffer;
}

/** 构造最小 fat Mach-O 头与切片表 */
export function minimalFatMachO(): Buffer {
  const sliceOffset = 4096;
  const secondOffset = 8192;
  const sliceSize = 64;
  const buffer = Buffer.alloc(secondOffset + sliceSize);
  buffer.writeUInt32BE(0xcafebabe, 0);
  buffer.writeUInt32BE(2, 4);
  buffer.writeUInt32BE(0x01000007, 8);
  buffer.writeUInt32BE(3, 12);
  buffer.writeUInt32BE(sliceOffset, 16);
  buffer.writeUInt32BE(sliceSize, 20);
  buffer.writeUInt32BE(0x0100000c, 28);
  buffer.writeUInt32BE(0, 32);
  buffer.writeUInt32BE(secondOffset, 36);
  buffer.writeUInt32BE(sliceSize, 40);
  minimalMachO().copy(buffer, sliceOffset);
  minimalMachO().copy(buffer, secondOffset);
  return buffer;
}
