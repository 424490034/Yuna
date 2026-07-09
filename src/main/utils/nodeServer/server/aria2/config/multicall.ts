import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 多重调用请求参数
 */
export interface MulticallRequest {
  methods: Array<{
    methodName: string;
    params: unknown[];
  }>;
}

type MulticallProps = LogicFuncProps<MulticallRequest, unknown[]>;

/**
 * 多重调用
 * 在单个请求中调用多个Aria2方法
 */
export default async function multicall({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: MulticallProps): Promise<unknown[]> {
  const { methods } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 多重调用:', methods);

  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }

  // 多重调用
  const result = await Aria2Application.engineClient.multicall(
    'system.multicall',
    methods,
  );

  aria2Logger.info('[Aria2-Server] 多重调用成功');
  
  return result;
}
