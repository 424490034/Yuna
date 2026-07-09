#!/usr/bin/env node
// Simple WLAN native addon test runner (Node-only)
// Usage examples:
//   node scripts/native-tests/wlan.js scan [--raw|--aggregate]
//   node scripts/native-tests/wlan.js scan-stream [--raw|--aggregate] [--onlyDisconnected true|false]
//   node scripts/native-tests/wlan.js info --ssid "MyWifi"
//   node scripts/native-tests/wlan.js connect --ssid "MyWifi" --password "pass" --autoConnect true
//   node scripts/native-tests/wlan.js disconnect
//   node scripts/native-tests/wlan.js connected
/* eslint-disable @typescript-eslint/no-require-imports */

const path = require('path');
const os = require('os');

function loadNative() {
  try {
    // Prefer bindings if available
    // eslint-disable-next-line global-require
    return require('bindings')('web-manage-pci');
  } catch (_) {
    const candidates = [
      path.resolve(__dirname, '../../build/Release/web-manage-pci.node'),
      path.resolve(__dirname, '../../src/build/Release/web-manage-pci.node'),
    ];
    for (const p of candidates) {
      try {
        // eslint-disable-next-line global-require
        return require(p);
      } catch (_) {
        // try next candidate
      }
    }
    console.error('Failed to load native addon web-manage-pci.');
    console.error('Ensure native addon is built for Node:');
    console.error('  1) npm run install:all');
    console.error('  2) npm run gyp-rebuild');
    process.exit(1);
  }
}

function assertFn(native, name) {
  if (!native || typeof native[name] !== 'function') {
    console.error(`Native function '${name}' not available.`);
    console.error('Rebuild native addon and retry:');
    console.error('  npm run install:all && npm run gyp-rebuild');
    process.exit(1);
  }
}

function getArg(args, name) {
  const idx = args.indexOf(`--${name}`);
  if (idx !== -1 && idx + 1 < args.length) return args[idx + 1];
  return undefined;
}

function getBoolArg(args, name) {
  const val = getArg(args, name);
  if (val === undefined) return undefined;
  return val === 'true' || val === '1';
}

function hasFlag(args, name) {
  return args.includes(`--${name}`);
}

function usage() {
  console.log('Usage: node scripts/native-tests/wlan.js <command> [options]');
  console.log('Commands:');
  console.log('  scan [--raw | --aggregate] [--availableOnly]  # default: --aggregate');
  console.log('  scan-stream [--raw | --aggregate] [--onlyDisconnected true|false]');
  console.log('  info --ssid <ssid>');
  console.log('  connect --ssid <ssid> [--password <pwd>] [--autoConnect true|false]');
  console.log('  disconnect');
  console.log('  config [--activeScan true|false] [--attempts N] [--delayMs M] [--warmupDelayMs W] [--enableBackground true|false]');
  console.log('  watch [--durationSec N] [--intervalMs M]');
  console.log('  connected');
}

