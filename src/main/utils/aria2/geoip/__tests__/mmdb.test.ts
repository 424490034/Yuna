import { gzipSync } from 'node:zlib';
import axios from 'axios';
import { downloadGeoIpDatabase } from '../downloader';
import {
  MMDB_MAX_DECODE_VALUES,
  MMDB_MAX_DECODED_BYTES,
  createMmdbReader,
  isMmdbBuffer,
} from '../mmdb';
import { GeoIpLookupIndex } from '../lookup';
import {
  buildGeoIpDatabaseFromDownloads,
  isPrivateOrReservedIp,
} from '../parser';
import { resolveGeoIpUrls } from '../sources';
import type { GeoIpDatabase } from '../types';
import {
  buildMmdbFixture,
  buildMmdbFixtureFromData,
  encodeArray,
  encodeControl,
  encodeString,
} from './helpers/mmdbFixture';

jest.mock('axios');

/** axios mock */
const mockedAxios = axios as jest.Mocked<typeof axios>;

/** IPv4 测试数据 */
const ipv4Fixture = buildMmdbFixture({
  ipVersion: 4,
  prefixBytes: [8, 8, 8],
  prefixLength: 24,
  countryCode: 'US',
});

/** 使用注册国家的测试数据 */
const registeredFixture = buildMmdbFixture({
  ipVersion: 4,
  prefixBytes: [1, 0, 0],
  prefixLength: 24,
  countryCode: 'JP',
  useRegisteredCountry: true,
});

/** IPv6 测试数据 */
const ipv6Fixture = buildMmdbFixture({
  ipVersion: 6,
  prefixBytes: [0x20, 0x01, 0x0d, 0xb8],
  prefixLength: 32,
  countryCode: 'DE',
});

