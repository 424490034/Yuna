import { VideoTabKeys } from '../consts/tabs';
import { VideoContent } from './VideoContent';
import { Navigator } from './Navigator';
import { AssembleContent } from './AssembleContent';

export const VideoTabPages = {
  [VideoTabKeys.Navigator]: Navigator,
  [VideoTabKeys.FormatWorkshop]: VideoContent,
  [VideoTabKeys.AssembleWorkshop]: AssembleContent,
};
