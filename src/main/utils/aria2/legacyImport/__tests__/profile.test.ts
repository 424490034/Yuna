import { rm } from 'node:fs/promises';
import path from 'node:path';
import {
  authorizeLegacySource,
  probeLegacySource,
  readLegacyFile,
} from '../profile';
import { createTestProfile } from './helpers/fixtures';

describe('旧版 profile 识别', () => {
  let cleanup: () => Promise<void> = async () => undefined;

  afterEach(async () => {
    await cleanup();
  });

  it('识别 profile 并读取固定文件', async () => {
    const profile = await createTestProfile({ session: 'http://a/1\n' });
    cleanup = profile.cleanup;
    const source = await authorizeLegacySource(profile.root);
    await probeLegacySource(source);
    const file = await readLegacyFile(source, 'download.session');
    expect(file?.bytes.toString('utf8')).toBe('http://a/1\n');
    expect(file?.digest).toHaveLength(64);
  });

  it('拒绝缺失必需文件的目录', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    await rm(path.join(profile.root, 'system.json'));
    const source = await authorizeLegacySource(profile.root);
    await expect(probeLegacySource(source)).rejects.toThrow(
      'legacyImport.invalidSource',
    );
  });

  it('拒绝目录逃逸与绝对路径', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    const source = await authorizeLegacySource(profile.root);
    await expect(readLegacyFile(source, '../user.json')).rejects.toThrow(
      'legacyImport.unsafeSource',
    );
    await expect(
      readLegacyFile(source, path.join(profile.root, 'user.json')),
    ).rejects.toThrow('legacyImport.unsafeSource');
  });

  it('来源目录身份变化后拒绝读取', async () => {
    const profile = await createTestProfile();
    cleanup = profile.cleanup;
    const source = await authorizeLegacySource(profile.root);
    const changed = { ...source, identity: '0:0' };
    await expect(readLegacyFile(changed, 'user.json')).rejects.toThrow(
      'legacyImport.changedSource',
    );
  });
});
