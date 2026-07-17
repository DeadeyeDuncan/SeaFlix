// Video autoplay fallback (matches OceanBackground.tsx logic)
(function() {
  var video = document.getElementById('bgVideo');
  if (!video) return;
  video.muted = true;
  video.defaultMuted = true;
  function tryPlay() {
    video.play().catch(function() {
      function resume() {
        video.play().catch(function(){});
        document.removeEventListener('click', resume);
        document.removeEventListener('scroll', resume);
      }
      document.addEventListener('click', resume, { once: true });
      document.addEventListener('scroll', resume, { once: true });
    });
  }
  if (video.readyState >= 2) { tryPlay(); }
  else { video.addEventListener('loadeddata', tryPlay, { once: true }); }
})();

// Quick link — copy URL to clipboard (avoids Electron window issues)
function qlCopy(url, el) {
  var orig = el.textContent;
  // Try modern clipboard API first, fall back to execCommand
  function onSuccess() {
    el.textContent = 'Copied!';
    setTimeout(function() { el.textContent = orig; }, 1200);
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(onSuccess).catch(function() { fallbackCopy(url, onSuccess); });
  } else {
    fallbackCopy(url, onSuccess);
  }
}
function fallbackCopy(text, cb) {
  var ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  document.body.removeChild(ta);
  cb();
}

