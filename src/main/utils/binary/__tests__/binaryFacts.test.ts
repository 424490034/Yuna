// src/main/utils/binary/__tests__/binaryFacts.test.ts
import { computeApplicationFact } from '../binaryFacts';
import type { InstalledEntry } from '../binaryFacts';

describe('computeApplicationFact', () => {
  const applied: InstalledEntry[] = [{ version: '1.2.3', active: true }];

  it('有 active 安装且可运行 → { status: applied, version }', () => {
    expect(computeApplicationFact({ installedEntries: applied, runnable: true })).toEqual({
      status: 'applied',
      version: '1.2.3',
    });
  });

  it('无安装条目且不可运行 → absent', () => {
    expect(computeApplicationFact({ installedEntries: [], runnable: false })).toEqual({ status: 'absent' });
  });

  it('有安装条目但不可运行 → broken', () => {
    expect(computeApplicationFact({ installedEntries: applied, runnable: false })).toEqual({ status: 'broken', version: '1.2.3' });
  });

  it('多个不同版本条目 → conflict', () => {
    const conflict: InstalledEntry[] = [
      { version: '1.2.3' },
      { version: '1.2.4' },
    ];
    expect(computeApplicationFact({ installedEntries: conflict, runnable: true })).toEqual({ status: 'conflict' });
  });

  it('requestedVersion 指定且命中 → applied', () => {
    expect(
      computeApplicationFact({ requestedVersion: 'v1.2.3', installedEntries: applied, runnable: true }),
    ).toEqual({ status: 'applied', version: '1.2.3' });
  });

  it('requestedVersion 指定但未命中 → 视为 missing（返回 broken 语义）', () => {
    const other: InstalledEntry[] = [{ version: '1.2.4', active: true }];
    expect(
      computeApplicationFact({ requestedVersion: '1.2.3', installedEntries: other, runnable: true }),
    ).toEqual({ status: 'broken', version: '1.2.4' });
  });

  it('无安装条目但 runnable=true（异常入参）→ unknown', () => {
    expect(computeApplicationFact({ installedEntries: [], runnable: true })).toEqual({
      status: 'unknown',
      reason: 'query_failed',
    });
  });

  it('同版本不同写法（1.2.3 与 v1.2.3）不误报 conflict', () => {
    const same: InstalledEntry[] = [{ version: '1.2.3' }, { version: 'v1.2.3' }];
    expect(computeApplicationFact({ installedEntries: same, runnable: true })).toEqual({
      status: 'applied',
      version: '1.2.3',
    });
  });
});
