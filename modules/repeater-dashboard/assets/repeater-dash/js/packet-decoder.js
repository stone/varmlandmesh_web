/* MeshCore Repeater Command Center — Packet & Serial Log Decoder */
(function (root) {
  'use strict';

  var MeshDash = root.MeshDash = root.MeshDash || {};

  var PAYLOAD_TYPES = {
    0:  { key: 'REQ',       label: 'REQ',       color: 'blue',    desc: 'Encrypted Request' },
    1:  { key: 'RESPONSE',  label: 'RESPONSE',  color: 'blue',    desc: 'Encrypted Response' },
    2:  { key: 'TXT_MSG',   label: 'TXT_MSG',   color: 'cyan',    desc: 'Direct Text Message (Encrypted)' },
    3:  { key: 'ACK',       label: 'ACK',       color: 'emerald', desc: 'Delivery Acknowledgment' },
    4:  { key: 'ADVERT',    label: 'ADVERT',    color: 'violet',  desc: 'Signed Node Advertisement' },
    5:  { key: 'GRP_TXT',   label: 'GRP_TXT',   color: 'amber',   desc: 'Group Channel Message' },
    6:  { key: 'GRP_DATA',  label: 'GRP_DATA',  color: 'orange',  desc: 'Group Datagram' },
    7:  { key: 'ANON_REQ',  label: 'ANON_REQ',  color: 'blue',    desc: 'Anonymous Request' },
    8:  { key: 'PATH',      label: 'PATH',      color: 'cyan',    desc: 'Returned Route Path' },
    9:  { key: 'TRACE',     label: 'TRACE',     color: 'emerald', desc: 'SNR Trace Route' },
    10: { key: 'MULTIPART', label: 'MULTIPART', color: 'orange',  desc: 'Multipart Frame' },
    11: { key: 'CONTROL',   label: 'CONTROL',   color: 'rose',    desc: 'Control / Discovery' },
    15: { key: 'RAW_CUSTOM',label: 'CUSTOM',    color: 'muted',   desc: 'Raw Custom Payload' }
  };

  var ROUTE_TYPES = {
    0: { key: 'T_FLOOD',  short: 'TF', label: 'Transport Flood' },
    1: { key: 'FLOOD',    short: 'F',  label: 'Flood' },
    2: { key: 'DIRECT',   short: 'D',  label: 'Direct' },
    3: { key: 'T_DIRECT', short: 'TD', label: 'Transport Direct' }
  };

  var ADVERT_ROLES = {
    0: 'Unknown',
    1: 'Chat',
    2: 'Repeater',
    3: 'Room Server',
    4: 'Sensor'
  };

  function getPayloadTypeInfo(typeId) {
    return PAYLOAD_TYPES[typeId] || {
      key: 'TYPE_' + typeId,
      label: 'T' + typeId,
      color: 'muted',
      desc: 'Payload type ' + typeId
    };
  }

  function getRouteInfo(routeCode) {
    if (typeof routeCode === 'number') {
      return ROUTE_TYPES[routeCode] || { key: 'UNK', short: '?', label: 'Unknown' };
    }
    var r = String(routeCode || '').trim().toUpperCase();
    if (r === 'F' || r === 'FLOOD') return ROUTE_TYPES[1];
    if (r === 'D' || r === 'DIRECT') return ROUTE_TYPES[2];
    if (r === 'TF' || r === 'T_FLOOD') return ROUTE_TYPES[0];
    if (r === 'TD' || r === 'T_DIRECT') return ROUTE_TYPES[3];
    return { key: r || 'UNK', short: r || '?', label: r || 'Unknown' };
  }

  function readUint32LE(bytes, off) {
    return (bytes[off] | (bytes[off + 1] << 8) | (bytes[off + 2] << 16) | (bytes[off + 3] << 24)) >>> 0;
  }

  function readInt32LE(bytes, off) {
    return (bytes[off] | (bytes[off + 1] << 8) | (bytes[off + 2] << 16) | (bytes[off + 3] << 24)) | 0;
  }

  /* Decode ADVERT payload */
  function decodeAdvertPayload(payload) {
    if (!payload || payload.length < 100) {
      return { valid: false, reason: 'ADVERT payload too short (' + (payload ? payload.length : 0) + 'B)' };
    }
    var bytesToHex = MeshDash.utils.bytesToHex;
    var pubKey = bytesToHex(payload.slice(0, 32), true);
    var timestamp = readUint32LE(payload, 32);
    var signature = bytesToHex(payload.slice(36, 100), true);
    var appdata = payload.slice(100);
    var info = {
      valid: true,
      pubKey: pubKey,
      pubKeyPrefix: pubKey.slice(0, 8),
      timestamp: timestamp,
      signature: signature,
      role: 'Unknown',
      roleId: 0,
      hasLocation: false,
      lat: null,
      lon: null,
      name: ''
    };
    if (appdata.length > 0) {
      var flags = appdata[0];
      info.flags = '0x' + flags.toString(16).toUpperCase().padStart(2, '0');
      info.roleId = flags & 0x0F;
      info.role = ADVERT_ROLES[info.roleId] || ('Role ' + info.roleId);
      var idx = 1;
      if ((flags & 0x10) !== 0 && appdata.length >= idx + 8) {
        info.hasLocation = true;
        info.lat = readInt32LE(appdata, idx) / 1000000;
        info.lon = readInt32LE(appdata, idx + 4) / 1000000;
        idx += 8;
      }
      if ((flags & 0x20) !== 0 && appdata.length >= idx + 2) {
        info.feature1 = (appdata[idx] | (appdata[idx + 1] << 8));
        idx += 2;
      }
      if ((flags & 0x40) !== 0 && appdata.length >= idx + 2) {
        info.feature2 = (appdata[idx] | (appdata[idx + 1] << 8));
        idx += 2;
      }
      if ((flags & 0x80) !== 0 && appdata.length > idx) {
        info.name = MeshDash.utils.decodeUtf8(appdata.slice(idx)).replace(/\0+$/g, '').trim();
      }
    }
    return info;
  }

  /* Decode raw MeshCore hex frame */
  function decodeRawMeshCoreHex(hexStr, channels) {
    var utils = MeshDash.utils;
    var bytes = utils.hexToBytes(hexStr);
    if (bytes.length < 2) return null;

    var header = bytes[0];
    var routeType = header & 0x03;
    var payloadType = (header >> 2) & 0x0F;
    var version = (header >> 6) & 0x03;

    var offset = 1;
    var transportCodes = null;
    if (routeType === 0 || routeType === 3) {
      if (bytes.length < offset + 4) return null;
      transportCodes = [
        bytes[offset] | (bytes[offset + 1] << 8),
        bytes[offset + 2] | (bytes[offset + 3] << 8)
      ];
      offset += 4;
    }

    if (bytes.length <= offset) return null;
    var pathByte = bytes[offset++];
    // Support MeshCore v1+ multi-byte hash encoding: top 2 bits = hashSize - 1, low 6 bits = hopCount
    // For standard 1-byte hashes (top 2 bits == 0), hashSize = 1 and hopCount = pathByte
    var hashSize = ((pathByte >> 6) & 0x03) + 1;
    var hopCount = pathByte & 0x3F;
    var pathBytesLen = hopCount * hashSize;
    var pathHops = [];

    if (bytes.length < offset + pathBytesLen) {
      // Fallback: treat pathByte strictly as raw byte length if multi-byte guess overflows
      hashSize = 1;
      hopCount = pathByte;
      pathBytesLen = pathByte;
      if (bytes.length < offset + pathBytesLen) {
        return {
          rawBytes: bytes,
          rawHex: utils.bytesToHex(bytes, true),
          header: header,
          version: version,
          payloadType: payloadType,
          payloadTypeInfo: getPayloadTypeInfo(payloadType),
          routeType: routeType,
          routeInfo: getRouteInfo(routeType),
          error: 'Truncated path bytes'
        };
      }
    }

    for (var h = 0; h < hopCount; h++) {
      pathHops.push(utils.bytesToHex(bytes.slice(offset + h * hashSize, offset + (h + 1) * hashSize), true));
    }
    offset += pathBytesLen;

    var payload = bytes.slice(offset);
    var decoded = {
      rawBytes: bytes,
      rawHex: utils.bytesToHex(bytes, true),
      len: bytes.length,
      header: header,
      headerHex: '0x' + header.toString(16).toUpperCase().padStart(2, '0'),
      version: version,
      payloadType: payloadType,
      payloadTypeInfo: getPayloadTypeInfo(payloadType),
      routeType: routeType,
      routeInfo: getRouteInfo(routeType),
      transportCodes: transportCodes,
      hashSize: hashSize,
      hopCount: hopCount,
      pathHops: pathHops,
      payloadLen: payload.length,
      payloadBytes: payload,
      payloadHex: utils.bytesToHex(payload, true),
      summary: ''
    };

    // Fingerprint for repeat correlation (payload type + payload bytes hash)
    var fp = 0x811c9dc5;
    for (var i = 0; i < payload.length; i++) {
      fp ^= payload[i];
      fp = Math.imul(fp, 0x01000193) >>> 0;
    }
    decoded.fingerprint = payloadType + ':' + payload.length + ':' + fp.toString(16);

    if (payloadType === 4) {
      var adv = decodeAdvertPayload(payload);
      decoded.advert = adv;
      if (adv.valid) {
        decoded.summary = (adv.name || adv.pubKeyPrefix) + ' (' + adv.role + ')' +
          (adv.hasLocation ? ' [' + adv.lat.toFixed(4) + ', ' + adv.lon.toFixed(4) + ']' : '');
      } else {
        decoded.summary = adv.reason;
      }
    } else if (payloadType === 5) {
      decoded.grpTxt = {
        channelHash: payload.length > 0 ? payload[0] : null,
        channelHashHex: payload.length > 0 ? '0x' + payload[0].toString(16).toUpperCase().padStart(2, '0') : '—',
        macHex: payload.length >= 3 ? utils.bytesToHex(payload.slice(1, 3), true) : '—',
        cipherLen: Math.max(0, payload.length - 3),
        decrypted: null
      };
      if (MeshDash.aes128 && MeshDash.aes128.tryDecryptGroupText) {
        var dec = MeshDash.aes128.tryDecryptGroupText(payload, channels);
        if (dec) {
          decoded.grpTxt.decrypted = dec;
          decoded.summary = dec.channelName + ' | ' + (dec.sender ? (dec.sender + ': ') : '') + dec.message;
        } else {
          decoded.summary = 'Encrypted group msg (ch ' + decoded.grpTxt.channelHashHex + ', ' + decoded.grpTxt.cipherLen + 'B)';
        }
      }
    } else if (payloadType === 2 && payload.length >= 4) {
      decoded.txtMsg = {
        destHash: utils.bytesToHex(payload.slice(0, 1), true),
        srcHash: utils.bytesToHex(payload.slice(1, 2), true),
        macHex: utils.bytesToHex(payload.slice(2, 4), true),
        cipherLen: Math.max(0, payload.length - 4)
      };
      decoded.summary = 'DM ' + decoded.txtMsg.srcHash + ' → ' + decoded.txtMsg.destHash + ' (Encrypted, ' + decoded.txtMsg.cipherLen + 'B)';
    } else if (payloadType === 3 && payload.length >= 4) {
      decoded.ack = { checksumHex: utils.bytesToHex(payload.slice(0, 4), true) };
      decoded.summary = 'ACK #' + decoded.ack.checksumHex;
    } else if (payloadType === 9 && payload.length >= 5) {
      var tag = readUint32LE(payload, 0);
      var auth = payload.length >= 9 ? readUint32LE(payload, 4) : 0;
      var flags = payload.length >= 9 ? payload[8] : payload[4];
      var snrList = [];
      var snrStart = payload.length >= 9 ? 9 : 5;
      for (var s = snrStart; s < payload.length; s++) {
        var signed = payload[s] > 127 ? payload[s] - 256 : payload[s];
        snrList.push((signed / 4).toFixed(2));
      }
      decoded.trace = {
        tagHex: tag.toString(16).toUpperCase().padStart(8, '0'),
        authCode: auth,
        flags: flags,
        pathSnrDb: snrList
      };
      decoded.summary = 'Trace #' + decoded.trace.tagHex + (snrList.length ? ' [' + snrList.join(' → ') + ' dB]' : '');
    } else if (payloadType === 8 && payload.length >= 2) {
      decoded.summary = 'Path reply (' + payload.length + 'B)';
    } else if (payloadType === 0 || payloadType === 1 || payloadType === 7) {
      decoded.summary = decoded.payloadTypeInfo.desc + ' (' + payload.length + 'B)';
    } else if (payloadType === 11) {
      decoded.summary = 'Control / Discovery (' + payload.length + 'B)';
    } else {
      decoded.summary = decoded.payloadTypeInfo.label + ' (' + payload.length + 'B)';
    }

    return decoded;
  }

  /* Parse MeshCore serial log line */
  var RX_TX_RE = /^(?:(\d{1,2}:\d{2}:\d{2}\s*-\s*\d{1,2}\/\d{1,2}\/\d{2,4}\s+\S+)[:\s]+)?(RX|TX),\s*len=(\d+)\s*\(type=(\d+),\s*route=([A-Za-z0-9_]+),\s*payload_len=(\d+)\)(?:.*?SNR=(-?\d+(?:\.\d+)?))?(?:.*?RSSI=(-?\d+(?:\.\d+)?))?(?:.*?score=(-?\d+(?:\.\d+)?))?/i;
  var RAW_RE = /^(?:(\d{1,2}:\d{2}:\d{2}\s*-\s*\d{1,2}\/\d{1,2}\/\d{2,4}\s+\S+)[:\s]+)?RAW:\s*([0-9a-fA-F\s]+)$/i;

  function parseSerialLogLine(line) {
    if (!line || typeof line !== 'string') return null;
    var trimmed = line.trim();
    if (!trimmed) return null;

    var mRaw = trimmed.match(RAW_RE);
    if (mRaw) {
      return {
        kind: 'raw',
        deviceTime: mRaw[1] || '',
        hex: mRaw[2].replace(/\s+/g, '').toUpperCase(),
        line: trimmed
      };
    }

    var m = trimmed.match(RX_TX_RE);
    if (m) {
      var dir = m[2].toUpperCase();
      var typeId = parseInt(m[4], 10);
      var routeInfo = getRouteInfo(m[5]);
      return {
        kind: 'packet',
        direction: dir,
        deviceTime: m[1] || '',
        len: parseInt(m[3], 10),
        payloadType: typeId,
        payloadTypeInfo: getPayloadTypeInfo(typeId),
        route: routeInfo.short,
        routeInfo: routeInfo,
        payloadLen: parseInt(m[6], 10),
        snr: m[7] !== undefined ? parseFloat(m[7]) : null,
        rssi: m[8] !== undefined ? parseFloat(m[8]) : null,
        score: m[9] !== undefined ? parseFloat(m[9]) : null,
        line: trimmed
      };
    }

    return null;
  }

  /* Correlate TX packets against recent RX packets to detect REPEATED forwards */
  function correlateRepeat(packets, txPacket, windowMs) {
    if (!txPacket || txPacket.direction !== 'TX') return null;
    var win = windowMs || 15000;
    var now = txPacket.ts || Date.now();
    for (var i = 0; i < packets.length; i++) {
      var cand = packets[i];
      if (!cand || cand.id === txPacket.id) continue;
      if (cand.direction !== 'RX') continue;
      if (cand.repeated) continue;
      var dt = now - cand.ts;
      if (dt < 0 || dt > win) continue;
      var fpMatch = cand.decoded && txPacket.decoded &&
                    cand.decoded.fingerprint &&
                    cand.decoded.fingerprint === txPacket.decoded.fingerprint;
      var metaMatch = cand.payloadType === txPacket.payloadType &&
                      cand.payloadLen === txPacket.payloadLen;
      if (fpMatch || metaMatch) {
        return {
          rxPacket: cand,
          latencyMs: Math.round(dt),
          confidence: fpMatch ? 'exact' : 'meta'
        };
      }
    }
    return null;
  }

  /* Parse `neighbors` CLI output: `{pubkey-prefix}:{timestamp}:{snr*4}` per line */
  function parseNeighborsOutput(text) {
    if (!text) return [];
    var lines = String(text).split(/\r?\n/);
    var out = [];
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i].replace(/^->\s*/, '').trim();
      if (!l || l.toLowerCase() === 'none' || l.indexOf(':') === -1) continue;
      var parts = l.split(':');
      if (parts.length < 3) continue;
      var prefix = parts[0].trim().toUpperCase();
      if (!/^[0-9A-F]{4,}$/.test(prefix)) continue;
      var tsSec = parseInt(parts[1].trim(), 10);
      var rawSnr = parseFloat(parts[2].trim());
      if (isNaN(tsSec) || isNaN(rawSnr)) continue;
      out.push({
        pubkeyPrefix: prefix,
        timestampSec: tsSec,
        lastSeenMs: tsSec > 1000000000 ? tsSec * 1000 : Date.now(),
        rawSnr: rawSnr,
        snrDb: rawSnr / 4
      });
    }
    out.sort(function (a, b) { return b.timestampSec - a.timestampSec; });
    return out;
  }

  /* Helper used by simulator & tests to build valid binary ADVERT frames */
  function buildAdvertPayload(opts) {
    var utils = MeshDash.utils;
    var pubKeyBytes = utils.hexToBytes(opts.pubKeyHex);
    var nameBytes = opts.name ? utils.encodeUtf8(opts.name) : new Uint8Array(0);
    var hasLoc = typeof opts.lat === 'number' && typeof opts.lon === 'number';
    var flags = (opts.roleId || 2) & 0x0F;
    if (hasLoc) flags |= 0x10;
    if (nameBytes.length > 0) flags |= 0x80;

    var appLen = 1 + (hasLoc ? 8 : 0) + nameBytes.length;
    var out = new Uint8Array(100 + appLen);
    out.set(pubKeyBytes.slice(0, 32), 0);

    var ts = (opts.timestampSec || Math.floor(Date.now() / 1000)) >>> 0;
    out[32] = ts & 0xFF;
    out[33] = (ts >>> 8) & 0xFF;
    out[34] = (ts >>> 16) & 0xFF;
    out[35] = (ts >>> 24) & 0xFF;

    // Deterministic placeholder Ed25519 signature bytes
    for (var s = 0; s < 64; s++) {
      out[36 + s] = (pubKeyBytes[s % pubKeyBytes.length] ^ (s * 13 + ts)) & 0xFF;
    }

    var idx = 100;
    out[idx++] = flags;
    if (hasLoc) {
      var latI = Math.round(opts.lat * 1000000) | 0;
      var lonI = Math.round(opts.lon * 1000000) | 0;
      out[idx++] = latI & 0xFF;
      out[idx++] = (latI >>> 8) & 0xFF;
      out[idx++] = (latI >>> 16) & 0xFF;
      out[idx++] = (latI >>> 24) & 0xFF;
      out[idx++] = lonI & 0xFF;
      out[idx++] = (lonI >>> 8) & 0xFF;
      out[idx++] = (lonI >>> 16) & 0xFF;
      out[idx++] = (lonI >>> 24) & 0xFF;
    }
    if (nameBytes.length > 0) {
      out.set(nameBytes, idx);
    }
    return out;
  }

  function encodeRawMeshCoreFrame(opts) {
    var routeType = (opts.routeType !== undefined) ? opts.routeType : 1; // FLOOD
    var payloadType = opts.payloadType;
    var version = opts.version || 0;
    var header = ((version & 0x03) << 6) | ((payloadType & 0x0F) << 2) | (routeType & 0x03);
    var hops = opts.hops || [];
    var payload = opts.payload || new Uint8Array(0);
    var frame = new Uint8Array(2 + hops.length + payload.length);
    frame[0] = header;
    frame[1] = hops.length & 0x3F;
    for (var i = 0; i < hops.length; i++) {
      frame[2 + i] = parseInt(hops[i], 16) & 0xFF;
    }
    frame.set(payload, 2 + hops.length);
    return MeshDash.utils.bytesToHex(frame, true);
  }

  MeshDash.decoder = {
    PAYLOAD_TYPES: PAYLOAD_TYPES,
    ROUTE_TYPES: ROUTE_TYPES,
    ADVERT_ROLES: ADVERT_ROLES,
    getPayloadTypeInfo: getPayloadTypeInfo,
    getRouteInfo: getRouteInfo,
    decodeAdvertPayload: decodeAdvertPayload,
    decodeRawMeshCoreHex: decodeRawMeshCoreHex,
    parseSerialLogLine: parseSerialLogLine,
    correlateRepeat: correlateRepeat,
    parseNeighborsOutput: parseNeighborsOutput,
    buildAdvertPayload: buildAdvertPayload,
    encodeRawMeshCoreFrame: encodeRawMeshCoreFrame
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