async function main() {
  if (os.platform() !== 'win32') {
    console.error('This test script currently supports Windows only.');
    process.exit(1);
  }
  const native = loadNative();
  assertFn(native, 'wlanScan');
  assertFn(native, 'wlanScanStream');
  assertFn(native, 'wlanConnect');
  assertFn(native, 'wlanDisconnect');
  assertFn(native, 'wlanNetworkInfo');
  assertFn(native, 'wlanSetScanConfig');
  assertFn(native, 'wlanWatcherStart');
  assertFn(native, 'wlanWatcherStop');
  assertFn(native, 'wlanConnected');
  const { wlanScan, wlanScanStream, wlanConnect, wlanDisconnect, wlanNetworkInfo, wlanSetScanConfig, wlanWatcherStart, wlanWatcherStop, wlanConnected } = native;
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (!cmd || !['scan', 'scan-stream', 'info', 'connect', 'disconnect', 'config', 'watch', 'connected'].includes(cmd)) {
    usage();
    process.exit(1);
  }

  try {
    switch (cmd) {
      case 'scan': {
        const modeRaw = hasFlag(args, 'raw');
        const modeAgg = hasFlag(args, 'aggregate');
        const onlyAvailable = hasFlag(args, 'availableOnly') || hasFlag(args, 'available');
        const preferAgg = modeRaw ? false : true; // default aggregate unless --raw specified
        let res = wlanScan();
        if (onlyAvailable) {
          res = filterAvailableNetworks(res);
        }
        if (preferAgg || modeAgg) {
          const aggregated = aggregateScanResult(res);
          console.log(JSON.stringify(aggregated, null, 2));
        } else {
          console.log(JSON.stringify(res, null, 2));
        }
        break;
      }
      case 'scan-stream': {
        const mode = hasFlag(args, 'raw') ? 'raw' : 'aggregate';
        const onlyDisconnectedArg = getBoolArg(args, 'onlyDisconnected');
        const onlyDisconnected = typeof onlyDisconnectedArg === 'boolean' ? onlyDisconnectedArg : false;
        const count = wlanScanStream((n) => {
          if (onlyDisconnected && n && n.isConnected) return;
          console.log(JSON.stringify(n, null, 2));
        }, mode);
        console.log(`count=${count}`);
        break;
      }
      case 'info': {
        const ssid = getArg(args, 'ssid') || '';
        if (!ssid) {
          console.error('Missing --ssid');
          usage();
          process.exit(1);
        }
        const res = wlanNetworkInfo({ ssid });
        console.log(JSON.stringify(res, null, 2));
        break;
      }
      case 'connect': {
        const ssid = getArg(args, 'ssid') || '';
        if (!ssid) {
          console.error('Missing --ssid');
          usage();
          process.exit(1);
        }
        const password = getArg(args, 'password');
        const autoConnectArg = getBoolArg(args, 'autoConnect');
        const autoConnect = typeof autoConnectArg === 'boolean' ? autoConnectArg : true;
        const res = wlanConnect({ ssid, password, autoConnect });
        console.log(JSON.stringify(res, null, 2));
        break;
      }
      case 'disconnect': {
        const res = wlanDisconnect();
        console.log(JSON.stringify(res, null, 2));
        break;
      }
      case 'config': {
        const activeScanArg = getBoolArg(args, 'activeScan');
        const attemptsArg = parseInt(getArg(args, 'attempts') || '', 10);
        const delayMsArg = parseInt(getArg(args, 'delayMs') || '', 10);
        const warmupMsArg = parseInt(getArg(args, 'warmupDelayMs') || '', 10);
        const enableBgArg = getBoolArg(args, 'enableBackground');
        const cfg = {};
        if (typeof activeScanArg === 'boolean') cfg.activeScan = activeScanArg;
        if (!Number.isNaN(attemptsArg)) cfg.attempts = attemptsArg;
        if (!Number.isNaN(delayMsArg)) cfg.delayMs = delayMsArg;
        if (!Number.isNaN(warmupMsArg)) cfg.warmupDelayMs = warmupMsArg;
        if (typeof enableBgArg === 'boolean') cfg.enableBackground = enableBgArg;
        const ok = wlanSetScanConfig(cfg);
        console.log(JSON.stringify({ ok }, null, 2));
        break;
      }
      case 'watch': {
        const durationSecArg = parseInt(getArg(args, 'durationSec') || '', 10);
        const intervalMsArg = parseInt(getArg(args, 'intervalMs') || '', 10);
        const durationSec = !Number.isNaN(durationSecArg) ? durationSecArg : 12;
        const intervalMs = !Number.isNaN(intervalMsArg) ? intervalMsArg : 3000;
        const seen = new Map();
        const id = wlanWatcherStart((evt) => {
          if (!evt || typeof evt !== 'object') return;
          const type = evt.type;
          const net = evt.network || {};
          const ssid = typeof net.ssid === 'string' ? net.ssid : '';
          const sq = typeof net.signalQuality === 'number' ? net.signalQuality : 0;
          const bssid = typeof net.bssid === 'string' ? net.bssid : '';
          const key = ssid || bssid || `${Date.now()}`;
          seen.set(key, { type, ssid, sq, bssid });
          console.log(JSON.stringify(evt, null, 2));
        }, { intervalMs });
        if (!id || id <= 0) {
          console.error('Failed to start WLAN watcher');
          process.exit(1);
        }
        await new Promise((resolve) => setTimeout(resolve, durationSec * 1000));
        const ok = wlanWatcherStop(id);
        console.log(JSON.stringify({ ok, watcherId: id, events: seen.size }, null, 2));
        break;
      }
      case 'connected': {
        const res = wlanConnected();
        console.log(JSON.stringify(res, null, 2));
        break;
      }
      default: {
        usage();
        process.exit(1);
      }
    }
  } catch (err) {
    console.error('Error:', err && err.message ? err.message : String(err));
    process.exit(1);
  }
}

