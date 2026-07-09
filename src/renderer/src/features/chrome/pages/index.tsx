import React from 'react';
import { ChromeMenuKey } from '../consts/chromeMenu';
import { ChromeLibraryPage } from './ChromeLibrary';

export const ChromeMenuTabPages = {
  [ChromeMenuKey.ChromeLibrary]: ChromeLibraryPage,
  [ChromeMenuKey.ChromeConfig]: () => <div></div>,
};
