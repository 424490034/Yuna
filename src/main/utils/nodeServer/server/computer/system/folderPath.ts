import { getSystemPaths } from '../../../../systemFolder';
import { SystemPathOption } from '../../../types/computer/systemPaths';

export type SystemFolderPathResponse = SystemPathOption[];

export default async () => {
  const systemFolderPaths = getSystemPaths();

  return systemFolderPaths;
};