main();

// Aggregate networks by SSID, choosing connected or best signal entry
function aggregateScanResult(res) {
  const obj = (res && typeof res === 'object') ? res : {};
  const raw = Array.isArray(obj.networks) ? obj.networks : [];
  const groups = new Map();
  for (const n of raw) {
    const ssid = (n && typeof n === 'object' && typeof n.ssid === 'string') ? n.ssid : '';
    if (!ssid) continue;
    if (!groups.has(ssid)) groups.set(ssid, []);
    groups.get(ssid).push(n);
  }
  const out = [];
  for (const [ssid, arr] of groups.entries()) {
    const connected = arr.filter((n) => !!n.isConnected);
    const pickFrom = connected.length > 0 ? connected : arr;
    let chosen = pickFrom[0];
    for (const n of pickFrom) {
      const a = (typeof n.signalQuality === 'number') ? n.signalQuality : 0;
      const b = (typeof chosen.signalQuality === 'number') ? chosen.signalQuality : 0;
      if (a > b) chosen = n;
    }
    const merged = {
      ssid,
      signalQuality: typeof chosen.signalQuality === 'number' ? chosen.signalQuality : 0,
      securityEnabled: !!chosen.securityEnabled,
      isConnected: arr.some((n) => !!n.isConnected),
      hasProfile: arr.some((n) => !!n.hasProfile),
      autoConnect: !!chosen.autoConnect,
      hasSavedPassword: arr.some((n) => !!n.hasSavedPassword),
    };
    if (typeof chosen.bssid === 'string' && chosen.bssid) merged.bssid = chosen.bssid;
    if (typeof chosen.profileName === 'string' && chosen.profileName) {
      merged.profileName = chosen.profileName;
    } else {
      const pn = arr.find((n) => typeof n.profileName === 'string' && n.profileName)?.profileName;
      if (pn) merged.profileName = pn;
    }
    if (typeof chosen.savedPassword === 'string' && chosen.savedPassword) {
      merged.savedPassword = chosen.savedPassword;
    } else {
      const sp = arr.find((n) => typeof n.savedPassword === 'string' && n.savedPassword)?.savedPassword;
      if (sp) merged.savedPassword = sp;
    }
    if (typeof chosen.interfaceDescription === 'string' && chosen.interfaceDescription) {
      merged.interfaceDescription = chosen.interfaceDescription;
    }
    if (typeof chosen.bssType === 'string' && chosen.bssType) merged.bssType = chosen.bssType;
    if (typeof chosen.centerFrequencyMHz === 'number' && chosen.centerFrequencyMHz > 0) {
      merged.centerFrequencyMHz = chosen.centerFrequencyMHz;
    }
    if (typeof chosen.channel === 'number' && chosen.channel > 0) merged.channel = chosen.channel;
    if (typeof chosen.rssiDbm === 'number') merged.rssiDbm = chosen.rssiDbm;
    if (typeof chosen.band === 'string' && chosen.band) {
      merged.band = chosen.band;
    } else {
      const b = arr.find((n) => typeof n.band === 'string' && n.band)?.band;
      if (b) merged.band = b;
    }
    out.push(merged);
  }
  return { networks: out };
}

// Filter out known-only entries; keep networks that are currently discoverable.
function filterAvailableNetworks(res) {
  const obj = (res && typeof res === 'object') ? res : {};
  const raw = Array.isArray(obj.networks) ? obj.networks : [];
  const out = [];
  for (const n of raw) {
    const sq = (n && typeof n.signalQuality === 'number') ? n.signalQuality : 0;
    const hasRadio = (typeof n.centerFrequencyMHz === 'number' && n.centerFrequencyMHz > 0)
      || (typeof n.channel === 'number' && n.channel > 0)
      || (typeof n.rssiDbm === 'number')
      || (typeof n.bssid === 'string' && !!n.bssid);
    if (sq > 0 || hasRadio) out.push(n);
  }
  return { networks: out };
}
