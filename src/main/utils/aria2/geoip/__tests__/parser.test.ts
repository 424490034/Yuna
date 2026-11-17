import {
  cidrToRange,
  cidrToRange6,
  deserializeGeoIpDatabase,
  ipv4ToNumber,
  ipv6ToHex,
  lookupCountryCode,
  parseGeoIpDatabase,
  parseGeoIpLine,
  parseGeoIpLine6,
  serializeGeoIpDatabase,
} from '../parser';

describe('GeoIP 解析', () => {
  it('解析 start,end,country CSV', () => {
    const parsed = parseGeoIpDatabase(
      ['1.0.0.0,1.0.0.255,AU', '8.8.8.0,8.8.8.255,US'].join('\n'),
    );
    expect(parsed.count).toBe(2);
    expect(lookupCountryCode(parsed.ranges, '8.8.8.8')).toBe('US');
    expect(lookupCountryCode(parsed.ranges, '9.9.9.9')).toBe('');
  });

  it('解析 CIDR 文本并跳过非法行', () => {
    expect(parseGeoIpLine('10.0.0.0/8,CN')?.countryCode).toBe('CN');
    const parsed = parseGeoIpDatabase(
      ['# comment', '1.2.3.0/24,JP', 'invalid', '', '4.5.6.7'].join('\n'),
    );
    expect(parsed.count).toBe(1);
    expect(parsed.skipped).toBe(2);
  });

  it('CIDR 与数值转换正确', () => {
    const range = cidrToRange('192.168.0.0/16');
    expect(range?.start).toBe(ipv4ToNumber('192.168.0.0'));
    expect(range?.end).toBe(ipv4ToNumber('192.168.255.255'));
  });

  it('序列化后可反序列化', () => {
    const database = {
      ranges: [{ start: 1, end: 2, countryCode: 'US' }],
      version: 'v1',
      source: 'custom',
      generatedAt: 1,
    };
    const restored = deserializeGeoIpDatabase(
      serializeGeoIpDatabase(database),
    );
    expect(restored?.ranges).toEqual(database.ranges);
    expect(restored?.version).toBe('v1');
  });

  it('解析并查询 IPv6 CIDR', () => {
    expect(ipv6ToHex('2001:db8::1')).toBe(
      '20010db8000000000000000000000001',
    );
    expect(cidrToRange6('2001:db8::/32')?.countryCode).toBe('');
    expect(parseGeoIpLine6('2001:db8::/32,US')?.countryCode).toBe('US');
    const parsed = parseGeoIpDatabase(
      ['2001:db8::/32,US', '1.0.0.0,1.0.0.255,AU'].join('\n'),
    );
    expect(parsed.count).toBe(2);
    expect(lookupCountryCode(parsed.ranges, '2001:db8::1', parsed.ranges6)).toBe(
      'US',
    );
    expect(lookupCountryCode(parsed.ranges, '8.8.8.8', parsed.ranges6)).toBe('');
  });

  it('序列化保留 IPv6 条目', () => {
    const database = {
      ranges: [],
      ranges6: [
        {
          start: '20010db8000000000000000000000000',
          end: '20010db8ffffffffffffffffffffffff',
          countryCode: 'US',
        },
      ],
      version: 'v2',
      source: 'custom',
      generatedAt: 1,
    };
    const restored = deserializeGeoIpDatabase(
      serializeGeoIpDatabase(database),
    );
    expect(restored?.ranges6).toEqual(database.ranges6);
  });
});
