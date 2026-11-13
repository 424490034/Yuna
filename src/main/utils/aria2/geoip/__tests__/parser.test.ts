import {
  cidrToRange,
  deserializeGeoIpDatabase,
  ipv4ToNumber,
  lookupCountryCode,
  parseGeoIpDatabase,
  parseGeoIpLine,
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
});
