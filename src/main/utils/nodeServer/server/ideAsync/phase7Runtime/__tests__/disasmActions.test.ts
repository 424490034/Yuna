/** @jest-environment node */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { dispatchPhase7Runtime } from '../core';

const DISABLED_SETTINGS = { 'disassembler.backend': 'none' };

describe('disasm 域', () => {
  let root = '';

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'phase7-disasm-'));
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('status/health 返回后端选择与空单元', async () => {
    const status = await dispatchPhase7Runtime({
      domain: 'disasm',
      action: 'status',
      payload: { settings: DISABLED_SETTINGS, storeRoot: path.join(root, 'data') },
    });
    expect(status.ok).toBe(true);
    if (!status.ok) {
      throw new Error(status.error);
    }
    expect(status.data).toMatchObject({ domain: 'disasm', backend: null, choice: 'none', openCount: 0 });
    const health = await dispatchPhase7Runtime({
      domain: 'disasm',
      action: 'health',
      payload: { settings: DISABLED_SETTINGS, storeRoot: path.join(root, 'data') },
    });
    expect(health.ok).toBe(true);
  });

  it('prelude 返回 dsm 命名空间源码', async () => {
    const response = await dispatchPhase7Runtime({ domain: 'disasm', action: 'prelude' });
    expect(response.ok).toBe(true);
    if (!response.ok) {
      throw new Error(response.error);
    }
    const data = response.data as Record<string, unknown>;
    expect(String(data.javascript)).toContain('scope.dsm');
    expect(String(data.python)).toContain('_make_dsm');
  });

  it('禁用时 open 明确返回 disabled', async () => {
    const db = path.join(root, 'sample.i64');
    fs.writeFileSync(db, 'db');
    const response = await dispatchPhase7Runtime({
      domain: 'disasm',
      action: 'open',
      payload: { settings: DISABLED_SETTINGS, storeRoot: path.join(root, 'data'), path: db },
    });
    expect(response).toMatchObject({ ok: false, code: 'disabled' });
    if (!response.ok) {
      expect(response.error).toContain('disassembler.backend');
    }
  });

  it('裸二进制 read 返回元数据', async () => {
    const elf = Buffer.alloc(64);
    elf[0] = 0x7f;
    elf[1] = 0x45;
    elf[2] = 0x4c;
    elf[3] = 0x46;
    elf[4] = 2;
    elf[5] = 1;
    elf[6] = 1;
    elf.writeUInt16LE(2, 16);
    elf.writeUInt16LE(62, 18);
    elf.writeUInt32LE(1, 20);
    elf.writeUInt16LE(64, 52);
    elf.writeUInt16LE(56, 54);
    elf.writeUInt16LE(64, 58);
    const file = path.join(root, 'sample.elf');
    fs.writeFileSync(file, elf);
    const response = await dispatchPhase7Runtime({
      domain: 'disasm',
      action: 'read',
      payload: {
        settings: DISABLED_SETTINGS,
        storeRoot: path.join(root, 'data'),
        path: file,
      },
    });
    expect(response.ok).toBe(true);
    if (!response.ok) {
      throw new Error(response.error);
    }
    expect(String((response.data as Record<string, unknown>).text)).toContain(
      'ELF 64-bit little-endian',
    );
  });

  it('未知动作返回 unknown-action', async () => {
    const response = await dispatchPhase7Runtime({ domain: 'disasm', action: 'nope' });
    expect(response).toMatchObject({ ok: false, code: 'unknown-action' });
  });
});
