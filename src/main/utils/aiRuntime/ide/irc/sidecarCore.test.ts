import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { getAgentTranscriptPath } from '../chat/subAgentTranscriptCore';
import { cleanStaleSidecar, readSidecar, sidecarPaths, writeSidecar } from './sidecarCore';

describe('sidecarCore', () => {
  let dir = '';

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-sidecar-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('sidecarPaths：同目录 md + json 配对', () => {
    const paths = sidecarPaths('D:/artifacts/t1', 'agent-1');
    expect(paths.md).toBe(path.join('D:/artifacts/t1', 'agent-1.md'));
    expect(paths.json).toBe(path.join('D:/artifacts/t1', 'agent-1.json'));
  });

  it('writeSidecar：写入 md + json（目录懒创建）', async () => {
    const target = path.join(dir, 'nested', 't1');
    const result = await writeSidecar(target, 'agent-1', { md: '# 产物', json: { ok: true } });
    expect(result.wroteJson).toBe(true);
    expect(fs.readFileSync(result.md, 'utf-8')).toBe('# 产物');
    expect(JSON.parse(fs.readFileSync(result.json, 'utf-8'))).toEqual({ ok: true });
  });

  it('本轮无 json 时清除旧 json', async () => {
    await writeSidecar(dir, 'agent-1', { md: 'a', json: { v: 1 } });
    const paths = sidecarPaths(dir, 'agent-1');
    expect(fs.existsSync(paths.json)).toBe(true);
    const result = await writeSidecar(dir, 'agent-1', { md: 'b' });
    expect(result.wroteJson).toBe(false);
    expect(fs.existsSync(paths.json)).toBe(false);
    expect(fs.readFileSync(paths.md, 'utf-8')).toBe('b');
  });

  it('结果 sidecar 与 transcript 路径不冲突', () => {
    const storeDir = 'D:/store';
    const transcript = getAgentTranscriptPath(storeDir, 't1', 'agent-1');
    const result = sidecarPaths(path.join(storeDir, 'subagent_transcripts', 't1'), 'agent-1');
    expect(result.md).not.toBe(transcript);
    expect(result.md.endsWith('agent-1.md')).toBe(true);
    expect(transcript?.endsWith('agent-1.transcript.md')).toBe(true);
  });

  it('cleanStaleSidecar：缺失静默', async () => {
    await expect(cleanStaleSidecar(dir, 'ghost')).resolves.toBeUndefined();
  });

  it('readSidecar：write 后可跨实例读回 md + json', async () => {
    const written = await writeSidecar(dir, 'agent-1', { md: '# 产物', json: { ok: true } });
    const snapshot = await readSidecar(dir, 'agent-1');
    expect(snapshot?.paths).toEqual({ md: written.md, json: written.json });
    expect(snapshot?.md).toBe('# 产物');
    expect(snapshot?.json).toEqual({ ok: true });
  });

  it('readSidecar：仅 md 或 json 损坏时仍返回正文', async () => {
    await writeSidecar(dir, 'agent-1', { md: 'plain', json: { v: 1 } });
    const paths = sidecarPaths(dir, 'agent-1');
    fs.writeFileSync(paths.json, '{broken', 'utf-8');
    expect(await readSidecar(dir, 'agent-1')).toEqual({ paths, md: 'plain' });
  });

  it('readSidecar：产物缺失返回 undefined', async () => {
    await expect(readSidecar(dir, 'ghost')).resolves.toBeUndefined();
  });
});
