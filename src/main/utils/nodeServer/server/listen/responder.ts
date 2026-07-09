import { ListenToResponderStore } from '../../store/listen/responder';
import { randomCode } from '../../utils/randomCode';

export default async () => {
  return {
    name: ListenToResponderStore.getName() || randomCode(),
  };
};
