// info TranslateHistoryService 测试
import { translateHistoryService, TranslateHistoryService, TranslateHistoryItem } from '../TranslateHistoryService';

// info mock Electron app
const mockAppPath = 'C:\\mock-user-data';
jest.mock('electron', () => ({
  app: {
    getPath: jest.fn(() => mockAppPath),
  },
}));

// info mock fs/promises
const mockRecords: TranslateHistoryItem[] = [];
const mockReadFile = jest.fn();
const mockWriteFile = jest.fn();
const mockMkdir = jest.fn();

jest.mock('fs/promises', () => ({
  readFile: (...args: unknown[]) => mockReadFile(...args),
  writeFile: (...args: unknown[]) => mockWriteFile(...args),
  mkdir: (...args: unknown[]) => mockMkdir(...args),
}));

// info mock fs
const mockExistsSync = jest.fn();
jest.mock('fs', () => ({
  existsSync: (...args: unknown[]) => mockExistsSync(...args),
}));

// info mock uuid
jest.mock('uuid', () => ({
  v4: jest.fn(() => 'mock-uuid-12345'),
}));

// info mock logger
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockRecords.length = 0;
  mockReadFile.mockReset();
  mockWriteFile.mockReset();
  mockMkdir.mockReset();
  mockExistsSync.mockReset();

  // info 默认：文件存在，内容为空数组
  mockExistsSync.mockReturnValue(true);
  mockReadFile.mockResolvedValue(JSON.stringify([]));
});

describe('TranslateHistoryService', () => {
  let service: TranslateHistoryService;

  beforeEach(() => {
    service = new TranslateHistoryService();
  });

  describe('list', () => {
    it('文件存在时返回解析后的记录列表', async () => {
      const mockData = [
        { id: '1', sourceText: 'Hello', targetText: '你好', sourceLanguage: 'en-us', targetLanguage: 'zh-cn', createdAt: '2024-01-01T00:00:00Z' },
      ];
      mockReadFile.mockResolvedValueOnce(JSON.stringify(mockData));

      const result = await service.list();

      expect(result).toEqual(mockData);
      expect(mockReadFile).toHaveBeenCalledTimes(1);
    });

    it('文件不存在时返回空数组', async () => {
      mockExistsSync.mockReturnValue(false);
      mockReadFile.mockRejectedValueOnce(new Error('ENOENT'));

      const result = await service.list();

      expect(result).toEqual([]);
    });

    it('JSON 解析失败时返回空数组', async () => {
      mockReadFile.mockResolvedValueOnce('invalid json');

      const result = await service.list();

      expect(result).toEqual([]);
    });

    it('缓存生效时直接返回缓存', async () => {
      const mockData = [
        { id: '1', sourceText: 'Hi', targetText: '嗨', sourceLanguage: 'en-us', targetLanguage: 'zh-cn', createdAt: '2024-01-01T00:00:00Z' },
      ];
      mockReadFile.mockResolvedValueOnce(JSON.stringify(mockData));

      const first = await service.list();
      const second = await service.list();

      expect(first).toEqual(mockData);
      expect(second).toEqual(mockData);
      expect(mockReadFile).toHaveBeenCalledTimes(1);
    });
  });

  describe('add', () => {
    it('添加记录并返回新记录', async () => {
      const result = await service.add({
        sourceText: 'Hello',
        targetText: '你好',
        sourceLanguage: 'en-us',
        targetLanguage: 'zh-cn',
      });

      expect(result.id).toBe('mock-uuid-12345');
      expect(result.sourceText).toBe('Hello');
      expect(result.targetText).toBe('你好');
      expect(result.createdAt).toBeDefined();
      expect(mockWriteFile).toHaveBeenCalledTimes(1);
    });

    it('超过 200 条时删除最旧的记录', async () => {
      const existingRecords: TranslateHistoryItem[] = [];
      for (let i = 0; i < 200; i++) {
        existingRecords.push({
          id: `old-${i}`,
          sourceText: `Text ${i}`,
          targetText: `译文 ${i}`,
          sourceLanguage: 'en-us',
          targetLanguage: 'zh-cn',
          createdAt: `2024-01-${String(i + 1).padStart(2, '0')}T00:00:00Z`,
        });
      }
      mockReadFile.mockResolvedValueOnce(JSON.stringify(existingRecords));

      const result = await service.add({
        sourceText: 'New text',
        targetText: '新文本',
        sourceLanguage: 'en-us',
        targetLanguage: 'zh-cn',
      });

      const allRecords = await service.list();
      expect(allRecords.length).toBe(200);
      expect(allRecords[0].id).toBe('mock-uuid-12345');
      // info 最旧的记录（old-199，数组中最后一条）应该被删除
      expect(allRecords.find((r) => r.id === 'old-199')).toBeUndefined();
      // info 最旧的记录之前的数据应该保留
      expect(allRecords.find((r) => r.id === 'old-198')).toBeDefined();
    });
  });

  describe('delete', () => {
    it('删除存在的记录返回 true', async () => {
      mockReadFile.mockResolvedValueOnce(JSON.stringify([
        { id: '1', sourceText: 'A', targetText: 'B', sourceLanguage: 'en-us', targetLanguage: 'zh-cn', createdAt: '2024-01-01T00:00:00Z' },
      ]));

      const result = await service.delete('1');

      expect(result).toBe(true);
      expect(mockWriteFile).toHaveBeenCalledTimes(1);
    });

    it('删除不存在的记录返回 false', async () => {
      const result = await service.delete('non-existent');

      expect(result).toBe(false);
      expect(mockWriteFile).not.toHaveBeenCalled();
    });
  });

  describe('clear', () => {
    it('清空所有记录', async () => {
      mockReadFile.mockResolvedValueOnce(JSON.stringify([
        { id: '1', sourceText: 'A', targetText: 'B', sourceLanguage: 'en-us', targetLanguage: 'zh-cn', createdAt: '2024-01-01T00:00:00Z' },
        { id: '2', sourceText: 'C', targetText: 'D', sourceLanguage: 'en-us', targetLanguage: 'zh-cn', createdAt: '2024-01-02T00:00:00Z' },
      ]));

      await service.clear();

      const records = await service.list();
      expect(records).toEqual([]);
      expect(mockWriteFile).toHaveBeenCalledWith(expect.any(String), '[]', 'utf-8');
    });
  });
});