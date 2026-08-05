import { NodeIPCServerUrl } from '../../consts/router';
import {
  authTotpCreateBind,
  authTotpVerifyBind,
  authTotpListBinds,
  authTotpDeleteBind,
  authTotpValidate,
  authTotpStatus,
} from '../../server/auth';

/**
 * TOTP 鉴权模块路由
 */
export const totpRouter = {
  // 创建新绑定
  [NodeIPCServerUrl.AuthTotpBind]: authTotpCreateBind,
  // 验证绑定码
  [NodeIPCServerUrl.AuthTotpBindVerify]: authTotpVerifyBind,
  // 获取绑定列表
  [NodeIPCServerUrl.AuthTotpBinds]: authTotpListBinds,
  // 删除绑定
  [NodeIPCServerUrl.AuthTotpBindDelete]: authTotpDeleteBind,
  // 外部验证 TOTP 码
  [NodeIPCServerUrl.AuthTotpValidate]: authTotpValidate,
  // 查询状态
  [NodeIPCServerUrl.AuthTotpStatus]: authTotpStatus,
};
