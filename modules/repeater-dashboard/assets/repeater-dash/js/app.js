/* MeshCore Repeater Command Center — Main Application Controller */
(function () {
  'use strict';

  var U = MeshDash.utils;
  var D = MeshDash.decoder;
  var C = MeshDash.charts;
  var A = MeshDash.aes128;

  var MAX_HISTORY = 720; // 1h at 5s interval
  var MAX_PACKETS = 500;
  var MAX_TERM_LINES = 600;

  var SETTING_KEYS = [
    { key: 'name',                  reboot: false },
    { key: 'owner.info',            reboot: false },
    { key: 'lat',                   reboot: false },
    { key: 'lon',                   reboot: false },
    { key: 'radio',                 reboot: true  },
    { key: 'tx',                    reboot: false },
    { key: 'af',                    reboot: false },
    { key: 'repeat',                reboot: false },
    { key: 'flood.max',             reboot: false },
    { key: 'advert.interval',       reboot: false },
    { key: 'flood.advert.interval', reboot: false },
    { key: 'txdelay',               reboot: false },
    { key: 'rxdelay',               reboot: false },
    { key: 'int.thresh',            reboot: false },
    { key: 'agc.reset.interval',    reboot: false },
    { key: 'multi.acks',            reboot: false },
    { key: 'guest.password',        reboot: false },
    { key: 'allow.read.only',       reboot: false }
  ];

  var state = {
    client: null,
    mode: 'disconnected', // 'disconnected' | 'serial' | 'simulator'
    pollMs: U.storage.get('pollMs', 5000),
    pollTimer: null,
    pollCount: 0,
    pollingBusy: false,
    theme: U.storage.get('theme', 'dark'),
    view: 'all',
    windowSecs: 900, // 15m default
    packetChartMode: 'rate',
    rfHidden: {},
    pktHidden: {},
    pausedPackets: false,
    autoScrollPackets: true,
    hidePollNoise: true,
    loggingActive: true,
    rebootNeeded: false,
    selectedPacketId: null,
    packetIdSeq: 1,

    identity: {
      name: '',
      ver: '',
      board: '',
      pubKey: '',
      clock: ''
    },
    latestCore: null,
    latestRadio: null,
    latestPackets: null,
    prevPackets: null,
    prevRadio: null,
    prevPollTs: null,
    history: [],
    packets: [],
    neighbors: [],
    heardNodes: [],
    acl: [],
    settings: {},
    dirtySettings: {},
    channels: U.storage.get('channels', [A.PUBLIC_CHANNEL]),
    terminalLines: [],
    cmdHistory: [],
    cmdHistoryIdx: -1,
    pendingRawPacket: null,
    presets: [],
    quickCommands: []
  };

  function $(id) { return document.getElementById(id); }

  function loadDataIslands() {
    var pEl = $('data-presets');
    if (pEl) {
      try { state.presets = JSON.parse(pEl.textContent) || []; } catch (e) { state.presets = []; }
    }
    var cEl = $('data-commands');
    if (cEl) {
      try { state.quickCommands = JSON.parse(cEl.textContent) || []; } catch (e) { state.quickCommands = []; }
    }
  }

  function applyTheme(theme) {
    state.theme = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);
    U.storage.set('theme', state.theme);
    var btn = $('btn-theme');
    if (btn) btn.textContent = state.theme === 'dark' ? 'Daylight' : 'Dark NOC';
    renderAllCharts();
  }

  function setView(view) {
    state.view = view || 'all';
    var main = $('app-main');
    if (main) main.setAttribute('data-view', state.view);
    document.querySelectorAll('.nav-tab').forEach(function (t) {
      t.classList.toggle('active', t.getAttribute('data-view') === state.view);
    });
    setTimeout(renderAllCharts, 40);
  }

  function addTerminalLine(dir, text, meta) {
    var quiet = meta && meta.quiet;
    state.terminalLines.push({
      ts: U.formatClockTime(Date.now()),
      dir: dir,
      text: text,
      quiet: !!quiet
    });
    if (state.terminalLines.length > MAX_TERM_LINES) {
      state.terminalLines.splice(0, state.terminalLines.length - MAX_TERM_LINES);
    }
    if (quiet && state.hidePollNoise) return;
    renderTerminalAppend(state.terminalLines[state.terminalLines.length - 1]);
  }

  function dirGlyph(dir) {
    if (dir === 'tx') return '>>';
    if (dir === 'rx') return '<<';
    if (dir === 'async') return 'RF';
    if (dir === 'err') return '!!';
    return '--';
  }

  function renderTerminalAppend(entry) {
    var out = $('terminal-output');
    if (!out) return;
    var row = document.createElement('div');
    row.className = 'term-line term-' + entry.dir;
    row.innerHTML =
      '<span class="term-ts">' + U.escapeHtml(entry.ts) + '</span>' +
      '<span class="term-dir">' + dirGlyph(entry.dir) + '</span>' +
      '<span class="term-text">' + U.escapeHtml(entry.text) + '</span>';
    out.appendChild(row);
    while (out.childNodes.length > MAX_TERM_LINES) {
      out.removeChild(out.firstChild);
    }
    out.scrollTop = out.scrollHeight;
  }

  function renderTerminalFull() {
    var out = $('terminal-output');
    if (!out) return;
    out.innerHTML = '';
    state.terminalLines.forEach(function (entry) {
      if (entry.quiet && state.hidePollNoise) return;
      renderTerminalAppend(entry);
    });
  }

  function updateConnectionUI(status, info) {
    var dot = $('conn-dot');
    var label = $('conn-label');
    var btnConnect = $('btn-connect');
    var btnDemo = $('btn-demo');
    var btnDisconnect = $('btn-disconnect');

    if (dot) dot.className = 'status-dot ' + status;

    if (status === 'connected') {
      state.mode = 'serial';
      if (label) label.textContent = 'USB Live (' + (info.baudRate || 115200) + ')';
      if (btnConnect) btnConnect.classList.add('hidden');
      if (btnDemo) btnDemo.classList.add('hidden');
      if (btnDisconnect) btnDisconnect.classList.remove('hidden');
      showBanner('');
    } else if (status === 'simulated') {
      state.mode = 'simulator';
      if (label) label.textContent = 'Demo Simulator';
      if (btnConnect) btnConnect.classList.add('hidden');
      if (btnDemo) btnDemo.classList.add('hidden');
      if (btnDisconnect) btnDisconnect.classList.remove('hidden');
      showBanner('demo');
    } else if (status === 'connecting') {
      if (label) label.textContent = 'Connecting…';
    } else {
      state.mode = 'disconnected';
      if (label) label.textContent = 'Disconnected';
      if (btnConnect) btnConnect.classList.remove('hidden');
      if (btnDemo) btnDemo.classList.remove('hidden');
      if (btnDisconnect) btnDisconnect.classList.add('hidden');
      showBanner('disconnected');
    }

    var needConn = state.mode === 'disconnected';
    document.querySelectorAll('[data-requires-conn]').forEach(function (el) {
      el.disabled = needConn;
    });
  }

  function showBanner(type) {
    var wrap = $('status-banner');
    if (!wrap) return;
    if (!type) {
      wrap.innerHTML = state.rebootNeeded
        ? '<div class="banner banner-warn"><span><strong>Reboot required:</strong> Radio frequency/LoRa parameters changed. Reboot repeater for changes to take effect.</span><button class="btn btn-warning btn-sm" id="banner-reboot-btn">Reboot Now</button></div>'
        : '';
      var rb = $('banner-reboot-btn');
      if (rb) rb.addEventListener('click', confirmReboot);
      return;
    }
    if (type === 'demo') {
      wrap.innerHTML = '<div class="banner banner-info"><span><strong>Demo Simulator Active:</strong> Emulating solar MeshCore repeater <code>ALPINE-RPT-01</code> with live RF drift, real binary <code>ADVERT</code> frames, and encrypted <code>#public</code> repeated messages. Plug in a real USB repeater anytime and click Disconnect → Connect USB.</span>' +
        (state.rebootNeeded ? '<button class="btn btn-warning btn-sm" id="banner-reboot-btn">Reboot Sim</button>' : '') + '</div>';
      var rbs = $('banner-reboot-btn');
      if (rbs) rbs.addEventListener('click', confirmReboot);
      return;
    }
    var supported = MeshDash.MeshSerialClient.isSupported();
    wrap.innerHTML = '<div class="banner ' + (supported ? 'banner-info' : 'banner-warn') + '">' +
      '<span>' + (supported
        ? '<strong>Ready for USB Repeater:</strong> Click <em>Connect USB</em> (115200 8N1) to manage your connected MeshCore repeater directly from your browser — or click <em>Demo Mode</em> to explore with live simulated traffic.'
        : '<strong>Web Serial API unavailable:</strong> This browser does not support direct USB serial access. Use Chrome, Edge, or Opera — or click <em>Demo Mode</em> to preview the full dashboard.') +
      '</span><button class="btn btn-sm" id="banner-help-btn">USB Help</button></div>';
    var hb = $('banner-help-btn');
    if (hb) hb.addEventListener('click', function () { openModal('modal-help'); });
  }

  function makeClientCallbacks() {
    return {
      onStatusChange: updateConnectionUI,
      onRawLine: addTerminalLine,
      onAsyncLine: handleAsyncPacketLine
    };
  }

  async function connectUSB() {
    if (state.client) await disconnectClient();
    var baud = Number($('baud-select').value) || 115200;
    var client = new MeshDash.MeshSerialClient(makeClientCallbacks());
    try {
      await client.connect(baud);
      state.client = client;
      addTerminalLine('sys', 'USB serial session opened at ' + baud + ' baud 8N1');
      await runInitialDiscovery();
      startPolling();
      U.toast('Connected to USB repeater at ' + baud + ' baud', 'success');
    } catch (err) {
      U.toast('Connection failed: ' + err.message, 'error', 5000);
      addTerminalLine('err', 'Connect failed: ' + err.message);
      updateConnectionUI('disconnected', {});
    }
  }

  async function startDemo() {
    if (state.client) await disconnectClient();
    resetSessionData();
    var sim = new MeshDash.MeshSimulatorClient(makeClientCallbacks());
    await sim.connect();
    state.client = sim;
    await runInitialDiscovery();
    startPolling();
    U.toast('Demo repeater simulator started', 'info');
  }

  async function disconnectClient() {
    stopPolling();
    if (state.client) {
      var c = state.client;
      state.client = null;
      try { await c.disconnect(); } catch (e) {}
    }
    updateConnectionUI('disconnected', {});
  }

  function resetSessionData() {
    state.history = [];
    state.packets = [];
    state.neighbors = [];
    state.heardNodes = [];
    state.acl = [];
    state.latestCore = null;
    state.latestRadio = null;
    state.latestPackets = null;
    state.prevPackets = null;
    state.prevRadio = null;
    state.prevPollTs = null;
    state.dirtySettings = {};
    state.rebootNeeded = false;
    state.selectedPacketId = null;
    renderAll();
  }

  async function sendCmd(cmd, opts) {
    if (!state.client) throw new Error('Not connected');
    return await state.client.sendCommand(cmd, opts || {});
  }

  function escapeRegExp(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function cleanSettingValue(raw, key) {
    var stripPrefix = MeshDash.stripPromptPrefix || function (l) {
      return String(l || '').trim().replace(/^(?:(?:->|>)\s*)+/, '').trim();
    };
    var lines = String(raw || '').split(/\r?\n/)
      .map(function (l) { return stripPrefix(l); })
      .filter(function (l) {
        if (!l) return false;
        if (key && l.toLowerCase() === ('get ' + key).toLowerCase()) return false;
        return true;
      });
    if (!lines.length) return '';

    var val = (key === 'owner.info') ? lines.join('|').trim() : lines[0].trim();

    if (key) {
      var keyPrefixRe = new RegExp('^' + escapeRegExp(key) + '\\s*[:=]\\s*', 'i');
      val = val.replace(keyPrefixRe, '').trim();
    }

    if (key === 'repeat' || key === 'allow.read.only') {
      var lower = val.toLowerCase();
      if (/^(on|1|true|yes|enabled)$/.test(lower) || /\b(is|now)\s+(on|enabled)\b/.test(lower)) {
        return 'on';
      }
      if (/^(off|0|false|no|disabled)$/.test(lower) || /\b(is|now)\s+(off|disabled)\b/.test(lower)) {
        return 'off';
      }
    }

    if (key === 'radio') {
      var parts = val.split(',');
      if (parts.length >= 1) {
        var f = parseFloat(parts[0].trim());
        if (!isNaN(f) && f > 10000) {
          parts[0] = (f / 1000000).toFixed(3);
          val = parts.map(function (p) { return p.trim(); }).join(',');
        }
      }
    }

    return val;
  }

  async function runInitialDiscovery() {
    if (!state.client) return;
    try {
      state.identity.ver = cleanSettingValue(await sendCmd('ver', { quiet: true }), '');
      state.identity.board = cleanSettingValue(await sendCmd('board', { quiet: true }), '');
      var pk = cleanSettingValue(await sendCmd('get public.key', { quiet: true }), 'public.key');
      if (pk && !/^error/i.test(pk)) state.identity.pubKey = pk;
      state.identity.clock = cleanSettingValue(await sendCmd('clock', { quiet: true }), '');
    } catch (e) {
      addTerminalLine('err', 'Discovery warning: ' + e.message);
    }
    await loadAllSettings(true);
    await pollTick(true);
    await refreshNeighborsAndAcl(true);
    renderIdentityStrip();
  }

  function startPolling() {
    stopPolling();
    if (!state.client || !state.pollMs || state.pollMs <= 0) return;
    state.pollTimer = setInterval(function () {
      pollTick(false);
    }, state.pollMs);
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  async function pollTick(force) {
    if (!state.client || (state.pollingBusy && !force)) return;
    state.pollingBusy = true;
    try {
      var core = await sendCmd('stats-core', { expectJson: true, quiet: true });
      var radio = await sendCmd('stats-radio', { expectJson: true, quiet: true });
      var pkts = await sendCmd('stats-packets', { expectJson: true, quiet: true });
      var now = Date.now();

      var dtSec = state.prevPollTs ? Math.max(0.5, (now - state.prevPollTs) / 1000) : Math.max(1, (state.pollMs || 5000) / 1000);
      var prevP = state.prevPackets;
      var prevR = state.prevRadio;

      var dTxAir = prevR ? Math.max(0, (radio.tx_air_secs || 0) - (prevR.tx_air_secs || 0)) : 0;
      var dRxAir = prevR ? Math.max(0, (radio.rx_air_secs || 0) - (prevR.rx_air_secs || 0)) : 0;
      var dutyPct = prevR ? Math.min(100, (dTxAir / dtSec) * 100) : 0;

      var sample = {
        ts: now,
        battery_mv: core.battery_mv || 0,
        uptime_secs: core.uptime_secs || 0,
        errors: core.errors || 0,
        queue_len: core.queue_len || 0,
        noise_floor: radio.noise_floor,
        last_rssi: radio.last_rssi,
        last_snr: radio.last_snr,
        tx_air_secs: radio.tx_air_secs || 0,
        rx_air_secs: radio.rx_air_secs || 0,
        d_tx_air: dTxAir,
        d_rx_air: dRxAir,
        duty_pct: dutyPct,
        recv: pkts.recv || 0,
        sent: pkts.sent || 0,
        flood_tx: pkts.flood_tx || 0,
        direct_tx: pkts.direct_tx || 0,
        flood_rx: pkts.flood_rx || 0,
        direct_rx: pkts.direct_rx || 0,
        recv_errors: pkts.recv_errors || 0,
        d_flood_rx: prevP ? Math.max(0, (pkts.flood_rx || 0) - (prevP.flood_rx || 0)) : 0,
        d_direct_rx: prevP ? Math.max(0, (pkts.direct_rx || 0) - (prevP.direct_rx || 0)) : 0,
        d_flood_tx: prevP ? Math.max(0, (pkts.flood_tx || 0) - (prevP.flood_tx || 0)) : 0,
        d_direct_tx: prevP ? Math.max(0, (pkts.direct_tx || 0) - (prevP.direct_tx || 0)) : 0,
        d_recv_errors: prevP ? Math.max(0, (pkts.recv_errors || 0) - (prevP.recv_errors || 0)) : 0
      };

      state.latestCore = core;
      state.latestRadio = radio;
      state.latestPackets = pkts;
      state.prevPackets = pkts;
      state.prevRadio = radio;
      state.prevPollTs = now;

      state.history.push(sample);
      if (state.history.length > MAX_HISTORY) {
        state.history.splice(0, state.history.length - MAX_HISTORY);
      }

      state.pollCount++;
      if (state.pollCount % 4 === 0) {
        await refreshNeighborsAndAcl(true);
        try {
          state.identity.clock = String(await sendCmd('clock', { quiet: true }) || '').trim();
        } catch (e) {}
      }

      renderIdentityStrip();
      renderKPIs();
      renderAllCharts();
    } catch (err) {
      addTerminalLine('err', 'Poll error: ' + err.message, { quiet: true });
    } finally {
      state.pollingBusy = false;
    }
  }

  async function refreshNeighborsAndAcl(quiet) {
    if (!state.client) return;
    try {
      var nbText = await sendCmd('neighbors', { multiLine: true, quiet: !!quiet });
      state.neighbors = D.parseNeighborsOutput(nbText);
      var aclText = await sendCmd('get acl', { multiLine: true, quiet: !!quiet });
      state.acl = String(aclText || '')
        .split(/\r?\n/)
        .map(function (l) { return l.trim(); })
        .filter(function (l) { return l && l !== '(empty)' && !/^error/i.test(l); });
      renderNeighborsSection();
    } catch (e) {
      // Ignore quietly during background poll
    }
  }

  /* Handle unsolicited RX/TX/RAW serial lines */
  function handleAsyncPacketLine(line) {
    var parsed = D.parseSerialLogLine(line);
    if (!parsed) return;

    if (parsed.kind === 'raw') {
      var decoded = D.decodeRawMeshCoreHex(parsed.hex, state.channels);
      var target = state.pendingRawPacket || (state.packets.length ? state.packets[0] : null);
      if (target && !target.rawHex && (Date.now() - target.ts < 2500)) {
        attachDecodedToPacket(target, parsed.hex, decoded);
        state.pendingRawPacket = null;
      } else if (decoded) {
        var standalone = {
          id: state.packetIdSeq++,
          ts: Date.now(),
          deviceTime: parsed.deviceTime,
          direction: 'RX',
          len: decoded.len,
          payloadType: decoded.payloadType,
          payloadTypeInfo: decoded.payloadTypeInfo,
          route: decoded.routeInfo.short,
          routeInfo: decoded.routeInfo,
          payloadLen: decoded.payloadLen,
          snr: null,
          rssi: null,
          score: null,
          rawHex: parsed.hex,
          decoded: decoded,
          summary: decoded.summary,
          repeated: false,
          repeatLatencyMs: null
        };
        pushPacket(standalone);
      }
      renderPacketsTable();
      renderBreakdownAndScatter();
      return;
    }

    var pkt = {
      id: state.packetIdSeq++,
      ts: Date.now(),
      deviceTime: parsed.deviceTime,
      direction: parsed.direction,
      len: parsed.len,
      payloadType: parsed.payloadType,
      payloadTypeInfo: parsed.payloadTypeInfo,
      route: parsed.route,
      routeInfo: parsed.routeInfo,
      payloadLen: parsed.payloadLen,
      snr: parsed.snr,
      rssi: parsed.rssi,
      score: parsed.score,
      rawHex: '',
      decoded: null,
      summary: parsed.payloadTypeInfo.desc + ' (' + parsed.payloadLen + 'B)',
      repeated: false,
      repeatLatencyMs: null
    };

    if (pkt.direction === 'TX') {
      var match = D.correlateRepeat(state.packets, pkt, 15000);
      if (match) {
        pkt.repeated = true;
        pkt.repeatLatencyMs = match.latencyMs;
        match.rxPacket.repeated = true;
        match.rxPacket.repeatLatencyMs = match.latencyMs;
      }
    }

    state.pendingRawPacket = pkt;
    pushPacket(pkt);
    C.triggerRadarPulse($('mesh-radar-svg'));
    renderPacketsTable();
    renderKPIs();
    renderBreakdownAndScatter();
  }

  function attachDecodedToPacket(pkt, rawHex, decoded) {
    pkt.rawHex = rawHex;
    pkt.decoded = decoded;
    if (decoded && decoded.summary) pkt.summary = decoded.summary;

    // Track heard ADVERT nodes
    if (decoded && decoded.advert && decoded.advert.valid) {
      var adv = decoded.advert;
      var found = null;
      for (var i = 0; i < state.heardNodes.length; i++) {
        if (state.heardNodes[i].pubKeyPrefix === adv.pubKeyPrefix) {
          found = state.heardNodes[i];
          break;
        }
      }
      if (found) {
        found.name = adv.name || found.name;
        found.role = adv.role;
        if (adv.hasLocation) { found.lat = adv.lat; found.lon = adv.lon; }
        found.lastSeenMs = pkt.ts;
        if (pkt.rssi != null) found.lastRssi = pkt.rssi;
        if (pkt.snr != null) found.lastSnr = pkt.snr;
        found.count++;
      } else {
        state.heardNodes.unshift({
          pubKey: adv.pubKey,
          pubKeyPrefix: adv.pubKeyPrefix,
          name: adv.name || '',
          role: adv.role,
          lat: adv.hasLocation ? adv.lat : null,
          lon: adv.hasLocation ? adv.lon : null,
          lastSeenMs: pkt.ts,
          lastRssi: pkt.rssi,
          lastSnr: pkt.snr,
          count: 1
        });
      }
      renderNeighborsSection();
    }

    // Re-check repeat correlation now that we have payload fingerprint
    if (pkt.direction === 'TX' && !pkt.repeated) {
      var match = D.correlateRepeat(state.packets, pkt, 15000);
      if (match) {
        pkt.repeated = true;
        pkt.repeatLatencyMs = match.latencyMs;
        match.rxPacket.repeated = true;
        match.rxPacket.repeatLatencyMs = match.latencyMs;
      }
    }

    if (state.selectedPacketId === pkt.id) {
      renderPacketInspector(pkt);
    }
  }

  function pushPacket(pkt) {
    if (state.pausedPackets) return;
    state.packets.unshift(pkt);
    if (state.packets.length > MAX_PACKETS) {
      state.packets.pop();
    }
  }

  function getFilteredHistory() {
    if (!state.windowSecs || state.windowSecs <= 0) return state.history;
    var cutoff = Date.now() - state.windowSecs * 1000;
    return state.history.filter(function (d) { return d.ts >= cutoff; });
  }

  function renderIdentityStrip() {
    var nameEl = $('id-name');
    var fwEl = $('id-fw');
    var boardEl = $('id-board');
    var pkEl = $('id-pubkey');
    var roleEl = $('id-repeat-badge');

    var nm = state.settings.name || state.identity.name || 'No Repeater';
    if (nameEl) nameEl.textContent = nm;
    if (fwEl) fwEl.textContent = state.identity.ver ? state.identity.ver.split(' ')[0] : 'FW —';
    if (boardEl) boardEl.textContent = state.identity.board ? state.identity.board.split(' ')[0] : 'Board —';
    if (pkEl) {
      pkEl.textContent = state.identity.pubKey ? 'Key ' + state.identity.pubKey.slice(0, 8) + '…' : 'Key —';
      pkEl.title = state.identity.pubKey || '';
    }
    if (roleEl) {
      var rawRep = state.settings.repeat;
      var normRep = rawRep !== undefined && rawRep !== '' ? cleanSettingValue(rawRep, 'repeat') : '';
      if (!normRep) {
        roleEl.textContent = 'REPEAT: —';
        roleEl.className = 'badge';
      } else {
        var on = normRep === 'on';
        roleEl.textContent = on ? 'REPEAT: ON' : 'REPEAT: OFF';
        roleEl.className = 'badge ' + (on ? 'badge-emerald' : 'badge-amber');
      }
    }
  }

  function renderKPIs() {
    var core = state.latestCore;
    var radio = state.latestRadio;
    var pkts = state.latestPackets;
    var hist = state.history;
    var lastH = hist.length ? hist[hist.length - 1] : null;

    // 1. Battery & Power
    var bat = U.formatBattery(core ? core.battery_mv : 0);
    if ($('kpi-bat-val')) $('kpi-bat-val').textContent = core ? bat.volts : '—';
    if ($('kpi-bat-pct')) $('kpi-bat-pct').textContent = core ? bat.percent + '%' : '—';
    if ($('kpi-bat-mv')) $('kpi-bat-mv').textContent = core ? core.battery_mv + ' mV' : '—';
    if ($('kpi-bat-state')) {
      $('kpi-bat-state').textContent = core ? bat.label : 'Offline';
      $('kpi-bat-state').className = 'badge ' + (bat.state === 'good' || bat.state === 'usb' ? 'badge-emerald' : bat.state === 'low' ? 'badge-amber' : bat.state === 'critical' ? 'badge-rose' : '');
    }
    var fill = $('kpi-bat-bar');
    if (fill) {
      fill.style.width = bat.percent + '%';
      fill.style.background = bat.state === 'critical' ? 'var(--rose)' : bat.state === 'low' ? 'var(--amber)' : 'var(--emerald)';
    }
    C.renderSparkline($('spark-bat'), hist.slice(-30).map(function (d) { return d.battery_mv; }), U.getCssVar('--emerald', '#10b981'));

    // 2. RF Signal & Noise Margin
    var rssi = radio ? radio.last_rssi : null;
    var snr = radio ? radio.last_snr : null;
    var nf = radio ? radio.noise_floor : null;
    var grade = U.formatSignalGrade(rssi, snr);
    if ($('kpi-rf-val')) $('kpi-rf-val').textContent = snr != null ? (snr >= 0 ? '+' : '') + snr.toFixed(1) : '—';
    if ($('kpi-rf-rssi')) $('kpi-rf-rssi').textContent = rssi != null ? rssi + ' dBm' : '—';
    if ($('kpi-rf-nf')) $('kpi-rf-nf').textContent = nf != null ? 'NF ' + nf + ' dBm' : '—';
    if ($('kpi-rf-margin')) $('kpi-rf-margin').textContent = (rssi != null && nf != null) ? 'Margin ' + (rssi - nf) + ' dB' : '—';
    var barsEl = $('kpi-rf-bars');
    if (barsEl) {
      var spans = barsEl.querySelectorAll('span');
      for (var i = 0; i < spans.length; i++) spans[i].classList.toggle('on', i < grade.bars);
    }
    C.renderSparkline($('spark-rf'), hist.slice(-30).map(function (d) { return d.last_snr; }), U.getCssVar('--cyan', '#22d3ee'));

    // 3. Packet Throughput
    var totalPkt = pkts ? (pkts.recv || 0) + (pkts.sent || 0) : null;
    if ($('kpi-pkt-val')) $('kpi-pkt-val').textContent = totalPkt != null ? totalPkt.toLocaleString() : '—';
    if ($('kpi-pkt-rx')) $('kpi-pkt-rx').textContent = pkts ? 'RX ' + pkts.recv + ' (F:' + pkts.flood_rx + ' D:' + pkts.direct_rx + ')' : '—';
    if ($('kpi-pkt-tx')) $('kpi-pkt-tx').textContent = pkts ? 'TX ' + pkts.sent + ' (F:' + pkts.flood_tx + ' D:' + pkts.direct_tx + ')' : '—';
    if ($('kpi-pkt-rate') && lastH) {
      var rate = lastH.d_flood_rx + lastH.d_direct_rx + lastH.d_flood_tx + lastH.d_direct_tx;
      $('kpi-pkt-rate').textContent = '+' + rate + ' /poll';
    }
    C.renderSparkline($('spark-pkt'), hist.slice(-30).map(function (d) { return d.d_flood_rx + d.d_direct_rx + d.d_flood_tx + d.d_direct_tx; }), U.getCssVar('--blue', '#3b82f6'));

    // 4. Airtime & Duty Cycle
    var duty = lastH ? lastH.duty_pct : 0;
    if ($('kpi-air-val')) $('kpi-air-val').textContent = radio ? duty.toFixed(2) : '—';
    if ($('kpi-air-tx')) $('kpi-air-tx').textContent = radio ? 'TX ' + radio.tx_air_secs + 's' : '—';
    if ($('kpi-air-rx')) $('kpi-air-rx').textContent = radio ? 'RX ' + radio.rx_air_secs + 's' : '—';
    if ($('kpi-air-badge')) {
      $('kpi-air-badge').textContent = duty >= 10 ? 'HIGH' : duty >= 1 ? 'Active' : 'EU OK';
      $('kpi-air-badge').className = 'badge ' + (duty >= 10 ? 'badge-rose' : duty >= 1 ? 'badge-amber' : 'badge-emerald');
    }
    C.renderSparkline($('spark-air'), hist.slice(-30).map(function (d) { return d.duty_pct; }), U.getCssVar('--amber', '#f59e0b'));

    // 5. Reliability & Error Flags
    var errRate = (pkts && pkts.recv > 0) ? ((pkts.recv_errors || 0) / pkts.recv) * 100 : 0;
    var activeFlags = core ? U.decodeErrorFlags(core.errors) : [];
    if ($('kpi-err-val')) $('kpi-err-val').textContent = pkts ? errRate.toFixed(1) : '—';
    if ($('kpi-err-count')) $('kpi-err-count').textContent = pkts ? (pkts.recv_errors || 0) + ' RX errs' : '—';
    if ($('kpi-err-queue')) $('kpi-err-queue').textContent = core ? 'Queue ' + (core.queue_len || 0) : '—';
    if ($('kpi-err-flags')) {
      if (!core) {
        $('kpi-err-flags').innerHTML = '<span class="badge">Offline</span>';
      } else if (!activeFlags.length) {
        $('kpi-err-flags').innerHTML = '<span class="badge badge-emerald">Flags: Clear</span>';
      } else {
        $('kpi-err-flags').innerHTML = activeFlags.map(function (f) {
          return '<span class="badge badge-rose" title="' + U.escapeHtml(f.desc) + '">' + U.escapeHtml(f.name.replace('ERR_EVENT_', '')) + '</span>';
        }).join('');
      }
    }

    // 6. Uptime & Clock
    if ($('kpi-up-val')) $('kpi-up-val').textContent = core ? U.formatUptime(core.uptime_secs) : '—';
    if ($('kpi-up-clock')) $('kpi-up-clock').textContent = state.identity.clock || 'Clock —';
    if ($('kpi-up-neighbors')) $('kpi-up-neighbors').textContent = state.neighbors.length + ' neighbors';

    // 7. Active Radio Profile
    var rStr = state.settings.radio || '869.525,62.5,8,8';
    var rp = rStr.split(',').map(function (x) { return parseFloat(x.trim()); });
    var freq = rp[0] || 869.525, bw = rp[1] || 62.5, sf = rp[2] || 8, cr = rp[3] || 8;
    var phy = U.calcLoraMetrics(bw, sf, cr, 64);
    if ($('kpi-rad-val')) $('kpi-rad-val').textContent = freq.toFixed(3);
    if ($('kpi-rad-meta')) $('kpi-rad-meta').textContent = 'SF' + sf + ' • BW ' + bw + ' kHz • CR 4/' + cr;
    if ($('kpi-rad-tx')) $('kpi-rad-tx').textContent = 'TX ' + (state.settings.tx || '—') + ' dBm';
    if ($('kpi-rad-phy')) $('kpi-rad-phy').textContent = Math.round(phy.bitrateBps) + ' bps • ' + Math.round(phy.toaMs) + 'ms ToA';

    // 8. Repeated Messages & Mesh Activity
    var repeatedCount = 0, grpDec = 0, advDec = 0;
    state.packets.forEach(function (p) {
      if (p.repeated) repeatedCount++;
      if (p.decoded && p.decoded.grpTxt && p.decoded.grpTxt.decrypted) grpDec++;
      if (p.decoded && p.decoded.advert && p.decoded.advert.valid) advDec++;
    });
    if ($('kpi-rep-val')) $('kpi-rep-val').textContent = String(repeatedCount);
    if ($('kpi-rep-cap')) $('kpi-rep-cap').textContent = state.packets.length + ' captured';
    if ($('kpi-rep-msg')) $('kpi-rep-msg').textContent = grpDec + ' msgs • ' + advDec + ' adverts';
  }

  function renderAllCharts() {
    var hist = getFilteredHistory();
    C.renderRFChart($('chart-rf'), hist, { hidden: state.rfHidden });
    C.renderPacketChart($('chart-packets'), hist, { mode: state.packetChartMode, hidden: state.pktHidden });
    C.renderAirtimeChart($('chart-airtime'), hist, {});
    C.renderPowerHealthChart($('chart-power'), hist, {});
    renderBreakdownAndScatter();
  }

  function renderBreakdownAndScatter() {
    C.renderScatterChart($('chart-scatter'), state.packets, {});
    C.renderBreakdownCharts($('chart-donut'), $('chart-hops'), state.packets);
  }

  /* Packet Inspector Rendering */
  function getFilteredPackets() {
    var dirF = $('pkt-filter-dir') ? $('pkt-filter-dir').value : 'all';
    var typeF = $('pkt-filter-type') ? $('pkt-filter-type').value : 'all';
    var routeF = $('pkt-filter-route') ? $('pkt-filter-route').value : 'all';
    var search = $('pkt-filter-search') ? $('pkt-filter-search').value.trim().toLowerCase() : '';

    return state.packets.filter(function (p) {
      if (dirF === 'repeated' && !p.repeated) return false;
      if (dirF === 'rx' && p.direction !== 'RX') return false;
      if (dirF === 'tx' && p.direction !== 'TX') return false;
      if (typeF !== 'all' && p.payloadTypeInfo.key !== typeF) return false;
      if (routeF !== 'all' && p.route !== routeF) return false;
      if (search) {
        var hay = (p.summary + ' ' + p.rawHex + ' ' + p.payloadTypeInfo.key + ' ' +
          ((p.decoded && p.decoded.pathHops) ? p.decoded.pathHops.join(' ') : '')).toLowerCase();
        if (hay.indexOf(search) === -1) return false;
      }
      return true;
    });
  }

  function renderPacketsTable() {
    var tbody = $('packets-tbody');
    if (!tbody) return;
    var filtered = getFilteredPackets();

    var repCnt = 0, advCnt = 0, grpCnt = 0;
    state.packets.forEach(function (p) {
      if (p.repeated) repCnt++;
      if (p.decoded && p.decoded.advert && p.decoded.advert.valid) advCnt++;
      if (p.decoded && p.decoded.grpTxt && p.decoded.grpTxt.decrypted) grpCnt++;
    });
    if ($('pkt-stat-total')) $('pkt-stat-total').textContent = state.packets.length + ' total';
    if ($('pkt-stat-repeated')) $('pkt-stat-repeated').textContent = repCnt + ' repeated';
    if ($('pkt-stat-adverts')) $('pkt-stat-adverts').textContent = advCnt + ' adverts';
    if ($('pkt-stat-msgs')) $('pkt-stat-msgs').textContent = grpCnt + ' decoded msgs';

    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-state">' +
        (state.packets.length ? 'No packets match the current filters.' : 'No live packets captured yet. Enable packet logging on your repeater or start Demo Mode.') +
        '</td></tr>';
      return;
    }

    var rows = filtered.slice(0, 150).map(function (p) {
      var dirCls = p.repeated ? 'pkt-dir-repeated' : (p.direction === 'TX' ? 'pkt-dir-tx' : 'pkt-dir-rx');
      var dirLbl = p.repeated ? (p.direction === 'TX' ? 'REP TX' : 'REP RX') : p.direction;
      var tBadge = '<span class="badge badge-' + p.payloadTypeInfo.color + '">' + U.escapeHtml(p.payloadTypeInfo.label) + '</span>';
      var rBadge = '<span class="badge">' + U.escapeHtml(p.route || '?') + '</span>';
      var hopsHtml = (p.decoded && p.decoded.pathHops && p.decoded.pathHops.length)
        ? '<span class="hop-chain">' + p.decoded.pathHops.map(function (h) { return '<span class="hop-chip">' + U.escapeHtml(h) + '</span>'; }).join('›') + '</span>'
        : '<span class="muted">0</span>';
      var rfStr = (p.rssi != null || p.snr != null)
        ? (p.rssi != null ? p.rssi + 'dBm ' : '') + (p.snr != null ? '<span class="text-emerald">' + (p.snr >= 0 ? '+' : '') + p.snr.toFixed(1) + '</span>' : '')
        : '<span class="muted">—</span>';
      var latTag = p.repeated && p.repeatLatencyMs != null ? ' <span class="muted mono">(' + p.repeatLatencyMs + 'ms)</span>' : '';
      var sel = state.selectedPacketId === p.id ? ' selected' : '';

      return '<tr class="clickable' + sel + '" data-pkt-id="' + p.id + '">' +
        '<td class="mono muted">' + U.escapeHtml(U.formatClockTime(p.ts)) + '</td>' +
        '<td><span class="pkt-dir ' + dirCls + '">' + dirLbl + '</span></td>' +
        '<td>' + tBadge + ' ' + rBadge + '</td>' +
        '<td>' + hopsHtml + '</td>' +
        '<td class="mono">' + rfStr + '</td>' +
        '<td class="mono">' + p.len + 'B</td>' +
        '<td class="pkt-summary" title="' + U.escapeHtml(p.summary) + '">' + U.escapeHtml(p.summary) + latTag + '</td>' +
        '</tr>';
    }).join('');

    tbody.innerHTML = rows;
    tbody.querySelectorAll('tr[data-pkt-id]').forEach(function (tr) {
      tr.addEventListener('click', function () {
        var id = parseInt(tr.getAttribute('data-pkt-id'), 10);
        state.selectedPacketId = id;
        var found = state.packets.find(function (x) { return x.id === id; });
        renderPacketInspector(found);
        renderPacketsTable();
      });
    });
  }

  function renderPacketInspector(pkt) {
    var body = $('inspector-body');
    if (!body) return;
    if (!pkt) {
      body.innerHTML = '<div class="empty-state">Click any packet row to inspect decoded MeshCore headers, hop path, payload fields, and raw hex dump.</div>';
      return;
    }

    var d = pkt.decoded;
    var kv = [
      ['Timestamp', U.formatClockTime(pkt.ts) + (pkt.deviceTime ? ' (' + pkt.deviceTime + ')' : '')],
      ['Direction', pkt.direction + (pkt.repeated ? ' — REPEATED' + (pkt.repeatLatencyMs != null ? ' (' + pkt.repeatLatencyMs + ' ms)' : '') : '')],
      ['Payload Type', pkt.payloadTypeInfo.label + ' (' + pkt.payloadType + ') — ' + pkt.payloadTypeInfo.desc],
      ['Route', pkt.routeInfo.label + ' (' + pkt.route + ')'],
      ['Frame Size', pkt.len + ' B (payload ' + pkt.payloadLen + ' B)'],
      ['Signal', (pkt.rssi != null ? pkt.rssi + ' dBm' : '—') + ' / SNR ' + (pkt.snr != null ? pkt.snr.toFixed(2) + ' dB' : '—') + (pkt.score != null ? ' / Score ' + pkt.score : '')]
    ];

    if (d) {
      kv.push(['Header', d.headerHex + ' (v' + d.version + ')']);
      kv.push(['Hop Path', d.hopCount + ' hop(s)' + (d.pathHops.length ? ' [' + d.pathHops.join(' → ') + ']' : '') + ' (' + d.hashSize + 'B/hash)']);
    }

    var extraHtml = '';
    if (d && d.advert && d.advert.valid) {
      var a = d.advert;
      extraHtml += '<div class="card"><div class="card-header"><span class="card-title">Decoded ADVERT</span><span class="badge badge-violet">' + U.escapeHtml(a.role) + '</span></div>' +
        '<div class="card-body"><div class="kv-grid">' +
        '<span class="kv-key">Name</span><span class="kv-val">' + U.escapeHtml(a.name || '(unnamed)') + '</span>' +
        '<span class="kv-key">PubKey</span><span class="kv-val">' + U.escapeHtml(a.pubKey) + '</span>' +
        '<span class="kv-key">Flags</span><span class="kv-val">' + U.escapeHtml(a.flags || '—') + '</span>' +
        '<span class="kv-key">Timestamp</span><span class="kv-val">' + (a.timestamp ? new Date(a.timestamp * 1000).toISOString() : '—') + '</span>' +
        (a.hasLocation ? '<span class="kv-key">Location</span><span class="kv-val">' + a.lat.toFixed(6) + ', ' + a.lon.toFixed(6) + '</span>' : '') +
        '</div></div></div>';
    } else if (d && d.grpTxt) {
      var g = d.grpTxt;
      extraHtml += '<div class="card"><div class="card-header"><span class="card-title">Group Message</span>' +
        '<span class="badge ' + (g.decrypted ? 'badge-emerald' : 'badge-amber') + '">' + (g.decrypted ? 'Decrypted' : 'Encrypted') + '</span></div>' +
        '<div class="card-body"><div class="kv-grid">' +
        '<span class="kv-key">Channel Hash</span><span class="kv-val">' + U.escapeHtml(g.channelHashHex) + '</span>' +
        '<span class="kv-key">Cipher MAC</span><span class="kv-val">' + U.escapeHtml(g.macHex) + '</span>' +
        (g.decrypted ? (
          '<span class="kv-key">Channel</span><span class="kv-val">' + U.escapeHtml(g.decrypted.channelName) + '</span>' +
          '<span class="kv-key">Sender</span><span class="kv-val">' + U.escapeHtml(g.decrypted.sender || '—') + '</span>' +
          '<span class="kv-key">Message</span><span class="kv-val" style="color:var(--emerald);font-weight:700;">' + U.escapeHtml(g.decrypted.message) + '</span>'
        ) : '<span class="kv-key">Status</span><span class="kv-val muted">Add matching channel key to decrypt</span>') +
        '</div></div></div>';
    } else if (d && d.trace) {
      extraHtml += '<div class="card"><div class="card-header"><span class="card-title">Trace Route</span></div>' +
        '<div class="card-body"><div class="kv-grid">' +
        '<span class="kv-key">Tag</span><span class="kv-val">#' + U.escapeHtml(d.trace.tagHex) + '</span>' +
        '<span class="kv-key">Hop SNRs</span><span class="kv-val">' + (d.trace.pathSnrDb.length ? d.trace.pathSnrDb.join(' dB → ') + ' dB' : '—') + '</span>' +
        '</div></div></div>';
    }

    var hexText = d ? U.formatHexDump(d.rawBytes, 16) : '(No RAW hex payload captured for this log line)';
    body.innerHTML =
      '<div class="kv-grid">' +
      kv.map(function (pair) {
        return '<span class="kv-key">' + U.escapeHtml(pair[0]) + '</span><span class="kv-val">' + U.escapeHtml(pair[1]) + '</span>';
      }).join('') +
      '</div>' +
      extraHtml +
      '<div class="field"><div class="field-label"><span>Raw Frame Hex Dump</span>' +
      (pkt.rawHex ? '<button class="btn btn-sm" id="btn-copy-raw-hex">Copy Hex</button>' : '') +
      '</div><pre class="hex-dump">' + U.escapeHtml(hexText) + '</pre></div>';

    var copyBtn = $('btn-copy-raw-hex');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        if (navigator.clipboard) navigator.clipboard.writeText(pkt.rawHex);
        U.toast('Raw packet hex copied', 'success', 1800);
      });
    }
  }

  /* Neighbors, Heard Nodes & ACL */
  function renderNeighborsSection() {
    C.renderMeshRadar($('mesh-radar-svg'), state.settings.name || 'REPEATER', state.neighbors, state.heardNodes, function (prefix) {
      U.toast('Neighbor ' + prefix + ' selected', 'info', 2000);
    });

    var nbBody = $('neighbors-tbody');
    if (nbBody) {
      if (!state.neighbors.length) {
        nbBody.innerHTML = '<tr><td colspan="5" class="empty-state">No direct neighbors reported. Click Discover to probe.</td></tr>';
      } else {
        nbBody.innerHTML = state.neighbors.map(function (n) {
          var hn = state.heardNodes.find(function (x) { return x.pubKeyPrefix.startsWith(n.pubkeyPrefix.slice(0, 6)); });
          var grade = U.formatSignalGrade(-90, n.snrDb);
          return '<tr>' +
            '<td class="mono">' + U.escapeHtml(n.pubkeyPrefix) + '</td>' +
            '<td>' + U.escapeHtml(hn && hn.name ? hn.name : '—') + '</td>' +
            '<td class="mono text-' + grade.cls + '">' + (n.snrDb >= 0 ? '+' : '') + n.snrDb.toFixed(2) + ' dB</td>' +
            '<td class="muted">' + U.escapeHtml(U.formatRelativeTime(n.lastSeenMs)) + '</td>' +
            '<td><button class="btn btn-sm btn-danger" data-rm-nb="' + U.escapeHtml(n.pubkeyPrefix) + '">Remove</button></td>' +
            '</tr>';
        }).join('');
        nbBody.querySelectorAll('[data-rm-nb]').forEach(function (btn) {
          btn.addEventListener('click', async function () {
            var pfx = btn.getAttribute('data-rm-nb');
            try {
              await sendCmd('neighbor.remove ' + pfx);
              await refreshNeighborsAndAcl(false);
              U.toast('Removed neighbor ' + pfx, 'success');
            } catch (e) { U.toast(e.message, 'error'); }
          });
        });
      }
    }

    var hnBody = $('heard-tbody');
    if (hnBody) {
      if (!state.heardNodes.length) {
        hnBody.innerHTML = '<tr><td colspan="6" class="empty-state">No ADVERT packets decoded yet.</td></tr>';
      } else {
        hnBody.innerHTML = state.heardNodes.slice(0, 40).map(function (h) {
          var gps = (h.lat != null && h.lon != null)
            ? '<a target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=' + h.lat + '&mlon=' + h.lon + '#map=13/' + h.lat + '/' + h.lon + '">' + h.lat.toFixed(4) + ', ' + h.lon.toFixed(4) + '</a>'
            : '<span class="muted">—</span>';
          return '<tr>' +
            '<td><strong>' + U.escapeHtml(h.name || '(unnamed)') + '</strong></td>' +
            '<td class="mono muted">' + U.escapeHtml(h.pubKeyPrefix) + '</td>' +
            '<td><span class="badge badge-violet">' + U.escapeHtml(h.role) + '</span></td>' +
            '<td class="mono">' + (h.lastSnr != null ? (h.lastSnr >= 0 ? '+' : '') + h.lastSnr.toFixed(1) + 'dB' : '—') + '</td>' +
            '<td class="mono">' + gps + '</td>' +
            '<td class="muted">' + h.count + '× • ' + U.escapeHtml(U.formatRelativeTime(h.lastSeenMs)) + '</td>' +
            '</tr>';
        }).join('');
      }
    }

    var aclList = $('acl-list');
    if (aclList) {
      if (!state.acl.length) {
        aclList.innerHTML = '<div class="muted" style="font-size:12px;">No ACL entries returned (or empty).</div>';
      } else {
        aclList.innerHTML = state.acl.map(function (entry) {
          return '<div class="acl-item">' + U.escapeHtml(entry) + '</div>';
        }).join('');
      }
    }
  }

  /* Settings Studio */
  function renderPresets() {
    var box = $('radio-presets');
    if (!box) return;
    box.innerHTML = state.presets.map(function (p) {
      return '<button type="button" class="preset-pill" data-preset-id="' + U.escapeHtml(p.id) + '" title="' + U.escapeHtml(p.note || '') + '">' +
        '<strong>' + U.escapeHtml(p.label) + '</strong>' +
        '<span>' + p.freq + ' / BW' + p.bw + ' / SF' + p.sf + ' / CR' + p.cr + '</span>' +
        '</button>';
    }).join('');
    box.querySelectorAll('.preset-pill').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var pid = btn.getAttribute('data-preset-id');
        var pr = state.presets.find(function (x) { return x.id === pid; });
        if (!pr) return;
        setInputValue('set-radio-freq', pr.freq);
        setInputValue('set-radio-bw', pr.bw);
        setInputValue('set-radio-sf', pr.sf);
        setInputValue('set-radio-cr', pr.cr);
        if (pr.tx != null) setInputValue('set-tx', pr.tx);
        markRadioDirty();
        markSettingDirty('tx', String(pr.tx));
        updatePhyPreview();
        U.toast('Loaded preset: ' + pr.label + ' (click Apply to save to repeater)', 'info');
      });
    });
  }

  function renderQuickCommands() {
    var box = $('terminal-chips');
    if (!box) return;
    box.innerHTML = state.quickCommands.map(function (c) {
      return '<button type="button" class="terminal-chip" data-cmd="' + U.escapeHtml(c.command) + '" title="' + U.escapeHtml(c.hint || '') + '">' +
        U.escapeHtml(c.label) + '</button>';
    }).join('');
    box.querySelectorAll('.terminal-chip').forEach(function (btn) {
      btn.addEventListener('click', function () {
        runTerminalCommand(btn.getAttribute('data-cmd'));
      });
    });
  }

  function setInputValue(id, val) {
    var el = $(id);
    if (!el) return;
    if (el.type === 'checkbox') {
      el.checked = String(val).toLowerCase() === 'on' || val === '1' || val === true;
    } else {
      el.value = (val !== undefined && val !== null) ? String(val) : '';
    }
  }

  function populateSettingsForm() {
    var s = state.settings;
    setInputValue('set-name', s.name || '');
    setInputValue('set-owner-info', s['owner.info'] || '');
    setInputValue('set-lat', s.lat || '');
    setInputValue('set-lon', s.lon || '');

    var rParts = String(s.radio || '869.525,62.5,8,8').split(',');
    setInputValue('set-radio-freq', (rParts[0] || '').trim());
    setInputValue('set-radio-bw', (rParts[1] || '').trim());
    setInputValue('set-radio-sf', (rParts[2] || '').trim());
    setInputValue('set-radio-cr', (rParts[3] || '').trim());
    setInputValue('set-tx', s.tx || '');
    setInputValue('set-af', s.af || '');
    setInputValue('set-int-thresh', s['int.thresh'] || '');
    setInputValue('set-agc-reset', s['agc.reset.interval'] || '');

    setInputValue('set-repeat', s.repeat || 'on');
    setInputValue('set-flood-max', s['flood.max'] || '');
    setInputValue('set-advert-interval', s['advert.interval'] || '');
    setInputValue('set-flood-advert-interval', s['flood.advert.interval'] || '');
    setInputValue('set-txdelay', s.txdelay || '');
    setInputValue('set-rxdelay', s.rxdelay || '');
    setInputValue('set-multi-acks', s['multi.acks'] || '0');

    setInputValue('set-guest-password', s['guest.password'] || '');
    setInputValue('set-allow-ro', s['allow.read.only'] || 'off');

    state.dirtySettings = {};
    refreshDirtyUI();
    updatePhyPreview();
  }

  function updatePhyPreview() {
    var bw = parseFloat($('set-radio-bw') && $('set-radio-bw').value) || 62.5;
    var sf = parseInt($('set-radio-sf') && $('set-radio-sf').value, 10) || 8;
    var cr = parseInt($('set-radio-cr') && $('set-radio-cr').value, 10) || 8;
    var phy = U.calcLoraMetrics(bw, sf, cr, 64);
    if ($('phy-symbol')) $('phy-symbol').textContent = phy.symbolMs.toFixed(2) + ' ms';
    if ($('phy-bitrate')) $('phy-bitrate').textContent = Math.round(phy.bitrateBps) + ' bps';
    if ($('phy-toa')) $('phy-toa').textContent = Math.round(phy.toaMs) + ' ms';
    if ($('phy-sens')) $('phy-sens').textContent = phy.sensitivityDbm.toFixed(1) + ' dBm';
  }

  function markSettingDirty(key, value) {
    var orig = state.settings[key] !== undefined ? String(state.settings[key]) : '';
    if (String(value) === orig) {
      delete state.dirtySettings[key];
    } else {
      state.dirtySettings[key] = String(value);
    }
    refreshDirtyUI();
  }

  function markRadioDirty() {
    var f = ($('set-radio-freq').value || '').trim();
    var bw = ($('set-radio-bw').value || '').trim();
    var sf = ($('set-radio-sf').value || '').trim();
    var cr = ($('set-radio-cr').value || '').trim();
    if (f && bw && sf && cr) {
      markSettingDirty('radio', f + ',' + bw + ',' + sf + ',' + cr);
    }
  }

  function refreshDirtyUI() {
    var count = Object.keys(state.dirtySettings).length;
    var applyBtn = $('btn-apply-settings');
    if (applyBtn) {
      applyBtn.textContent = count > 0 ? 'Apply ' + count + ' Change' + (count === 1 ? '' : 's') : 'Apply Changes';
      applyBtn.disabled = state.mode === 'disconnected' || count === 0;
    }
    document.querySelectorAll('[data-setting-field]').forEach(function (wrap) {
      var k = wrap.getAttribute('data-setting-field');
      wrap.classList.toggle('field-dirty', Object.prototype.hasOwnProperty.call(state.dirtySettings, k));
    });
  }

  async function loadAllSettings(quiet) {
    if (!state.client) return;
    for (var i = 0; i < SETTING_KEYS.length; i++) {
      var k = SETTING_KEYS[i].key;
      try {
        var res = await sendCmd('get ' + k, { quiet: !!quiet });
        var cleaned = cleanSettingValue(res, k);
        if (cleaned && !/^error/i.test(cleaned) && !/^unknown/i.test(cleaned)) {
          state.settings[k] = cleaned;
        }
      } catch (e) {}
    }
    populateSettingsForm();
    renderIdentityStrip();
    renderKPIs();
    if (!quiet) U.toast('Loaded settings from repeater', 'success');
  }

  async function applyAllSettings() {
    if (!state.client) return;
    var keys = Object.keys(state.dirtySettings);
    if (!keys.length) return;
    var touchedReboot = false;
    var okCount = 0;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var val = state.dirtySettings[k];
      try {
        var res = await sendCmd('set ' + k + ' ' + val);
        if (!/^error/i.test(String(res))) {
          state.settings[k] = val;
          delete state.dirtySettings[k];
          okCount++;
          var meta = SETTING_KEYS.find(function (x) { return x.key === k; });
          if (meta && meta.reboot) touchedReboot = true;
        } else {
          U.toast('Failed to set ' + k + ': ' + res, 'error');
        }
      } catch (e) {
        U.toast('Error setting ' + k + ': ' + e.message, 'error');
      }
    }
    if (touchedReboot) {
      state.rebootNeeded = true;
      showBanner(state.mode === 'simulator' ? 'demo' : '');
    }
    refreshDirtyUI();
    renderIdentityStrip();
    renderKPIs();
    U.toast('Applied ' + okCount + ' setting(s)' + (touchedReboot ? ' — reboot required!' : ''), touchedReboot ? 'warn' : 'success');
  }

  /* Terminal */
  async function runTerminalCommand(cmd) {
    var trimmed = String(cmd || '').trim();
    if (!trimmed) return;
    if (!state.client) {
      U.toast('Connect a repeater or start Demo Mode first', 'warn');
      return;
    }
    state.cmdHistory.push(trimmed);
    state.cmdHistoryIdx = state.cmdHistory.length;
    try {
      await sendCmd(trimmed, { multiLine: true, quiet: false });
      if (/^set\s+/i.test(trimmed)) {
        await loadAllSettings(true);
      }
      if (/^(set |clock sync|st$|clear stats|neighbor\.remove|reboot|clkreboot)/i.test(trimmed)) {
        await pollTick(true);
      }
    } catch (e) {
      addTerminalLine('err', e.message);
    }
  }

  /* Channel Keys Manager */
  function renderChannelKeysModal() {
    var list = $('channel-keys-list');
    if (!list) return;
    list.innerHTML = state.channels.map(function (ch, idx) {
      return '<div class="key-item">' +
        '<div class="key-item-info"><strong>' + U.escapeHtml(ch.name) + '</strong>' +
        '<div class="key-item-secret">' + U.escapeHtml(ch.secret) + '</div></div>' +
        '<label class="toggle-switch" title="Enable decryption"><input type="checkbox" data-ch-toggle="' + idx + '"' + (ch.enabled !== false ? ' checked' : '') + '/><span class="toggle-slider"></span></label>' +
        (ch.id === 'public' ? '' : '<button class="btn btn-sm btn-danger" data-ch-del="' + idx + '">Delete</button>') +
        '</div>';
    }).join('');

    list.querySelectorAll('[data-ch-toggle]').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var i = parseInt(inp.getAttribute('data-ch-toggle'), 10);
        state.channels[i].enabled = inp.checked;
        U.storage.set('channels', state.channels);
        redecodePackets();
      });
    });
    list.querySelectorAll('[data-ch-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var i = parseInt(btn.getAttribute('data-ch-del'), 10);
        state.channels.splice(i, 1);
        U.storage.set('channels', state.channels);
        renderChannelKeysModal();
        redecodePackets();
      });
    });
  }

  function redecodePackets() {
    state.packets.forEach(function (p) {
      if (p.rawHex) {
        var dec = D.decodeRawMeshCoreHex(p.rawHex, state.channels);
        if (dec) {
          p.decoded = dec;
          p.summary = dec.summary;
        }
      }
    });
    renderPacketsTable();
    renderKPIs();
  }

  /* Modals */
  var confirmCallback = null;

  function openModal(id) {
    var el = $(id);
    if (el) el.classList.remove('hidden');
  }

  function closeModal(id) {
    var el = $(id);
    if (el) el.classList.add('hidden');
  }

  function openConfirm(title, message, btnText, danger, onConfirm) {
    $('confirm-title').textContent = title;
    $('confirm-message').textContent = message;
    var ok = $('confirm-ok-btn');
    ok.textContent = btnText || 'Confirm';
    ok.className = 'btn ' + (danger ? 'btn-danger' : 'btn-warning');
    confirmCallback = onConfirm;
    openModal('modal-confirm');
  }

  function confirmReboot() {
    openConfirm(
      'Reboot Repeater',
      'Send "reboot" to ' + (state.settings.name || 'the connected repeater') + '? Telemetry will pause briefly while the radio restarts.',
      'Reboot Now',
      false,
      async function () {
        try {
          await sendCmd('reboot');
          state.rebootNeeded = false;
          showBanner(state.mode === 'simulator' ? 'demo' : '');
          U.toast('Reboot command sent', 'warning');
          setTimeout(function () { pollTick(true); }, 1500);
        } catch (e) { U.toast(e.message, 'error'); }
      }
    );
  }

  function renderAll() {
    renderIdentityStrip();
    renderKPIs();
    renderAllCharts();
    renderPacketsTable();
    renderNeighborsSection();
    populateSettingsForm();
  }

  function bindEvents() {
    // Connection buttons
    $('btn-connect').addEventListener('click', connectUSB);
    $('btn-demo').addEventListener('click', startDemo);
    $('btn-disconnect').addEventListener('click', disconnectClient);
    $('btn-theme').addEventListener('click', function () {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
    });
    $('btn-help').addEventListener('click', function () { openModal('modal-help'); });

    $('poll-select').value = String(state.pollMs);
    $('poll-select').addEventListener('change', function (e) {
      state.pollMs = parseInt(e.target.value, 10) || 0;
      U.storage.set('pollMs', state.pollMs);
      if (state.client) startPolling();
    });

    // View nav tabs
    document.querySelectorAll('.nav-tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        setView(tab.getAttribute('data-view'));
      });
    });

    // Quick actions
    $('qa-advert').addEventListener('click', async function () {
      try { var r = await sendCmd('advert'); U.toast(r || 'Flood advert sent', 'success'); pollTick(true); }
      catch (e) { U.toast(e.message, 'error'); }
    });
    $('qa-zerohop').addEventListener('click', async function () {
      try { var r = await sendCmd('advert.zerohop'); U.toast(r || 'Zero-hop advert sent', 'success'); pollTick(true); }
      catch (e) { U.toast(e.message, 'error'); }
    });
    $('qa-discover').addEventListener('click', async function () {
      try { var r = await sendCmd('discover.neighbors'); U.toast(r || 'Neighbor discovery triggered', 'info'); setTimeout(function () { refreshNeighborsAndAcl(false); }, 1000); }
      catch (e) { U.toast(e.message, 'error'); }
    });
    $('qa-log-toggle').addEventListener('click', async function () {
      var cmd = state.loggingActive ? 'log stop' : 'log start';
      try {
        await sendCmd(cmd);
        state.loggingActive = !state.loggingActive;
        $('qa-log-toggle').textContent = state.loggingActive ? 'Log: ON' : 'Log: OFF';
        $('qa-log-toggle').classList.toggle('active', state.loggingActive);
        U.toast('Packet logging ' + (state.loggingActive ? 'started' : 'stopped'), 'info');
      } catch (e) { U.toast(e.message, 'error'); }
    });
    $('qa-dump-log').addEventListener('click', async function () {
      try {
        var text = await sendCmd('log', { multiLine: true, timeoutMs: 4000 });
        var lines = String(text || '').split(/\r?\n/);
        var added = 0;
        lines.forEach(function (l) {
          if (D.parseSerialLogLine(l)) { handleAsyncPacketLine(l); added++; }
        });
        U.toast('Imported ' + added + ' packet line(s) from flash log', 'success');
      } catch (e) { U.toast(e.message, 'error'); }
    });
    $('qa-sync-clock').addEventListener('click', async function () {
      try {
        await sendCmd('clock sync');
        state.identity.clock = String(await sendCmd('clock', { quiet: true }) || '').trim();
        renderKPIs();
        U.toast('Repeater clock synced to host UTC', 'success');
      } catch (e) { U.toast(e.message, 'error'); }
    });
    $('qa-reboot').addEventListener('click', confirmReboot);
    $('qa-poll-now').addEventListener('click', function () { pollTick(true); });

    // Time window segmented buttons
    document.querySelectorAll('#window-selector button').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('#window-selector button').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
        state.windowSecs = parseInt(b.getAttribute('data-window'), 10) || 0;
        renderAllCharts();
      });
    });

    // Packet chart mode
    document.querySelectorAll('#pkt-mode-selector button').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('#pkt-mode-selector button').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
        state.packetChartMode = b.getAttribute('data-mode');
        renderAllCharts();
      });
    });

    // Legend series toggles
    document.querySelectorAll('[data-toggle-rf]').forEach(function (chip) {
      chip.addEventListener('click', function () {
        var k = chip.getAttribute('data-toggle-rf');
        state.rfHidden[k] = !state.rfHidden[k];
        chip.classList.toggle('off', !!state.rfHidden[k]);
        renderAllCharts();
      });
    });
    document.querySelectorAll('[data-toggle-pkt]').forEach(function (chip) {
      chip.addEventListener('click', function () {
        var k = chip.getAttribute('data-toggle-pkt');
        state.pktHidden[k] = !state.pktHidden[k];
        chip.classList.toggle('off', !!state.pktHidden[k]);
        renderAllCharts();
      });
    });

    // Packet filters & controls
    ['pkt-filter-dir', 'pkt-filter-type', 'pkt-filter-route'].forEach(function (id) {
      $(id).addEventListener('change', renderPacketsTable);
    });
    $('pkt-filter-search').addEventListener('input', renderPacketsTable);
    $('btn-pkt-pause').addEventListener('click', function () {
      state.pausedPackets = !state.pausedPackets;
      $('btn-pkt-pause').textContent = state.pausedPackets ? 'Resume' : 'Pause';
      $('btn-pkt-pause').classList.toggle('active', state.pausedPackets);
    });
    $('btn-pkt-clear').addEventListener('click', function () {
      state.packets = [];
      state.selectedPacketId = null;
      renderPacketInspector(null);
      renderPacketsTable();
      renderBreakdownAndScatter();
      renderKPIs();
    });
    $('btn-pkt-keys').addEventListener('click', function () {
      renderChannelKeysModal();
      openModal('modal-keys');
    });
    $('btn-export-packets').addEventListener('click', function () {
      var rows = state.packets.map(function (p) {
        return {
          time: new Date(p.ts).toISOString(),
          direction: p.direction,
          repeated: p.repeated,
          latency_ms: p.repeatLatencyMs != null ? p.repeatLatencyMs : '',
          type: p.payloadTypeInfo.key,
          route: p.route,
          len: p.len,
          rssi: p.rssi != null ? p.rssi : '',
          snr: p.snr != null ? p.snr : '',
          summary: p.summary,
          raw_hex: p.rawHex
        };
      });
      U.downloadCSV(rows, 'meshcore-packets-' + Date.now() + '.csv');
      U.toast('Exported packets CSV', 'success');
    });
    $('btn-export-session').addEventListener('click', function () {
      U.downloadJSON({
        exported_at: new Date().toISOString(),
        identity: state.identity,
        settings: state.settings,
        latest_core: state.latestCore,
        latest_radio: state.latestRadio,
        latest_packets: state.latestPackets,
        neighbors: state.neighbors,
        heard_nodes: state.heardNodes,
        history: state.history
      }, 'meshcore-telemetry-' + Date.now() + '.json');
      U.toast('Exported session telemetry JSON', 'success');
    });

    // Neighbors refresh
    $('btn-refresh-neighbors').addEventListener('click', function () { refreshNeighborsAndAcl(false); });
    $('btn-clear-neighbors').addEventListener('click', async function () {
      try {
        await sendCmd('neighbor.remove ');
        await refreshNeighborsAndAcl(false);
        U.toast('Cleared neighbor cache', 'info');
      } catch (e) { U.toast(e.message, 'error'); }
    });

    // Settings input tracking
    var simpleBindings = [
      ['set-name', 'name'],
      ['set-owner-info', 'owner.info'],
      ['set-lat', 'lat'],
      ['set-lon', 'lon'],
      ['set-tx', 'tx'],
      ['set-af', 'af'],
      ['set-int-thresh', 'int.thresh'],
      ['set-agc-reset', 'agc.reset.interval'],
      ['set-repeat', 'repeat'],
      ['set-flood-max', 'flood.max'],
      ['set-advert-interval', 'advert.interval'],
      ['set-flood-advert-interval', 'flood.advert.interval'],
      ['set-txdelay', 'txdelay'],
      ['set-rxdelay', 'rxdelay'],
      ['set-multi-acks', 'multi.acks'],
      ['set-guest-password', 'guest.password'],
      ['set-allow-ro', 'allow.read.only']
    ];
    simpleBindings.forEach(function (pair) {
      var el = $(pair[0]);
      if (!el) return;
      var evt = el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input';
      el.addEventListener(evt, function () {
        var val = el.type === 'checkbox' ? (el.checked ? 'on' : 'off') : el.value;
        markSettingDirty(pair[1], val);
      });
    });

    ['set-radio-freq', 'set-radio-bw', 'set-radio-sf', 'set-radio-cr'].forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('input', function () { markRadioDirty(); updatePhyPreview(); });
      el.addEventListener('change', function () { markRadioDirty(); updatePhyPreview(); });
    });

    $('btn-load-settings').addEventListener('click', function () { loadAllSettings(false); });
    $('btn-apply-settings').addEventListener('click', applyAllSettings);

    $('btn-set-admin-pw').addEventListener('click', async function () {
      var pw = $('set-admin-password').value;
      if (!pw) { U.toast('Enter a new admin password first', 'warn'); return; }
      try {
        await sendCmd('password ' + pw);
        $('set-admin-password').value = '';
        U.toast('Admin password updated', 'success');
      } catch (e) { U.toast(e.message, 'error'); }
    });

    // Danger zone actions
    $('btn-clear-stats').addEventListener('click', function () {
      openConfirm('Clear Repeater Stats', 'Reset all accumulated packet, airtime, and error counters to zero?', 'Clear Stats', false, async function () {
        try { await sendCmd('clear stats'); U.toast('Counters cleared', 'success'); pollTick(true); }
        catch (e) { U.toast(e.message, 'error'); }
      });
    });
    $('btn-erase-log').addEventListener('click', function () {
      openConfirm('Erase Flash Packet Log', 'Permanently delete the stored packet log from the repeater filesystem?', 'Erase Log', false, async function () {
        try { await sendCmd('log erase'); U.toast('Packet log erased', 'success'); }
        catch (e) { U.toast(e.message, 'error'); }
      });
    });
    $('btn-clkreboot').addEventListener('click', function () {
      openConfirm('Reset Clock & Reboot', 'Reset the internal RTC clock and reboot the repeater?', 'Reset & Reboot', false, async function () {
        try { await sendCmd('clkreboot'); U.toast('Clock reset + reboot sent', 'warning'); }
        catch (e) { U.toast(e.message, 'error'); }
      });
    });
    $('btn-factory-erase').addEventListener('click', function () {
      openConfirm('Factory Erase Filesystem', 'DESTRUCTIVE: Erase all settings, keys, and logs on the repeater filesystem! This cannot be undone.', 'ERASE EVERYTHING', true, async function () {
        try { await sendCmd('erase'); U.toast('Factory erase command sent', 'error'); }
        catch (e) { U.toast(e.message, 'error'); }
      });
    });

    // Terminal
    $('terminal-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var inp = $('terminal-input');
      var cmd = inp.value;
      inp.value = '';
      runTerminalCommand(cmd);
    });
    $('terminal-input').addEventListener('keydown', function (e) {
      if (e.key === 'ArrowUp') {
        if (state.cmdHistoryIdx > 0) {
          state.cmdHistoryIdx--;
          e.target.value = state.cmdHistory[state.cmdHistoryIdx] || '';
          e.preventDefault();
        }
      } else if (e.key === 'ArrowDown') {
        if (state.cmdHistoryIdx < state.cmdHistory.length - 1) {
          state.cmdHistoryIdx++;
          e.target.value = state.cmdHistory[state.cmdHistoryIdx] || '';
        } else {
          state.cmdHistoryIdx = state.cmdHistory.length;
          e.target.value = '';
        }
        e.preventDefault();
      }
    });
    $('btn-term-hide-polls').addEventListener('click', function () {
      state.hidePollNoise = !state.hidePollNoise;
      $('btn-term-hide-polls').textContent = state.hidePollNoise ? 'Hide Polls: ON' : 'Hide Polls: OFF';
      $('btn-term-hide-polls').classList.toggle('active', state.hidePollNoise);
      renderTerminalFull();
    });
    $('btn-term-clear').addEventListener('click', function () {
      state.terminalLines = [];
      renderTerminalFull();
    });
    $('btn-term-copy').addEventListener('click', function () {
      var text = state.terminalLines.map(function (l) {
        return l.ts + ' ' + dirGlyph(l.dir) + ' ' + l.text;
      }).join('\n');
      if (navigator.clipboard) navigator.clipboard.writeText(text);
      U.toast('Copied terminal log', 'success');
    });

    // Channel key add form
    $('form-add-key').addEventListener('submit', function (e) {
      e.preventDefault();
      var nm = $('new-key-name').value.trim();
      var sec = $('new-key-secret').value.trim();
      if (!nm || !sec) return;
      if (!A.parseKeyBytes(sec)) {
        U.toast('Key must be 16-byte Base64 or 32-char hex', 'error');
        return;
      }
      state.channels.push({ id: 'ch-' + Date.now(), name: nm, secret: sec, enabled: true });
      U.storage.set('channels', state.channels);
      $('new-key-name').value = '';
      $('new-key-secret').value = '';
      renderChannelKeysModal();
      redecodePackets();
      U.toast('Added channel key ' + nm, 'success');
    });

    // Confirm modal buttons
    $('confirm-ok-btn').addEventListener('click', function () {
      var fn = confirmCallback;
      confirmCallback = null;
      closeModal('modal-confirm');
      if (fn) fn();
    });

    document.querySelectorAll('[data-close-modal]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        closeModal(btn.getAttribute('data-close-modal'));
      });
    });
    document.querySelectorAll('.modal-backdrop').forEach(function (bd) {
      bd.addEventListener('click', function (e) {
        if (e.target === bd) bd.classList.add('hidden');
      });
    });

    window.addEventListener('resize', function () {
      clearTimeout(window._mcResizeT);
      window._mcResizeT = setTimeout(renderAllCharts, 90);
    });
  }

  function init() {
    loadDataIslands();
    applyTheme(state.theme);
    renderPresets();
    renderQuickCommands();
    bindEvents();
    updateConnectionUI('disconnected', {});
    renderAll();
    addTerminalLine('sys', 'MeshCore Repeater Command Center ready. Connect USB (115200 8N1) or launch Demo Simulator.');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
