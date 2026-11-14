import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  parseSessionEntries,
  recoverTextSessionIdentity,
} from '../sessionIdentity';

/** 生成磁力链接 */
const magnet = (hash: string) => `magnet:?xt=urn:btih:${hash}&dn=test`;

/** 生成文本会话 */
const sessionText = (entries: Array<{ source: string; gid?: string }>) =>
  `${entries
    .map((entry) =>
      [entry.source, entry.gid ? ` gid=${entry.gid}` : '', ' dir=/downloads']
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n\n')}\n`;

describe('recoverTextSessionIdentity', () => {
  it('为缺失 GID 的磁力任务生成稳定身份', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'aria2-session-'));
    const path = join(dir, 'download.session');
    const text = sessionText([{ source: magnet('a'.repeat(40)) }]);
    await writeFile(path, text, 'utf8');

    const first = await recoverTextSessionIdentity(path, 'one');
    expect(first?.changed).toBe(true);
    expect(first?.backupPath && existsSync(first.backupPath)).toBe(true);
    const firstGid = parseSessionEntries(await readFile(path, 'utf8'))[0].gid;
    expect(firstGid).toMatch(/^[0-9a-f]{16}$/);

    // 重新写入无 GID 的会话，再次恢复应得到相同身份
    await writeFile(path, text, 'utf8');
    await recoverTextSessionIdentity(path, 'two');
    const secondGid = parseSessionEntries(await readFile(path, 'utf8'))[0].gid;
    expect(secondGid).toBe(firstGid);
  });

  it('修复重复 GID', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'aria2-session-'));
    const path = join(dir, 'download.session');
    const duplicate = '0123456789abcdef';
    await writeFile(
      path,
      sessionText([
        { source: magnet('b'.repeat(40)), gid: duplicate },
        { source: magnet('c'.repeat(40)), gid: duplicate },
      ]),
      'utf8',
    );

    const result = await recoverTextSessionIdentity(path, 'dup');
    expect(result?.changed).toBe(true);
    expect(result?.duplicateGids).toContain(duplicate);
    const entries = parseSessionEntries(await readFile(path, 'utf8'));
    expect(entries[0].gid).toBe(duplicate);
    expect(entries[1].gid).not.toBe(duplicate);
    expect(entries[1].gid).toMatch(/^[0-9a-f]{16}$/);
  });

  it('无需修复时不写备份', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'aria2-session-'));
    const path = join(dir, 'download.session');
    await writeFile(
      path,
      sessionText([
        { source: magnet('d'.repeat(40)), gid: 'fedcba9876543210' },
      ]),
      'utf8',
    );

    const result = await recoverTextSessionIdentity(path, 'clean');
    expect(result?.changed).toBe(false);
    expect(result?.backupPath).toBeNull();
    expect(existsSync(`${path}.identity-clean.bak`)).toBe(false);
  });

  it('文件不存在时返回 null', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'aria2-session-'));
    await expect(
      recoverTextSessionIdentity(join(dir, 'missing.session')),
    ).resolves.toBeNull();
  });
});

