/* MeshCore Repeater Command Center — Pure JS AES-128-ECB for Channel Decryption */
(function (root) {
  'use strict';

  var MeshDash = root.MeshDash = root.MeshDash || {};

  // Standard AES S-Box
  var SBOX = new Uint8Array([
    0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
    0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
    0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
    0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
    0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
    0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
    0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
    0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
    0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
    0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
    0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
    0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
    0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
    0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
    0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
    0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16
  ]);

  var INV_SBOX = new Uint8Array(256);
  for (var si = 0; si < 256; si++) {
    INV_SBOX[SBOX[si]] = si;
  }

  var RCON = [0x00, 0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36];

  function xtime(a) {
    return ((a << 1) ^ (((a >> 7) & 1) * 0x1b)) & 0xff;
  }

  function gmul(a, b) {
    var p = 0;
    for (var i = 0; i < 8; i++) {
      if (b & 1) p ^= a;
      var hi = a & 0x80;
      a = (a << 1) & 0xff;
      if (hi) a ^= 0x1b;
      b >>= 1;
    }
    return p;
  }

  function expandKey128(key) {
    if (key.length !== 16) {
      throw new Error('AES-128 requires a 16-byte key');
    }
    var w = new Uint8Array(176); // 11 round keys * 16 bytes
    for (var i = 0; i < 16; i++) w[i] = key[i];
    var rconIter = 1;
    var temp = new Uint8Array(4);
    for (var byteIdx = 16; byteIdx < 176; byteIdx += 4) {
      temp[0] = w[byteIdx - 4];
      temp[1] = w[byteIdx - 3];
      temp[2] = w[byteIdx - 2];
      temp[3] = w[byteIdx - 1];
      if (byteIdx % 16 === 0) {
        // RotWord + SubWord + Rcon
        var t0 = SBOX[temp[1]] ^ RCON[rconIter++];
        var t1 = SBOX[temp[2]];
        var t2 = SBOX[temp[3]];
        var t3 = SBOX[temp[0]];
        temp[0] = t0;
        temp[1] = t1;
        temp[2] = t2;
        temp[3] = t3;
      }
      w[byteIdx] = w[byteIdx - 16] ^ temp[0];
      w[byteIdx + 1] = w[byteIdx - 15] ^ temp[1];
      w[byteIdx + 2] = w[byteIdx - 14] ^ temp[2];
      w[byteIdx + 3] = w[byteIdx - 13] ^ temp[3];
    }
    return w;
  }

  function addRoundKey(s, rk, offset) {
    for (var i = 0; i < 16; i++) s[i] ^= rk[offset + i];
  }

  function subBytes(s) {
    for (var i = 0; i < 16; i++) s[i] = SBOX[s[i]];
  }

  function invSubBytes(s) {
    for (var i = 0; i < 16; i++) s[i] = INV_SBOX[s[i]];
  }

  function shiftRows(s) {
    var t;
    // Row 1
    t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
    // Row 2
    t = s[2]; s[2] = s[10]; s[10] = t;
    t = s[6]; s[6] = s[14]; s[14] = t;
    // Row 3
    t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t;
  }

  function invShiftRows(s) {
    var t;
    // Row 1
    t = s[13]; s[13] = s[9]; s[9] = s[5]; s[5] = s[1]; s[1] = t;
    // Row 2
    t = s[2]; s[2] = s[10]; s[10] = t;
    t = s[6]; s[6] = s[14]; s[14] = t;
    // Row 3
    t = s[3]; s[3] = s[7]; s[7] = s[11]; s[11] = s[15]; s[15] = t;
  }

  function mixColumns(s) {
    for (var c = 0; c < 4; c++) {
      var i = c * 4;
      var a0 = s[i], a1 = s[i + 1], a2 = s[i + 2], a3 = s[i + 3];
      s[i]     = xtime(a0) ^ (xtime(a1) ^ a1) ^ a2 ^ a3;
      s[i + 1] = a0 ^ xtime(a1) ^ (xtime(a2) ^ a2) ^ a3;
      s[i + 2] = a0 ^ a1 ^ xtime(a2) ^ (xtime(a3) ^ a3);
      s[i + 3] = (xtime(a0) ^ a0) ^ a1 ^ a2 ^ xtime(a3);
    }
  }

  function invMixColumns(s) {
    for (var c = 0; c < 4; c++) {
      var i = c * 4;
      var a0 = s[i], a1 = s[i + 1], a2 = s[i + 2], a3 = s[i + 3];
      s[i]     = gmul(a0, 14) ^ gmul(a1, 11) ^ gmul(a2, 13) ^ gmul(a3, 9);
      s[i + 1] = gmul(a0, 9)  ^ gmul(a1, 14) ^ gmul(a2, 11) ^ gmul(a3, 13);
      s[i + 2] = gmul(a0, 13) ^ gmul(a1, 9)  ^ gmul(a2, 14) ^ gmul(a3, 11);
      s[i + 3] = gmul(a0, 11) ^ gmul(a1, 13) ^ gmul(a2, 9)  ^ gmul(a3, 14);
    }
  }

  function encryptBlock(block, keyOrExpanded) {
    var rk = keyOrExpanded.length === 176 ? keyOrExpanded : expandKey128(keyOrExpanded);
    var s = new Uint8Array(16);
    s.set(block);
    addRoundKey(s, rk, 0);
    for (var r = 1; r <= 9; r++) {
      subBytes(s);
      shiftRows(s);
      mixColumns(s);
      addRoundKey(s, rk, r * 16);
    }
    subBytes(s);
    shiftRows(s);
    addRoundKey(s, rk, 160);
    return s;
  }

  function decryptBlock(block, keyOrExpanded) {
    var rk = keyOrExpanded.length === 176 ? keyOrExpanded : expandKey128(keyOrExpanded);
    var s = new Uint8Array(16);
    s.set(block);
    addRoundKey(s, rk, 160);
    for (var r = 9; r >= 1; r--) {
      invShiftRows(s);
      invSubBytes(s);
      addRoundKey(s, rk, r * 16);
      invMixColumns(s);
    }
    invShiftRows(s);
    invSubBytes(s);
    addRoundKey(s, rk, 0);
    return s;
  }

  /* MeshCore uses zero-padded AES-128-ECB blocks */
  function encryptECB(plainBytes, keyBytes) {
    var rk = expandKey128(keyBytes);
    var paddedLen = Math.ceil(plainBytes.length / 16) * 16;
    if (paddedLen === 0) paddedLen = 16;
    var out = new Uint8Array(paddedLen);
    var block = new Uint8Array(16);
    for (var i = 0; i < paddedLen; i += 16) {
      block.fill(0);
      var sliceEnd = Math.min(plainBytes.length, i + 16);
      for (var j = i; j < sliceEnd; j++) block[j - i] = plainBytes[j];
      var enc = encryptBlock(block, rk);
      out.set(enc, i);
    }
    return out;
  }

  function decryptECB(cipherBytes, keyBytes) {
    if (!cipherBytes || cipherBytes.length === 0 || cipherBytes.length % 16 !== 0) {
      return null;
    }
    var rk = expandKey128(keyBytes);
    var out = new Uint8Array(cipherBytes.length);
    var block = new Uint8Array(16);
    for (var i = 0; i < cipherBytes.length; i += 16) {
      for (var j = 0; j < 16; j++) block[j] = cipherBytes[i + j];
      var dec = decryptBlock(block, rk);
      out.set(dec, i);
    }
    return out;
  }

  function parseKeyBytes(secret) {
    if (secret instanceof Uint8Array) return secret.length === 16 ? secret : null;
    if (!secret || typeof secret !== 'string') return null;
    var s = secret.trim();
    try {
      if (/^[0-9a-fA-F]{32}$/.test(s)) {
        return MeshDash.utils.hexToBytes(s);
      }
      var b = MeshDash.utils.base64ToBytes(s);
      if (b.length === 16) return b;
    } catch (e) {
      return null;
    }
    return null;
  }

  function isMostlyPrintable(str) {
    if (!str || str.length === 0) return false;
    var bad = 0;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c === 9 || c === 10 || c === 13) continue;
      if (c < 32 || c === 127 || c === 0xFFFD) bad++;
    }
    return bad === 0 && str.length >= 1;
  }

  /* Well-known MeshCore #public channel key */
  var PUBLIC_CHANNEL = {
    id: 'public',
    name: '#public',
    secret: 'izOH6cXN6mrJ5e26oRXNcg==',
    enabled: true
  };

  /* Try decrypting a PAYLOAD_TYPE_GRP_TXT payload:
     [0] channelHash (1 byte)
     [1..2] cipherMac (2 bytes)
     [3..] AES-128-ECB ciphertext (multiple of 16 bytes):
       plaintext = uint32_le timestamp + uint8 txtType + utf8("Sender: message\0...") */
  function tryDecryptGroupText(payloadBytes, channels) {
    if (!payloadBytes || payloadBytes.length < 19) return null;
    var list = channels && channels.length ? channels : [PUBLIC_CHANNEL];
    var channelHash = payloadBytes[0];
    var cipher = payloadBytes.slice(3);
    if (cipher.length === 0 || cipher.length % 16 !== 0) return null;

    var nowSec = Math.floor(Date.now() / 1000);
    // Plausible timestamp range: 2023-01-01 .. now + 10 years
    var minTs = 1672531200;
    var maxTs = nowSec + 315360000;

    for (var i = 0; i < list.length; i++) {
      var ch = list[i];
      if (!ch || ch.enabled === false) continue;
      var keyBytes = parseKeyBytes(ch.secret);
      if (!keyBytes) continue;
      // Optional channelHash filter if caller provided explicit hash byte
      if (typeof ch.hash === 'number' && ch.hash !== channelHash) continue;

      var plain = decryptECB(cipher, keyBytes);
      if (!plain || plain.length < 6) continue;

      var ts = (plain[0] | (plain[1] << 8) | (plain[2] << 16) | (plain[3] << 24)) >>> 0;
      if (ts < minTs || ts > maxTs) continue;

      var txtType = plain[4];
      if (txtType > 5) continue;

      var end = 5;
      while (end < plain.length && plain[end] !== 0) end++;
      if (end <= 5) continue;

      var text = MeshDash.utils.decodeUtf8(plain.slice(5, end));
      if (!isMostlyPrintable(text)) continue;

      var sender = '';
      var message = text;
      var colonIdx = text.indexOf(': ');
      if (colonIdx > 0 && colonIdx <= 40) {
        sender = text.slice(0, colonIdx);
        message = text.slice(colonIdx + 2);
      }

      return {
        channelName: ch.name || ('ch-' + channelHash.toString(16)),
        channelHash: channelHash,
        timestamp: ts,
        txtType: txtType,
        sender: sender,
        message: message,
        fullText: text
      };
    }
    return null;
  }

  /* Helper used by simulator (and tests) to construct authentic GRP_TXT payloads */
  function buildGroupTextPayload(channelSecret, channelHash, timestampSec, text) {
    var keyBytes = parseKeyBytes(channelSecret);
    if (!keyBytes) throw new Error('Invalid AES-128 channel key');
    var msgBytes = MeshDash.utils.encodeUtf8(text);
    var plain = new Uint8Array(5 + msgBytes.length);
    var ts = timestampSec >>> 0;
    plain[0] = ts & 0xFF;
    plain[1] = (ts >>> 8) & 0xFF;
    plain[2] = (ts >>> 16) & 0xFF;
    plain[3] = (ts >>> 24) & 0xFF;
    plain[4] = 0x00; // txtType = plain
    plain.set(msgBytes, 5);
    var cipher = encryptECB(plain, keyBytes);

    var out = new Uint8Array(3 + cipher.length);
    out[0] = channelHash & 0xFF;
    // Lightweight deterministic 2-byte tag for display
    var mac0 = 0xA5, mac1 = 0x5A;
    for (var i = 0; i < cipher.length; i++) {
      mac0 = (mac0 ^ cipher[i]) & 0xFF;
      mac1 = (mac1 + cipher[i] + i) & 0xFF;
    }
    out[1] = mac0;
    out[2] = mac1;
    out.set(cipher, 3);
    return out;
  }

  MeshDash.aes128 = {
    expandKey128: expandKey128,
    encryptBlock: encryptBlock,
    decryptBlock: decryptBlock,
    encryptECB: encryptECB,
    decryptECB: decryptECB,
    parseKeyBytes: parseKeyBytes,
    tryDecryptGroupText: tryDecryptGroupText,
    buildGroupTextPayload: buildGroupTextPayload,
    PUBLIC_CHANNEL: PUBLIC_CHANNEL
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
