import { mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  sanitizeTranscriptFilePart,
  transcriptRootDir,
  getAgentTranscriptPath,
  truncateToolCallArgs,
  transcriptChunkToText,
  createTranscriptAppender,
} from '../subAgentTranscriptCore';

describe('subAgentTranscriptCore', () => {
  describe('sanitizeTranscriptFilePart', () => {
    it('非法字符替换为下划线', () => {
      expect(sanitizeTranscriptFilePart('thread-1/a b')).toBe('thread-1_a_b');
    });
    it('超长截断到 120', () => {
      expect(sanitizeTranscriptFilePart('x'.repeat(200)).length).toBe(120);
    });
  });

  describe('transcriptRootDir', () => {
    it('storeDir 为空返回 null', () => {
      expect(transcriptRootDir(null)).toBeNull();
      expect(transcriptRootDir('')).toBeNull();
    });
    it('storeDir 拼接 subagent_transcripts 子目录', () => {
      expect(transcriptRootDir('D:/data/store')).toBe('D:/data/store/subagent_transcripts');
    });
  });

  describe('getAgentTranscriptPath', () => {
    it('按 threadId/agentId 分层，扩展名 .transcript.md', () => {
      expect(getAgentTranscriptPath('D:/store', 't1', 'ta-2')).toBe(
        'D:/store/subagent_transcripts/t1/ta-2.transcript.md',
      );
    });
    it('storeDir 缺失返回 null', () => {
      expect(getAgentTranscriptPath(null, 't1', 'a1')).toBeNull();
    });
  });

  describe('truncateToolCallArgs', () => {
    it('不超限原样返回', () => {
      expect(truncateToolCallArgs('{"a":1}')).toBe('{"a":1}');
    });
    it('超限截断到 200', () => {
      expect(truncateToolCallArgs('y'.repeat(300)).length).toBe(200);
    });
  });

  describe('transcriptChunkToText', () => {
    it('text/thinking 原文透传', () => {
      expect(transcriptChunkToText({ kind: 'text', text: '你好' })).toBe('你好');
      expect(transcriptChunkToText({ kind: 'thinking', text: '思考' })).toBe('思考');
    });
    it('tool-call 格式化为 [tool] 名 + args', () => {
      expect(transcriptChunkToText({ kind: 'tool-call', name: 'Read', argsJson: '{"p":"a.ts"}' })).toBe(
        '\n[tool] Read {"p":"a.ts"}\n',
      );
    });
    it('tool-result 只记名与 success 标志', () => {
      expect(transcriptChunkToText({ kind: 'tool-result', name: 'Read', success: true })).toBe(
        '\n[result] Read success=true\n',
      );
    });
  });

  describe('createTranscriptAppender', () => {
    const tmpRoot = path.join(os.tmpdir(), `yuna-transcript-test-${process.pid}`);
    beforeEach(() => {
      rmSync(tmpRoot, { recursive: true, force: true });
    });
    afterAll(() => {
      rmSync(tmpRoot, { recursive: true, force: true });
    });

    it('空 chunk 跳过写盘', () => {
      const writes: Array<[string, string]> = [];
      const appender = createTranscriptAppender(tmpRoot, (file, chunk) => {
        writes.push([file, chunk]);
      });
      appender('t1', 'a1', '');
      expect(writes).toHaveLength(0);
    });

    it('追加内容落盘到 sanitize 后的分层路径', () => {
      const appender = createTranscriptAppender(tmpRoot, (file, chunk) => {
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, chunk, { flag: 'a', encoding: 'utf8' });
      });
      appender('thread/x 1', 'ta-1', '第一段');
      appender('thread/x 1', 'ta-1', '\n[tool] Read {"p":"a.ts"}\n');
      const file = getAgentTranscriptPath(tmpRoot, 'thread/x 1', 'ta-1');
      expect(file).toContain('thread_x_1');
      const content = readFileSync(file!, 'utf8');
      expect(content).toBe('第一段\n[tool] Read {"p":"a.ts"}\n');
    });

    it('storeDir 为 null 时静默跳过', () => {
      const appender = createTranscriptAppender(null, () => {
        throw new Error('不应被调用');
      });
      expect(() => appender('t', 'a', 'x')).not.toThrow();
    });

    it('写盘异常告警不抛出', () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const appender = createTranscriptAppender(tmpRoot, () => {
        throw new Error('disk full');
      });
      expect(() => appender('t', 'a', 'x')).not.toThrow();
      expect(warnSpy).toHaveBeenCalled();
      warnSpy.mockRestore();
    });
  });
});
