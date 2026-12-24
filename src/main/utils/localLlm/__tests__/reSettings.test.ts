/**
 * RE 设置存储测试：默认值、读写与轮数规范化。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defaultReSettings, readReSettings, writeReSettings } from '../reSettings';

describe('reSettings', () => {
  it('读取默认值并规范化写入的轮数', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 're-settings-'));
    try {
      expect(await readReSettings(root)).toEqual(defaultReSettings());
      const saved = await writeReSettings(root, {
        kitDir: '  C:\\kit  ',
        maxToolRounds: 999,
        modelId: '  model-a ',
        skills: false,
        skillsDir: '  C:\\skills  ',
        poolModelIds: [' m1 ', 'm2', 42 as unknown as string],
      });
      expect(saved).toEqual({
        kitDir: 'C:\\kit',
        maxToolRounds: 64,
        modelId: 'model-a',
        cloneMaxToolRounds: 400,
        skills: false,
        skillsDir: 'C:\\skills',
        poolModelIds: ['m1', 'm2'],
      });
      expect(await readReSettings(root)).toEqual(saved);
      const low = await writeReSettings(root, { kitDir: '', maxToolRounds: 0, modelId: '', skills: true, skillsDir: '' });
      expect(low.maxToolRounds).toBe(1);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
