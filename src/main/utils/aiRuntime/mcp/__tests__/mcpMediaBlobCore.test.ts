/**
 * @jest-environment node
 */
// info MCP 媒体落盘与结果摘要（audio / resource_link）的纯核心测试

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { base64ByteLength, mimeExtension, saveMediaBlob } from '../mcpMediaBlobCore';
import { mcpResultToTextSummary } from '../mcpResultSummaryCore';
import type { McpCallToolResponse } from '../types';

// info 构造临时产物目录
function temporaryDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-mcp-media-'));
}

describe('saveMediaBlob', () => {
  it('按 mime 推导扩展名并写入产物目录', async () => {
    const dir = temporaryDir();
    const result = await saveMediaBlob({
      data: Buffer.from('hello').toString('base64'),
      mimeType: 'image/png',
      uri: 'mcp://resource/one',
      artifactsDir: dir,
    });
    expect(result.savedPath).toBeTruthy();
    expect(result.bytes).toBe(5);
    expect(result.savedPath?.endsWith('.png')).toBe(true);
    expect(fs.readFileSync(result.savedPath as string, 'utf8')).toBe('hello');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('同一内容与 uri 写入稳定文件名', async () => {
    const dir = temporaryDir();
    const first = await saveMediaBlob({ data: 'aaaa', mimeType: 'image/svg+xml', uri: 'u1', artifactsDir: dir });
    const second = await saveMediaBlob({ data: 'aaaa', mimeType: 'image/svg+xml', uri: 'u1', artifactsDir: dir });
    expect(first.savedPath).toBe(second.savedPath);
    expect(first.savedPath?.endsWith('.svg')).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('无产物目录时只返回字节数不落盘', async () => {
    const result = await saveMediaBlob({ data: 'aaaa', mimeType: 'audio/mpeg', artifactsDir: undefined });
    expect(result.savedPath).toBeUndefined();
    expect(result.bytes).toBe(3);
  });
});

describe('媒体辅助纯函数', () => {
  it('已知 mime 映射扩展名，未知回退 bin', () => {
    expect(mimeExtension('image/jpeg')).toBe('jpg');
    expect(mimeExtension('image/webp')).toBe('webp');
    expect(mimeExtension('audio/wav')).toBe('wav');
    expect(mimeExtension('application/x-unknown')).toBe('bin');
  });

  it('按 base64 长度估算字节数', () => {
    expect(base64ByteLength(Buffer.from('abc').toString('base64'))).toBe(3);
    expect(base64ByteLength('')).toBe(0);
  });
});

describe('结果摘要支持 audio 与 resource_link', () => {
  it('resource_link 渲染标题、mime 与 uri', () => {
    const response: McpCallToolResponse = {
      isError: false,
      content: [
        {
          type: 'resource_link',
          uri: 'mcp://doc/1',
          name: 'doc',
          title: '设计文档',
          description: '一份文档',
          mimeType: 'text/markdown',
        },
      ],
    };
    const summary = mcpResultToTextSummary(response);
    expect(summary).toContain('设计文档');
    expect(summary).toContain('text/markdown');
    expect(summary).toContain('mcp://doc/1');
    expect(summary).toContain('一份文档');
  });

  it('audio 得到带 mime 与字节数的占位说明', () => {
    const response: McpCallToolResponse = {
      isError: false,
      content: [{ type: 'audio', data: Buffer.from('voice').toString('base64'), mimeType: 'audio/wav' }],
    };
    const summary = mcpResultToTextSummary(response);
    expect(summary).toContain('audio/wav');
    expect(summary).toContain('5');
  });
});
