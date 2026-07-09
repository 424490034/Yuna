import crypto from 'crypto';
import { DLNARemoteConnectionCodeStore } from '../../store/dlnaRemote/connectionCode';
import { DLNARemoteSession } from '../../types';

const ACCESS_TOKEN_TTL_MS = 6 * 60 * 60 * 1000;
const ACCESS_TOKEN_MAX_RENEW_COUNT = 1;

type TokenValidationResult =
  | { valid: true; session: DLNARemoteSession }
  | { valid: false; code: 'TOKEN_REQUIRED' | 'TOKEN_INVALID' | 'TOKEN_EXPIRED' };

type TokenRenewFailureCode = 'TOKEN_REQUIRED' | 'TOKEN_INVALID' | 'TOKEN_EXPIRED' | 'TOKEN_RENEW_LIMIT_REACHED';

type TokenRenewResult =
  | { success: true; session: DLNARemoteSession }
  | { success: false; code: TokenRenewFailureCode };

const accessSessions = new Map<string, DLNARemoteSession>();

const createRandomToken = (byteLength: number) => crypto.randomBytes(byteLength).toString('hex');

const clearExpiredSessions = (authVersion: number) => {
  const now = Date.now();

  accessSessions.forEach((session, accessToken) => {
    if (session.expiresAt <= now || session.authVersion !== authVersion) {
      accessSessions.delete(accessToken);
    }
  });
};

export const exchangeDLNARemoteConnectionCode = (connectionCode?: string) => {
  const config = DLNARemoteConnectionCodeStore.query();
  clearExpiredSessions(config.authVersion);

  if (!connectionCode?.trim()) {
    throw new Error('CONNECTION_CODE_REQUIRED');
  }

  if (connectionCode.trim() !== config.connectionCode) {
    const error = new Error('CONNECTION_CODE_INVALID') as Error & { statusCode?: number; code?: string };
    error.code = 'CONNECTION_CODE_INVALID';
    error.statusCode = 401;
    throw error;
  }

  const accessToken = createRandomToken(32);
  const expiresAt = Date.now() + ACCESS_TOKEN_TTL_MS;
  const accessSession: DLNARemoteSession = {
    accessToken,
    createdAt: Date.now(),
    expiresAt,
    renewCount: 0,
    authVersion: config.authVersion,
  };

  accessSessions.set(accessToken, accessSession);

  return {
    accessToken,
    expiresAt,
    renewCount: accessSession.renewCount,
    canRenew: accessSession.renewCount < ACCESS_TOKEN_MAX_RENEW_COUNT,
    selectedDeviceLocation: accessSession.selectedDeviceLocation,
  };
};

export const validateDLNARemoteAccessToken = (accessToken?: string): TokenValidationResult => {
  const config = DLNARemoteConnectionCodeStore.query();
  clearExpiredSessions(config.authVersion);

  if (!accessToken?.trim()) {
    return { valid: false, code: 'TOKEN_REQUIRED' };
  }

  const session = accessSessions.get(accessToken);
  if (!session) {
    return { valid: false, code: 'TOKEN_INVALID' };
  }

  if (session.expiresAt <= Date.now()) {
    accessSessions.delete(accessToken);
    return { valid: false, code: 'TOKEN_EXPIRED' };
  }

  if (session.authVersion !== DLNARemoteConnectionCodeStore.query().authVersion) {
    accessSessions.delete(accessToken);
    return { valid: false, code: 'TOKEN_INVALID' };
  }

  return { valid: true, session };
};

export const requireDLNARemoteAccessToken = (accessToken?: string) => {
  const result = validateDLNARemoteAccessToken(accessToken);

  if (!result.valid) {
    const error = new Error(result.code) as Error & { statusCode?: number; code?: string };
    error.code = result.code;
    error.statusCode = result.code === 'TOKEN_EXPIRED' ? 410 : 401;
    throw error;
  }

  return result.session;
};

/** 续期 DLNA 手机遥控器访问令牌 */
export const renewDLNARemoteAccessToken = (accessToken?: string): TokenRenewResult => {
  const result = validateDLNARemoteAccessToken(accessToken);

  if (!result.valid) {
    return { success: false, code: result.code };
  }

  if (result.session.renewCount >= ACCESS_TOKEN_MAX_RENEW_COUNT) {
    return { success: false, code: 'TOKEN_RENEW_LIMIT_REACHED' };
  }

  result.session.expiresAt = Date.now() + ACCESS_TOKEN_TTL_MS;
  result.session.renewCount += 1;
  result.session.renewedAt = Date.now();

  return { success: true, session: result.session };
};
