import { message } from 'antd';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useDebouncedCallback } from 'use-debounce';
import { useSocketContext } from '../providers/socket';
import { NodeIPCServerUrl } from '../consts/request';

type BasicsInfoSocketReturn<T> = [
  {
    loading: boolean;
    data?: T;
  },
  {
    debouncedSendSocket: () => void;
    debouncedLogoutOffSocket: () => void;
  }
];

type SocketPostProps<S> = {
  auto: boolean;
  url: NodeIPCServerUrl;
  data?: S;
  isAutoEnd?: boolean;
};

export const useSocketPost = <T, S>({
  auto,
  url,
  data,
  isAutoEnd,
}: SocketPostProps<S>): BasicsInfoSocketReturn<T> => {
  const cacheData = useRef<T>(undefined);

  const [loading, setLoading] = useState(auto);

  const [socketData, setSocketData] = useState<T>();

  const { send, subscribe, unsubscribe } = useSocketContext();

  const update = useCallback((data: T) => {
    setLoading(false);
    if (data === 'error') {
      message.error('服务器调用异常,请排查');
    }
    setSocketData(data);
    cacheData.current = data;
  }, []);

  const debouncedRegisterSocket = useDebouncedCallback(
    () => {
      subscribe<T>(url, update);
    },
    2000,
    {
      leading: true,
      trailing: false,
    }
  );

  const debouncedLogoutOffSocket = useCallback(() => {
    if (cacheData.current) {
      unsubscribe<T>(url, update);
    }
  }, [unsubscribe, update, url]);

  const debouncedSendSocket = useDebouncedCallback(
    () => {
      send(url, data);
      setLoading(true);
    },
    2000,
    {
      leading: false,
      trailing: true,
    }
  );

  useEffect(() => {
    debouncedRegisterSocket();

    return () => {
      if (isAutoEnd) {
        debouncedLogoutOffSocket();
      }
    };
  });

  useEffect(() => {
    if (auto) {
      debouncedSendSocket();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto]);

  return [
    { loading, data: socketData },
    { debouncedSendSocket, debouncedLogoutOffSocket },
  ];
};
