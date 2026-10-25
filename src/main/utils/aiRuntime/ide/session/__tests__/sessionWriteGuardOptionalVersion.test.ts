import { checkSessionWrite } from '../sessionWriteGuardCore';

describe('会话写入快照校验', () => {
  const base = {
    sessionId: 'thread-1',
    version: 3,
    sizeBytes: 100,
    updatedAt: 1000,
  };

  it('version=-1 时跳过条数校验，仅比对体积与时间', () => {
    expect(checkSessionWrite({ ...base, version: -1 }, { ...base, version: -1 }).allowed).toBe(true);
    expect(
      checkSessionWrite({ ...base, version: -1 }, { ...base, version: -1, sizeBytes: 101 }).allowed,
    ).toBe(false);
  });

  it('双方都有版本时仍严格校验', () => {
    expect(checkSessionWrite(base, { ...base, version: 4 }).allowed).toBe(false);
  });
});
