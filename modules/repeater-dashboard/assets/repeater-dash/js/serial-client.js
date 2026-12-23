/* MeshCore Repeater Command Center — Web Serial API Client */
(function (root) {
  'use strict';

  var MeshDash = root.MeshDash = root.MeshDash || {};

  var ASYNC_LINE_RE = /^(?:\d{1,2}:\d{2}:\d{2}\s*-\s*\d{1,2}\/\d{1,2}\/\d{2,4}\s+\S+[:\s]+)?(?:RX,\s*len=|TX,\s*len=|RAW:|DEBUG:)/i;

  function isAsyncPacketLine(line) {
    return ASYNC_LINE_RE.test(line.trim());
  }

  function stripPromptPrefix(line) {
    return String(line || '').trim().replace(/^(?:(?:->|>)\s*)+/, '').trim();
  }

  function extractBalancedJson(text) {
    var start = text.indexOf('{');
    if (start === -1) return null;
    var depth = 0;
    var inStr = false;
    var esc = false;
    for (var i = start; i < text.length; i++) {
      var ch = text[i];
      if (inStr) {
        if (esc) {
          esc = false;
        } else if (ch === '\\') {
          esc = true;
        } else if (ch === '"') {
          inStr = false;
        }
      } else {
        if (ch === '"') {
          inStr = true;
        } else if (ch === '{') {
          depth++;
        } else if (ch === '}') {
          depth--;
          if (depth === 0) {
            var candidate = text.slice(start, i + 1);
            try {
              return JSON.parse(candidate);
            } catch (e) {
              return null;
            }
          }
        }
      }
    }
    return null;
  }

  function MeshSerialClient(callbacks) {
    this.cb = callbacks || {};
    this.port = null;
    this.reader = null;
    this.writer = null;
    this.readableClosed = null;
    this.writableClosed = null;
    this.connected = false;
    this.disconnecting = false;
    this.mode = 'serial';
    this.lineBuffer = '';
    this.queue = [];
    this.activeCmd = null;
    this.idleTimer = null;
    this.timeoutTimer = null;
  }

  MeshSerialClient.isSupported = function () {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  };

  MeshSerialClient.prototype._emitStatus = function (status, info) {
    if (this.cb.onStatusChange) this.cb.onStatusChange(status, info || {});
  };

  MeshSerialClient.prototype._emitRaw = function (dir, text, meta) {
    if (this.cb.onRawLine) this.cb.onRawLine(dir, text, meta || {});
  };

  MeshSerialClient.prototype._emitAsync = function (line) {
    if (this.cb.onAsyncLine) this.cb.onAsyncLine(line);
  };

  MeshSerialClient.prototype.connect = async function (baudRate) {
    if (!MeshSerialClient.isSupported()) {
      throw new Error('Web Serial API is not supported in this browser. Use Chrome, Edge, or Opera (or try Demo Simulator mode).');
    }
    var baud = Number(baudRate) || 115200;
    this._emitStatus('connecting', { baudRate: baud });

    try {
      this.port = await navigator.serial.requestPort();
      await this.port.open({
        baudRate: baud,
        dataBits: 8,
        stopBits: 1,
        parity: 'none',
        bufferSize: 16384
      });

      // Safely assert DTR (helps CDC-ACM boards flush serial output)
      if (this.port.setSignals) {
        try {
          await this.port.setSignals({ dataTerminalReady: true, requestToSend: false });
        } catch (sigErr) {
          // Some adapters ignore setSignals
        }
      }

      this.disconnecting = false;
      this.connected = true;
      this.lineBuffer = '';

      var decoder = new TextDecoderStream();
      this.readableClosed = this.port.readable.pipeTo(decoder.writable).catch(function () {});
      this.reader = decoder.readable.getReader();

      var encoder = new TextEncoderStream();
      this.writableClosed = encoder.readable.pipeTo(this.port.writable).catch(function () {});
      this.writer = encoder.writable.getWriter();

      var portInfo = this.port.getInfo ? this.port.getInfo() : {};
      this._emitStatus('connected', {
        mode: 'serial',
        baudRate: baud,
        usbVendorId: portInfo.usbVendorId,
        usbProductId: portInfo.usbProductId
      });

      this._readLoop();
      return true;
    } catch (err) {
      this.connected = false;
      this._emitStatus('disconnected', { error: err.message });
      throw err;
    }
  };

  MeshSerialClient.prototype._readLoop = async function () {
    try {
      while (this.connected && this.reader) {
        var res = await this.reader.read();
        if (res.done) break;
        if (res.value) {
          this.lineBuffer += res.value;
          var parts = this.lineBuffer.split(/\r\n|\n|\r/);
          this.lineBuffer = parts.pop();
          for (var i = 0; i < parts.length; i++) {
            this._handleLine(parts[i]);
          }
        }
      }
    } catch (err) {
      if (!this.disconnecting) {
        this._emitRaw('err', 'Serial read error: ' + err.message);
      }
    } finally {
      if (!this.disconnecting && this.connected) {
        await this.disconnect();
      }
    }
  };

  MeshSerialClient.prototype._handleLine = function (rawLine) {
    var clean = String(rawLine || '').replace(/\x1b\[[0-9;]*m/g, '');
    if (!clean.trim()) return;

    // Intercept unsolicited live packet/debug lines so they never corrupt CLI replies
    if (isAsyncPacketLine(clean)) {
      this._emitAsync(clean);
      this._emitRaw('async', clean);
      return;
    }

    var stripped = stripPromptPrefix(clean).trim();

    if (this.activeCmd) {
      var cmd = this.activeCmd;
      // Ignore exact command echo
      if (cmd.echoPending && stripped === cmd.command.trim()) {
        cmd.echoPending = false;
        return;
      }
      cmd.lines.push(stripped);
      this._emitRaw('rx', stripped, { quiet: cmd.quiet });

      if (cmd.expectJson) {
        var parsed = extractBalancedJson(cmd.lines.join('\n'));
        if (parsed !== null) {
          this._finishActive(null, parsed);
          return;
        }
      }

      if (!cmd.multiLine && !cmd.expectJson) {
        // Resolve shortly after first meaningful line in case firmware appends a second line
        this._armIdle(140);
      } else if (cmd.multiLine) {
        this._armIdle(cmd.idleMs || 220);
      }
    } else {
      this._emitRaw('rx', stripped);
    }
  };

  MeshSerialClient.prototype._armIdle = function (ms) {
    var self = this;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(function () {
      if (!self.activeCmd) return;
      var cmd = self.activeCmd;
      if (cmd.expectJson) {
        var parsed = extractBalancedJson(cmd.lines.join('\n'));
        if (parsed !== null) {
          self._finishActive(null, parsed);
        } else {
          self._finishActive(new Error('Invalid JSON for "' + cmd.command + '": ' + cmd.lines.join(' ')));
        }
      } else {
        self._finishActive(null, cmd.lines.join('\n'));
      }
    }, ms);
  };

  MeshSerialClient.prototype._finishActive = function (err, result) {
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null; }
    if (this.timeoutTimer) { clearTimeout(this.timeoutTimer); this.timeoutTimer = null; }
    var cmd = this.activeCmd;
    this.activeCmd = null;
    if (cmd) {
      if (err) cmd.reject(err);
      else cmd.resolve(result);
    }
    this._pumpQueue();
  };

  MeshSerialClient.prototype.sendCommand = function (command, options) {
    var self = this;
    var opts = options || {};
    return new Promise(function (resolve, reject) {
      if (!self.connected || !self.writer) {
        reject(new Error('Not connected to a repeater'));
        return;
      }
      self.queue.push({
        command: String(command),
        expectJson: !!opts.expectJson,
        multiLine: !!opts.multiLine,
        idleMs: opts.idleMs || 220,
        timeoutMs: opts.timeoutMs || (opts.multiLine ? 2500 : 1800),
        quiet: !!opts.quiet,
        lines: [],
        echoPending: true,
        resolve: resolve,
        reject: reject
      });
      self._pumpQueue();
    });
  };

  MeshSerialClient.prototype._pumpQueue = function () {
    var self = this;
    if (this.activeCmd || this.queue.length === 0) return;
    if (!this.connected || !this.writer) {
      while (this.queue.length) {
        this.queue.shift().reject(new Error('Serial connection closed'));
      }
      return;
    }

    var item = this.queue.shift();
    this.activeCmd = item;
    this._emitRaw('tx', item.command, { quiet: item.quiet });

    this.timeoutTimer = setTimeout(function () {
      if (self.activeCmd !== item) return;
      if (item.expectJson) {
        var parsed = extractBalancedJson(item.lines.join('\n'));
        if (parsed !== null) {
          self._finishActive(null, parsed);
          return;
        }
        self._finishActive(new Error('Timeout waiting for JSON from "' + item.command + '"'));
      } else {
        self._finishActive(null, item.lines.join('\n'));
      }
    }, item.timeoutMs);

    this.writer.write(item.command + '\r\n').catch(function (err) {
      if (self.activeCmd === item) {
        self._finishActive(err);
      }
    });
  };

  MeshSerialClient.prototype.disconnect = async function () {
    if (this.disconnecting) return;
    this.disconnecting = true;
    this.connected = false;

    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null; }
    if (this.timeoutTimer) { clearTimeout(this.timeoutTimer); this.timeoutTimer = null; }

    if (this.activeCmd) {
      var ac = this.activeCmd;
      this.activeCmd = null;
      ac.reject(new Error('Disconnected'));
    }
    while (this.queue.length) {
      this.queue.shift().reject(new Error('Disconnected'));
    }

    try {
      if (this.reader) {
        await this.reader.cancel();
      }
    } catch (e) {}

    try {
      if (this.readableClosed) await this.readableClosed;
    } catch (e) {}

    try {
      if (this.writer) {
        await this.writer.close();
      }
    } catch (e) {}

    try {
      if (this.writableClosed) await this.writableClosed;
    } catch (e) {}

    try {
      if (this.port) {
        await this.port.close();
      }
    } catch (e) {}

    this.reader = null;
    this.writer = null;
    this.readableClosed = null;
    this.writableClosed = null;
    this.port = null;
    this.disconnecting = false;
    this._emitStatus('disconnected', { mode: 'serial' });
  };

  MeshDash.MeshSerialClient = MeshSerialClient;
  MeshDash.isAsyncPacketLine = isAsyncPacketLine;
  MeshDash.stripPromptPrefix = stripPromptPrefix;
})(typeof globalThis !== 'undefined' ? globalThis : window);
