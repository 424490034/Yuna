import { generateSecret as otplibGenerateSecret, generateURI, verifySync } from 'otplib';
import QRCode from 'qrcode';
import { v4 as uuidV4 } from 'uuid';
import { store } from '../../store/basicsModel';
import { StoreStorageKey } from '../../../../consts';

/** TOTP 绑定类型 */
export type TotpBind = {
  id: string;
  label: string;
  secret: string;
  status: 'pending' | 'active';
  createdAt: string;
};

/** 存储结构 */
type TotpStorage = {
  binds: TotpBind[];
};

/** 每个绑定独立跟踪最后成功时间步（用于重放保护） */
const lastVerifiedSteps = new Map<string, number>();

/** 读取存储 */
const readStorage = (): TotpStorage => {
  return store.get<TotpStorage>(StoreStorageKey.TotpBindsStore) ?? { binds: [] };
};

/** 写入存储 */
const writeStorage = (data: TotpStorage): void => {
  store.set(StoreStorageKey.TotpBindsStore, data);
};

/** 生成 Base32 TOTP Secret */
export const generateSecret = (): string => {
  return otplibGenerateSecret();
};

/** 生成 otpauth:// URI（label 参数用于在 Authenticator 中显示用户标识） */
export const generateTotpUri = (secret: string, label: string): string => {
  return generateURI({
    issuer: 'Yuna',
    label,
    secret,
  });
};

/** 生成二维码 DataURL */
export const generateQrCodeDataUrl = async (uri: string): Promise<string> => {
  return await QRCode.toDataURL(uri);
};

/** 创建新绑定（返回 pending 状态，需 verifyBind 确认后才能使用） */
export const createBind = async (label: string) => {
  const secret = generateSecret();
  const uri = generateTotpUri(secret, label);
  const qrCode = await generateQrCodeDataUrl(uri);

  const bind: TotpBind = {
    id: uuidV4(),
    label,
    secret,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };

  const storage = readStorage();
  storage.binds.push(bind);
  writeStorage(storage);

  return { bind: { ...bind, secret: undefined }, uri, qrCode };
};

/** 验证绑定码，确认后标记为 active */
export const verifyBind = (bindId: string, token: string): { success: boolean } => {
  const storage = readStorage();
  const bind = storage.binds.find((b) => b.id === bindId);

  if (!bind) {
    throw Object.assign(new Error('绑定不存在'), { statusCode: 404, code: 'BIND_NOT_FOUND' });
  }

  if (bind.status === 'active') {
    throw Object.assign(new Error('绑定已激活'), { statusCode: 400, code: 'BIND_ALREADY_ACTIVE' });
  }

  const result = verifySync({ token, secret: bind.secret, epochTolerance: 30 });
  if (!result.valid) {
    throw Object.assign(new Error('验证码无效'), { statusCode: 400, code: 'TOTP_INVALID' });
  }

  bind.status = 'active';
  writeStorage(storage);

  // 初始化重放保护
  const currentStep = Math.floor(Date.now() / 30000);
  lastVerifiedSteps.set(bindId, currentStep);

  return { success: true };
};

/** 遍历所有 active 绑定，验证 TOTP 码，返回匹配的绑定 */
export const findBindByToken = (token: string): TotpBind | null => {
  const storage = readStorage();
  const activeBinds = storage.binds.filter((b) => b.status === 'active');

  for (const bind of activeBinds) {
    const result = verifySync({ token, secret: bind.secret, epochTolerance: 30 });
    if (!result.valid) continue;

    // 重放保护
    const currentStep = Math.floor(Date.now() / 30000);
    const lastStep = lastVerifiedSteps.get(bind.id) ?? 0;
    if (currentStep <= lastStep) continue;

    lastVerifiedSteps.set(bind.id, currentStep);
    return bind;
  }

  return null;
};

/** 获取所有绑定列表（Secret 脱敏） */
export const getBinds = (): TotpBind[] => {
  const storage = readStorage();
  return storage.binds.map((b) => ({
    ...b,
    secret: '***', // 脱敏，不返回真实 Secret
  }));
};

/** 删除绑定 */
export const deleteBind = (bindId: string): void => {
  const storage = readStorage();
  const index = storage.binds.findIndex((b) => b.id === bindId);

  if (index === -1) {
    throw Object.assign(new Error('绑定不存在'), { statusCode: 404, code: 'BIND_NOT_FOUND' });
  }

  storage.binds.splice(index, 1);
  writeStorage(storage);
  lastVerifiedSteps.delete(bindId);
};

/** 查询是否有 active 绑定 */
export const getStatus = (): { hasActiveBinds: boolean; totalBinds: number } => {
  const storage = readStorage();
  return {
    hasActiveBinds: storage.binds.some((b) => b.status === 'active'),
    totalBinds: storage.binds.length,
  };
};