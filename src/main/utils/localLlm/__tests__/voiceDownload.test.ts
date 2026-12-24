/**
 * 语音资源下载辅助测试（HTML 资产列表解析回退）。
 */
import { parseWhisperExpandedAssets, pickWhisperAsset } from '../voiceDownload';

describe('parseWhisperExpandedAssets', () => {
  const html = `
    <a href="/ggml-org/whisper.cpp/archive/refs/tags/v1.7.6.zip">source</a>
    <a href="/ggml-org/whisper.cpp/releases/download/v1.7.6/whisper-bin-x64.zip">win x64</a>
    <a href="/ggml-org/whisper.cpp/releases/download/v1.7.6/whisper-cublas-12.4.0-bin-x64.zip">cuda</a>
  `;

  it('从 HTML 中提取 CPU 与 CUDA 资产下载地址', () => {
    const cpu = parseWhisperExpandedAssets(html, false, 'v1.7.6');
    expect(cpu).toMatchObject({ name: 'whisper-bin-x64.zip', size: 0, sha256: null });
    expect(cpu?.url).toBe('https://github.com/ggml-org/whisper.cpp/releases/download/v1.7.6/whisper-bin-x64.zip');
    const cuda = parseWhisperExpandedAssets(html, true, 'v1.7.6');
    expect(cuda?.name).toBe('whisper-cublas-12.4.0-bin-x64.zip');
  });

  it('只有源码包或无有效 tag 时返回 null', () => {
    expect(parseWhisperExpandedAssets('<a href="/a/archive.zip">src</a>', false, 'v1.9.6')).toBeNull();
    expect(parseWhisperExpandedAssets(html, false, '')).toBeNull();
  });

  it('API 资产挑选函数保持原有优先级', () => {
    const a = pickWhisperAsset([
      { name: 'whisper-bin-x64.zip', browser_download_url: 'u', size: 100 },
    ], false);
    expect(a?.url).toBe('u');
  });
});
