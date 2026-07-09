/* eslint-disable @typescript-eslint/no-empty-object-type */
import { LogicFuncProps } from '../../../router';
import { getMonitorState } from '../../../../native/monitor';

type QueryMonitorResponse = boolean;

type QueryMonitorRequest = Record<string, never>;

type QueryMonitorProps = LogicFuncProps<
  QueryMonitorResponse,
  QueryMonitorRequest
>;

export default async function (_requestData: QueryMonitorProps) {
  return getMonitorState();
}
