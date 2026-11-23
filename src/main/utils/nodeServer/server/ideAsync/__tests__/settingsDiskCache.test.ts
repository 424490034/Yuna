/**
 * @jest-environment node
 */
// info 设置磁盘读取缓存单测：mtime/size 未变复用解析结果，变化后重新解析，显式失效生效

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  invalidateJsonFileCache,
  readJsonFileWithMtimeCache,
  resetSettingsDiskCacheForTests,
} from '../settingsDiskCache';

// info 临时目录
let tempDir = '';
// info 测试文件路径
let filePath = '';
// info readFileSync 调用计数 spy
let readSpy: jest.SpyInstance;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-settings-disk-cache-'));
  filePath = path.join(tempDir, 'settings.json');
  fs.writeFileSync(filePath, JSON.stringify({ a: 1 }), 'utf-8');
  resetSettingsDiskCacheForTests();
  readSpy = jest.spyOn(fs, 'readFileSync');
});

afterEach(() => {
  readSpy.mockRestore();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('readJsonFileWithMtimeCache', () => {
  it('mtime/size 未变时复用解析结果不再读盘', () => {
    expect(readJsonFileWithMtimeCache(filePath)).toEqual({ a: 1 });
    expect(readSpy).toHaveBeenCalledTimes(1);
    expect(readJsonFileWithMtimeCache(filePath)).toEqual({ a: 1 });
    expect(readSpy).toHaveBeenCalledTimes(1);
  });

  it('mtime 变化后重新解析并返回新内容', () => {
    expect(readJsonFileWithMtimeCache(filePath)).toEqual({ a: 1 });
    expect(readSpy).toHaveBeenCalledTimes(1);
    fs.writeFileSync(filePath, JSON.stringify({ a: 2 }), 'utf-8');
    // info 同尺寸内容也可能同毫秒落盘，显式推高 mtime 保证缓存判定为陈旧
    const future = new Date(Date.now() + 5000);
    fs.utimesSync(filePath, future, future);
    expect(readJsonFileWithMtimeCache(filePath)).toEqual({ a: 2 });
    expect(readSpy).toHaveBeenCalledTimes(2);
  });

  it('显式失效后下次读取重新解析', () => {
    expect(readJsonFileWithMtimeCache(filePath)).toEqual({ a: 1 });
    invalidateJsonFileCache(filePath);
    expect(readJsonFileWithMtimeCache(filePath)).toEqual({ a: 1 });
    expect(readSpy).toHaveBeenCalledTimes(2);
  });

  it('文件不存在或非法 JSON 返回 undefined', () => {
    expect(readJsonFileWithMtimeCache(path.join(tempDir, 'missing.json'))).toBeUndefined();
    fs.writeFileSync(filePath, '{broken', 'utf-8');
    const future = new Date(Date.now() + 5000);
    fs.utimesSync(filePath, future, future);
    expect(readJsonFileWithMtimeCache(filePath)).toBeUndefined();
  });
});
