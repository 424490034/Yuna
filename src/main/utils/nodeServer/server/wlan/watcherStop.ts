import { wlanWatcherStop } from '../../../native/wlan';
import { NodeIPCServerUrl } from '../../consts/router';
import { SocketFuncProps } from '../../router';
import { __wlanWatcherMap as wlanWatcherMap } from './watcherStart';

export type WlanWatcherStopRequest = { id: number };

type WlanWatcherStopProps = SocketFuncProps<WlanWatcherStopRequest, void>;

export default async function (
  props: WlanWatcherStopProps,
): Promise<void> {
  const { socket, requestBody } = props;
  const idRaw = (requestBody?.id as number) ?? 0;
  const id = Number.isFinite(idRaw) ? idRaw : 0;
  const ok = id > 0 ? wlanWatcherStop(id) === true : false;

  if (ok) {
    wlanWatcherMap.get(socket.id)?.delete(id);
  }

  socket.emit(NodeIPCServerUrl.WlanWatcherStop, {
    ok,
    watcherId: id,
  });
}

