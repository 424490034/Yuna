/**
 * 七期运行时域处理器映射 — 域标识到动作表的静态注册。
 */

import { evalDomain } from './evalDomain';
import { webkitDomain } from './webkitDomain';
import { proToolsDomain } from './proToolsDomain';
import { downloadsDomain } from './downloadsDomain';
import { launchDomain } from './launchDomain';
import { ovnfsDomain } from './ovnfsDomain';
import { predictDomain } from './predictDomain';
import { tinyDomain } from './tinyDomain';
import { spotlightDomain } from './spotlightDomain';
import { disasmDomain } from './disasmDomain';
import type { Phase7DomainHandlerMap } from './types';

/** 全部域的动作映射（缺一即编译失败） */
export const PHASE7_DOMAIN_HANDLERS: Phase7DomainHandlerMap = {
  eval: evalDomain,
  webkit: webkitDomain,
  proTools: proToolsDomain,
  downloads: downloadsDomain,
  launch: launchDomain,
  ovnfs: ovnfsDomain,
  predict: predictDomain,
  tiny: tinyDomain,
  spotlight: spotlightDomain,
  disasm: disasmDomain,
};
