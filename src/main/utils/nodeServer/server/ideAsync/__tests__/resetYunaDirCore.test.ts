/**
 * resetYunaDirCore 测试：目录存在时备份后清空；不存在时返回 null 不建备份。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { backupAndClearYunaDir } from '../resetYunaDirCore';

/** 建立隔离临时根目录 */
function makeTempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'reset-yuna-core-'));
}

describe('backupAndClearYunaDir', () => {
  it('目录存在时整体备份并删除原目录', async () => {
    const root = makeTempRoot();
    const dataDir = path.join(root, '.yuna');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'agent.json'), '{"ok":true}', 'utf-8');
    fs.mkdirSync(path.join(dataDir, 'nested'), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'nested', 'memo.txt'), 'hi', 'utf-8');

    const backupPath = await backupAndClearYunaDir(dataDir);

    expect(backupPath).toBeTruthy();
    expect(backupPath!.startsWith(`${dataDir}.backup-`)).toBe(true);
    expect(fs.existsSync(dataDir)).toBe(false);
    // info 备份保留完整目录树内容
    expect(fs.readFileSync(path.join(backupPath!, 'agent.json'), 'utf-8')).toBe('{"ok":true}');
    expect(fs.readFileSync(path.join(backupPath!, 'nested', 'memo.txt'), 'utf-8')).toBe('hi');
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('目录不存在时返回 null 且不产生备份', async () => {
    const root = makeTempRoot();
    const missing = path.join(root, 'no-such-dir');
    const backupPath = await backupAndClearYunaDir(missing);
    expect(backupPath).toBeNull();
    expect(fs.readdirSync(root)).toEqual([]);
    fs.rmSync(root, { recursive: true, force: true });
  });
});

