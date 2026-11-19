/**
 * @jest-environment node
 */
import crypto from 'node:crypto';
import {
  MBP1_DIR_C2S,
  MBP1_DIR_S2C,
  Mbp1LimitError,
  Mbp1Opener,
  Mbp1Sealer,
  Mbp1ViolationError,
} from '../mbp1Envelope';

/** 测试密钥 */
const KEY = crypto.randomBytes(32);

/** 其他密钥 */
const WRONG_KEY = crypto.randomBytes(32);

/** 创建同向信封对 */
const createPair = (
  overrides: { now?: () => number; maxFrames?: number } = {},
): { sealer: Mbp1Sealer; opener: Mbp1Opener } => ({
  sealer: new Mbp1Sealer({
    key: KEY,
    direction: MBP1_DIR_C2S,
    clientId: 'client-1',
    ...overrides,
  }),
  opener: new Mbp1Opener({
    key: KEY,
    direction: MBP1_DIR_C2S,
    clientId: 'client-1',
    ...overrides,
  }),
});

describe('MBP1 信封', () => {
  it('加解密往返并保留明文', () => {
    const { sealer, opener } = createPair();
    const plaintext = Buffer.from('hello-mbp1', 'utf8');
    const frame = sealer.seal(plaintext);
    expect(frame.subarray(0, 4).toString('ascii')).toBe('MBP1');
    expect(opener.open(frame).toString('utf8')).toBe('hello-mbp1');
    expect(sealer.frameCount).toBe(1);
    expect(opener.frameCount).toBe(1);
  });

  it('错误密钥与篡改帧均被拒绝', () => {
    const { sealer } = createPair();
    const frame = sealer.seal(Buffer.from('payload'));
    const wrong = new Mbp1Opener({
      key: WRONG_KEY,
      direction: MBP1_DIR_C2S,
      clientId: 'client-1',
    });
    expect(() => wrong.open(frame)).toThrow(Mbp1ViolationError);
    const tampered = Buffer.from(frame);
    tampered[tampered.length - 20] ^= 0xff;
    const { opener } = createPair();
    expect(() => opener.open(tampered)).toThrow(Mbp1ViolationError);
  });

  it('重放与乱序帧被拒绝', () => {
    const { sealer, opener } = createPair();
    const first = sealer.seal(Buffer.from('one'));
    const second = sealer.seal(Buffer.from('two'));
    expect(() => opener.open(second)).toThrow('mbp1 sequence mismatch');
    const replayOpener = new Mbp1Opener({
      key: KEY,
      direction: MBP1_DIR_C2S,
      clientId: 'client-1',
    });
    expect(replayOpener.open(first).toString('utf8')).toBe('one');
    expect(() => replayOpener.open(first)).toThrow('mbp1 sequence mismatch');
  });

  it('方向与客户端绑定不匹配时拒绝', () => {
    const sealer = new Mbp1Sealer({
      key: KEY,
      direction: MBP1_DIR_S2C,
      clientId: 'client-1',
    });
    const frame = sealer.seal(Buffer.from('payload'));
    const wrongDirection = new Mbp1Opener({
      key: KEY,
      direction: MBP1_DIR_C2S,
      clientId: 'client-1',
    });
    expect(() => wrongDirection.open(frame)).toThrow('mbp1 direction mismatch');
    const wrongClient = new Mbp1Opener({
      key: KEY,
      direction: MBP1_DIR_S2C,
      clientId: 'client-2',
    });
    expect(() => wrongClient.open(frame)).toThrow(Mbp1ViolationError);
  });

  it('时间戳超出窗口时拒绝', () => {
    const sealer = new Mbp1Sealer({
      key: KEY,
      direction: MBP1_DIR_C2S,
      clientId: 'client-1',
      now: () => 1_000,
    });
    const frame = sealer.seal(Buffer.from('payload'));
    const opener = new Mbp1Opener({
      key: KEY,
      direction: MBP1_DIR_C2S,
      clientId: 'client-1',
      now: () => 1_000 + 121_000,
    });
    expect(() => opener.open(frame)).toThrow('mbp1 timestamp');
  });

  it('达到帧上限后要求轮换', () => {
    const { sealer, opener } = createPair({ maxFrames: 1 });
    const frame = sealer.seal(Buffer.from('one'));
    expect(opener.open(frame).toString('utf8')).toBe('one');
    expect(() => sealer.seal(Buffer.from('two'))).toThrow(Mbp1LimitError);
    expect(() => opener.open(frame)).toThrow(Mbp1LimitError);
  });
});
