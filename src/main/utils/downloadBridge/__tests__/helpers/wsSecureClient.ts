import crypto from 'node:crypto';
import { WebSocket } from 'ws';
import {
  sha256,
  toBase64Url,
} from '../../../../../shared/secureBridge/canonical';
import { deriveW } from '../../../../../shared/secureBridge/scryptW';
import {
  computePublicA,
  drawScalar,
  EDWARDS25519_GROUP,
  sharedFromA,
} from '../../../../../shared/secureBridge/spake2';
import {
  buildAId,
  buildBId,
  buildTT,
  confirmationMacs,
  keySchedule,
  pairTrafficKeys,
} from '../../../../../shared/secureBridge/transcript';
import {
  MBP1_DIR_C2S,
  MBP1_DIR_S2C,
  Mbp1Opener,
  Mbp1Sealer,
} from '../../mbp1Envelope';
import { buildSecureAad } from '../../wsSecureFrames';
import type { BridgeBrowser } from '../../types';
import { createInbox } from './wsTestInbox';
/** 测试客户端配置 */
export interface SecureTestClientOptions {
  /** 端口 */
  port: number;
  /** 扩展来源 */
  origin: string;
  /** 客户端标识 */
  clientId: string;
  /** 配对令牌 */
  token: string;
  /** 浏览器 */
  browser: BridgeBrowser;
  /** 扩展 ID */
  extensionId: string;
  /** 安装标识 */
  installationId: string;
  /** 覆盖 PAKE 口令，用于错误密钥场景 */
  secretOverride?: string;
}
/** 测试客户端连接 */
export interface SecureTestConnection {
  /** 握手完成 */
  ready: Promise<void>;
  /** 关闭信息 */
  closed: Promise<{ code: number; reason: string }>;
  /** 服务端文本帧 */
  textFrames: string[];
  /** 客户端文本帧 */
  sentTextFrames: string[];
  /** 加密一帧 */
  seal: (value: unknown) => Buffer;
  /** 发送已封装帧 */
  sendSealed: (buffer: Buffer) => void;
  /** 读取下一条业务帧 */
  nextMessage: (
    timeoutMs?: number,
  ) => Promise<Record<string, unknown>>;
}
/** 计算令牌摘要 */
const tokenDigest = (secret: string): string =>
  Buffer.from(sha256(Buffer.from(secret, 'utf8'))).toString('hex');
