import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { SpeedTestResult } from '../../../../aria2/speedLimit';

type RunSpeedTestProps = LogicFuncProps<Record<string, never>, SpeedTestResult>;

/**
 * 运行限速测速
 * @returns 测速结果
 */
export default async function runSpeedTest(
  _props: RunSpeedTestProps,
): Promise<SpeedTestResult> {
  return Aria2Application.runSpeedLimitTest();
}
