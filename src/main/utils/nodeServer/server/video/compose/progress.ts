import { NodeIPCServerUrl } from '../../../consts/router';
import { LogicFuncProps, SocketFuncProps } from '../../../router';
import { GeneralProgress } from '../../../store/progress/generalProgress';
import { VideoTaskStatus } from '../../../types/video/taskStatus';

export type ComposeProgressSocketRequest = { uuid: string };
export type ComposeProgressQueryRequest = { uuid: string };
export type ComposeProgressQueryResponse = {
  uuid: string;
  progress: number;
  status: VideoTaskStatus;
};

type ProgressSocketProps = SocketFuncProps<ComposeProgressSocketRequest, void>;
type ProgressQueryProps = LogicFuncProps<
  ComposeProgressQueryResponse,
  ComposeProgressQueryRequest
>;

export async function composeProgressSocket(requestData: ProgressSocketProps) {
  const { socket, requestBody } = requestData;
  const { uuid } = requestBody;
  const post = () => {
    const p = GeneralProgress.get(uuid);
    socket.emit(NodeIPCServerUrl.VideoComposeProgress, {
      uuid,
      progress: p?.progress || 0,
      status: p?.status || VideoTaskStatus.WaitFormat,
    });
    if (
      p &&
      p.status === VideoTaskStatus.Formating &&
      (p.progress || 0) <= 100
    ) {
      setTimeout(post, 500);
    }
  };
  post();
}

export default async function (
  requestData: ProgressQueryProps,
): Promise<ComposeProgressQueryResponse> {
  const {
    requestBody: { body },
  } = requestData;
  const uuid = body?.uuid;
  if (!uuid) throw '参数错误';
  const p = GeneralProgress.get(uuid);
  return {
    uuid,
    progress: p?.progress || 0,
    status: p?.status || VideoTaskStatus.WaitFormat,
  };
}
