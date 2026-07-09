import {
  bluetoothWatcherStart,
  BluetoothWatcherEvent,
} from '../../../native/bluetooth';
import { NodeIPCServerUrl } from '../../consts/router';
import { SocketFuncProps } from '../../router';

export type BluetoothWatcherStartRequest = Record<string, never>;

type BluetoothWatcherStartProps = SocketFuncProps<
  BluetoothWatcherStartRequest,
  void
>;

const bluetoothWatcherMap: Map<string, Set<number>> = new Map();

export default async function (
  props: BluetoothWatcherStartProps,
): Promise<void> {
  const { socket } = props;

  const watcherId = bluetoothWatcherStart((evt: BluetoothWatcherEvent) => {
    socket.emit(NodeIPCServerUrl.BluetoothWatcherStart, {
      ok: true,
      watcherId,
      event: evt,
    });
  });

  if (!bluetoothWatcherMap.has(socket.id)) {
    bluetoothWatcherMap.set(socket.id, new Set<number>());
  }
  bluetoothWatcherMap.get(socket.id)?.add(watcherId);

  socket.emit(NodeIPCServerUrl.BluetoothWatcherStart, {
    ok: watcherId > 0,
    watcherId,
  });
}

export const __bluetoothWatcherMap = bluetoothWatcherMap;
