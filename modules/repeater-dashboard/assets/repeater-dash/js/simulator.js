/* MeshCore Repeater Command Center — Realistic Repeater CLI & RF Simulator */
(function (root) {
  'use strict';

  var MeshDash = root.MeshDash = root.MeshDash || {};

  function randBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function randInt(min, max) {
    return Math.floor(randBetween(min, max + 1));
  }

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function formatDeviceTs(date) {
    var d = date || new Date();
    return pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds()) +
      ' - ' + d.getUTCDate() + '/' + (d.getUTCMonth() + 1) + '/' + d.getUTCFullYear() + ' U';
  }

  function makePubKey(prefixHex, seed) {
    var hex = prefixHex.toUpperCase();
    var v = seed || 17;
    while (hex.length < 64) {
      v = (v * 1103515245 + 12345) & 0xFFFFFFFF;
      hex += ((v >>> 16) & 0xFF).toString(16).toUpperCase().padStart(2, '0');
    }
    return hex.slice(0, 64);
  }

  var SIM_NODES = [
    { name: 'SUMMIT-RPT',    roleId: 2, pubKey: makePubKey('A43E91F0', 11), hop: 'A4', lat: 46.5482, lon: 7.9821, baseRssi: -78, baseSnr: 10.25 },
    { name: 'RIDGE-RELAY',   roleId: 2, pubKey: makePubKey('C912B44D', 23), hop: 'C9', lat: 46.5320, lon: 8.0145, baseRssi: -89, baseSnr: 5.5 },
    { name: 'VALLEY-NODE',   roleId: 1, pubKey: makePubKey('7F0A55E2', 37), hop: '7F', lat: 46.6012, lon: 7.9128, baseRssi: -101, baseSnr: -1.25 },
    { name: 'BASECAMP-ROOM', roleId: 3, pubKey: makePubKey('3D8C22A7', 53), hop: '3D', lat: 46.5764, lon: 7.9610, baseRssi: -85, baseSnr: 7.75 },
    { name: 'WEATHER-SENS',  roleId: 4, pubKey: makePubKey('E219D704', 71), hop: 'E2', lat: 46.5551, lon: 7.9992, baseRssi: -94, baseSnr: 2.0 },
    { name: 'HIKER-ALEX',    roleId: 1, pubKey: makePubKey('5B61AA18', 89), hop: '5B', lat: 46.5648, lon: 7.9433, baseRssi: -108, baseSnr: -5.5 }
  ];

  var SIM_MESSAGES = [
    'HikerAlex: Clear view from the north ridge, battery 82%',
    'Basecamp: Coffee is on at Hut 2, repeater signal solid!',
    'MtnOps: Test beacon check-in from Valley trailhead',
    'SolarSarah: Panel charging at 420mA despite light haze',
    'RadioBen: Switched to EU Narrow SF8, hearing SUMMIT-RPT at +9 dB',
    'TrailLead: All clear on Route B, heading down before dusk',
    'WxWatch: Wind gusting 28 km/h NW, temp 4.2C at 2150m',
    'PeakFinder: Copy loud and clear via ALPINE-RPT-01!'
  ];

  function MeshSimulatorClient(callbacks) {
    this.cb = callbacks || {};
    this.connected = false;
    this.mode = 'simulator';
    this.trafficTimer = null;
    this.bootMs = Date.now() - (4 * 3600 + 27 * 60 + 18) * 1000;
    this.clockOffsetSec = 0;
    this.logging = true;
    this.packetLog = [];
    this.msgIndex = 0;
    this.nodeIndex = 0;
    this.traceCounter = 0x1040;

    this.settings = {
      name: 'ALPINE-RPT-01',
      'public.key': makePubKey('1A9F44C8', 5),
      'owner.info': 'Alpine Ridge Solar Repeater|2140m ASL • 5dBi Collinear|ops@mesh.example',
      lat: '46.559400',
      lon: '7.971800',
      radio: '869.525,62.5,8,8',
      freq: '869.525',
      tx: '22',
      af: '1.0',
      repeat: 'on',
      'flood.max': '64',
      'advert.interval': '120',
      'flood.advert.interval': '12',
      txdelay: '0.5',
      rxdelay: '0',
      'int.thresh': '14',
      'agc.reset.interval': '0',
      'multi.acks': '0',
      'guest.password': 'guest',
      'allow.read.only': 'off',
      password: 'admin'
    };

    this.acl = [
      'A43E91F000112233445566778899AABBCCDDEEFF112233445566778899AABBCC (Admin)',
      '3D8C22A7112233445566778899AABBCCDDEEFF00112233445566778899AABBDD (Admin)'
    ];

    this.stats = {
      battery_mv: 4068,
      errors: 0,
      queue_len: 0,
      noise_floor: -109,
      last_rssi: -84,
      last_snr: 8.25,
      tx_air_secs: 41,
      rx_air_secs: 168,
      recv: 312,
      sent: 248,
      flood_tx: 196,
      direct_tx: 52,
      flood_rx: 254,
      direct_rx: 58,
      recv_errors: 4
    };

    var nowSec = Math.floor(Date.now() / 1000);
    this.neighbors = SIM_NODES.slice(0, 5).map(function (n, idx) {
      return {
        pubkeyPrefix: n.pubKey.slice(0, 8),
        timestampSec: nowSec - (idx * 37 + 12),
        rawSnr: Math.round(n.baseSnr * 4)
      };
    });
  }

  MeshSimulatorClient.prototype._emitStatus = function (status, info) {
    if (this.cb.onStatusChange) this.cb.onStatusChange(status, info || {});
  };

  MeshSimulatorClient.prototype._emitRaw = function (dir, text, meta) {
    if (this.cb.onRawLine) this.cb.onRawLine(dir, text, meta || {});
  };

  MeshSimulatorClient.prototype._emitAsync = function (line) {
    if (this.cb.onAsyncLine) this.cb.onAsyncLine(line);
  };

  MeshSimulatorClient.prototype.connect = async function () {
    this.connected = true;
    this._emitStatus('simulated', { mode: 'simulator', label: 'Demo Repeater Simulator' });
    this._emitRaw('sys', 'Connected to simulated MeshCore repeater ALPINE-RPT-01 (EU 869.525 MHz SF8)');
    this._scheduleTraffic(900);
    return true;
  };

  MeshSimulatorClient.prototype.disconnect = async function () {
    this.connected = false;
    if (this.trafficTimer) {
      clearTimeout(this.trafficTimer);
      this.trafficTimer = null;
    }
    this._emitStatus('disconnected', { mode: 'simulator' });
  };

  MeshSimulatorClient.prototype._scheduleTraffic = function (delayMs) {
    var self = this;
    if (!this.connected) return;
    if (this.trafficTimer) clearTimeout(this.trafficTimer);
    this.trafficTimer = setTimeout(function () {
      if (!self.connected) return;
      self._driftMetrics();
      self._emitSimulatedPacket();
      self._scheduleTraffic(randInt(2100, 4600));
    }, delayMs);
  };

  MeshSimulatorClient.prototype._driftMetrics = function () {
    // Gentle realistic RF and solar battery drift
    var batDelta = randBetween(-6, 7);
    this.stats.battery_mv = Math.round(Math.max(3520, Math.min(4195, this.stats.battery_mv + batDelta)));
    this.stats.noise_floor = Math.round(Math.max(-114, Math.min(-101, this.stats.noise_floor + randBetween(-1.4, 1.4))));
    this.stats.queue_len = Math.random() < 0.72 ? 0 : randInt(1, 3);
    if (Math.random() < 0.05) {
      // Occasional CAD timeout to demonstrate error flag decoding
      this.stats.errors |= 2;
    }
  };

  MeshSimulatorClient.prototype._emitSimulatedPacket = function () {
    var decoder = MeshDash.decoder;
    var aes = MeshDash.aes128;
    var self = this;
    var tsStr = formatDeviceTs();
    var node = SIM_NODES[this.nodeIndex % SIM_NODES.length];
    this.nodeIndex++;

    var rssi = Math.round(node.baseRssi + randBetween(-5, 5));
    var snr = Math.round((node.baseSnr + randBetween(-2, 2)) * 4) / 4;
    var score = Math.max(0, Math.min(100, Math.round(60 + snr * 3 + (rssi + 100) * 0.6)));
    this.stats.last_rssi = rssi;
    this.stats.last_snr = snr;

    var roll = Math.random();
    var payloadType = 5;
    var routeType = 1; // FLOOD
    var routeChar = 'F';
    var hops = [node.hop];
    if (Math.random() < 0.38) hops.push(SIM_NODES[randInt(0, 2)].hop);
    var payload;

    if (roll < 0.34) {
      // Decodable #public GRP_TXT message
      payloadType = 5;
      routeType = 1;
      routeChar = 'F';
      var msgText = SIM_MESSAGES[this.msgIndex % SIM_MESSAGES.length];
      this.msgIndex++;
      payload = aes.buildGroupTextPayload(
        aes.PUBLIC_CHANNEL.secret,
        0x11,
        Math.floor(Date.now() / 1000) + this.clockOffsetSec,
        msgText
      );
    } else if (roll < 0.60) {
      // Full binary signed ADVERT
      payloadType = 4;
      routeType = 1;
      routeChar = 'F';
      payload = decoder.buildAdvertPayload({
        pubKeyHex: node.pubKey,
        roleId: node.roleId,
        lat: node.lat,
        lon: node.lon,
        name: node.name,
        timestampSec: Math.floor(Date.now() / 1000) + this.clockOffsetSec
      });
      // Update neighbor entry
      var pref = node.pubKey.slice(0, 8);
      var existing = null;
      for (var i = 0; i < this.neighbors.length; i++) {
        if (this.neighbors[i].pubkeyPrefix === pref) { existing = this.neighbors[i]; break; }
      }
      if (existing) {
        existing.timestampSec = Math.floor(Date.now() / 1000);
        existing.rawSnr = Math.round(snr * 4);
      } else {
        this.neighbors.unshift({
          pubkeyPrefix: pref,
          timestampSec: Math.floor(Date.now() / 1000),
          rawSnr: Math.round(snr * 4)
        });
        if (this.neighbors.length > 8) this.neighbors.pop();
      }
    } else if (roll < 0.76) {
      // Direct TXT_MSG (encrypted)
      payloadType = 2;
      routeType = Math.random() < 0.65 ? 2 : 1;
      routeChar = routeType === 2 ? 'D' : 'F';
      payload = new Uint8Array(4 + 32);
      payload[0] = parseInt(SIM_NODES[randInt(0, SIM_NODES.length - 1)].hop, 16);
      payload[1] = parseInt(node.hop, 16);
      for (var k = 2; k < payload.length; k++) payload[k] = randInt(0, 255);
    } else if (roll < 0.87) {
      // ACK
      payloadType = 3;
      routeType = 2;
      routeChar = 'D';
      payload = new Uint8Array(4);
      for (var a = 0; a < 4; a++) payload[a] = randInt(0, 255);
    } else if (roll < 0.95) {
      // TRACE with hop SNRs
      payloadType = 9;
      routeType = 2;
      routeChar = 'D';
      this.traceCounter++;
      payload = new Uint8Array(9 + hops.length);
      payload[0] = this.traceCounter & 0xFF;
      payload[1] = (this.traceCounter >>> 8) & 0xFF;
      payload[2] = 0;
      payload[3] = 0;
      payload[8] = hops.length;
      for (var h = 0; h < hops.length; h++) {
        payload[9 + h] = Math.max(-40, Math.min(48, Math.round(snr * 4) - h * 6)) & 0xFF;
      }
    } else {
      // Control / Discovery
      payloadType = 11;
      routeType = 1;
      routeChar = 'F';
      payload = new Uint8Array(8);
      for (var c = 0; c < 8; c++) payload[c] = randInt(0, 255);
    }

    var rawHex = decoder.encodeRawMeshCoreFrame({
      routeType: routeType,
      payloadType: payloadType,
      hops: hops,
      payload: payload
    });
    var frameLen = rawHex.length / 2;

    var rxLine = tsStr + ': RX, len=' + frameLen +
      ' (type=' + payloadType + ', route=' + routeChar + ', payload_len=' + payload.length + ')' +
      ' SNR=' + snr.toFixed(2) + ' RSSI=' + rssi + ' score=' + score;
    var rawLine = tsStr + ' RAW: ' + rawHex;

    this.stats.recv++;
    if (routeChar === 'F') this.stats.flood_rx++;
    else this.stats.direct_rx++;
    this.stats.rx_air_secs += Math.max(0.2, +(frameLen * 0.0085).toFixed(2));
    if (Math.random() < 0.08) this.stats.recv_errors++;

    this._emitAsync(rxLine);
    this._emitRaw('async', rxLine);
    this._emitAsync(rawLine);
    this._emitRaw('async', rawLine);

    if (this.logging) {
      this.packetLog.push(rxLine);
      if (this.packetLog.length > 80) this.packetLog.shift();
    }

    // Repeat the packet if repeater forwarding is enabled!
    if (this.settings.repeat === 'on' && Math.random() < 0.85) {
      var fwdDelayMs = randInt(280, 950);
      setTimeout(function () {
        if (!self.connected || self.settings.repeat !== 'on') return;
        var outHops = hops.concat(['1A']); // append our repeater hash
        var txHex = decoder.encodeRawMeshCoreFrame({
          routeType: routeType,
          payloadType: payloadType,
          hops: outHops,
          payload: payload
        });
        var txLen = txHex.length / 2;
        var txTs = formatDeviceTs();
        var txLine = txTs + ': TX, len=' + txLen +
          ' (type=' + payloadType + ', route=' + routeChar + ', payload_len=' + payload.length + ')';
        var txRaw = txTs + ' RAW: ' + txHex;

        self.stats.sent++;
        if (routeChar === 'F') self.stats.flood_tx++;
        else self.stats.direct_tx++;
        self.stats.tx_air_secs += Math.max(0.2, +(txLen * 0.0085).toFixed(2));

        self._emitAsync(txLine);
        self._emitRaw('async', txLine);
        self._emitAsync(txRaw);
        self._emitRaw('async', txRaw);
      }, fwdDelayMs);
    }
  };

  MeshSimulatorClient.prototype.sendCommand = function (command, options) {
    var self = this;
    var opts = options || {};
    var cmd = String(command || '').trim();
    this._emitRaw('tx', cmd, { quiet: !!opts.quiet });

    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        if (!self.connected) {
          reject(new Error('Simulator disconnected'));
          return;
        }
        try {
          var reply = self._exec(cmd, opts);
          var textOut = typeof reply === 'string' ? reply : JSON.stringify(reply);
          if (textOut) {
            textOut.split('\n').forEach(function (l) {
              self._emitRaw('rx', l, { quiet: !!opts.quiet });
            });
          }
          resolve(reply);
        } catch (err) {
          self._emitRaw('err', err.message, { quiet: !!opts.quiet });
          reject(err);
        }
      }, randInt(25, 85));
    });
  };

  MeshSimulatorClient.prototype._exec = function (cmd, opts) {
    var lower = cmd.toLowerCase();
    var uptimeSecs = Math.floor((Date.now() - this.bootMs) / 1000);

    if (lower === 'ver') {
      return 'v1.11.0-repeater (Build: Dec 12 2026)';
    }
    if (lower === 'board') {
      return 'RAK4631 (nRF52840 + SX1262)';
    }
    if (lower === 'clock') {
      var d = new Date(Date.now() + this.clockOffsetSec * 1000);
      return pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds()) +
        ' - ' + d.getUTCDate() + '/' + (d.getUTCMonth() + 1) + '/' + d.getUTCFullYear() + ' UTC';
    }
    if (lower === 'clock sync' || lower === 'st') {
      this.clockOffsetSec = 0;
      return 'OK - clock synced to host UTC';
    }
    if (lower.startsWith('time ')) {
      var epoch = parseInt(cmd.slice(5).trim(), 10);
      if (!isNaN(epoch)) {
        this.clockOffsetSec = epoch - Math.floor(Date.now() / 1000);
        return 'OK - time set to ' + epoch;
      }
      return 'ERROR: invalid epoch';
    }
    if (lower === 'stats-core') {
      var objCore = {
        battery_mv: Math.round(this.stats.battery_mv),
        uptime_secs: uptimeSecs,
        errors: this.stats.errors,
        queue_len: this.stats.queue_len
      };
      return opts.expectJson ? objCore : JSON.stringify(objCore);
    }
    if (lower === 'stats-radio') {
      var objRadio = {
        noise_floor: this.stats.noise_floor,
        last_rssi: this.stats.last_rssi,
        last_snr: this.stats.last_snr,
        tx_air_secs: Math.round(this.stats.tx_air_secs),
        rx_air_secs: Math.round(this.stats.rx_air_secs)
      };
      return opts.expectJson ? objRadio : JSON.stringify(objRadio);
    }
    if (lower === 'stats-packets') {
      var objPkt = {
        recv: this.stats.recv,
        sent: this.stats.sent,
        flood_tx: this.stats.flood_tx,
        direct_tx: this.stats.direct_tx,
        flood_rx: this.stats.flood_rx,
        direct_rx: this.stats.direct_rx,
        recv_errors: this.stats.recv_errors
      };
      return opts.expectJson ? objPkt : JSON.stringify(objPkt);
    }
    if (lower === 'clear stats') {
      this.stats.errors = 0;
      this.stats.recv = 0;
      this.stats.sent = 0;
      this.stats.flood_tx = 0;
      this.stats.direct_tx = 0;
      this.stats.flood_rx = 0;
      this.stats.direct_rx = 0;
      this.stats.recv_errors = 0;
      this.stats.tx_air_secs = 0;
      this.stats.rx_air_secs = 0;
      return 'OK - stats cleared';
    }
    if (lower === 'neighbors') {
      if (!this.neighbors.length) return 'none';
      return this.neighbors.map(function (n) {
        return n.pubkeyPrefix + ':' + n.timestampSec + ':' + n.rawSnr;
      }).join('\n');
    }
    if (lower.startsWith('neighbor.remove')) {
      var target = cmd.slice('neighbor.remove'.length).trim().toUpperCase();
      if (!target) {
        this.neighbors = [];
        return 'OK - all neighbors removed';
      }
      this.neighbors = this.neighbors.filter(function (n) {
        return !n.pubkeyPrefix.startsWith(target);
      });
      return 'OK - removed ' + target;
    }
    if (lower === 'discover.neighbors') {
      var self = this;
      setTimeout(function () {
        if (!self.connected) return;
        self._emitSimulatedPacket();
      }, 450);
      return 'OK - neighbor discovery sent';
    }
    if (lower === 'advert' || lower === 'advert.zerohop') {
      this.stats.sent++;
      if (lower === 'advert') this.stats.flood_tx++;
      else this.stats.direct_tx++;
      var advPayload = MeshDash.decoder.buildAdvertPayload({
        pubKeyHex: this.settings['public.key'],
        roleId: 2,
        lat: parseFloat(this.settings.lat) || 0,
        lon: parseFloat(this.settings.lon) || 0,
        name: this.settings.name,
        timestampSec: Math.floor(Date.now() / 1000) + this.clockOffsetSec
      });
      var raw = MeshDash.decoder.encodeRawMeshCoreFrame({
        routeType: lower === 'advert' ? 1 : 2,
        payloadType: 4,
        hops: [],
        payload: advPayload
      });
      var ts = formatDeviceTs();
      this._emitAsync(ts + ': TX, len=' + (raw.length / 2) + ' (type=4, route=' + (lower === 'advert' ? 'F' : 'D') + ', payload_len=' + advPayload.length + ')');
      this._emitAsync(ts + ' RAW: ' + raw);
      return 'OK - ' + (lower === 'advert' ? 'flood' : 'zero-hop') + ' advert sent';
    }
    if (lower === 'get acl') {
      return this.acl.length ? this.acl.join('\n') : '(empty)';
    }
    if (lower === 'log start') {
      this.logging = true;
      return 'OK - packet logging started';
    }
    if (lower === 'log stop') {
      this.logging = false;
      return 'OK - packet logging stopped';
    }
    if (lower === 'log erase') {
      this.packetLog = [];
      return 'OK - packet log erased';
    }
    if (lower === 'log') {
      return this.packetLog.length ? this.packetLog.join('\n') : '(log empty)';
    }
    if (lower === 'reboot') {
      this.bootMs = Date.now();
      this.stats.errors = 0;
      this.stats.queue_len = 0;
      return 'OK - rebooting...';
    }
    if (lower === 'clkreboot') {
      this.bootMs = Date.now();
      this.clockOffsetSec = 0;
      return 'OK - clock reset and rebooting...';
    }
    if (lower === 'erase') {
      this.packetLog = [];
      this.neighbors = [];
      return 'OK - simulated filesystem erased (factory defaults restored)';
    }
    if (lower.startsWith('password ')) {
      this.settings.password = cmd.slice(9).trim();
      return 'OK - admin password updated';
    }
    if (lower.startsWith('get ')) {
      var gKey = cmd.slice(4).trim();
      if (Object.prototype.hasOwnProperty.call(this.settings, gKey)) {
        return '> ' + this.settings[gKey];
      }
      return 'ERROR: unknown setting "' + gKey + '"';
    }
    if (lower.startsWith('set ')) {
      var rest = cmd.slice(4).trim();
      var sp = rest.indexOf(' ');
      if (sp === -1) return 'ERROR: missing value';
      var sKey = rest.slice(0, sp).trim();
      var sVal = rest.slice(sp + 1).trim();
      this.settings[sKey] = sVal;
      if (sKey === 'radio') {
        var rp = sVal.split(',');
        if (rp.length >= 1) this.settings.freq = rp[0].trim();
      } else if (sKey === 'freq') {
        var cur = (this.settings.radio || '869.525,62.5,8,8').split(',');
        cur[0] = sVal;
        this.settings.radio = cur.join(',');
      }
      return 'OK';
    }
    if (lower === 'help') {
      return 'Available: ver, board, clock, clock sync, stats-core, stats-radio, stats-packets, clear stats, neighbors, neighbor.remove, discover.neighbors, advert, advert.zerohop, get <key>, set <key> <val>, get acl, log start|stop|erase, log, password <pw>, reboot, clkreboot, erase';
    }
    return 'Unknown command: ' + cmd + ' (try "help")';
  };

  MeshDash.MeshSimulatorClient = MeshSimulatorClient;
})(typeof globalThis !== 'undefined' ? globalThis : window);
