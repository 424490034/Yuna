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

    it('追加内容落盘到 sanitize 后的分层路径（按定时/阈值合批异步写）', async () => {
      const appender = createTranscriptAppender(tmpRoot, (file, chunk) => {
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, chunk, { flag: 'a', encoding: 'utf8' });
      });
      appender('thread/x 1', 'ta-1', '第一段');
      appender('thread/x 1', 'ta-1', '\n[tool] Read {"p":"a.ts"}\n');
      await appender.flush('thread/x 1', 'ta-1');
      const file = getAgentTranscriptPath(tmpRoot, 'thread/x 1', 'ta-1');
      expect(file).toContain('thread_x_1');
      const content = readFileSync(file!, 'utf8');
      expect(content).toBe('第一段\n[tool] Read {"p":"a.ts"}\n');
    });

    it('storeDir 为 null 时静默跳过', () => {
      const writes: Array<[string, string]> = [];
      const appender = createTranscriptAppender(null, (file, chunk) => {
        writes.push([file, chunk]);
      });
      expect(() => appender('t', 'a', 'x')).not.toThrow();
      expect(writes).toHaveLength(0);
    });

    it('写盘异常告警不抛出，且保留缓冲待下次重试', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      let fail = true;
      const written: string[] = [];
      const appender = createTranscriptAppender(tmpRoot, (file, chunk) => {
        if (fail) {
          throw new Error('disk full');
        }
        written.push(chunk);
      });
      expect(() => appender('t', 'a', 'x')).not.toThrow();
      await appender.flush();
      expect(warnSpy).toHaveBeenCalled();
      expect(written).toHaveLength(0);
      // 磁盘恢复后再次冲刷，之前保留的缓冲应补写
      fail = false;
      appender('t', 'a', 'y');
      await appender.flush();
      expect(written).toEqual(['xy']);
      // 默认定时冲刷：等待批处理窗口到期后应自动写出
      const autoWritten: string[] = [];
      const auto = createTranscriptAppender(tmpRoot, (file, chunk) => {
        autoWritten.push(chunk);
      }, { flushIntervalMs: 10 });
      auto('t2', 'a2', 'z');
      expect(autoWritten).toHaveLength(0);
      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(autoWritten).toEqual(['z']);
      warnSpy.mockRestore();
    });

    it('同一文件多次追加按顺序合并为一次写盘，并按阈值触发立即冲刷', async () => {
      const writes: Array<string> = [];
      const appender = createTranscriptAppender(tmpRoot, (file, chunk) => {
        writes.push(chunk);
      }, { flushThresholdChars: 3 });
      appender('t', 'a', '1');
      appender('t', 'a', '2');
      appender('t', 'a', '3');
      await appender.flush();
      expect(writes).toEqual(['123']);
      // 不同 agent 各自独立成批
      appender('t', 'a', 'A');
      appender('t', 'b', 'B');
      await appender.flush();
      expect(writes.join('')).toBe('123AB');
    });
  });
});
