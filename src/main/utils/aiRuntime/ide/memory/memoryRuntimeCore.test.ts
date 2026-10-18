import {
  clearPersistedRecall,
  commitRecall,
  findPersistedRecall,
  persistRecall,
  redactMemoryTextFields,
} from './memoryRuntimeCore';
import { createMemoryPromptPreparation } from './memoryBackendTypes';

describe('memoryRuntimeCore recall + redact', () => {
  beforeEach(() => {
    clearPersistedRecall();
  });

  it('persistRecall / findPersistedRecall：同一 key 字节稳定', () => {
    persistRecall('t1', '{"memories":["a"]}');
    const first = findPersistedRecall('t1');
    const second = findPersistedRecall('t1');
    expect(first).toBe('{"memories":["a"]}');
    expect(second).toBe(first);
  });

  it('commitRecall：代际门阻止旧代写入', () => {
    const stale = createMemoryPromptPreparation({ context: 'old' });
    createMemoryPromptPreparation({ context: 'new' });
    expect(commitRecall('k', stale, 'stale-bytes')).toBe(false);
    expect(findPersistedRecall('k')).toBeUndefined();
  });

  it('commitRecall：当前代成功写入', () => {
    const current = createMemoryPromptPreparation({ context: 'v' });
    expect(commitRecall('k2', current, 'bytes-2')).toBe(true);
    expect(findPersistedRecall('k2')).toBe('bytes-2');
  });

  it('redactMemoryTextFields：token / 关键词 / JWT 脱敏', () => {
    const text = 'key sk-abcdef1234567890 and password: hunter2 and jwt eyJhbGciOi.eyJzdWIi.SflKxwRJSM';
    const redacted = redactMemoryTextFields(text);
    expect(redacted).not.toContain('sk-abcdef1234567890');
    expect(redacted).not.toContain('hunter2');
    expect(redacted).not.toContain('eyJhbGciOi.eyJzdWIi.SflKxwRJSM');
    expect(redacted).toContain('[redacted-token]');
    expect(redacted).toContain('[redacted-jwt]');
    expect(redacted).toContain('[redacted]');
  });
});
