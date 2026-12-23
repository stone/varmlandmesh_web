/* MeshCore Repeater Command Center — HiDPI Canvas Charts & SVG Mesh Radar */
(function (root) {
  'use strict';

  var MeshDash = root.MeshDash = root.MeshDash || {};

  var tooltipEl = null;
  var hoverState = new WeakMap();

  function getTooltip() {
    if (!tooltipEl && typeof document !== 'undefined') {
      tooltipEl = document.getElementById('chart-tooltip');
    }
    return tooltipEl;
  }

  function showTooltip(clientX, clientY, title, rows) {
    var el = getTooltip();
    if (!el) return;
    var esc = MeshDash.utils.escapeHtml;
    var html = '<div class="chart-tooltip-title">' + esc(title) + '</div>';
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      html += '<div class="chart-tooltip-row">' +
        '<span style="display:flex;align-items:center;gap:5px;">' +
        (r.color ? '<i style="display:inline-block;width:7px;height:7px;border-radius:50%;background:' + r.color + ';"></i>' : '') +
        esc(r.label) + '</span>' +
        '<strong class="mono">' + esc(r.value) + '</strong></div>';
    }
    el.innerHTML = html;
    el.classList.remove('hidden');

    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var rect = el.getBoundingClientRect();
    var left = clientX + 14;
    var top = clientY + 14;
    if (left + rect.width > vw - 12) left = Math.max(8, clientX - rect.width - 14);
    if (top + rect.height > vh - 12) top = Math.max(8, clientY - rect.height - 14);
    el.style.left = left + 'px';
    el.style.top = top + 'px';
  }

  function hideTooltip() {
    var el = getTooltip();
    if (el) el.classList.add('hidden');
  }

  function prepareCanvas(canvas) {
    if (!canvas) return null;
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(100, Math.round(rect.width));
    var h = Math.max(30, Math.round(rect.height));
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx: ctx, w: w, h: h };
  }

  function bindHover(canvas, onMove) {
    if (canvas._mcHoverBound) {
      canvas._mcHoverCb = onMove;
      return;
    }
    canvas._mcHoverBound = true;
    canvas._mcHoverCb = onMove;
    canvas.addEventListener('mousemove', function (e) {
      var rect = canvas.getBoundingClientRect();
      var x = e.clientX - rect.left;
      var y = e.clientY - rect.top;
      if (canvas._mcHoverCb) canvas._mcHoverCb(x, y, e.clientX, e.clientY);
    });
    canvas.addEventListener('mouseleave', function () {
      hoverState.delete(canvas);
      hideTooltip();
      if (canvas._mcRedraw) canvas._mcRedraw();
    });
  }

  function themeColors() {
    var v = MeshDash.utils.getCssVar;
    return {
      grid: v('--chart-grid', 'rgba(148,163,184,0.12)'),
      axis: v('--chart-axis', '#94a3b8'),
      bg: v('--chart-bg', 'rgba(7,11,18,0.4)'),
      noiseFill: v('--chart-noise-fill', 'rgba(100,116,139,0.2)'),
      text: v('--text-primary', '#e2e8f0'),
      muted: v('--text-muted', '#64748b'),
      cyan: v('--cyan', '#22d3ee'),
      emerald: v('--emerald', '#10b981'),
      amber: v('--amber', '#f59e0b'),
      violet: v('--violet', '#a78bfa'),
      rose: v('--rose', '#f43f5e'),
      blue: v('--blue', '#3b82f6'),
      orange: v('--orange', '#fb923c')
    };
  }

  function typeColorMap(c) {
    return {
      REQ: c.blue,
      RESPONSE: c.blue,
      TXT_MSG: c.cyan,
      ACK: c.emerald,
      ADVERT: c.violet,
      GRP_TXT: c.amber,
      GRP_DATA: c.orange,
      ANON_REQ: c.blue,
      PATH: c.cyan,
      TRACE: c.emerald,
      MULTIPART: c.orange,
      CONTROL: c.rose,
      RAW_CUSTOM: c.muted
    };
  }

  function drawEmpty(ctx, w, h, msg, c) {
    ctx.fillStyle = c.muted;
    ctx.font = '12px ' + MeshDash.utils.getCssVar('--font-sans', 'sans-serif');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(msg || 'Waiting for telemetry data…', w / 2, h / 2);
  }

  function drawNiceAxes(ctx, pad, plotW, plotH, yMin, yMax, ticks, fmt, c, side) {
    ctx.font = '10px ' + MeshDash.utils.getCssVar('--font-mono', 'monospace');
    ctx.textBaseline = 'middle';
    for (var i = 0; i <= ticks; i++) {
      var frac = i / ticks;
      var y = pad.t + plotH - frac * plotH;
      var val = yMin + frac * (yMax - yMin);
      if (side !== 'right') {
        ctx.strokeStyle = c.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pad.l, y);
        ctx.lineTo(pad.l + plotW, y);
        ctx.stroke();
        ctx.fillStyle = c.axis;
        ctx.textAlign = 'right';
        ctx.fillText(fmt(val), pad.l - 6, y);
      } else {
        ctx.fillStyle = c.axis;
        ctx.textAlign = 'left';
        ctx.fillText(fmt(val), pad.l + plotW + 6, y);
      }
    }
  }

  function drawXAxisLabels(ctx, pad, plotW, plotH, history, c) {
    if (!history.length) return;
    ctx.font = '10px ' + MeshDash.utils.getCssVar('--font-mono', 'monospace');
    ctx.fillStyle = c.axis;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    var count = Math.min(6, history.length);
    for (var i = 0; i < count; i++) {
      var idx = count === 1 ? 0 : Math.round((i / (count - 1)) * (history.length - 1));
      var x = history.length === 1 ? pad.l + plotW / 2 : pad.l + (idx / (history.length - 1)) * plotW;
      ctx.fillText(MeshDash.utils.formatClockTime(history[idx].ts), x, pad.t + plotH + 6);
    }
  }

  function renderSparkline(canvas, values, color) {
    var prep = prepareCanvas(canvas);
    if (!prep) return;
    var ctx = prep.ctx, w = prep.w, h = prep.h;
    if (!values || values.length < 2) {
      ctx.strokeStyle = color || '#22d3ee';
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      ctx.moveTo(2, h - 4);
      ctx.lineTo(w - 2, h - 4);
      ctx.stroke();
      ctx.globalAlpha = 1;
      return;
    }
    var min = Infinity, max = -Infinity;
    for (var i = 0; i < values.length; i++) {
      var v = values[i];
      if (v === null || v === undefined || isNaN(v)) continue;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (!isFinite(min)) return;
    if (max === min) { max += 1; min -= 1; }
    var pad = 3;
    var pts = [];
    for (var j = 0; j < values.length; j++) {
      var val = values[j];
      if (val === null || val === undefined || isNaN(val)) continue;
      var x = (j / (values.length - 1)) * (w - pad * 2) + pad;
      var y = h - pad - ((val - min) / (max - min)) * (h - pad * 2);
      pts.push([x, y]);
    }
    if (pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], h);
    for (var k = 0; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
    ctx.lineTo(pts[pts.length - 1][0], h);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.14;
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.beginPath();
    for (var m = 0; m < pts.length; m++) {
      if (m === 0) ctx.moveTo(pts[m][0], pts[m][1]);
      else ctx.lineTo(pts[m][0], pts[m][1]);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  function drawLineSeries(ctx, points, color, width, dash) {
    if (points.length < 1) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width || 2;
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    var started = false;
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      if (!p) { started = false; continue; }
      if (!started) { ctx.moveTo(p[0], p[1]); started = true; }
      else ctx.lineTo(p[0], p[1]);
    }
    ctx.stroke();
    ctx.restore();
  }

  /* 1. RF Signal & Noise Floor Chart */
  function renderRFChart(canvas, history, opts) {
    canvas._mcRedraw = function () { renderRFChart(canvas, history, opts); };
    var prep = prepareCanvas(canvas);
    if (!prep) return;
    var ctx = prep.ctx, w = prep.w, h = prep.h;
    var c = themeColors();
    if (!history || history.length < 1) {
      drawEmpty(ctx, w, h, 'Connect repeater or start Demo to chart RF metrics', c);
      return;
    }

    var hidden = (opts && opts.hidden) || {};
    var pad = { t: 14, r: 46, b: 24, l: 46 };
    var plotW = w - pad.l - pad.r;
    var plotH = h - pad.t - pad.b;

    var dMin = -120, dMax = -60;
    var sMin = -20, sMax = 16;
    history.forEach(function (d) {
      if (d.last_rssi != null) { dMin = Math.min(dMin, d.last_rssi - 4); dMax = Math.max(dMax, d.last_rssi + 4); }
      if (d.noise_floor != null) { dMin = Math.min(dMin, d.noise_floor - 4); dMax = Math.max(dMax, d.noise_floor + 4); }
      if (d.last_snr != null) { sMin = Math.min(sMin, d.last_snr - 3); sMax = Math.max(sMax, d.last_snr + 3); }
    });
    dMin = Math.floor(dMin / 5) * 5;
    dMax = Math.ceil(dMax / 5) * 5;
    sMin = Math.floor(sMin / 2) * 2;
    sMax = Math.ceil(sMax / 2) * 2;

    drawNiceAxes(ctx, pad, plotW, plotH, dMin, dMax, 4, function (v) { return Math.round(v) + ''; }, c, 'left');
    drawNiceAxes(ctx, pad, plotW, plotH, sMin, sMax, 4, function (v) { return Math.round(v) + 'dB'; }, c, 'right');
    drawXAxisLabels(ctx, pad, plotW, plotH, history, c);

    var xOf = function (i) {
      return history.length === 1 ? pad.l + plotW / 2 : pad.l + (i / (history.length - 1)) * plotW;
    };
    var yDbm = function (v) { return pad.t + plotH - ((v - dMin) / (dMax - dMin)) * plotH; };
    var ySnr = function (v) { return pad.t + plotH - ((v - sMin) / (sMax - sMin)) * plotH; };

    if (!hidden.noise) {
      var nfPts = history.map(function (d, i) { return d.noise_floor != null ? [xOf(i), yDbm(d.noise_floor)] : null; });
      ctx.beginPath();
      var first = null, last = null;
      nfPts.forEach(function (p) {
        if (!p) return;
        if (!first) { first = p; ctx.moveTo(p[0], pad.t + plotH); }
        ctx.lineTo(p[0], p[1]);
        last = p;
      });
      if (first && last) {
        ctx.lineTo(last[0], pad.t + plotH);
        ctx.closePath();
        ctx.fillStyle = c.noiseFill;
        ctx.fill();
      }
      drawLineSeries(ctx, nfPts, c.muted, 1.5, [4, 3]);
    }
    if (!hidden.rssi) {
      drawLineSeries(ctx, history.map(function (d, i) { return d.last_rssi != null ? [xOf(i), yDbm(d.last_rssi)] : null; }), c.cyan, 2.2);
    }
    if (!hidden.snr) {
      drawLineSeries(ctx, history.map(function (d, i) { return d.last_snr != null ? [xOf(i), ySnr(d.last_snr)] : null; }), c.emerald, 2.0);
    }

    var hIdx = hoverState.get(canvas);
    if (hIdx != null && history[hIdx]) {
      var hx = xOf(hIdx);
      ctx.strokeStyle = c.cyan;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.moveTo(hx, pad.t);
      ctx.lineTo(hx, pad.t + plotH);
      ctx.stroke();
      ctx.globalAlpha = 1;
      var pt = history[hIdx];
      if (!hidden.rssi && pt.last_rssi != null) {
        ctx.fillStyle = c.cyan; ctx.beginPath(); ctx.arc(hx, yDbm(pt.last_rssi), 4, 0, Math.PI * 2); ctx.fill();
      }
      if (!hidden.snr && pt.last_snr != null) {
        ctx.fillStyle = c.emerald; ctx.beginPath(); ctx.arc(hx, ySnr(pt.last_snr), 4, 0, Math.PI * 2); ctx.fill();
      }
    }

    bindHover(canvas, function (mx, my, cx, cy) {
      if (mx < pad.l || mx > pad.l + plotW || !history.length) { hideTooltip(); return; }
      var idx = history.length === 1 ? 0 : Math.round(((mx - pad.l) / plotW) * (history.length - 1));
      idx = Math.max(0, Math.min(history.length - 1, idx));
      hoverState.set(canvas, idx);
      renderRFChart(canvas, history, opts);
      var pt = history[idx];
      var margin = (pt.last_rssi != null && pt.noise_floor != null) ? (pt.last_rssi - pt.noise_floor) : null;
      showTooltip(cx, cy, MeshDash.utils.formatClockTime(pt.ts), [
        { label: 'Last RSSI', value: pt.last_rssi != null ? pt.last_rssi + ' dBm' : '—', color: c.cyan },
        { label: 'Noise Floor', value: pt.noise_floor != null ? pt.noise_floor + ' dBm' : '—', color: c.muted },
        { label: 'SNR Margin', value: margin != null ? margin.toFixed(1) + ' dB' : '—', color: c.amber },
        { label: 'Last SNR', value: pt.last_snr != null ? pt.last_snr.toFixed(2) + ' dB' : '—', color: c.emerald }
      ]);
    });
  }

  /* 2. Packet Traffic & Errors Chart */
  function renderPacketChart(canvas, history, opts) {
    canvas._mcRedraw = function () { renderPacketChart(canvas, history, opts); };
    var prep = prepareCanvas(canvas);
    if (!prep) return;
    var ctx = prep.ctx, w = prep.w, h = prep.h;
    var c = themeColors();
    if (!history || history.length < 1) {
      drawEmpty(ctx, w, h, 'No packet counters yet', c);
      return;
    }

    var mode = (opts && opts.mode) || 'rate'; // 'rate' | 'cumulative'
    var hidden = (opts && opts.hidden) || {};
    var pad = { t: 14, r: 16, b: 24, l: 44 };
    var plotW = w - pad.l - pad.r;
    var plotH = h - pad.t - pad.b;

    var series = history.map(function (d, i) {
      if (mode === 'cumulative') {
        return {
          ts: d.ts,
          flood_rx: d.flood_rx || 0,
          direct_rx: d.direct_rx || 0,
          flood_tx: d.flood_tx || 0,
          direct_tx: d.direct_tx || 0,
          recv_errors: d.recv_errors || 0
        };
      }
      return {
        ts: d.ts,
        flood_rx: d.d_flood_rx || 0,
        direct_rx: d.d_direct_rx || 0,
        flood_tx: d.d_flood_tx || 0,
        direct_tx: d.d_direct_tx || 0,
        recv_errors: d.d_recv_errors || 0
      };
    });

    var yMax = 5;
    series.forEach(function (s) {
      if (!hidden.flood_rx) yMax = Math.max(yMax, s.flood_rx);
      if (!hidden.direct_rx) yMax = Math.max(yMax, s.direct_rx);
      if (!hidden.flood_tx) yMax = Math.max(yMax, s.flood_tx);
      if (!hidden.direct_tx) yMax = Math.max(yMax, s.direct_tx);
      if (!hidden.errors) yMax = Math.max(yMax, s.recv_errors);
    });
    yMax = Math.ceil(yMax * 1.15);

    drawNiceAxes(ctx, pad, plotW, plotH, 0, yMax, 4, function (v) { return Math.round(v) + ''; }, c, 'left');
    drawXAxisLabels(ctx, pad, plotW, plotH, history, c);

    var xOf = function (i) {
      return series.length === 1 ? pad.l + plotW / 2 : pad.l + (i / (series.length - 1)) * plotW;
    };
    var yOf = function (v) { return pad.t + plotH - (v / yMax) * plotH; };

    if (!hidden.errors) {
      var barW = Math.max(2, Math.min(8, plotW / Math.max(10, series.length) * 0.5));
      ctx.fillStyle = c.rose;
      ctx.globalAlpha = 0.45;
      series.forEach(function (s, i) {
        if (s.recv_errors > 0) {
          var bh = (s.recv_errors / yMax) * plotH;
          ctx.fillRect(xOf(i) - barW / 2, pad.t + plotH - bh, barW, bh);
        }
      });
      ctx.globalAlpha = 1;
    }
    if (!hidden.flood_rx) drawLineSeries(ctx, series.map(function (s, i) { return [xOf(i), yOf(s.flood_rx)]; }), c.cyan, 2);
    if (!hidden.direct_rx) drawLineSeries(ctx, series.map(function (s, i) { return [xOf(i), yOf(s.direct_rx)]; }), c.blue, 1.8);
    if (!hidden.flood_tx) drawLineSeries(ctx, series.map(function (s, i) { return [xOf(i), yOf(s.flood_tx)]; }), c.emerald, 2);
    if (!hidden.direct_tx) drawLineSeries(ctx, series.map(function (s, i) { return [xOf(i), yOf(s.direct_tx)]; }), c.amber, 1.8);

    var hIdx = hoverState.get(canvas);
    if (hIdx != null && series[hIdx]) {
      var hx = xOf(hIdx);
      ctx.strokeStyle = c.cyan;
      ctx.globalAlpha = 0.45;
      ctx.beginPath(); ctx.moveTo(hx, pad.t); ctx.lineTo(hx, pad.t + plotH); ctx.stroke();
      ctx.globalAlpha = 1;
    }

    bindHover(canvas, function (mx, my, cx, cy) {
      if (mx < pad.l || mx > pad.l + plotW) { hideTooltip(); return; }
      var idx = series.length === 1 ? 0 : Math.round(((mx - pad.l) / plotW) * (series.length - 1));
      idx = Math.max(0, Math.min(series.length - 1, idx));
      hoverState.set(canvas, idx);
      renderPacketChart(canvas, history, opts);
      var s = series[idx];
      var unit = mode === 'rate' ? ' /poll' : ' total';
      showTooltip(cx, cy, MeshDash.utils.formatClockTime(s.ts) + (mode === 'rate' ? ' (Δ poll)' : ' (Cumulative)'), [
        { label: 'Flood RX', value: s.flood_rx + unit, color: c.cyan },
        { label: 'Direct RX', value: s.direct_rx + unit, color: c.blue },
        { label: 'Flood TX', value: s.flood_tx + unit, color: c.emerald },
        { label: 'Direct TX', value: s.direct_tx + unit, color: c.amber },
        { label: 'RX Errors', value: s.recv_errors + unit, color: c.rose }
      ]);
    });
  }

  /* 3. Airtime & TX Duty Cycle Chart */
  function renderAirtimeChart(canvas, history, opts) {
    canvas._mcRedraw = function () { renderAirtimeChart(canvas, history, opts); };
    var prep = prepareCanvas(canvas);
    if (!prep) return;
    var ctx = prep.ctx, w = prep.w, h = prep.h;
    var c = themeColors();
    if (!history || history.length < 1) {
      drawEmpty(ctx, w, h, 'Waiting for airtime samples…', c);
      return;
    }

    var pad = { t: 14, r: 44, b: 24, l: 44 };
    var plotW = w - pad.l - pad.r;
    var plotH = h - pad.t - pad.b;

    var airMax = 2;
    var dutyMax = 12;
    history.forEach(function (d) {
      airMax = Math.max(airMax, (d.d_tx_air || 0) + (d.d_rx_air || 0));
      dutyMax = Math.max(dutyMax, (d.duty_pct || 0) * 1.2);
    });
    airMax = Math.ceil(airMax * 1.15);
    dutyMax = Math.ceil(dutyMax);

    drawNiceAxes(ctx, pad, plotW, plotH, 0, airMax, 4, function (v) { return v.toFixed(1) + 's'; }, c, 'left');
    drawNiceAxes(ctx, pad, plotW, plotH, 0, dutyMax, 4, function (v) { return v.toFixed(0) + '%'; }, c, 'right');
    drawXAxisLabels(ctx, pad, plotW, plotH, history, c);

    var yDuty = function (v) { return pad.t + plotH - (v / dutyMax) * plotH; };
    // Reference lines: 1% and 10% EU duty cycle limits
    [1, 10].forEach(function (limit) {
      if (limit <= dutyMax) {
        ctx.save();
        ctx.strokeStyle = limit === 10 ? c.rose : c.amber;
        ctx.globalAlpha = 0.55;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(pad.l, yDuty(limit));
        ctx.lineTo(pad.l + plotW, yDuty(limit));
        ctx.stroke();
        ctx.fillStyle = limit === 10 ? c.rose : c.amber;
        ctx.font = '9px ' + MeshDash.utils.getCssVar('--font-mono', 'monospace');
        ctx.textAlign = 'left';
        ctx.fillText(limit + '% limit', pad.l + 4, yDuty(limit) - 4);
        ctx.restore();
      }
    });

    var barSlot = plotW / Math.max(1, history.length);
    var barW = Math.max(3, Math.min(14, barSlot * 0.65));
    history.forEach(function (d, i) {
      var x = history.length === 1 ? pad.l + plotW / 2 : pad.l + (i / (history.length - 1)) * plotW;
      var rxH = ((d.d_rx_air || 0) / airMax) * plotH;
      var txH = ((d.d_tx_air || 0) / airMax) * plotH;
      ctx.fillStyle = c.blue;
      ctx.globalAlpha = 0.5;
      ctx.fillRect(x - barW / 2, pad.t + plotH - rxH, barW, rxH);
      ctx.fillStyle = c.amber;
      ctx.globalAlpha = 0.72;
      ctx.fillRect(x - barW / 2, pad.t + plotH - rxH - txH, barW, txH);
    });
    ctx.globalAlpha = 1;

    drawLineSeries(ctx, history.map(function (d, i) {
      var x = history.length === 1 ? pad.l + plotW / 2 : pad.l + (i / (history.length - 1)) * plotW;
      return [x, yDuty(d.duty_pct || 0)];
    }), c.rose, 2);

    bindHover(canvas, function (mx, my, cx, cy) {
      if (mx < pad.l || mx > pad.l + plotW) { hideTooltip(); return; }
      var idx = history.length === 1 ? 0 : Math.round(((mx - pad.l) / plotW) * (history.length - 1));
      idx = Math.max(0, Math.min(history.length - 1, idx));
      var d = history[idx];
      showTooltip(cx, cy, MeshDash.utils.formatClockTime(d.ts), [
        { label: 'TX Duty Cycle', value: (d.duty_pct || 0).toFixed(2) + '%', color: c.rose },
        { label: 'Δ TX Air', value: (d.d_tx_air || 0).toFixed(2) + 's', color: c.amber },
        { label: 'Δ RX Air', value: (d.d_rx_air || 0).toFixed(2) + 's', color: c.blue },
        { label: 'Total TX Air', value: (d.tx_air_secs || 0) + 's', color: c.cyan }
      ]);
    });
  }

  /* 4. Power & System Health Chart */
  function renderPowerHealthChart(canvas, history, opts) {
    canvas._mcRedraw = function () { renderPowerHealthChart(canvas, history, opts); };
    var prep = prepareCanvas(canvas);
    if (!prep) return;
    var ctx = prep.ctx, w = prep.w, h = prep.h;
    var c = themeColors();
    if (!history || history.length < 1) {
      drawEmpty(ctx, w, h, 'Waiting for power & health telemetry…', c);
      return;
    }

    var pad = { t: 14, r: 42, b: 24, l: 50 };
    var plotW = w - pad.l - pad.r;
    var plotH = h - pad.t - pad.b;

    var mvMin = 3300, mvMax = 4250;
    var qMax = 4;
    history.forEach(function (d) {
      if (d.battery_mv > 0) {
        mvMin = Math.min(mvMin, Math.floor((d.battery_mv - 100) / 100) * 100);
        mvMax = Math.max(mvMax, Math.ceil((d.battery_mv + 100) / 100) * 100);
      }
      if (d.queue_len != null) qMax = Math.max(qMax, d.queue_len + 1);
    });

    drawNiceAxes(ctx, pad, plotW, plotH, mvMin, mvMax, 4, function (v) { return (v / 1000).toFixed(2) + 'V'; }, c, 'left');
    drawNiceAxes(ctx, pad, plotW, plotH, 0, qMax, 4, function (v) { return Math.round(v) + 'q'; }, c, 'right');
    drawXAxisLabels(ctx, pad, plotW, plotH, history, c);

    var xOf = function (i) {
      return history.length === 1 ? pad.l + plotW / 2 : pad.l + (i / (history.length - 1)) * plotW;
    };
    var yMv = function (v) { return pad.t + plotH - ((v - mvMin) / (mvMax - mvMin)) * plotH; };

    // Queue length bars
    var barW = Math.max(2, Math.min(10, plotW / Math.max(10, history.length) * 0.55));
    ctx.fillStyle = c.violet;
    ctx.globalAlpha = 0.45;
    history.forEach(function (d, i) {
      if (d.queue_len > 0) {
        var bh = (d.queue_len / qMax) * plotH;
        ctx.fillRect(xOf(i) - barW / 2, pad.t + plotH - bh, barW, bh);
      }
    });
    ctx.globalAlpha = 1;

    // Error event vertical markers
    history.forEach(function (d, i) {
      if (i > 0 && (d.errors || 0) !== (history[i - 1].errors || 0) && (d.errors || 0) > 0) {
        ctx.strokeStyle = c.rose;
        ctx.globalAlpha = 0.65;
        ctx.beginPath();
        ctx.moveTo(xOf(i), pad.t);
        ctx.lineTo(xOf(i), pad.t + plotH);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    });

    // Battery line
    drawLineSeries(ctx, history.map(function (d, i) {
      return d.battery_mv > 0 ? [xOf(i), yMv(d.battery_mv)] : null;
    }), c.emerald, 2.3);

    bindHover(canvas, function (mx, my, cx, cy) {
      if (mx < pad.l || mx > pad.l + plotW) { hideTooltip(); return; }
      var idx = history.length === 1 ? 0 : Math.round(((mx - pad.l) / plotW) * (history.length - 1));
      idx = Math.max(0, Math.min(history.length - 1, idx));
      var d = history[idx];
      var bat = MeshDash.utils.formatBattery(d.battery_mv);
      showTooltip(cx, cy, MeshDash.utils.formatClockTime(d.ts), [
        { label: 'Battery', value: d.battery_mv + ' mV (' + bat.percent + '%)', color: c.emerald },
        { label: 'Queue Len', value: String(d.queue_len || 0), color: c.violet },
        { label: 'Error Mask', value: '0x' + (d.errors || 0).toString(16).toUpperCase() + ' (' + (d.errors || 0) + ')', color: d.errors ? c.rose : c.muted }
      ]);
    });
  }

  /* 5. RSSI vs SNR Link Constellation Scatter */
  function renderScatterChart(canvas, packets, opts) {
    canvas._mcRedraw = function () { renderScatterChart(canvas, packets, opts); };
    var prep = prepareCanvas(canvas);
    if (!prep) return;
    var ctx = prep.ctx, w = prep.w, h = prep.h;
    var c = themeColors();
    var cmap = typeColorMap(c);

    var pts = (packets || []).filter(function (p) {
      return p.rssi != null && p.snr != null && !isNaN(p.rssi) && !isNaN(p.snr);
    }).slice(0, 220);

    if (!pts.length) {
      drawEmpty(ctx, w, h, 'Receive packets with RSSI/SNR to plot link constellation', c);
      return;
    }

    var pad = { t: 14, r: 16, b: 28, l: 44 };
    var plotW = w - pad.l - pad.r;
    var plotH = h - pad.t - pad.b;

    var xMin = -125, xMax = -55;
    var yMin = -20, yMax = 16;

    // Quality zone shading
    ctx.fillStyle = 'rgba(244, 63, 94, 0.05)';
    ctx.fillRect(pad.l, pad.t, plotW, plotH);
    var xGood = pad.l + ((-105 - xMin) / (xMax - xMin)) * plotW;
    var yGood = pad.t + plotH - ((0 - yMin) / (yMax - yMin)) * plotH;
    ctx.fillStyle = 'rgba(16, 185, 129, 0.06)';
    ctx.fillRect(xGood, pad.t, pad.l + plotW - xGood, yGood - pad.t);

    drawNiceAxes(ctx, pad, plotW, plotH, yMin, yMax, 4, function (v) { return Math.round(v) + 'dB'; }, c, 'left');

    // X-axis RSSI labels
    ctx.font = '10px ' + MeshDash.utils.getCssVar('--font-mono', 'monospace');
    ctx.fillStyle = c.axis;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    [-120, -105, -90, -75, -60].forEach(function (rv) {
      var rx = pad.l + ((rv - xMin) / (xMax - xMin)) * plotW;
      ctx.strokeStyle = c.grid;
      ctx.beginPath(); ctx.moveTo(rx, pad.t); ctx.lineTo(rx, pad.t + plotH); ctx.stroke();
      ctx.fillText(rv + '', rx, pad.t + plotH + 6);
    });

    var coords = [];
    pts.forEach(function (p) {
      var r = Math.max(xMin, Math.min(xMax, p.rssi));
      var s = Math.max(yMin, Math.min(yMax, p.snr));
      var cx = pad.l + ((r - xMin) / (xMax - xMin)) * plotW;
      var cy = pad.t + plotH - ((s - yMin) / (yMax - yMin)) * plotH;
      var col = cmap[p.payloadTypeInfo.key] || c.cyan;
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.78;
      ctx.beginPath();
      ctx.arc(cx, cy, p.repeated ? 5 : 3.8, 0, Math.PI * 2);
      ctx.fill();
      if (p.repeated) {
        ctx.strokeStyle = c.text;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      coords.push({ x: cx, y: cy, p: p, col: col });
    });
    ctx.globalAlpha = 1;

    bindHover(canvas, function (mx, my, cx, cy) {
      var best = null, bestDist = 14;
      for (var i = 0; i < coords.length; i++) {
        var d = Math.hypot(coords[i].x - mx, coords[i].y - my);
        if (d < bestDist) { bestDist = d; best = coords[i]; }
      }
      if (!best) { hideTooltip(); return; }
      var p = best.p;
      showTooltip(cx, cy, p.payloadTypeInfo.label + (p.repeated ? ' • REPEATED' : ' • ' + p.direction), [
        { label: 'RSSI', value: p.rssi + ' dBm', color: c.cyan },
        { label: 'SNR', value: p.snr.toFixed(2) + ' dB', color: c.emerald },
        { label: 'Size', value: p.len + ' B', color: c.muted },
        { label: 'Detail', value: (p.summary || '—').slice(0, 32), color: best.col }
      ]);
    });
  }

  /* 6. Payload Type Donut & Hop Distribution Bar Chart */
  function renderBreakdownCharts(donutCanvas, hopCanvas, packets) {
    var c = themeColors();
    var cmap = typeColorMap(c);

    // Donut chart
    if (donutCanvas) {
      donutCanvas._mcRedraw = function () { renderBreakdownCharts(donutCanvas, hopCanvas, packets); };
      var prep = prepareCanvas(donutCanvas);
      if (prep) {
        var ctx = prep.ctx, w = prep.w, h = prep.h;
        var counts = {};
        var total = 0;
        (packets || []).forEach(function (p) {
          var k = p.payloadTypeInfo ? p.payloadTypeInfo.key : 'OTHER';
          counts[k] = (counts[k] || 0) + 1;
          total++;
        });
        if (!total) {
          drawEmpty(ctx, w, h, 'No packets captured', c);
        } else {
          var entries = Object.keys(counts).map(function (k) {
            return { key: k, count: counts[k], color: cmap[k] || c.muted };
          }).sort(function (a, b) { return b.count - a.count; });

          var cx = Math.min(w * 0.34, h * 0.5);
          var cy = h / 2;
          var outerR = Math.min(w * 0.28, h * 0.42);
          var innerR = outerR * 0.6;
          var angle = -Math.PI / 2;
          entries.forEach(function (e) {
            var slice = (e.count / total) * Math.PI * 2;
            ctx.beginPath();
            ctx.arc(cx, cy, outerR, angle, angle + slice);
            ctx.arc(cx, cy, innerR, angle + slice, angle, true);
            ctx.closePath();
            ctx.fillStyle = e.color;
            ctx.fill();
            angle += slice;
          });

          ctx.fillStyle = c.text;
          ctx.font = '700 18px ' + MeshDash.utils.getCssVar('--font-mono', 'monospace');
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(total), cx, cy - 6);
          ctx.fillStyle = c.muted;
          ctx.font = '10px ' + MeshDash.utils.getCssVar('--font-sans', 'sans-serif');
          ctx.fillText('packets', cx, cy + 11);

          // Legend on right
          var lx = cx + outerR + 18;
          var ly = Math.max(18, cy - entries.slice(0, 7).length * 9);
          ctx.textAlign = 'left';
          entries.slice(0, 7).forEach(function (e, idx) {
            var rowY = ly + idx * 19;
            ctx.fillStyle = e.color;
            ctx.beginPath(); ctx.arc(lx, rowY, 4, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = c.text;
            ctx.font = '600 10px ' + MeshDash.utils.getCssVar('--font-mono', 'monospace');
            ctx.fillText(e.key, lx + 10, rowY);
            ctx.fillStyle = c.muted;
            ctx.textAlign = 'right';
            ctx.fillText(Math.round((e.count / total) * 100) + '% (' + e.count + ')', w - 8, rowY);
            ctx.textAlign = 'left';
          });
        }
      }
    }

    // Hop distribution bar chart
    if (hopCanvas) {
      var hprep = prepareCanvas(hopCanvas);
      if (hprep) {
        var hctx = hprep.ctx, hw = hprep.w, hh = hprep.h;
        var buckets = { '0': 0, '1': 0, '2': 0, '3': 0, '4+': 0 };
        var hTotal = 0;
        (packets || []).forEach(function (p) {
          if (!p.decoded || p.decoded.hopCount == null) return;
          var hc = p.decoded.hopCount;
          if (hc <= 0) buckets['0']++;
          else if (hc === 1) buckets['1']++;
          else if (hc === 2) buckets['2']++;
          else if (hc === 3) buckets['3']++;
          else buckets['4+']++;
          hTotal++;
        });
        if (!hTotal) {
          drawEmpty(hctx, hw, hh, 'No decoded hop paths yet', c);
        } else {
          var labels = ['0', '1', '2', '3', '4+'];
          var vals = labels.map(function (k) { return buckets[k]; });
          var maxV = Math.max(1, Math.max.apply(null, vals));
          var pad = { t: 18, r: 12, b: 26, l: 12 };
          var pw = hw - pad.l - pad.r;
          var ph = hh - pad.t - pad.b;
          var slot = pw / labels.length;
          var bw = Math.min(34, slot * 0.58);
          var barColors = [c.emerald, c.cyan, c.blue, c.violet, c.amber];

          labels.forEach(function (lbl, i) {
            var v = vals[i];
            var bh = (v / maxV) * ph;
            var x = pad.l + i * slot + (slot - bw) / 2;
            var y = pad.t + ph - bh;
            hctx.fillStyle = barColors[i];
            hctx.globalAlpha = 0.85;
            hctx.fillRect(x, y, bw, bh);
            hctx.globalAlpha = 1;
            hctx.fillStyle = c.text;
            hctx.font = '700 10px ' + MeshDash.utils.getCssVar('--font-mono', 'monospace');
            hctx.textAlign = 'center';
            hctx.fillText(String(v), x + bw / 2, y - 7);
            hctx.fillStyle = c.axis;
            hctx.fillText(lbl + (lbl === '1' ? ' hop' : ' hops'), x + bw / 2, pad.t + ph + 14);
          });
        }
      }
    }
  }

  /* 7. Interactive SVG Mesh Radar */
  function renderMeshRadar(svgEl, repeaterName, neighbors, heardNodes, onSelect) {
    if (!svgEl) return;
    var esc = MeshDash.utils.escapeHtml;
    var cx = 180, cy = 180, maxR = 142;

    var rings = [
      { r: 40, label: '+10 dB' },
      { r: 76, label: '0 dB' },
      { r: 112, label: '-10 dB' },
      { r: 142, label: '-20 dB' }
    ];

    var html = '';
    rings.forEach(function (rg) {
      html += '<circle cx="' + cx + '" cy="' + cy + '" r="' + rg.r +
        '" fill="none" stroke="var(--border-default)" stroke-dasharray="3 4" opacity="0.75"/>';
      html += '<text x="' + (cx + 4) + '" y="' + (cy - rg.r + 11) +
        '" fill="var(--text-muted)" font-size="9" font-family="var(--font-mono)">' + rg.label + '</text>';
    });
    // Crosshairs
    html += '<line x1="' + (cx - maxR) + '" y1="' + cy + '" x2="' + (cx + maxR) + '" y2="' + cy + '" stroke="var(--border-subtle)" stroke-width="1"/>';
    html += '<line x1="' + cx + '" y1="' + (cy - maxR) + '" x2="' + cx + '" y2="' + (cy + maxR) + '" stroke="var(--border-subtle)" stroke-width="1"/>';

    // Map known names by pubkey prefix
    var nameMap = {};
    (heardNodes || []).forEach(function (hn) {
      if (hn.pubKeyPrefix && hn.name) nameMap[hn.pubKeyPrefix.slice(0, 6)] = hn;
    });

    var list = neighbors || [];
    list.forEach(function (n, idx) {
      var hash = 0;
      for (var i = 0; i < n.pubkeyPrefix.length; i++) hash = (hash * 31 + n.pubkeyPrefix.charCodeAt(i)) & 0xFFFF;
      var angle = ((idx / Math.max(1, list.length)) * Math.PI * 2) - Math.PI / 2 + ((hash % 20) - 10) * 0.015;
      // Map SNR (+12 dB near center -> -20 dB outer edge)
      var snrClamped = Math.max(-20, Math.min(12, n.snrDb));
      var dist = 32 + ((12 - snrClamped) / 32) * (maxR - 36);
      var nx = cx + Math.cos(angle) * dist;
      var ny = cy + Math.sin(angle) * dist;
      var color = n.snrDb >= 6 ? 'var(--emerald)' : n.snrDb >= 0 ? 'var(--cyan)' : n.snrDb >= -7 ? 'var(--amber)' : 'var(--rose)';
      var hn = nameMap[n.pubkeyPrefix.slice(0, 6)];
      var label = (hn && hn.name) ? hn.name : n.pubkeyPrefix.slice(0, 6);

      html += '<line x1="' + cx + '" y1="' + cy + '" x2="' + nx.toFixed(1) + '" y2="' + ny.toFixed(1) +
        '" stroke="' + color + '" stroke-width="1.4" opacity="0.48"/>';
      html += '<g class="radar-node" data-prefix="' + esc(n.pubkeyPrefix) + '">' +
        '<title>' + esc(label + ' (' + n.pubkeyPrefix + ') • SNR: ' + n.snrDb.toFixed(2) + ' dB') + '</title>' +
        '<circle class="node-dot" cx="' + nx.toFixed(1) + '" cy="' + ny.toFixed(1) + '" r="6.5" fill="' + color + '" stroke="var(--bg-surface)" stroke-width="2"/>' +
        '<text x="' + nx.toFixed(1) + '" y="' + (ny + 16).toFixed(1) +
        '" text-anchor="middle" fill="var(--text-primary)" font-size="9.5" font-weight="600" font-family="var(--font-mono)">' +
        esc(label.slice(0, 12)) + '</text>' +
        '<text x="' + nx.toFixed(1) + '" y="' + (ny + 26).toFixed(1) +
        '" text-anchor="middle" fill="' + color + '" font-size="8.5" font-family="var(--font-mono)">' +
        (n.snrDb >= 0 ? '+' : '') + n.snrDb.toFixed(1) + 'dB</text>' +
        '</g>';
    });

    // Center node (this repeater)
    html += '<g id="radar-pulse-layer"></g>';
    html += '<circle cx="' + cx + '" cy="' + cy + '" r="14" fill="var(--cyan-dim)" stroke="var(--cyan)" stroke-width="2"/>';
    html += '<circle cx="' + cx + '" cy="' + cy + '" r="4.5" fill="var(--cyan)"/>';
    html += '<text x="' + cx + '" y="' + (cy + 27) + '" text-anchor="middle" fill="var(--cyan)" font-size="10" font-weight="700" font-family="var(--font-mono)">' +
      esc((repeaterName || 'REPEATER').slice(0, 14)) + '</text>';

    svgEl.innerHTML = html;

    if (onSelect) {
      svgEl.querySelectorAll('.radar-node').forEach(function (g) {
        g.addEventListener('click', function () {
          onSelect(g.getAttribute('data-prefix'));
        });
      });
    }
  }

  function triggerRadarPulse(svgEl) {
    if (!svgEl) return;
    var layer = svgEl.querySelector('#radar-pulse-layer');
    if (!layer) return;
    var ring = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    ring.setAttribute('cx', '180');
    ring.setAttribute('cy', '180');
    ring.setAttribute('r', '12');
    ring.setAttribute('class', 'radar-sweep-ring');
    layer.appendChild(ring);
    setTimeout(function () {
      if (ring.parentNode) ring.parentNode.removeChild(ring);
    }, 2300);
  }

  MeshDash.charts = {
    renderSparkline: renderSparkline,
    renderRFChart: renderRFChart,
    renderPacketChart: renderPacketChart,
    renderAirtimeChart: renderAirtimeChart,
    renderPowerHealthChart: renderPowerHealthChart,
    renderScatterChart: renderScatterChart,
    renderBreakdownCharts: renderBreakdownCharts,
    renderMeshRadar: renderMeshRadar,
    triggerRadarPulse: triggerRadarPulse
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