/** 建立测试用安全客户端 */
export const openSecureTestClient =
  (options: SecureTestClientOptions): SecureTestConnection => {
    const socket = new WebSocket(
      `ws://127.0.0.1:${options.port}/ws`,
      ['yuna-download-bridge.v2'],
      { origin: options.origin },
    );
    socket.binaryType = 'arraybuffer';
    const textFrames: string[] = [];
    const sentTextFrames: string[] = [];
    const inbox = createInbox();
    let sealer: Mbp1Sealer | null = null;
    let opener: Mbp1Opener | null = null;
    let resolveReady: () => void = () => undefined;
    let rejectReady: (error: Error) => void = () => undefined;
    let resolveClosed: (info: { code: number; reason: string }) => void = () =>
      undefined;
    const ready = new Promise<void>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    const closed = new Promise<{ code: number; reason: string }>((resolve) => {
      resolveClosed = resolve;
    });
    const sendJson = (value: unknown): void => {
      const text = JSON.stringify(value);
      sentTextFrames.push(text);
      socket.send(text);
    };
    socket.on('open', () => {
      sendJson({
        type: 'secureHello',
        protocolVersion: 2,
        clientId: options.clientId,
      });
    });
    socket.on('message', (raw, isBinary) => {
      if (isBinary) {
        if (!opener) {
          return;
        }
        try {
          inbox.push(
            JSON.parse(
              opener.open(Buffer.from(raw as ArrayBuffer)).toString('utf8'),
            ),
          );
        } catch {
          socket.close();
        }
        return;
      }
      const text = Buffer.from(raw as ArrayBuffer).toString('utf8');
      textFrames.push(text);
      const frame = JSON.parse(text) as Record<string, unknown>;
      if (frame.type === 'secureChallenge') {
        void respondPake(frame);
        return;
      }
      if (frame.type === 'securePakeB') {
        respondConfirm(frame);
        return;
      }
      if (frame.type === 'secureConfirmB') {
        if (
          !pendingContext?.cB ||
          Buffer.from(String(frame.mac), 'base64url').compare(
            Buffer.from(pendingContext.cB),
          ) !== 0
        ) {
          rejectReady(new Error('server-confirmation-failed'));
          socket.close();
          return;
        }
        resolveReady();
        return;
      }
      if (frame.type === 'secureError') {
        rejectReady(new Error(String(frame.code)));
      }
    });
    /** 计算并发送 PAKE 份额 */
    const respondPake = async (
      frame: Record<string, unknown>,
    ): Promise<void> => {
      const secret = tokenDigest(options.secretOverride ?? options.token);
      const pairNonce = String(frame.pairNonce);
      const w = deriveW(secret, pairNonce, EDWARDS25519_GROUP.order);
      const x = drawScalar(EDWARDS25519_GROUP.order, crypto.randomBytes);
      const pA = computePublicA(w, x);
      const aId = buildAId({
        browser: options.browser,
        verifiedOrigin: options.origin,
        extensionId: options.extensionId,
        clientInstallationId: options.installationId,
      });
      const bId = buildBId(String(frame.instanceId));
      const aad = buildSecureAad({
        pairNonce,
        clientId: options.clientId,
        origin: options.origin,
      });
      pendingContext = { w, x, pA, aId, bId, aad };
      sendJson({ type: 'securePakeA', share: toBase64Url(pA) });
    };
    let pendingContext: {
      w: bigint;
      x: bigint;
      pA: Uint8Array;
      aId: Uint8Array;
      bId: Uint8Array;
      aad: Uint8Array;
      cB?: Uint8Array;
    } | null = null;
    /** 校验服务端份额并发送确认 */
    const respondConfirm = (
      frame: Record<string, unknown>,
    ): void => {
      if (!pendingContext) {
        return;
      }
      const pB = Buffer.from(String(frame.share), 'base64url');
      const shared = sharedFromA({
        w: pendingContext.w,
        x: pendingContext.x,
        peerShare: new Uint8Array(pB),
      });
      const tt = buildTT({
        aId: pendingContext.aId,
        bId: pendingContext.bId,
        pA: pendingContext.pA,
        pB: new Uint8Array(pB),
        sharedSecret: shared,
        w: pendingContext.w,
      });
      const keys = keySchedule(tt, pendingContext.aad);
      const macs = confirmationMacs(keys.KcA, keys.KcB, tt);
      const traffic = pairTrafficKeys(keys.Ke);
      pendingContext.cB = macs.cB;
      sealer = new Mbp1Sealer({
        key: traffic.kC2S,
        direction: MBP1_DIR_C2S,
        clientId: options.clientId,
      });
      opener = new Mbp1Opener({
        key: traffic.kS2C,
        direction: MBP1_DIR_S2C,
        clientId: options.clientId,
      });
      sendJson({ type: 'secureConfirmA', mac: toBase64Url(macs.cA) });
    };
    socket.on('close', (code, reason) => {
      rejectReady(new Error(`closed-${code}`));
      resolveClosed({ code, reason: reason.toString() });
    });
    socket.on('error', (error) => {
      rejectReady(error);
    });
    return {
      ready,
      closed,
      textFrames,
      sentTextFrames,
      seal: (value) => {
        if (!sealer) {
          throw new Error('sealer-unavailable');
        }
        return sealer.seal(Buffer.from(JSON.stringify(value), 'utf8'));
      },
      sendSealed: (buffer) => {
        socket.send(buffer);
      },
      nextMessage: (timeoutMs = 3000) => inbox.next(timeoutMs),
    };
  };
