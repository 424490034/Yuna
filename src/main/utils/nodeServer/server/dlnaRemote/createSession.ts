import { DLNARemoteConnectionCodeStore } from '../../store/dlnaRemote/connectionCode';
import { DLNARemoteConnectionConfig } from '../../types';

export type CreateDLNARemoteSessionRequest = void;

export type CreateDLNARemoteSessionResponse = DLNARemoteConnectionConfig;

export default async function (): Promise<CreateDLNARemoteSessionResponse> {
  return DLNARemoteConnectionCodeStore.query();
}
