import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildWebContext, formatWebContextBlock } from '../webContext';

describe('webContext 联网预搜索上下文', () => {
  it('空关键词直接返回空结果不发起搜索', async () => {
    const out = await buildWebContext(os.tmpdir(), '   ');
    expect(out.context).toBeNull();
    expect(out.sources).toEqual([]);
  });

  it('格式化资料块包含标题、链接与摘要', () => {
    const block = formatWebContextBlock('q', [{ title: 'T1', url: 'https://a.example', snippet: 'S1' }]);
    expect(block).toContain('T1');
    expect(block).toContain('https://a.example');
    expect(block).toContain('S1');
  });

  it('Brave 提供方未配置密钥时返回明确中文错误', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'webctx-'));
    try {
      const { writeWebSettings } = await import('../webSettingsStore');
      await writeWebSettings(dir, { enabled: true, provider: 'brave', searxngUrl: '', allowLocal: false, braveKey: '' });
      const out = await buildWebContext(dir, 'test');
      expect(out.context).toBeNull();
      expect(out.error).toContain('Brave');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
