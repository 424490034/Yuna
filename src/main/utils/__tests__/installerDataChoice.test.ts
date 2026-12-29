/**
 * @jest-environment node
 */
// info 安装器数据目录选择（yuna-data.ini）解析测试

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  decodeInstallerDataIni,
  parseInstallerDataChoice,
  readInstallerDataChoice,
} from '../installerDataChoice';

/** 编码 UTF-16LE INI（与 NSIS WriteINIStr 一致，带 BOM） */
function encodeIni(content: string): Buffer {
  return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(content, 'utf16le')]);
}

describe('installerDataChoice', () => {
  it('解析 system / yuna_database / custom 三种模式', () => {
    expect(parseInstallerDataChoice('[data]\nmode=system\n')).toEqual({ mode: 'system' });
    expect(parseInstallerDataChoice('[data]\nmode=yuna_database\n')).toEqual({
      mode: 'yuna_database',
    });
    const root = path.join(process.cwd(), 'custom-data-root');
    expect(
      parseInstallerDataChoice(`[data]\nmode=custom\nroot=${root}\n`),
    ).toEqual({ mode: 'custom', root });
  });

  it('custom 缺 root 或 root 非绝对路径时视为非法', () => {
    expect(parseInstallerDataChoice('[data]\nmode=custom\n')).toBeNull();
    expect(parseInstallerDataChoice('[data]\nmode=custom\nroot=relative-dir\n')).toBeNull();
  });

  it('缺 mode 或未知 mode 返回 null', () => {
    expect(parseInstallerDataChoice('[data]\nroot=C:\\x\n')).toBeNull();
    expect(parseInstallerDataChoice('[data]\nmode=unknown\n')).toBeNull();
  });

  it('非 data 小节的字段忽略', () => {
    expect(parseInstallerDataChoice('[other]\nmode=system\n')).toBeNull();
  });

  it('解码 UTF-16LE（带 BOM）与 UTF-8 INI', () => {
    expect(decodeInstallerDataIni(encodeIni('[data]\nmode=system\n'))).toContain('mode=system');
    expect(decodeInstallerDataIni(Buffer.from('\uFEFF[data]\nmode=system\n', 'utf8'))).toContain(
      'mode=system',
    );
  });

  it('readInstallerDataChoice 从安装目录读取 INI', () => {
    const execDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-installer-choice-'));
    try {
      fs.writeFileSync(
        path.join(execDir, 'yuna-data.ini'),
        encodeIni('[data]\nmode=system\n'),
      );
      expect(readInstallerDataChoice(execDir)).toEqual({ mode: 'system' });
    } finally {
      fs.rmSync(execDir, { recursive: true, force: true });
    }
  });

  it('安装目录没有 INI 时返回 null', () => {
    const execDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-installer-choice-'));
    try {
      expect(readInstallerDataChoice(execDir)).toBeNull();
    } finally {
      fs.rmSync(execDir, { recursive: true, force: true });
    }
  });
});
