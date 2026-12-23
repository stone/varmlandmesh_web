/* MeshCore Repeater Command Center — Shared Utilities & LoRa Physics */
(function (root) {
  'use strict';

  var MeshDash = root.MeshDash = root.MeshDash || {};

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function formatClockTime(ts) {
    var d = ts instanceof Date ? ts : new Date(ts);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }

  function formatShortTime(ts) {
    var d = ts instanceof Date ? ts : new Date(ts);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function formatUptime(secs) {
    if (secs === null || secs === undefined || isNaN(secs)) return '—';
    secs = Math.max(0, Math.floor(secs));
    var d = Math.floor(secs / 86400);
    var h = Math.floor((secs % 86400) / 3600);
    var m = Math.floor((secs % 3600) / 60);
    var s = secs % 60;
    if (d > 0) return d + 'd ' + h + 'h ' + m + 'm';
    if (h > 0) return h + 'h ' + m + 'm ' + s + 's';
    if (m > 0) return m + 'm ' + s + 's';
    return s + 's';
  }

  function formatBytes(n) {
    if (n === null || n === undefined || isNaN(n)) return '0 B';
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(2) + ' MB';
  }

  function formatRelativeTime(unixMs) {
    if (!unixMs) return '—';
    var diffSec = Math.floor((Date.now() - unixMs) / 1000);
    if (diffSec < 0) return 'in ' + Math.abs(diffSec) + 's';
    if (diffSec < 5) return 'just now';
    if (diffSec < 60) return diffSec + 's ago';
    if (diffSec < 3600) return Math.floor(diffSec / 60) + 'm ago';
    if (diffSec < 86400) return Math.floor(diffSec / 3600) + 'h ago';
    return Math.floor(diffSec / 86400) + 'd ago';
  }

  /* Piecewise-linear 1S Li-Ion / LiPo OCV curve (3.0V -> 0%, 4.2V -> 100%) */
  var LION_CURVE = [
    [3000, 0],
    [3300, 5],
    [3500, 12],
    [3600, 22],
    [3680, 35],
    [3740, 50],
    [3800, 62],
    [3870, 74],
    [3950, 84],
    [4030, 91],
    [4120, 97],
    [4200, 100]
  ];

  function formatBattery(mv) {
    if (mv === null || mv === undefined || isNaN(mv) || mv <= 0) {
      return { mv: 0, volts: '—', percent: 0, state: 'unknown', label: 'No Batt' };
    }
    var pct = 0;
    if (mv <= LION_CURVE[0][0]) {
      pct = 0;
    } else if (mv >= LION_CURVE[LION_CURVE.length - 1][0]) {
      pct = 100;
    } else {
      for (var i = 0; i < LION_CURVE.length - 1; i++) {
        var a = LION_CURVE[i];
        var b = LION_CURVE[i + 1];
        if (mv >= a[0] && mv <= b[0]) {
          pct = a[1] + ((mv - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
          break;
        }
      }
    }
    pct = Math.round(Math.max(0, Math.min(100, pct)));
    var state = 'good';
    var label = 'Healthy';
    if (mv >= 4250) {
      state = 'usb';
      label = 'USB / Chg';
    } else if (pct <= 15) {
      state = 'critical';
      label = 'Critical';
    } else if (pct <= 35) {
      state = 'low';
      label = 'Low';
    }
    return {
      mv: Math.round(mv),
      volts: (mv / 1000).toFixed(2) + 'V',
      percent: pct,
      state: state,
      label: label
    };
  }

  function formatSignalGrade(rssi, snr) {
    if ((rssi === null || rssi === undefined || isNaN(rssi)) &&
        (snr === null || snr === undefined || isNaN(snr))) {
      return { label: 'N/A', bars: 0, cls: 'muted' };
    }
    var s = Number(snr);
    var r = Number(rssi);
    if (isNaN(s)) s = 0;
    if (isNaN(r)) r = -120;
    if (s >= 6 && r >= -95) return { label: 'Excellent', bars: 4, cls: 'emerald' };
    if (s >= 0 && r >= -108) return { label: 'Good', bars: 3, cls: 'cyan' };
    if (s >= -7 && r >= -118) return { label: 'Fair', bars: 2, cls: 'amber' };
    return { label: 'Weak', bars: 1, cls: 'rose' };
  }

  /* MeshCore stats-core .errors bitmask */
  var ERROR_FLAGS = [
    { bit: 1, name: 'ERR_EVENT_FULL', desc: 'Packet memory pool full' },
    { bit: 2, name: 'ERR_EVENT_CAD_TIMEOUT', desc: 'CAD busy >4s, forced TX' },
    { bit: 4, name: 'ERR_EVENT_STARTRX_TIMEOUT', desc: 'Radio out of RX >8s' }
  ];

  function decodeErrorFlags(bitmask) {
    var mask = Number(bitmask) || 0;
    var active = [];
    for (var i = 0; i < ERROR_FLAGS.length; i++) {
      if ((mask & ERROR_FLAGS[i].bit) !== 0) {
        active.push(ERROR_FLAGS[i]);
      }
    }
    var knownBits = 1 | 2 | 4;
    if ((mask & ~knownBits) !== 0) {
      active.push({
        bit: mask & ~knownBits,
        name: 'ERR_UNKNOWN_0x' + (mask & ~knownBits).toString(16).toUpperCase(),
        desc: 'Unrecognized debug flag'
      });
    }
    return active;
  }

  /* LoRa RF Physics Calculator (Semtech SX126x / SX127x formula) */
  function calcLoraMetrics(bwKhz, sf, cr, payloadBytes, preambleSymbols) {
    var bw = Number(bwKhz) || 62.5; // kHz
    var SF = Number(sf) || 8;
    var CR = Number(cr) || 8; // 5..8 representing 4/5..4/8
    var PL = (payloadBytes !== undefined && payloadBytes !== null) ? Number(payloadBytes) : 64;
    var preamble = preambleSymbols || 16;

    // Symbol duration in milliseconds: 2^SF / BW_kHz
    var tSymMs = Math.pow(2, SF) / bw;
    var tPreambleMs = (preamble + 4.25) * tSymMs;

    // Low data rate optimization enabled when symbol duration >= 16ms
    var de = tSymMs >= 16.0 ? 1 : 0;
    var ih = 0; // explicit header
    var crc = 1; // CRC enabled

    var num = 8 * PL - 4 * SF + 28 + 16 * crc - 20 * ih;
    var den = 4 * (SF - 2 * de);
    var payloadSymbNb = 8 + Math.max(Math.ceil(num / den) * CR, 0);
    var tPayloadMs = payloadSymbNb * tSymMs;
    var toaMs = tPreambleMs + tPayloadMs;

    // Effective bit rate in bps: SF * (4 / CR) * (BW_Hz / 2^SF)
    var bitrateBps = SF * (4 / CR) * ((bw * 1000) / Math.pow(2, SF));

    // Typical receiver sensitivity estimate (NF = 6 dB)
    var snrLimitBySf = { 5: -2.5, 6: -5, 7: -7.5, 8: -10, 9: -12.5, 10: -15, 11: -17.5, 12: -20 };
    var snrLimit = snrLimitBySf[SF] !== undefined ? snrLimitBySf[SF] : -10;
    var sensitivityDbm = -174 + 10 * Math.log10(bw * 1000) + 6 + snrLimit;

    return {
      symbolMs: tSymMs,
      bitrateBps: bitrateBps,
      toaMs: toaMs,
      sensitivityDbm: sensitivityDbm,
      ldro: de === 1
    };
  }

  /* Byte & Hex conversion helpers */
  function hexToBytes(hex) {
    if (!hex) return new Uint8Array(0);
    var clean = String(hex).replace(/[^0-9a-fA-F]/g, '');
    if (clean.length % 2 !== 0) clean = clean.slice(0, -1);
    var out = new Uint8Array(clean.length / 2);
    for (var i = 0; i < out.length; i++) {
      out[i] = parseInt(clean.substr(i * 2, 2), 16);
    }
    return out;
  }

  function bytesToHex(bytes, upper) {
    var out = '';
    for (var i = 0; i < bytes.length; i++) {
      var h = bytes[i].toString(16);
      if (h.length < 2) h = '0' + h;
      out += h;
    }
    return upper ? out.toUpperCase() : out;
  }

  function base64ToBytes(b64) {
    if (!b64) return new Uint8Array(0);
    var clean = String(b64).trim();
    var binary;
    if (typeof atob === 'function') {
      binary = atob(clean);
    } else if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(clean, 'base64'));
    } else {
      throw new Error('Base64 decoder unavailable');
    }
    var out = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }

  function bytesToBase64(bytes) {
    if (typeof btoa === 'function') {
      var bin = '';
      for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin);
    }
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(bytes).toString('base64');
    }
    return '';
  }

  function formatHexDump(bytes, width) {
    var cols = width || 16;
    if (!bytes || !bytes.length) return '(no raw bytes)';
    var lines = [];
    for (var offset = 0; offset < bytes.length; offset += cols) {
      var hexParts = [];
      var ascii = '';
      for (var i = 0; i < cols; i++) {
        if (offset + i < bytes.length) {
          var b = bytes[offset + i];
          var h = b.toString(16).toUpperCase();
          hexParts.push(h.length < 2 ? '0' + h : h);
          ascii += (b >= 32 && b <= 126) ? String.fromCharCode(b) : '.';
        } else {
          hexParts.push('  ');
          ascii += ' ';
        }
        if (i === 7) hexParts.push('');
      }
      var offStr = offset.toString(16).toUpperCase();
      while (offStr.length < 4) offStr = '0' + offStr;
      lines.push(offStr + '  ' + hexParts.join(' ') + '  |' + ascii + '|');
    }
    return lines.join('\n');
  }

  /* Download helpers */
  function downloadBlob(content, mime, filename) {
    var blob = new Blob([content], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
  }

  function downloadJSON(obj, filename) {
    downloadBlob(JSON.stringify(obj, null, 2), 'application/json', filename);
  }

  function csvEscape(v) {
    var s = (v === null || v === undefined) ? '' : String(v);
    if (/[",\n\r]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function downloadCSV(rows, filename) {
    if (!rows || !rows.length) {
      downloadBlob('', 'text/csv', filename);
      return;
    }
    var keys = Object.keys(rows[0]);
    var lines = [keys.map(csvEscape).join(',')];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      lines.push(keys.map(function (k) { return csvEscape(r[k]); }).join(','));
    }
    downloadBlob(lines.join('\n'), 'text/csv;charset=utf-8', filename);
  }

  /* Toast Notification */
  function toast(message, type, durationMs) {
    if (typeof document === 'undefined') return;
    var container = document.getElementById('toast-container');
    if (!container) return;
    var el = document.createElement('div');
    el.className = 'toast toast-' + (type || 'info');
    el.innerHTML = '<span>' + escapeHtml(message) + '</span>';
    container.appendChild(el);
    var ttl = durationMs || 3600;
    setTimeout(function () {
      el.style.opacity = '0';
      el.style.transition = 'opacity 220ms ease';
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 240);
    }, ttl);
  }

  /* Safe localStorage wrapper */
  var storage = {
    get: function (key, fallback) {
      try {
        var raw = root.localStorage.getItem('meshcore_dash_' + key);
        if (raw === null || raw === undefined) return fallback;
        return JSON.parse(raw);
      } catch (e) {
        return fallback;
      }
    },
    set: function (key, val) {
      try {
        root.localStorage.setItem('meshcore_dash_' + key, JSON.stringify(val));
      } catch (e) {
        // Ignore quota / privacy errors
      }
    }
  };

  function getCssVar(name, fallback) {
    if (typeof root.getComputedStyle !== 'function' || typeof document === 'undefined') {
      return fallback;
    }
    var val = root.getComputedStyle(document.documentElement).getPropertyValue(name);
    return (val && val.trim()) ? val.trim() : fallback;
  }

  /* UTF-8 helpers */
  function decodeUtf8(bytes) {
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    }
    var out = '';
    for (var i = 0; i < bytes.length; i++) {
      out += String.fromCharCode(bytes[i]);
    }
    return out;
  }

  function encodeUtf8(str) {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(str);
    }
    var out = new Uint8Array(str.length);
    for (var i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xFF;
    return out;
  }

  MeshDash.utils = {
    escapeHtml: escapeHtml,
    pad2: pad2,
    formatClockTime: formatClockTime,
    formatShortTime: formatShortTime,
    formatUptime: formatUptime,
    formatBytes: formatBytes,
    formatRelativeTime: formatRelativeTime,
    formatBattery: formatBattery,
    formatSignalGrade: formatSignalGrade,
    decodeErrorFlags: decodeErrorFlags,
    ERROR_FLAGS: ERROR_FLAGS,
    calcLoraMetrics: calcLoraMetrics,
    hexToBytes: hexToBytes,
    bytesToHex: bytesToHex,
    base64ToBytes: base64ToBytes,
    bytesToBase64: bytesToBase64,
    formatHexDump: formatHexDump,
    downloadJSON: downloadJSON,
    downloadCSV: downloadCSV,
    toast: toast,
    storage: storage,
    getCssVar: getCssVar,
    decodeUtf8: decodeUtf8,
    encodeUtf8: encodeUtf8
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
