import { toolError, toolOk } from './toolResult';

describe('toolResult', () => {
  test('toolOk returns structured result and truncates text', () => {
    const r = toolOk({
      details: { a: 'x'.repeat(50) },
      maxTextChars: 10,
    });
    expect(r.status).toBe('ok');
    expect(typeof r.text).toBe('string');
    expect(r.text.length).toBe(10);
    expect(r.truncated).toBe(true);
    expect(r.originalLength).toBeGreaterThan(10);
  });

  test('toolError returns message and text', () => {
    const r = toolError({ message: 'boom', details: { code: 123 } });
    expect(r.status).toBe('error');
    expect(r.message).toBe('boom');
    expect(r.text.includes('boom')).toBe(true);
  });
});