describe('MMDB 解析与查询', () => {
  it('识别并读取 IPv4 数据库元数据', () => {
    expect(isMmdbBuffer(ipv4Fixture)).toBe(true);
    expect(isMmdbBuffer(Buffer.from('1.0.0.0/24,US'))).toBe(false);
    const reader = createMmdbReader(ipv4Fixture);
    expect(reader.metadata.ipVersion).toBe(4);
    expect(reader.metadata.recordSize).toBe(24);
    expect(reader.metadata.databaseType).toBe('Test-Country');
    expect(reader.metadata.buildEpoch).toBe(1700000000);
    expect(reader.lookup('8.8.8.8')).toBe('US');
    expect(reader.lookup('8.8.9.1')).toBe('');
  });

  it('未命中、私有地址与非法地址返回空结果', () => {
    const reader = createMmdbReader(ipv4Fixture);
    expect(reader.lookup('10.0.0.1')).toBe('');
    expect(reader.lookup('192.168.1.1')).toBe('');
    expect(reader.lookup('not-an-ip')).toBe('');
    expect(isPrivateOrReservedIp('10.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false);
    expect(isPrivateOrReservedIp('fe80::1')).toBe(true);
    expect(isPrivateOrReservedIp('fd00::1')).toBe(true);
    expect(isPrivateOrReservedIp('2001:4860:4860::8888')).toBe(false);
  });

  it('按注册国家字段回退映射', () => {
    const reader = createMmdbReader(registeredFixture);
    expect(reader.lookup('1.0.0.9')).toBe('JP');
  });

  it('解析 IPv6 数据库并处理交叉查询', () => {
    const reader = createMmdbReader(ipv6Fixture);
    expect(reader.lookup('2001:db8::1')).toBe('DE');
    expect(reader.lookup('2001:db9::1')).toBe('');
    expect(reader.lookup('8.8.8.8')).toBe('');
    expect(reader.lookup('fe80::1')).toBe('');
  });

  it('拒绝非法 MMDB 数据', () => {
    expect(() => createMmdbReader(Buffer.from('not-mmdb'))).toThrow('MMDB');
  });

  it('拒绝截断的 MMDB 数据', () => {
    const truncated = ipv4Fixture.subarray(0, ipv4Fixture.length - 20);
    expect(() => createMmdbReader(truncated)).toThrow();
  });

  it('数据指针越界时抛出有界错误', () => {
    const corrupt = Buffer.from(ipv4Fixture);
    const lastNodeOffset = (24 - 1) * 6;
    corrupt.writeUIntBE(0xffffff, lastNodeOffset, 3);
    corrupt.writeUIntBE(0xffffff, lastNodeOffset + 3, 3);
    const reader = createMmdbReader(corrupt);
    expect(() => reader.lookup('8.8.8.8')).toThrow('越界');
  });

  it('解码值数量超过预算时终止', () => {
    const data = encodeArray(
      Array.from(
        { length: MMDB_MAX_DECODE_VALUES + 1 },
        () => encodeControl(13, 0),
      ),
    );
    const fixture = buildMmdbFixtureFromData({
      ipVersion: 4,
      prefixBytes: [8, 8, 8],
      prefixLength: 24,
      data,
    });
    const reader = createMmdbReader(fixture);
    expect(() => reader.lookup('8.8.8.8')).toThrow('资源上限');
  });

  it('解码展开字节超过预算时终止', () => {
    const data = encodeString('a'.repeat(MMDB_MAX_DECODED_BYTES + 1));
    const fixture = buildMmdbFixtureFromData({
      ipVersion: 4,
      prefixBytes: [8, 8, 8],
      prefixLength: 24,
      data,
    });
    const reader = createMmdbReader(fixture);
    expect(() => reader.lookup('8.8.8.8')).toThrow('资源上限');
  });

  it('查询器异常时回退到下一个库并标记不可用', () => {
    const corrupt = Buffer.from(ipv4Fixture);
    const lastNodeOffset = (24 - 1) * 6;
    corrupt.writeUIntBE(0xffffff, lastNodeOffset, 3);
    corrupt.writeUIntBE(0xffffff, lastNodeOffset + 3, 3);
    const fallbackFixture = buildMmdbFixture({
      ipVersion: 4,
      prefixBytes: [8, 8, 8],
      prefixLength: 24,
      countryCode: 'JP',
    });
    const database: GeoIpDatabase = {
      ranges: [],
      version: 'test',
      source: 'test',
      generatedAt: 0,
      mmdb: [
        corrupt.toString('base64'),
        fallbackFixture.toString('base64'),
      ],
    };
    const index = new GeoIpLookupIndex(database);
    expect(index.lookup('8.8.8.8')).toBe('JP');
    expect(index.unhealthyReaderCount).toBe(1);
    expect(index.lookup('8.8.8.8')).toBe('JP');
    expect(index.unhealthyReaderCount).toBe(1);
  });

  it('构造失败的查询器被跳过并回退到区间数据', () => {
    const database: GeoIpDatabase = {
      ranges: [{ start: 134744064, end: 134744319, countryCode: 'US' }],
      version: 'test',
      source: 'test',
      generatedAt: 0,
      mmdb: [Buffer.from('not-mmdb').toString('base64')],
    };
    const index = new GeoIpLookupIndex(database);
    expect(index.unhealthyReaderCount).toBe(1);
    expect(index.lookup('8.8.8.8')).toBe('US');
    expect(index.lookup('10.0.0.1')).toBe('');
  });
});

describe('MMDB 下载与来源', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('下载并解析 gzip 压缩的 MMDB', async () => {
    mockedAxios.get.mockResolvedValue({
      data: gzipSync(ipv4Fixture),
      headers: { etag: '"fixture"' },
    });
    const result = await downloadGeoIpDatabase(
      'https://example.com/db.mmdb.gz',
    );
    expect(result.sizeBytes).toBe(ipv4Fixture.byteLength);
    expect(result.text).toBe('');
    expect(result.database?.format).toBe('mmdb');
    expect(result.database?.databaseType).toBe('Test-Country');
    expect(result.version).toContain('Test-Country');
    expect(result.database?.mmdb).toHaveLength(1);
  });

  it('合并下载结果时保留 MMDB 原始数据并可查询', async () => {
    mockedAxios.get.mockResolvedValue({
      data: ipv4Fixture,
      headers: {},
    });
    const result = await downloadGeoIpDatabase('https://example.com/db.mmdb');
    const database = buildGeoIpDatabaseFromDownloads(
      [result],
      'dbip-mmdb',
      42,
    );
    expect(database?.format).toBe('mmdb');
    expect(database?.ipVersion).toBe(4);
    expect(database?.buildEpoch).toBe(1700000000);
    expect(database?.generatedAt).toBe(42);
    expect(database?.mmdb).toHaveLength(1);
    if (!database) {
      throw new Error('数据库构建失败');
    }
    const index = new GeoIpLookupIndex(database);
    expect(index.lookup('8.8.8.8')).toBe('US');
    expect(index.lookup('10.0.0.1')).toBe('');
    expect(index.entryCount).toBeGreaterThan(0);
  });

  it('内置 MMDB 来源提供 IPv4 与 IPv6 地址', () => {
    const urls = resolveGeoIpUrls({
      enabled: true,
      source: 'dbip-mmdb',
      customUrl: '',
      autoUpdate: false,
      autoUpdateIntervalDays: 7,
      lastUpdatedAt: 0,
      databaseVersion: '',
      allowRemoteLookup: false,
    });
    expect(urls).toHaveLength(2);
    expect(urls.every((url) => url.endsWith('.mmdb'))).toBe(true);
  });
});
