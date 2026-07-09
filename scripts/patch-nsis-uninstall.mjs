#!/usr/bin/env node
/**
 * Patch electron-builder to skip legacy uninstallers during overwrite upgrades.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

export const INSTALL_UTIL_NSH = join(
  ROOT,
  'node_modules',
  'app-builder-lib',
  'templates',
  'nsis',
  'include',
  'installUtil.nsh',
);

const PATCH_MARKER = 'yuan-platform-patched: skip legacy uninstaller';

const PATCHED_UNINSTALL_FUNCTION = [
  'Function uninstallOldVersion',
  `  ; ${PATCH_MARKER} on upgrades.`,
  '  Exch $0',
  '  DetailPrint "Skipping legacy uninstaller; continuing with overwrite install..."',
  '  ClearErrors',
  '  Pop $0',
  '  StrCpy $R0 0',
  '  Return',
  'FunctionEnd',
].join('\n');

const UNINSTALL_OLD_VERSION_FUNCTION = /Function uninstallOldVersion[\s\S]*?FunctionEnd/;
const GET_IN_QUOTES_HELPER = /Function GetInQuotes[\s\S]*?!macroend\r?\n\r?\n/;
const GET_FILE_PARENT_HELPER = /Function GetFileParent[\s\S]*?FunctionEnd\r?\n\r?\n/;

export function patchNsisUninstallTemplate(targetPath = INSTALL_UTIL_NSH) {
  if (!existsSync(targetPath)) {
    console.warn('[patch-nsis-uninstall] installUtil.nsh not found, skipping.');
    return false;
  }

  const original = readFileSync(targetPath, 'utf8');
  if (
    original.includes(PATCHED_UNINSTALL_FUNCTION) &&
    !GET_IN_QUOTES_HELPER.test(original) &&
    !GET_FILE_PARENT_HELPER.test(original)
  ) {
    return true;
  }

  if (!UNINSTALL_OLD_VERSION_FUNCTION.test(original)) {
    console.warn('[patch-nsis-uninstall] uninstallOldVersion function not found — template may have changed.');
    return false;
  }

  const withoutUnusedHelpers = original
    .replace(GET_IN_QUOTES_HELPER, '')
    .replace(GET_FILE_PARENT_HELPER, '');
  const patched = withoutUnusedHelpers.replace(UNINSTALL_OLD_VERSION_FUNCTION, PATCHED_UNINSTALL_FUNCTION);
  if (patched === original) {
    console.warn('[patch-nsis-uninstall] No changes applied.');
    return false;
  }

  writeFileSync(targetPath, patched, 'utf8');
  console.log('[patch-nsis-uninstall] Patched installUtil.nsh.');
  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ok = patchNsisUninstallTemplate();
  process.exit(ok ? 0 : 1);
}
