import { message } from 'antd';

export const toast = {
  error: (msg: string) => message.error(msg),
  warning: (msg: string) => message.warning(msg),
};