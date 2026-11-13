import {
  parseEngineVersionOutput,
  probeEngineCapabilities,
  UNSUPPORTED_ENGINE_CAPABILITIES,
} from '../capabilities';

/** 标准 aria2 1.36 版本输出 */
const STANDARD_OUTPUT = [
  'aria2 version 1.36.0',
  'Enabled Features: Async DNS, BitTorrent, Firefox3 Cookie, GZip, HTTPS',
  'Hash Algorithms: sha-1, sha-256',
].join('\n');

/** fork 版本输出 */
const FORK_OUTPUT = [
  'aria2 version 1.37.0-motrix.3',
  'Enabled Features: Async DNS, BitTorrent, SQLite3-Persistence, GZip',
].join('\n');

describe('parseEngineVersionOutput', () => {
  it('识别标准 aria2 不支持 sqlite3 持久化', () => {
    const result = parseEngineVersionOutput(STANDARD_OUTPUT);
    expect(result.version).toBe('1.36.0');
    expect(result.hasSqlitePersistence).toBe(false);
    expect(result.hasForkPersistence).toBe(false);
  });

  it('识别 fork 的 sqlite3 持久化能力', () => {
    const result = parseEngineVersionOutput(FORK_OUTPUT);
    expect(result.version).toBe('1.37.0-motrix.3');
    expect(result.hasSqlitePersistence).toBe(true);
    expect(result.hasForkPersistence).toBe(true);
  });

  it('无法识别版本时返回保守能力', () => {
    expect(parseEngineVersionOutput('unexpected output')).toEqual(
      UNSUPPORTED_ENGINE_CAPABILITIES,
    );
  });
});

describe('probeEngineCapabilities', () => {
  it('探测失败时回退文本会话且不抛错', async () => {
    const result = await probeEngineCapabilities('aria2c', async () => {
      throw new Error('spawn failed');
    });
    expect(result.hasSqlitePersistence).toBe(false);
    expect(result.hasSaveSessionInterval).toBe(true);
  });
});
