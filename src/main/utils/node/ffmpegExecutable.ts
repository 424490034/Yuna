// info 可执行文件类型识别
// info 通过文件头判断 Windows PE、macOS Mach-O、Linux ELF

import { promises as fs } from 'node:fs';

/** 匹配文件头 */
const matchesMagic = (magic: Buffer, expected: readonly number[]): boolean =>
  expected.every((value, index) => magic[index] === value);

/** 读取文件头 */
export const readFfmpegMagic = async (binaryPath: string): Promise<Buffer> => {
  const handle = await fs.open(binaryPath, 'r');
  try {
    const buffer = Buffer.alloc(8);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
};

/**
 * 判断文件头是否匹配当前平台的可执行格式
 * @param magic 文件头
 * @param platform 平台
 * @returns 是否匹配
 */
export const isExecutableMagic = (
  magic: Buffer,
  platform: NodeJS.Platform,
): boolean => {
  if (platform === 'win32') {
    return matchesMagic(magic, [0x4d, 0x5a]);
  }
  if (platform === 'darwin') {
    return (
      matchesMagic(magic, [0xfe, 0xed, 0xfa, 0xce]) ||
      matchesMagic(magic, [0xfe, 0xed, 0xfa, 0xcf]) ||
      matchesMagic(magic, [0xce, 0xfa, 0xed, 0xfe]) ||
      matchesMagic(magic, [0xcf, 0xfa, 0xed, 0xfe]) ||
      matchesMagic(magic, [0xca, 0xfe, 0xba, 0xbe]) ||
      matchesMagic(magic, [0xca, 0xfe, 0xba, 0xbf])
    );
  }
  if (platform === 'linux') {
    return matchesMagic(magic, [0x7f, 0x45, 0x4c, 0x46]);
  }
  return true;
};
