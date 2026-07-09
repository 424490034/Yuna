/* eslint-disable @typescript-eslint/no-empty-object-type */
import { LogicFuncProps } from '../../../router';
import { getMicStatus } from '../../../../native/microphone';

type QueryMicResponse = {
  volume: number;
  isMute: boolean;
};

type QueryMicRequest = Record<string, never>;

type QueryMicProps = LogicFuncProps<QueryMicResponse, QueryMicRequest>;

export default async function (_requestData: QueryMicProps) {
  return getMicStatus();
}
