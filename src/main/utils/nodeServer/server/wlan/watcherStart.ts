import { wlanWatcherStart, WlanWatcherEvent } from '../../../native/wlan';
import { NodeIPCServerUrl } from '../../consts/router';
import { SocketFuncProps } from '../../router';

export type WlanWatcherStartRequest = {
  intervalMs?: number;
};

type WlanWatcherStartProps = SocketFuncProps<WlanWatcherStartRequest, void>;

const wlanWatcherMap: Map<string, Set<number>> = new Map();

export default async function (
  props: WlanWatcherStartProps,
): Promise<void> {
  const { socket, requestBody } = props;
  const intervalRaw = (requestBody?.intervalMs as number) ?? 3000;
  const intervalMs = Number.isFinite(intervalRaw) && intervalRaw >= 200 ? intervalRaw : 3000;

  const watcherId = wlanWatcherStart(
    (evt: WlanWatcherEvent) => {
      socket.emit(NodeIPCServerUrl.WlanWatcherStart, {
        ok: true,
        watcherId,
        event: evt,
      });
    },
    { intervalMs },
  );

  if (!wlanWatcherMap.has(socket.id)) {
    wlanWatcherMap.set(socket.id, new Set<number>());
  }
  wlanWatcherMap.get(socket.id)?.add(watcherId);

  socket.emit(NodeIPCServerUrl.WlanWatcherStart, {
    ok: watcherId > 0,
    watcherId,
    intervalMs,
  });
}

export const __wlanWatcherMap = wlanWatcherMap;

