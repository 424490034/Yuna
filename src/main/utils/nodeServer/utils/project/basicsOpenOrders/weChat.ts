import { orderNow } from '../../../../xlOrder';

export function openWeChatOrder(
  weChatInstallPath: string,
  projectLocalPath: string
) {
  const terminal = `echo y | ${weChatInstallPath} open --project ${projectLocalPath}`;

  orderNow(terminal, projectLocalPath);
}
