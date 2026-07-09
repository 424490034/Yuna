import { bluetoothWatcherStop } from '../../../native/bluetooth';
import { NodeIPCServerUrl } from '../../consts/router';
import { SocketFuncProps } from '../../router';
import { __bluetoothWatcherMap as bluetoothWatcherMap } from './watcherStart';

export type BluetoothWatcherStopRequest = { id: number };

type BluetoothWatcherStopProps = SocketFuncProps<
  BluetoothWatcherStopRequest,
  void
>;

export default async function (
  props: BluetoothWatcherStopProps,
): Promise<void> {
  const { socket, requestBody } = props;
  const idRaw = (requestBody?.id as number) ?? 0;
  const id = Number.isFinite(idRaw) ? idRaw : 0;
  const ok = id > 0 ? bluetoothWatcherStop(id) === true : false;

  if (ok) {
    bluetoothWatcherMap.get(socket.id)?.delete(id);
  }

  socket.emit(NodeIPCServerUrl.BluetoothWatcherStop, {
    ok,
    watcherId: id,
  });
}

