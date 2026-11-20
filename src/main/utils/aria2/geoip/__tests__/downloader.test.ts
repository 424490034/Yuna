import { gzipSync } from 'node:zlib';
import axios from 'axios';
import { downloadGeoIpDatabase } from '../downloader';

jest.mock('axios');

/** axios mock */
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('GeoIP 下载', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('下载并解析明文 CSV', async () => {
    mockedAxios.get.mockResolvedValue({
      data: Buffer.from('1.0.0.0,1.0.0.255,AU'),
      headers: { etag: '"v1"' },
    });
    const result = await downloadGeoIpDatabase('https://example.com/db.csv');
    expect(result.version).toBe('v1');
    expect(result.text).toContain('AU');
  });

  it('自动解压 gzip 数据', async () => {
    const gzip = gzipSync(Buffer.from('8.8.8.0,8.8.8.255,US'));
    mockedAxios.get.mockResolvedValue({
      data: gzip,
      headers: {},
    });
    const result = await downloadGeoIpDatabase('https://example.com/db.csv.gz');
    expect(result.text).toContain('US');
  });

  it('无效内容抛出错误', async () => {
    mockedAxios.get.mockResolvedValue({
      data: Buffer.from('x'.repeat(300)),
      headers: {},
    });
    await expect(
      downloadGeoIpDatabase('https://example.com/db.csv'),
    ).rejects.toThrow('未找到有效 IP 段');
  });

  it('压缩体积超限时拒绝处理', async () => {
    mockedAxios.get.mockResolvedValue({
      data: Buffer.alloc(64, 0x41),
      headers: {},
    });
    await expect(
      downloadGeoIpDatabase('https://example.com/db.csv', 1000, {
        maxCompressedBytes: 32,
        maxDecompressedBytes: 1024,
      }),
    ).rejects.toThrow('压缩体积异常');
  });

  it('解压体积超限时拒绝处理', async () => {
    mockedAxios.get.mockResolvedValue({
      data: gzipSync(Buffer.from('A'.repeat(1000))),
      headers: {},
    });
    await expect(
      downloadGeoIpDatabase('https://example.com/db.csv.gz', 1000, {
        maxCompressedBytes: 4096,
        maxDecompressedBytes: 100,
      }),
    ).rejects.toThrow('解压体积超限');
  });

  it('限制 axios 下载体积', async () => {
    mockedAxios.get.mockResolvedValue({
      data: Buffer.from('1.0.0.0,1.0.0.255,AU'),
      headers: {},
    });
    await downloadGeoIpDatabase('https://example.com/db.csv', 1000, {
      maxCompressedBytes: 32,
      maxDecompressedBytes: 64,
    });
    expect(mockedAxios.get).toHaveBeenCalledWith(
      'https://example.com/db.csv',
      expect.objectContaining({ maxContentLength: 32 }),
    );
  });
});
