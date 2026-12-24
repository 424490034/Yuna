export { SwitchStatus } from '../../../main/utils/nodeServer/types';

export {
  SourceEnum as RequestType,
  NodeIPCServerUrl,
  RequestRequestEnum,
} from '../../../main/utils/nodeServer/consts/router';

export { PublicNodeIPCServerUrl } from '../../../main/utils/nodeServer/consts/publicRouter';

export enum Header {
  Page = 'x-pagination-page',
  Size = 'x-pagination-size',
  Total = 'x-pagination-total',
  SmsCode = 'x-verify-sms-code',
  SmsPhone = 'x-verify-sms-phone',
  CaptchaCode = 'x-verify-captcha-code',
  CaptchaId = 'x-verify-captcha-id',
  SmsType = 'x-verify-sms-type',
}
