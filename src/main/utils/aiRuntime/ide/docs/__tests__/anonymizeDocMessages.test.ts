import { anonymizeDocMessages } from '../sessionDocExportCore';

describe('anonymizeDocMessages', () => {
  it('对正文应用脱敏并保留角色', () => {
    const anonymize = (text: string): string => text.replace(/sk-[a-z0-9]+/gi, '[redacted]');
    const result = anonymizeDocMessages(
      [{ role: 'user', content: 'key=sk-abcdefgh12345678' }],
      anonymize,
    );
    expect(result).toEqual([{ role: 'user', content: 'key=[redacted]' }]);
  });
});
