import { LogicFuncProps } from '../../router';
import { getLTCVersion, LTCResult } from '../../../ltc';

export type GetLTCVersionResponse = LTCResult;

type GetLTCVersionProps = LogicFuncProps<void, GetLTCVersionResponse>;

/**
 * 获取LTC工具版本信息
 * 返回LTC工具的版本信息
 */
export default async function getLTCVersionAPI(
  _props: GetLTCVersionProps
): Promise<LTCResult> {
  try {
    // 调用LTC工具获取版本信息
    const result = await getLTCVersion();

    return result;
  } catch (error) {
    return {
      success: false,
      output: '',
      error: `获取LTC工具版本信息异常: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
