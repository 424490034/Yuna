import { LogicFuncProps } from '../../router';
import { callLTCTool, LTCOptions, LTCResult } from '../../../ltc';

export type CallLTCToolResponse = LTCResult;

type CallLTCToolProps = LogicFuncProps<LTCOptions, CallLTCToolResponse>;

/**
 * 调用LTC工具进行歌词转换
 * 支持网易云音乐和QQ音乐的歌词下载和转换
 */
export default async function callLTCToolAPI({
  requestBody,
}: CallLTCToolProps): Promise<LTCResult> {
  console.log('[LTC-Server] 调用LTC工具进行歌词转换');

  try {
    // 从请求体中获取参数
    const options: LTCOptions = requestBody.body;

    // 验证必填参数
    if (!options.outputFile) {
      throw new Error('输出文件路径不能为空');
    }

    if (!options.input) {
      throw new Error('歌词来源不能为空');
    }

    // 调用LTC工具
    const result = await callLTCTool(options);

    return result;
  } catch (error) {
    return {
      success: false,
      output: '',
      error: `LTC工具调用异常: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
