import { LogicFuncProps } from '../../router';
import { getLTCHelp, LTCResult } from '../../../ltc';

export type GetLTCHelpResponse = LTCResult;

type GetLTCHelpProps = LogicFuncProps<void, GetLTCHelpResponse>;

/**
 * 获取LTC工具帮助信息
 * 返回LTC工具的使用帮助信息
 */
export default async function getLTCHelpAPI(
  _props: GetLTCHelpProps
): Promise<LTCResult> {
  console.log('[LTC-Server] 获取LTC工具帮助信息');

  try {
    // 调用LTC工具获取帮助信息
    const result = await getLTCHelp();

    return result;
  } catch (error) {
    return {
      success: false,
      output: '',
      error: `获取LTC工具帮助信息异常: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
