import { createMmdbReader, type MmdbReader } from './mmdb';
import { isPrivateOrReservedIp, lookupCountryCode } from './parser';
import type { GeoIpDatabase } from './types';

/** 查询器健康状态 */
interface ReaderEntry {
  /** MMDB 查询器 */
  reader: MmdbReader;
  /** 是否可继续使用 */
  healthy: boolean;
}

/**
 * GeoIP 查询索引
 * 同时支持 CSV 转换区间与 MMDB 原始数据
 */
export class GeoIpLookupIndex {
  /** MMDB 查询器列表 */
  private readonly readers: ReaderEntry[] = [];
  /** 不可用查询器数量 */
  private failedReaderCount = 0;

  constructor(private readonly database: GeoIpDatabase) {
    for (const data of database.mmdb ?? []) {
      try {
        this.readers.push({
          reader: createMmdbReader(Buffer.from(data, 'base64')),
          healthy: true,
        });
      } catch {
        this.failedReaderCount += 1;
      }
    }
  }

  /**
   * 查询 IP 国家代码
   * @param ip IP 地址
   * @returns 国家代码，未命中、私有地址或查询异常时返回空字符串
   */
  lookup(ip: string): string {
    if (isPrivateOrReservedIp(ip)) {
      return '';
    }
    for (const entry of this.readers) {
      if (!entry.healthy) {
        continue;
      }
      try {
        const countryCode = entry.reader.lookup(ip);
        if (countryCode) {
          return countryCode;
        }
      } catch {
        entry.healthy = false;
        this.failedReaderCount += 1;
      }
    }
    try {
      return lookupCountryCode(
        this.database.ranges,
        ip,
        this.database.ranges6 ?? [],
      );
    } catch {
      return '';
    }
  }

  /**
   * 读取不可用查询器数量
   * @returns 不可用查询器数量
   */
  get unhealthyReaderCount(): number {
    return this.failedReaderCount;
  }

  /**
   * 读取条目数量
   * @returns 条目数量
   */
  get entryCount(): number {
    const mmdbNodes = this.readers.reduce(
      (total, entry) => total + entry.reader.metadata.nodeCount,
      0,
    );
    return (
      this.database.ranges.length +
      (this.database.ranges6?.length ?? 0) +
      mmdbNodes
    );
  }
}
