import { message } from 'antd';
import { ArgsProps } from 'antd/es/message';
import { useWindowWrapperConfigContext } from '../providers/windowWrapperConfig';
import { useCallback } from 'react';
import {
  ShowConfirmProps,
  confirm as basicsConfirm,
} from '../components/confirm';

export const useMessage = (initId?: string) => {
  const { containerId } = useWindowWrapperConfigContext();

  const selectDomFunc = useCallback(() => {
    if (initId) {
      return initId
        ? (document.querySelector(`#${initId}`) as HTMLElement)
        : document.body;
    }
    if (containerId) {
      return containerId
        ? (document.querySelector(`#${containerId}`) as HTMLElement)
        : document.body;
    }

    return document.body;
  }, [containerId, initId]);

  const initConfig = {
    getContainer: selectDomFunc,
  };

  const open = (data: ArgsProps) => {
    message.config(initConfig);
    message.open(data);
  };

  const confirm = (data: ShowConfirmProps) => {
    basicsConfirm({
      containerId,
      ...data,
      maskClosable: true,
    });
  };

  const success = (data: ArgsProps | string) => {
    message.config(initConfig);
    message.success(data);
  };
  const error = (data: ArgsProps | string) => {
    message.config(initConfig);
    message.error(data);
  };
  const info = (data: ArgsProps | string) => {
    message.config(initConfig);
    message.info(data);
  };
  const warning = (data: ArgsProps | string) => {
    message.config(initConfig);
    message.warning(data);
  };

  const loading = (data: ArgsProps | string) => {
    message.config(initConfig);
    message.loading(data);
  };

  return {
    open,
    success,
    error,
    info,
    warning,
    loading,
    confirm,
  };
};
