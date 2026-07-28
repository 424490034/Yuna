// info exportService 单元测试
import {
  removeSpecialCharactersForFileName,
  getMessageTitle,
  messageToMarkdown,
  messagesToMarkdown,
  getExportState,
  setExportingState,
} from '../exportService';
import type { MessageExportView } from '../messageSelection';
import type { YuanMessagePart } from '../../../types/parts';

// info 测试用的消息工厂
function createTestMessage(
  overrides: Partial<MessageExportView> = {},
): MessageExportView {
  const content = overrides.content ?? 'Hello World';
  const parts = overrides.parts ?? [{ type: 'text', text: content } as YuanMessagePart];
  return {
    id: 'msg-1',
    role: 'assistant',
    createdAt: 1700000000000,
    ...overrides,
    content,
    parts,
  };
}

describe('exportService', () => {
  describe('removeSpecialCharactersForFileName', () => {
    it('应移除文件名中的非法字符', () => {
      expect(removeSpecialCharactersForFileName('test<file>.md')).toBe('testfile.md');
      expect(removeSpecialCharactersForFileName('test:file"name')).toBe('testfilename');
      expect(removeSpecialCharactersForFileName('test/file\\path')).toBe('testfilepath');
    });

    it('空字符串应返回默认值', () => {
      expect(removeSpecialCharactersForFileName('')).toBe('export');
      expect(removeSpecialCharactersForFileName('   ')).toBe('export');
    });

    it('正常文件名应保持不变', () => {
      expect(removeSpecialCharactersForFileName('我的消息导出.md')).toBe('我的消息导出.md');
    });
  });

  describe('getMessageTitle', () => {
    it('应从消息内容截取标题', () => {
      const msg = createTestMessage({
        parts: [{ type: 'text', text: '这是一段很长的消息内容用于测试标题截取功能' } as YuanMessagePart],
        content: '这是一段很长的消息内容用于测试标题截取功能',
      });
      const title = getMessageTitle(msg);
      expect(title).toBe('这是一段很长的消息内容用于测试标题截取功能'.slice(0, 30));
      expect(title.length).toBeLessThanOrEqual(30);
    });

    it('内容为空时降级为时间戳', () => {
      const msg = createTestMessage({
        parts: [],
        content: '',
        createdAt: new Date('2024-01-15T10:30:00').getTime(),
      });
      const title = getMessageTitle(msg);
      expect(title).toMatch(/^\d{12}$/);
    });

    it('换行符应被替换为空格', () => {
      const msg = createTestMessage({
        parts: [{ type: 'text', text: '第一行\n第二行' } as YuanMessagePart],
        content: '第一行\n第二行',
      });
      const title = getMessageTitle(msg);
      expect(title).not.toContain('\n');
    });
  });

  describe('messageToMarkdown', () => {
    it('应生成正确的 Markdown 格式', () => {
      const msg = createTestMessage({ role: 'user' });
      const md = messageToMarkdown(msg);
      expect(md).toContain('## User');
      expect(md).toContain('Hello World');
    });

    it('assistant 角色应显示正确的 header', () => {
      const msg = createTestMessage({ role: 'assistant' });
      const md = messageToMarkdown(msg);
      expect(md).toContain('## Assistant');
    });

    it('includeReasoning 选项应包含思维链', () => {
      const msg = createTestMessage({
        parts: [
          { type: 'reasoning', text: '我在思考...' } as YuanMessagePart,
          { type: 'text', text: '回答内容' } as YuanMessagePart,
        ],
        content: '回答内容',
      });
      const md = messageToMarkdown(msg, { includeReasoning: true });
      expect(md).toContain('我在思考...');
      expect(md).toContain('<details>');
      expect(md).toContain('回答内容');
    });

    it('不包含 includeReasoning 时应忽略思维链', () => {
      const msg = createTestMessage({
        parts: [
          { type: 'reasoning', text: '我在思考...' } as YuanMessagePart,
          { type: 'text', text: '回答内容' } as YuanMessagePart,
        ],
        content: '回答内容',
      });
      const md = messageToMarkdown(msg);
      expect(md).not.toContain('我在思考...');
      expect(md).toContain('回答内容');
    });
  });

  describe('messagesToMarkdown', () => {
    it('多条消息应以分隔线连接', () => {
      const messages = [
        createTestMessage({ id: '1', role: 'user', content: '问题' }),
        createTestMessage({ id: '2', role: 'assistant', content: '回答' }),
      ];
      const md = messagesToMarkdown(messages);
      expect(md).toContain('## User');
      expect(md).toContain('## Assistant');
      expect(md).toContain('---');
      expect(md).toContain('问题');
      expect(md).toContain('回答');
    });
  });

  describe('导出互斥锁', () => {
    afterEach(() => {
      setExportingState(false);
    });

    it('初始状态应为 false', () => {
      expect(getExportState()).toBe(false);
    });

    it('设置导出状态后应正确读取', () => {
      setExportingState(true);
      expect(getExportState()).toBe(true);
      setExportingState(false);
      expect(getExportState()).toBe(false);
    });
  });
});
