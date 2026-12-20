import { truncateText } from './truncateText';

describe('truncateText', () => {
  test('returns original text when within budget', () => {
    const r = truncateText({ text: 'hello', maxChars: 10 });
    expect(r.text).toBe('hello');
    expect(r.truncated).toBe(false);
    expect(r.originalLength).toBe(5);
    expect(r.keptLength).toBe(5);
  });

  test('UTF-16 代理对边界不产生孤立高代理项', () => {
    const r = truncateText({ text: 'ab😀cd', maxChars: 3 });
    expect(r.text).toBe('ab');
    expect(r.truncated).toBe(true);
    expect(r.keptLength).toBe(2);
  });

  test('truncates when exceeding budget', () => {
    const r = truncateText({ text: 'abcdef', maxChars: 3 });
    expect(r.text).toBe('abc');
    expect(r.truncated).toBe(true);
    expect(r.originalLength).toBe(6);
    expect(r.keptLength).toBe(3);
  });
});

