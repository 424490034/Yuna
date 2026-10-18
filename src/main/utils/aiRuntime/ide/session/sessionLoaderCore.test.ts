import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { loadSessionMessagesReadOnly, visitEntriesFromFileStream } from './sessionLoaderCore';
import { writeSessionFile } from './sessionJsonlCore';

describe('sessionLoaderCore', () => {
  let dir = '';
  let file = '';

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-session-loader-'));
    file = path.join(dir, 'thread.jsonl');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('流式读取按序 visit（header 剥离、坏行跳过）', async () => {
    await writeSessionFile(file, { threadId: 't', workspaceKey: 'w', title: 'x', createdAt: 1 }, [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
    ]);
    fs.appendFileSync(file, 'not-json\n');
    fs.appendFileSync(file, `${JSON.stringify({ id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' })}\n`);
    const seen: string[] = [];
    await visitEntriesFromFileStream(file, (entry) => seen.push(entry.id));
    expect(seen).toEqual(['m1', 'm2']);
  });

  it('loadSessionMessagesReadOnly：派生当前视图消息', async () => {
    await writeSessionFile(file, { threadId: 't', workspaceKey: 'w', title: 'x', createdAt: 1 }, [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' },
    ]);
    const messages = await loadSessionMessagesReadOnly(file);
    expect(messages.map((m) => m.content)).toEqual(['a', 'b']);
  });

  it('loadSessionMessagesReadOnly：文件缺失返回空数组', async () => {
    const messages = await loadSessionMessagesReadOnly(path.join(dir, 'missing.jsonl'));
    expect(messages).toEqual([]);
  });
});