(function() {
  // --- State ---
  let speedHistory = [];
  let peakBps = 0;
  let totalBytes = 0;
  let sessionBytes = 0;
  let activeStreams = [];
  let accessStats = [];
  const MAX_HISTORY = 86400; // 24 hours at 1s intervals
  let graphTimescale = 60; // seconds to show

  // --- DOM refs ---
  const $speed = document.getElementById('currentSpeed');
  const $speedUnit = document.getElementById('speedUnit');
  const $peak = document.getElementById('peakSpeed');
  const $peakUnit = document.getElementById('peakUnit');
  const $session = document.getElementById('sessionSent');
  const $sessionUnit = document.getElementById('sessionUnit');
  const $total = document.getElementById('totalSent');
  const $totalUnit = document.getElementById('totalUnit');
  const $active = document.getElementById('activeCount');
  const $streams = document.getElementById('streamList');
  const $log = document.getElementById('logContainer');
  const $canvas = document.getElementById('speedCanvas');
  const $pop = document.getElementById('popScroll');
  const $cpuValue = document.getElementById('cpuValue');
  const $cpuBar = document.getElementById('cpuBar');
  const $gpuValue = document.getElementById('gpuValue');
  const $gpuBar = document.getElementById('gpuBar');
  const $gpuLabel = document.getElementById('gpuLabel');
  const $memValue = document.getElementById('memValue');
  const $memBar = document.getElementById('memBar');
  const $memDetail = document.getElementById('memDetail');
  const $nodeCpuValue = document.getElementById('nodeCpuValue');
  const $nodeCpuBar = document.getElementById('nodeCpuBar');
  const $nodeMemValue = document.getElementById('nodeMemValue');
  const $nodeMemBar = document.getElementById('nodeMemBar');
  const $nodeMemDetail = document.getElementById('nodeMemDetail');
  const $ffmpegDot = document.getElementById('ffmpegDot');
  const $ffmpegCount = document.getElementById('ffmpegCount');
  const ctx = $canvas.getContext('2d');

  // Track which stream DOM elements exist
  const streamElements = new Map();

  // --- Helpers ---
  function formatBytes(bytes) {
    if (bytes >= 1073741824) return { value: (bytes / 1073741824).toFixed(2), unit: 'GB' };
    if (bytes >= 1048576) return { value: (bytes / 1048576).toFixed(1), unit: 'MB' };
    if (bytes >= 1024) return { value: (bytes / 1024).toFixed(0), unit: 'KB' };
    return { value: bytes.toFixed(0), unit: 'B' };
  }

  function formatSpeed(bps) {
    if (bps >= 1048576) return { value: (bps / 1048576).toFixed(1), unit: 'MB/s' };
    if (bps >= 1024) return { value: (bps / 1024).toFixed(0), unit: 'KB/s' };
    return { value: bps.toFixed(0), unit: 'B/s' };
  }

  function formatTime(ts) {
    const d = new Date(ts);
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true });
  }

  function formatDuration(ms) {
    const s = Math.floor(ms / 1000);
    if (s < 60) return s + 's';
    const m = Math.floor(s / 60);
    return m + 'm ' + (s % 60) + 's';
  }

  function formatRelativeTime(ts) {
    const diff = Date.now() - ts;
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return mins + 'm ago';
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return hrs + 'h ago';
    const days = Math.floor(hrs / 24);
    return days + 'd ago';
  }

  function formatEta(job) {
    if (!job.speed || job.progress <= 0 || job.progress >= 100) return null;
    var speedX = parseFloat(job.speed.replace('x', ''));
    if (!speedX || speedX <= 0) return null;
    var totalSec = job.file.durationSec;
    var remainingSec = totalSec * (1 - job.progress / 100);
    var etaSec = Math.ceil(remainingSec / speedX);
    if (etaSec > 86400 || etaSec <= 0) return null;
    var h = Math.floor(etaSec / 3600);
    var m = Math.floor((etaSec % 3600) / 60);
    var s = etaSec % 60;
    if (h > 0) return h + 'h ' + m + 'm';
    if (m > 0) return m + 'm ' + s + 's';
    return s + 's';
  }

  function badgeClass(mode) {
    if (mode.includes('remux') || mode.includes('copy')) return 'badge-direct';
    if (mode.includes('amf')) return 'badge-amf';
    if (mode.includes('nvenc')) return 'badge-nvenc';
    if (mode.includes('software') || mode.includes('libx264')) return 'badge-software';
    return 'badge-direct';
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  // --- Update UI ---
  function updateStats() {
    const lastSample = speedHistory.length > 0 ? speedHistory[speedHistory.length - 1] : null;
    const bps = lastSample ? lastSample.bytesPerSec : 0;

    const sp = formatSpeed(bps);
    $speed.textContent = sp.value;
    $speedUnit.textContent = sp.unit;

    const pk = formatSpeed(peakBps);
    $peak.textContent = pk.value;
    $peakUnit.textContent = pk.unit;

    const ses = formatBytes(sessionBytes);
    $session.textContent = ses.value;
    $sessionUnit.textContent = ses.unit;

    const tot = formatBytes(totalBytes);
    $total.textContent = tot.value;
    $totalUnit.textContent = tot.unit;

    $active.textContent = activeStreams.length;
  }

  // DOM-diffing stream updates to prevent blinking
  function updateStreams() {
    if (activeStreams.length === 0) {
      if (!$streams.querySelector('.no-streams')) {
        $streams.innerHTML = '<div class="no-streams">All quiet on the high seas...</div>';
        streamElements.clear();
      }
      return;
    }

    // Remove the "no streams" placeholder
    const placeholder = $streams.querySelector('.no-streams');
    if (placeholder) placeholder.remove();

    const currentIds = new Set(activeStreams.map(s => s.id));

    // Remove elements for streams that no longer exist
    for (const [id, el] of streamElements) {
      if (!currentIds.has(id)) {
        el.remove();
        streamElements.delete(id);
      }
    }

    // Add or update each stream
    for (const s of activeStreams) {
      const elapsed = formatDuration(Date.now() - s.startedAt);
      const sent = formatBytes(s.bytesSent);

      let el = streamElements.get(s.id);
      if (!el) {
        // New stream — create element with entrance animation
        el = document.createElement('div');
        el.className = 'stream-item new-item';
        el.innerHTML =
          '<div class="stream-name"></div>' +
          '<div class="stream-meta">' +
            '<span class="stream-badge"></span>' +
            '<span class="stream-sent"></span>' +
            '<span class="stream-elapsed"></span>' +
          '</div>';
        el.querySelector('.stream-name').textContent = s.mediaName;
        const badge = el.querySelector('.stream-badge');
        badge.className = 'stream-badge ' + badgeClass(s.mode);
        badge.textContent = s.mode;
        $streams.appendChild(el);
        streamElements.set(s.id, el);
        // Remove animation class after it plays
        setTimeout(() => el.classList.remove('new-item'), 300);
      }

      // Update mutable fields in-place (no DOM destruction)
      el.querySelector('.stream-sent').textContent = sent.value + ' ' + sent.unit;
      el.querySelector('.stream-elapsed').textContent = elapsed;
    }
  }

  var lastLogKey = '';
  var lastLogGroup = null; // reference to the current .log-group element
  var lastLogCount = 0;
  var streamGroups = {}; // streamId -> { group element, count }

  // Extract stream ID from proxy log messages (e.g., uri=/api/stream/abc123 or uri=/api/stream/abc123/transcode)
  function extractStreamId(msg) {
    var m = msg.match(new RegExp('uri=/api/stream/([a-f0-9]+)'));
    return m ? m[1] : null;
  }

  function makeLogRow(entry) {
    var el = document.createElement('div');
    el.className = 'log-entry ' + entry.level;
    el.innerHTML =
      '<span class="log-time">' + formatTime(entry.timestamp) + '</span>' +
      '<span class="log-cat">[' + escapeHtml(entry.category) + ']</span>' +
      '<span class="log-msg">' + escapeHtml(entry.message) + '</span>';
    return el;
  }

  function makeGroup(entry, groupKey) {
    var group = document.createElement('div');
    group.className = 'log-group';
    group.dataset.groupKey = groupKey || '';

    var header = document.createElement('div');
    header.className = 'log-group-header ' + entry.level;
    header.innerHTML =
      '<span class="log-group-toggle">▶</span>' +
      '<span class="log-time">' + formatTime(entry.timestamp) + '</span>' +
      '<span class="log-cat">[' + escapeHtml(entry.category) + ']</span>' +
      '<span class="log-msg">' + escapeHtml(entry.message) + '</span>' +
      '<span class="log-group-badge" style="display:none">x1</span>';
    header.onclick = function() { group.classList.toggle('expanded'); };

    var children = document.createElement('div');
    children.className = 'log-group-children';
    children.appendChild(makeLogRow(entry));

    group.appendChild(header);
    group.appendChild(children);
    return group;
  }

  function appendToGroup(group, entry, count) {
    group.querySelector('.log-group-children').appendChild(makeLogRow(entry));
    group.querySelector('.log-time').textContent = formatTime(entry.timestamp);
    var badge = group.querySelector('.log-group-badge');
    badge.textContent = 'x' + count;
    badge.style.display = '';
  }

  function addLogEntry(entry) {
    var isNearBottom = $log.scrollHeight - $log.scrollTop - $log.clientHeight < 60;

    // When a stream ends, clear its proxy group so a new session gets a fresh group
    if (entry.category === 'stream' && entry.message.startsWith('Ended:')) {
      // Clear all stream groups on stream end (stream IDs aren't in the end message)
      // New proxy messages after this will start fresh groups
      streamGroups = {};
    }

    // For proxy messages, try to group by stream ID across non-consecutive entries
    if (entry.category === 'proxy') {
      var streamId = extractStreamId(entry.message);
      if (streamId && streamGroups[streamId]) {
        // Append to existing stream group
        var sg = streamGroups[streamId];
        sg.count++;
        appendToGroup(sg.group, entry, sg.count);
        // Reset consecutive tracking since we handled it
        lastLogKey = '';
        lastLogGroup = null;
        lastLogCount = 0;
        if (isNearBottom) $log.scrollTop = $log.scrollHeight;
        return;
      }
    }

    // Build a key from category + message for consecutive grouping
    var key = entry.category + '||' + entry.message;

    if (key === lastLogKey && lastLogGroup) {
      // Same message as the last entry — stack into existing group
      lastLogCount++;
      appendToGroup(lastLogGroup, entry, lastLogCount);
    } else {
      // Different message — create a new group
      lastLogKey = key;
      lastLogCount = 1;

      var streamId = entry.category === 'proxy' ? extractStreamId(entry.message) : null;
      var group = makeGroup(entry, streamId ? 'stream-' + streamId : '');
      $log.appendChild(group);

      lastLogGroup = group;

      // Register proxy stream groups for cross-entry grouping
      if (streamId) {
        streamGroups[streamId] = { group: group, count: 1 };
      }
    }

    while ($log.children.length > 300) {
      var removed = $log.firstChild;
      // Clean up stream group references if the removed element was a stream group
      if (removed && removed.dataset && removed.dataset.groupKey && removed.dataset.groupKey.startsWith('stream-')) {
        var rid = removed.dataset.groupKey.slice(7);
        if (streamGroups[rid] && streamGroups[rid].group === removed) {
          delete streamGroups[rid];
        }
      }
      $log.removeChild(removed);
    }

    if (isNearBottom) $log.scrollTop = $log.scrollHeight;
  }

  function updatePopularity() {
    if (!accessStats || accessStats.length === 0) {
      $pop.innerHTML = '<div class="pop-empty">No watch history yet</div>';
      return;
    }

    const maxCount = accessStats[0].accessCount;

    $pop.innerHTML =
      '<table class="pop-table">' +
      '<thead><tr>' +
        '<th>#</th>' +
        '<th>Title</th>' +
        '<th class="right">Plays</th>' +
        '<th class="right">Data</th>' +
        '<th>Last Watched</th>' +
        '<th class="pop-bar-cell"></th>' +
      '</tr></thead>' +
      '<tbody>' +
      accessStats.map(function(s, i) {
        const sent = formatBytes(s.totalBytesSent);
        const pct = maxCount > 0 ? (s.accessCount / maxCount * 100) : 0;
        return '<tr>' +
          '<td><span class="pop-rank">' + (i + 1) + '</span></td>' +
          '<td class="name">' + escapeHtml(s.mediaName) + '</td>' +
          '<td class="right">' + s.accessCount + '</td>' +
          '<td class="right">' + sent.value + ' ' + sent.unit + '</td>' +
          '<td>' + formatRelativeTime(s.lastAccessed) + '</td>' +
          '<td class="pop-bar-cell"><div class="pop-bar-bg"><div class="pop-bar-fill" style="width:' + pct + '%"></div></div></td>' +
        '</tr>';
      }).join('') +
      '</tbody></table>';
  }

  // --- System resources ---
  function gaugeColor(pct) {
    if (pct < 60) return 'color-green';
    if (pct < 85) return 'color-yellow';
    return 'color-red';
  }

  function updateSystem(sys) {
    if (!sys) return;

    // System CPU
    $cpuValue.textContent = sys.cpuPercent + '%';
    $cpuBar.style.width = sys.cpuPercent + '%';
    $cpuBar.className = 'gauge-bar-fill ' + gaugeColor(sys.cpuPercent);

    // GPU
    var gpuPct = sys.gpuPercent || 0;
    $gpuValue.textContent = gpuPct + '%';
    $gpuBar.style.width = gpuPct + '%';
    $gpuBar.className = 'gauge-bar-fill color-purple';
    // Dynamic GPU label based on what's using FFmpeg
    var isCompressing = compressState && compressState.activeJob && compressState.activeJob.status === 'encoding';
    var isStreaming = activeStreams.length > 0;
    if (isCompressing && isStreaming) $gpuLabel.textContent = '(Stream + Compress)';
    else if (isCompressing) $gpuLabel.textContent = '(Compress)';
    else if (isStreaming) $gpuLabel.textContent = '(Stream)';
    else $gpuLabel.textContent = '(FFmpeg)';

    // System Memory
    const memPct = sys.memTotalBytes > 0 ? Math.round(sys.memUsedBytes / sys.memTotalBytes * 100) : 0;
    const memUsed = formatBytes(sys.memUsedBytes);
    const memTotal = formatBytes(sys.memTotalBytes);
    $memValue.textContent = memPct + '%';
    $memBar.style.width = memPct + '%';
    $memBar.className = 'gauge-bar-fill ' + gaugeColor(memPct);
    $memDetail.textContent = memUsed.value + ' ' + memUsed.unit + ' / ' + memTotal.value + ' ' + memTotal.unit;

    // Node.js CPU
    $nodeCpuValue.textContent = sys.nodeCpuPercent + '%';
    $nodeCpuBar.style.width = Math.min(sys.nodeCpuPercent, 100) + '%';
    $nodeCpuBar.className = 'gauge-bar-fill ' + gaugeColor(sys.nodeCpuPercent);

    // Node.js Memory
    const rss = formatBytes(sys.nodeRssBytes);
    const heapUsed = formatBytes(sys.nodeHeapUsed);
    const heapTotal = formatBytes(sys.nodeHeapTotal);
    const heapPct = sys.nodeHeapTotal > 0 ? Math.round(sys.nodeHeapUsed / sys.nodeHeapTotal * 100) : 0;
    $nodeMemValue.textContent = rss.value + ' ' + rss.unit + ' RSS';
    $nodeMemBar.style.width = heapPct + '%';
    $nodeMemBar.className = 'gauge-bar-fill ' + gaugeColor(heapPct);
    $nodeMemDetail.textContent = 'Heap: ' + heapUsed.value + ' ' + heapUsed.unit + ' / ' + heapTotal.value + ' ' + heapTotal.unit;

    // FFmpeg
    $ffmpegCount.textContent = sys.ffmpegCount;
    if (sys.ffmpegCount > 0) {
      $ffmpegDot.classList.add('active');
    } else {
      $ffmpegDot.classList.remove('active');
    }
  }

  // --- Canvas graph ---
  function drawGraph() {
    const dpr = window.devicePixelRatio || 1;
    const rect = $canvas.getBoundingClientRect();
    $canvas.width = rect.width * dpr;
    $canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    const W = rect.width;
    const H = rect.height;

    ctx.clearRect(0, 0, W, H);

    // Filter to selected timescale
    const cutoff = Date.now() - graphTimescale * 1000;
    const visible = speedHistory.filter(s => s.timestamp >= cutoff);

    if (visible.length < 2) {
      ctx.fillStyle = '#5c534a';
      ctx.font = '14px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText('Waiting for data...', W / 2, H / 2);
      return;
    }

    const values = visible.map(s => s.bytesPerSec);
    let maxVal = Math.max(...values, 1024);
    maxVal = maxVal * 1.15;

    const padLeft = 65;
    const padRight = 15;
    const padTop = 15;
    const padBottom = 30;
    const graphW = W - padLeft - padRight;
    const graphH = H - padTop - padBottom;

    // Grid lines
    ctx.strokeStyle = 'rgba(212,165,49,0.06)';
    ctx.lineWidth = 1;
    const gridLines = 4;
    for (let i = 0; i <= gridLines; i++) {
      const y = padTop + (graphH / gridLines) * i;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(W - padRight, y);
      ctx.stroke();

      const val = maxVal * (1 - i / gridLines);
      const label = formatSpeed(val);
      ctx.fillStyle = '#5c534a';
      ctx.font = '11px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(label.value + ' ' + label.unit, padLeft - 8, y + 4);
    }

    // Time labels — format based on timescale
    const count = visible.length;
    const labelCount = Math.min(6, count);
    const step = Math.max(1, Math.floor(count / labelCount));
    ctx.fillStyle = '#5c534a';
    ctx.font = '10px monospace';
    ctx.textAlign = 'center';

    // Pick time format based on window size
    var now = Date.now();
    var useRelative = graphTimescale <= 300; // 5m and under: show relative times

    var timeFmt;
    if (!useRelative && graphTimescale <= 3600) {
      timeFmt = { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true };
    } else if (!useRelative) {
      timeFmt = { hour: 'numeric', minute: '2-digit', hour12: true };
    }

    for (let i = 0; i < count; i += step) {
      const x = padLeft + (i / (count - 1)) * graphW;
      var label;
      if (useRelative) {
        var secsAgo = Math.round((now - visible[i].timestamp) / 1000);
        if (secsAgo <= 1) label = 'now';
        else if (secsAgo < 60) label = '-' + secsAgo + 's';
        else label = '-' + Math.floor(secsAgo / 60) + 'm' + (secsAgo % 60 > 0 ? String(secsAgo % 60).padStart(2, '0') + 's' : '');
      } else {
        var t = new Date(visible[i].timestamp);
        label = t.toLocaleTimeString('en-US', timeFmt);
      }
      ctx.fillText(label, x, H - 8);
    }

    // Area fill — gold gradient
    const gradient = ctx.createLinearGradient(0, padTop, 0, padTop + graphH);
    gradient.addColorStop(0, 'rgba(212, 165, 49, 0.25)');
    gradient.addColorStop(1, 'rgba(212, 165, 49, 0.0)');

    ctx.beginPath();
    ctx.moveTo(padLeft, padTop + graphH);
    for (let i = 0; i < count; i++) {
      const x = padLeft + (i / (count - 1)) * graphW;
      const y = padTop + graphH - (values[i] / maxVal) * graphH;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(padLeft + graphW, padTop + graphH);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();

    // Line — gold
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = padLeft + (i / (count - 1)) * graphW;
      const y = padTop + graphH - (values[i] / maxVal) * graphH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#d4a531';
    ctx.lineWidth = 2;
    ctx.shadowColor = 'rgba(212, 165, 49, 0.5)';
    ctx.shadowBlur = 8;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Current value dot
    if (count > 0) {
      const lastX = padLeft + graphW;
      const lastY = padTop + graphH - (values[count - 1] / maxVal) * graphH;
      ctx.beginPath();
      ctx.arc(lastX, lastY, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#d4a531';
      ctx.shadowColor = 'rgba(212, 165, 49, 0.8)';
      ctx.shadowBlur = 12;
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  }

  // --- SSE Connection ---
  var lastDashSseAt = Date.now();

  function resetStaleBanner() {
    lastDashSseAt = Date.now();
    document.getElementById('staleBanner').classList.remove('visible');
  }

  setInterval(function() {
    if (Date.now() - lastDashSseAt > 30000) {
      document.getElementById('staleBanner').classList.add('visible');
    }
  }, 5000);

  let reconnectDelay = 1000;

  function connect() {
    const es = new EventSource('/dashboard/events');

    es.onopen = () => {
      reconnectDelay = 1000;
    };

    es.onmessage = (e) => {
      resetStaleBanner();
      const data = JSON.parse(e.data);

      switch (data.type) {
        case 'init':
          speedHistory = data.speedHistory || [];
          totalBytes = data.totalBytesSent || 0;
          sessionBytes = data.sessionBytesSent || 0;
          activeStreams = data.activeStreams || [];
          accessStats = data.accessStats || [];
          peakBps = 0;
          for (const s of speedHistory) {
            if (s.bytesPerSec > peakBps) peakBps = s.bytesPerSec;
          }
          $log.innerHTML = '';
          lastLogKey = ''; lastLogGroup = null; lastLogCount = 0; streamGroups = {};
          (data.logs || []).forEach(entry => addLogEntry(entry));
          updateStats();
          updateStreams();
          drawGraph();
          updatePopularity();
          updateSystem(data.system);
          break;

        case 'speed':
          speedHistory.push(data.sample);
          if (speedHistory.length > MAX_HISTORY) speedHistory.shift();
          if (data.sample.bytesPerSec > peakBps) peakBps = data.sample.bytesPerSec;
          totalBytes = data.totalBytesSent;
          sessionBytes = data.sessionBytesSent || sessionBytes;
          activeStreams = data.activeStreams || activeStreams;
          updateStats();
          updateStreams();
          drawGraph();
          updateSystem(data.system);
          break;

        case 'log':
          addLogEntry(data.entry);
          break;

        case 'streamStart':
          if (!activeStreams.find(s => s.id === data.stream.id)) {
            activeStreams.push(data.stream);
          }
          updateStreams();
          updateStats();
          break;

        case 'streamEnd':
          activeStreams = activeStreams.filter(s => s.id !== data.streamId);
          updateStreams();
          updateStats();
          break;

        case 'accessStats':
          accessStats = data.stats || [];
          updatePopularity();
          break;
      }
    };

    es.onerror = () => {
      es.close();
      setTimeout(connect, reconnectDelay);
      reconnectDelay = Math.min(reconnectDelay * 1.5, 10000);
    };
  }

  // --- Init ---
  connect();

  // Timescale buttons
  document.getElementById('timescaleBtns').addEventListener('click', function(e) {
    const btn = e.target.closest('button');
    if (!btn) return;
    graphTimescale = parseInt(btn.dataset.seconds, 10);
    document.querySelectorAll('#timescaleBtns button').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    drawGraph();
  });

  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(drawGraph, 100);
  });

  // Update stream durations every second
  setInterval(updateStreams, 1000);

  // =========================================================================
  // Server Control Panel
  // =========================================================================

  let controlState = null;

  function formatUptimeLong(secs) {
    const d = Math.floor(secs / 86400);
    const h = Math.floor((secs % 86400) / 3600);
    const m = Math.floor((secs % 3600) / 60);
    if (d > 0) return d + 'd ' + h + 'h';
    if (h > 0) return h + 'h ' + m + 'm';
    return m + 'm ' + Math.floor(secs % 60) + 's';
  }

  function fetchControlState() {
    fetch('/api/control/state').then(function(r) { return r.json(); }).then(function(data) {
      controlState = data;
      window.__controlState = data;
      renderControl();
    }).catch(function() {});
  }

  function renderControl() {
    if (!controlState) return;
    var c = controlState;

    // Uptime
    document.getElementById('ctrlSessionUptime').textContent = formatUptimeLong(c.uptime.session);
    document.getElementById('ctrlTotalUptime').textContent = formatUptimeLong(c.uptime.total);

    // Disk
    if (c.disk) {
      var used = formatBytes(c.disk.usedBytes);
      var free = formatBytes(c.disk.freeBytes);
      var total = formatBytes(c.disk.totalBytes);
      var pct = c.disk.totalBytes > 0 ? Math.round(c.disk.usedBytes / c.disk.totalBytes * 100) : 0;
      document.getElementById('ctrlDiskUsed').textContent = used.value + ' ' + used.unit + ' (' + pct + '%)';
      document.getElementById('ctrlDiskFree').textContent = free.value + ' ' + free.unit;
    }

    // Health
    if (c.health && c.health.length > 0) {
      var hl = document.getElementById('healthList');
      hl.innerHTML = c.health.map(function(h) {
        return '<div class="health-item">' +
          '<div class="health-dot ' + h.status + '"></div>' +
          '<span class="health-label">' + escapeHtml(h.label) + '</span>' +
          '<span class="health-detail">' + escapeHtml(h.detail) + '</span>' +
          '</div>';
      }).join('');
    }

    // Clients
    var cl = document.getElementById('clientsList');
    if (c.clients && c.clients.length > 0) {
      cl.innerHTML = c.clients.map(function(client) {
        var sent = formatBytes(client.totalBytesSent);
        return '<div class="client-item">' +
          '<span class="client-ip">' + escapeHtml(client.ip) + '</span>' +
          '<span class="client-meta">' +
            '<span>' + client.activeStreams + ' stream' + (client.activeStreams !== 1 ? 's' : '') + '</span>' +
            '<span>' + sent.value + ' ' + sent.unit + '</span>' +
            '<span>' + formatRelativeTime(client.connectedAt) + '</span>' +
          '</span>' +
          '</div>';
      }).join('');
    } else {
      cl.innerHTML = '<div class="client-empty">No clients connected</div>';
    }

    // Recently added
    renderRecentlyAdded(c.recentlyAdded);

    // Continue watching
    renderContinueWatching(c.continueWatching);
    renderNextUp(c.nextUp);

    // Bandwidth settings
    if (c.bandwidth) {
      var bwPer = document.getElementById('bwPerStream');
      var bwTot = document.getElementById('bwTotal');
      if (document.activeElement !== bwPer) bwPer.value = c.bandwidth.perStreamLimitMbps;
      if (document.activeElement !== bwTot) bwTot.value = c.bandwidth.totalLimitMbps;
    }

    // Schedule
    if (c.scheduledScan) {
      var toggle = document.getElementById('scheduleToggle');
      var hrs = document.getElementById('scheduleHours');
      if (c.scheduledScan.enabled) toggle.classList.add('on');
      else toggle.classList.remove('on');
      if (document.activeElement !== hrs) hrs.value = c.scheduledScan.intervalHours;
    }
  }

  // Control actions (exposed globally for onclick)
  window.ctrlRescan = function() {
    fetch('/api/control/rescan', { method: 'POST' });
  };

  window.ctrlRestart = function() {
    if (confirm('Restart the SeaFlix server?')) {
      fetch('/api/control/restart', { method: 'POST' });
    }
  };

  window.ctrlClearCache = function() {
    fetch('/api/control/clear-cache', { method: 'POST' }).then(function(r) { return r.json(); }).then(function(d) {
      alert('Cleared ' + d.deleted + ' temp files (' + formatBytes(d.freedBytes).value + ' ' + formatBytes(d.freedBytes).unit + ')');
    });
  };

  function showSavedToast() {
    var $t = document.getElementById('settingsToast');
    $t.classList.add('visible');
    clearTimeout($t._timer);
    $t._timer = setTimeout(function() { $t.classList.remove('visible'); }, 2000);
  }

  window.ctrlUpdateBandwidth = function() {
    var per = parseFloat(document.getElementById('bwPerStream').value) || 0;
    var tot = parseFloat(document.getElementById('bwTotal').value) || 0;
    fetch('/api/control/bandwidth', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ perStreamLimitMbps: per, totalLimitMbps: tot }),
    }).then(showSavedToast);
  };

  window.ctrlToggleSchedule = function() {
    var toggle = document.getElementById('scheduleToggle');
    var enabled = !toggle.classList.contains('on');
    var hours = parseInt(document.getElementById('scheduleHours').value) || 6;
    fetch('/api/control/schedule', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: enabled, intervalHours: hours }),
    }).then(function() { fetchControlState(); showSavedToast(); });
  };

  window.ctrlUpdateSchedule = function() {
    var toggle = document.getElementById('scheduleToggle');
    var enabled = toggle.classList.contains('on');
    var hours = parseInt(document.getElementById('scheduleHours').value) || 6;
    fetch('/api/control/schedule', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: enabled, intervalHours: hours }),
    }).then(showSavedToast);
  };

  // Poll control state every 5 seconds
  fetchControlState();
  setInterval(fetchControlState, 5000);

  // =========================================================================
  // Continue Watching Manager
  // =========================================================================

  function renderContinueWatching(items) {
    var $cw = document.getElementById('cwList');
    if (!items || items.length === 0) {
      $cw.innerHTML = '<div class="cw-empty">No items in Continue Watching</div>';
      return;
    }
    $cw.innerHTML = items.map(function(item) {
      var title = item.showTitle
        ? escapeHtml(item.showTitle) + ' — S' + String(item.seasonNumber).padStart(2,'0') + 'E' + String(item.episodeNumber).padStart(2,'0')
        : escapeHtml(item.title);
      var mins = Math.floor(item.currentTime / 60);
      var totalMins = Math.floor(item.duration / 60);
      return '<div class="cw-item">' +
        '<div class="cw-info">' +
          '<div class="cw-title" title="' + escapeHtml(item.title) + '">' + title + '</div>' +
          '<div class="cw-meta"><span>' + mins + 'm / ' + totalMins + 'm</span><span>' + formatRelativeTime(new Date(item.updatedAt).getTime()) + '</span></div>' +
        '</div>' +
        '<div class="cw-bar"><div class="cw-bar-fill" style="width:' + item.percent + '%"></div></div>' +
        '<span class="cw-pct">' + item.percent + '%</span>' +
        '<button class="cw-remove" onclick="cwRemove(&#39;' + item.mediaId + '&#39;)">Remove</button>' +
      '</div>';
    }).join('');
  }

  window.cwRemove = function(mediaId) {
    fetch('/api/progress/' + encodeURIComponent(mediaId), { method: 'DELETE' })
      .then(function(r) { return r.json(); })
      .then(function() { fetchControlState(); });
  };

  window.cwRemoveAll = function() {
    var state = window.__controlState;
    if (!state || !state.continueWatching || state.continueWatching.length === 0) return;
    if (!confirm('Remove all ' + state.continueWatching.length + ' items from Continue Watching?')) return;
    var deletes = state.continueWatching.map(function(item) {
      return fetch('/api/progress/' + encodeURIComponent(item.mediaId), { method: 'DELETE' });
    });
    Promise.all(deletes).then(function() { fetchControlState(); });
  };

  // =========================================================================
  // Next Up Manager
  // =========================================================================

  function renderNextUp(items) {
    var $nu = document.getElementById('nuList');
    if (!items || items.length === 0) {
      $nu.innerHTML = '<div class="cw-empty">No shows queued up</div>';
      return;
    }
    $nu.innerHTML = items.map(function(item) {
      var title = item.showTitle
        ? escapeHtml(item.showTitle) + ' — S' + String(item.seasonNumber).padStart(2,'0') + 'E' + String(item.episodeNumber).padStart(2,'0')
        : escapeHtml(item.title);
      return '<div class="cw-item">' +
        '<div class="cw-info">' +
          '<div class="cw-title">' + title + '</div>' +
          '<div class="cw-meta"><span>Next episode</span></div>' +
        '</div>' +
        '<button class="cw-remove" onclick="nuRemove(&#39;' + item.completedMediaId + '&#39;)">Remove</button>' +
      '</div>';
    }).join('');
  }

  window.nuRemove = function(mediaId) {
    fetch('/api/progress/' + encodeURIComponent(mediaId), { method: 'DELETE' })
      .then(function(r) { return r.json(); })
      .then(function() { fetchControlState(); });
  };

  // =========================================================================
  // Recently Added Manager
  // =========================================================================

  function renderRecentlyAdded(items) {
    var $ra = document.getElementById('recentList');
    if (!items || items.length === 0) {
      $ra.innerHTML = '<div class="cw-empty">No recent additions</div>';
      return;
    }
    $ra.innerHTML = items.map(function(item) {
      var typeLabel = item.type === 'movie' ? 'Movie' : 'TV';
      var typeClass = item.type === 'movie' ? 'movie' : 'tvshow';
      return '<div class="cw-item">' +
        '<div class="cw-info">' +
          '<div class="cw-title">' + escapeHtml(item.title) + '</div>' +
          '<div class="cw-meta"><span class="recent-type ' + typeClass + '">' + typeLabel + '</span></div>' +
        '</div>' +
        '<button class="cw-remove" onclick="raHide(&#39;' + item.id + '&#39;)">Hide</button>' +
      '</div>';
    }).join('');
  }

  window.raHide = function(id) {
    fetch('/api/control/hide-recent/' + encodeURIComponent(id), { method: 'POST' })
      .then(function(r) { return r.json(); })
      .then(function() { fetchControlState(); });
  };

  window.raHideAll = function() {
    var state = window.__controlState;
    if (!state || !state.recentlyAdded || state.recentlyAdded.length === 0) return;
    if (!confirm('Hide all ' + state.recentlyAdded.length + ' recently added items?')) return;
    var hides = state.recentlyAdded.map(function(item) {
      return fetch('/api/control/hide-recent/' + encodeURIComponent(item.id), { method: 'POST' });
    });
    Promise.all(hides).then(function() { fetchControlState(); });
  };

  // =========================================================================
  // Library Optimizer (Compression)
  // =========================================================================

  const $compressBody = document.getElementById('compressBody');
  const $btnScan = document.getElementById('btnScan');
  const $btnEnqueueAll = document.getElementById('btnEnqueueAll');
  const $btnCancelAll = document.getElementById('btnCancelAll');

  let compressState = null;
  let compressSSE = null;
  var showAllCompleted = false;

  function connectCompressionSSE() {
    compressSSE = new EventSource('/api/compression/events');
    compressSSE.onmessage = function(e) {
      const data = JSON.parse(e.data);
      if (data.type === 'compressionState') {
        compressState = data;
        renderCompression();
        if (!window.__gpuBlacklistPending) {
          window.__gpuBlacklistPending = true;
          setTimeout(function() {
            fetch('/api/compression/gpu-blacklist')
              .then(function(r) { return r.json(); })
              .then(function(d) {
                window.__gpuBlacklist = d.paths || [];
                renderCompression();
                window.__gpuBlacklistPending = false;
              })
              .catch(function() {
                window.__gpuBlacklistPending = false;
              });
          }, 2000);
        }
      }
    };
    compressSSE.onerror = function() {
      compressSSE.close();
      setTimeout(connectCompressionSSE, 3000);
    };
  }

  connectCompressionSSE();

  // --- API calls (exposed globally for onclick) ---
  window.compressScan = function() {
    fetch('/api/compression/scan', { method: 'POST' });
  };

  window.compressEnqueueAll = function() {
    fetch('/api/compression/enqueue-all', { method: 'POST' });
  };

  window.compressCancelAll = function() {
    fetch('/api/compression/cancel-all', { method: 'POST' });
  };

  window.compressEnqueueOne = function(filePath) {
    fetch('/api/compression/enqueue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePaths: [filePath] }),
    });
  };

  window.compressCancelJob = function(jobId) {
    fetch('/api/compression/cancel/' + jobId, { method: 'POST' });
  };

  window.compressCancelScan = function() {
    fetch('/api/compression/scan/cancel', { method: 'POST' });
  };

  window.compressRetryJob = function(jobId) {
    fetch('/api/compression/retry/' + jobId, { method: 'POST' });
  };

  window.compressClearGpuBlacklist = function() {
    fetch('/api/compression/gpu-blacklist/clear', { method: 'POST' })
      .then(function() { window.__gpuBlacklist = []; renderCompression(); });
  };

  window.compressToggleCompleted = function() {
    showAllCompleted = !showAllCompleted;
    renderCompression();
  };

  window.compressShowError = function(errorText) {
    document.getElementById('errorModalBody').textContent = errorText;
    document.getElementById('errorModal').classList.add('visible');
  };
  window.compressHideError = function() {
    document.getElementById('errorModal').classList.remove('visible');
  };

  // --- Render ---
  function renderCompression() {
    if (!compressState) return;

    const s = compressState;
    let html = '';

    // Show/hide buttons based on state
    $btnScan.style.display = s.scanning ? 'none' : '';
    $btnEnqueueAll.style.display = (s.candidates.length > 0 && !s.scanning) ? '' : 'none';
    $btnCancelAll.style.display = (s.activeJob || s.queue.length > 0) ? '' : 'none';

    // If scanning, show progress
    if (s.scanning) {
      html += '<div class="compress-scan-progress">' +
        '<div class="spinner"></div>' +
        '<span>Scanning ' + (s.scanAnalyzed || 0) + ' / ' + (s.scanTotal || '?') + ' files (' + s.scanProgress + '%)</span>' +
        '<button class="compress-btn" onclick="compressCancelScan()" style="margin-left:auto">Cancel</button>' +
        '</div>';
      $compressBody.innerHTML = html;
      return;
    }

    // Summary stats (show once we have candidates or completed jobs)
    if (s.candidates.length > 0 || s.totalReclaimed > 0) {
      var potentialSav = formatBytes(s.totalEstimatedSavings);
      var reclaimed = formatBytes(s.totalReclaimed);
      var queueCount = s.queue.length + (s.activeJob ? 1 : 0);

      html += '<div class="compress-summary">';
      html += '<div class="compress-stat">' +
        '<div class="compress-stat-value">' + s.candidates.length + '</div>' +
        '<div class="compress-stat-label">Candidates</div></div>';
      html += '<div class="compress-stat">' +
        '<div class="compress-stat-value">' + potentialSav.value + ' ' + potentialSav.unit + '</div>' +
        '<div class="compress-stat-label">Potential Savings</div></div>';
      html += '<div class="compress-stat">' +
        '<div class="compress-stat-value green">' + reclaimed.value + ' ' + reclaimed.unit + '</div>' +
        '<div class="compress-stat-label">Space Reclaimed</div></div>';
      html += '<div class="compress-stat">' +
        '<div class="compress-stat-value">' + queueCount + '</div>' +
        '<div class="compress-stat-label">In Queue</div></div>';
      html += '</div>';
      if (s.scanRejected && (s.scanRejected.tooShort + s.scanRejected.alreadyOptimal + s.scanRejected.savingsTooSmall) > 0) {
        var rej = s.scanRejected;
        var total = rej.tooShort + rej.alreadyOptimal + rej.savingsTooSmall;
        html += '<div style="font-size:clamp(0.5rem,0.6vw,0.56rem);color:var(--text-muted);padding:2px clamp(0.3rem,0.5vw,0.5rem) 4px">'
          + total + ' files skipped: '
          + rej.alreadyOptimal + ' already optimal, '
          + rej.savingsTooSmall + ' insufficient savings, '
          + rej.tooShort + ' too short'
          + '</div>';
      }
    }

    // Active encode job
    if (s.activeJob) {
      var j = s.activeJob;
      var sizeNow = formatBytes(j.currentSize);
      html += '<div class="compress-active">';
      html += '<div class="compress-active-header">';
      html += '<span class="compress-active-name">' + escapeHtml(j.file.fileName) + '</span>';
      html += '<div class="compress-active-stats">';
      html += '<span>' + j.progress + '%</span>';
      if (j.speed) html += '<span>' + escapeHtml(j.speed) + '</span>';
      var eta = formatEta(j);
      if (eta) html += '<span>ETA ' + escapeHtml(eta) + '</span>';
      if (j.fps) html += '<span>' + j.fps.toFixed(0) + ' fps</span>';
      html += '<span>' + sizeNow.value + ' ' + sizeNow.unit + '</span>';
      html += '<button class="compress-btn danger" data-jobid="' + j.id + '" onclick="compressCancelJob(this.dataset.jobid)" style="padding:1px 6px;font-size:0.55rem">Cancel</button>';
      html += '</div></div>';
      html += '<div class="compress-progress-bg"><div class="compress-progress-fill" style="width:' + j.progress + '%"></div></div>';
      html += '</div>';
    }

    // Queue items
    if (s.queue.length > 0) {
      html += '<div style="margin-bottom:clamp(0.3rem,0.5vw,0.5rem)">';
      for (var qi = 0; qi < s.queue.length; qi++) {
        var qj = s.queue[qi];
        html += '<div class="compress-queue-item">';
        html += '<span class="name">' + escapeHtml(qj.file.fileName) + '</span>';
        html += '<span class="status status-queued">#' + (qi + 1) + ' of ' + s.queue.length + '</span>';
        html += '</div>';
      }
      html += '</div>';
    }

    // Completed items
    if (s.completed.length > 0) {
      html += '<div style="margin-bottom:clamp(0.3rem,0.5vw,0.5rem)">';
      var showLimit = showAllCompleted ? 0 : s.completed.length - 10;
      for (var ci = s.completed.length - 1; ci >= 0 && ci >= showLimit; ci--) {
        var cj = s.completed[ci];
        var statusClass = 'status-' + cj.status;
        var label = cj.status;
        if (cj.status === 'done') {
          var saved = formatBytes(cj.file.fileSizeBytes - cj.currentSize);
          label = '-' + saved.value + ' ' + saved.unit;
        }
        var isFailed = cj.status === 'failed';
        html += '<div class="compress-queue-item' + (isFailed ? ' compress-queue-item--failed' : '') + '">';
        html += '<span class="name">' + escapeHtml(cj.file.fileName) + '</span>';
        html += '<span class="status ' + statusClass + '">' + label + '</span>';
        if (isFailed) {
          var retries = cj.retryCount || 0;
          var retryLabel = 'Retry' + (retries > 0 ? ' (' + retries + ')' : '');
          var retryWarnClass = retries >= 3 ? ' compress-btn--retry-warn' : '';
          html += '<button class="compress-btn compress-btn--retry' + retryWarnClass + '" data-jobid="' + cj.id + '" onclick="compressRetryJob(this.dataset.jobid)">' + retryLabel + '</button>';
        }
        if (isFailed && cj.error) {
          var errShort = cj.error.length > 80 ? '\u2026' + cj.error.slice(-77) : cj.error;
          var errFull = escapeHtml(cj.error);
          html += '<span class="job-error" title="' + errFull + '" data-err="' + errFull + '" onclick="compressShowError(this.dataset.err)">' + escapeHtml(errShort) + ' <span style="opacity:0.5;font-size:0.9em">[+]</span></span>';
        }
        html += '</div>';
      }
      if (s.completed.length > 10) {
        html += '<button class="compress-btn" style="font-size:0.52rem;padding:1px 8px;margin:2px 0" onclick="compressToggleCompleted()">'
          + (showAllCompleted ? 'Show less' : 'Show all ' + s.completed.length + ' completed') + '</button>';
      }
      html += '</div>';
    }

    // Candidates table
    if (s.candidates.length > 0) {
      html += '<table class="compress-table">';
      html += '<thead><tr>' +
        '<th>File</th>' +
        '<th class="right">Size</th>' +
        '<th class="right">Savings</th>' +
        '<th>Reason</th>' +
        '<th></th>' +
        '</tr></thead><tbody>';

      for (var ci2 = 0; ci2 < s.candidates.length; ci2++) {
        var c = s.candidates[ci2];
        var curSize = formatBytes(c.fileSizeBytes);
        var savAmt = formatBytes(c.estimatedSavings);
        // Skip candidates already queued or completed
        var inQueue = s.queue.some(function(q) { return q.file.filePath === c.filePath; });
        var isActive = s.activeJob && s.activeJob.file.filePath === c.filePath;
        var isDone = s.completed.some(function(d) { return d.file.filePath === c.filePath && d.status === 'done'; });

        html += '<tr>';
        html += '<td class="name-col" title="' + escapeHtml(c.parentFolder + '/' + c.fileName) + '">' + escapeHtml(c.fileName) + '</td>';
        html += '<td class="right">' + curSize.value + ' ' + curSize.unit + '</td>';
        html += '<td class="right savings-col">-' + savAmt.value + ' ' + savAmt.unit + ' (' + c.savingsPercent + '%)</td>';
        html += '<td class="reason-col" title="' + escapeHtml(c.reason) + '">' + escapeHtml(c.reason) + '</td>';
        html += '<td>';
        if (isDone) {
          html += '<span class="status status-done">done</span>';
        } else if (isActive) {
          html += '<span class="status status-queued">encoding</span>';
        } else if (inQueue) {
          html += '<span class="status status-queued">queued</span>';
        } else {
          html += '<button class="enqueue-btn" data-filepath="' + escapeHtml(c.filePath) + '" onclick="compressEnqueueOne(this.dataset.filepath)">Compress</button>';
        }
        html += '</td>';
        html += '</tr>';
      }
      html += '</tbody></table>';
    }

    // No candidates yet
    if (!s.scanning && s.candidates.length === 0 && s.totalReclaimed === 0 && s.completed.length === 0) {
      html = '<div class="compress-empty">Click <strong>Scan Library</strong> to analyze your media files for compression opportunities.</div>';
    } else if (!s.scanning && s.candidates.length === 0 && s.completed.length === 0) {
      html += '<div class="compress-empty">No compression candidates found — your library is already well-optimized!</div>';
    }

    if (window.__gpuBlacklist && window.__gpuBlacklist.length > 0) {
      html += '<div style="margin-top:0.4rem;font-size:clamp(0.5rem,0.6vw,0.56rem);color:var(--text-muted);display:flex;align-items:center;gap:0.5rem;padding:2px clamp(0.3rem,0.5vw,0.5rem)">'
        + '<span>' + window.__gpuBlacklist.length + ' file(s) GPU-blacklisted (software fallback only)</span>'
        + '<button class="compress-btn compress-btn--retry" style="padding:1px 6px;font-size:0.48rem" onclick="compressClearGpuBlacklist()">Clear</button>'
        + '</div>';
    }

    $compressBody.innerHTML = html;
  }
})();
