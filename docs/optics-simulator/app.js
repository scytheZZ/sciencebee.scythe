(function () {
  "use strict";

  const COLORS = ["#d8edf0", "#e7e2f2", "#f2ead5", "#dfead9", "#f2dedd", "#dce7f2"];
  const DEFAULT_STATE = {
    layers: [{ radius: 170, n: 1.47 }, { radius: 245, n: 1.33 }],
    source: { x: -105, y: -25, type: "fan", angle: 5, rays: 61 },
    snap: { enabled: false, radius: 205 },
    zoom: 1
  };
  const EPS = 0.0001;
  const MAX_SEGMENTS = 24;
  const state = loadState();

  const canvas = document.getElementById("optics-canvas");
  const ctx = canvas.getContext("2d");
  const wrap = document.getElementById("canvas-wrap");
  const layerList = document.getElementById("layer-list");
  const sourceX = document.getElementById("source-x");
  const sourceY = document.getElementById("source-y");
  const sourceAngle = document.getElementById("source-angle");
  const rayCount = document.getElementById("ray-count");
  const snapEnabled = document.getElementById("snap-enabled");
  const snapRadius = document.getElementById("snap-radius");
  const angleOutput = document.getElementById("angle-output");
  const rayCountOutput = document.getElementById("ray-count-output");
  const angleField = document.getElementById("angle-field");
  const traceCount = document.getElementById("trace-count");
  const zoomLabel = document.getElementById("zoom-label");
  const coordinates = document.getElementById("coordinates");
  const toast = document.getElementById("toast");

  let view = { cx: 0, cy: 0, scale: 1 };
  let dragging = false;
  let toastTimer;

  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function loadState() {
    try {
      const raw = location.hash.startsWith("#s=") ? location.hash.slice(3) : "";
      if (!raw) return clone(DEFAULT_STATE);
      const parsed = JSON.parse(decodeURIComponent(atob(raw)));
      if (!Array.isArray(parsed.layers) || !parsed.source || !parsed.snap) throw new Error("invalid");
      return Object.assign(clone(DEFAULT_STATE), parsed);
    } catch (_) { return clone(DEFAULT_STATE); }
  }
  function encodedState() {
    return btoa(encodeURIComponent(JSON.stringify(state)));
  }
  function syncUrl() {
    history.replaceState(null, "", `${location.pathname}#s=${encodedState()}`);
  }
  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
  function len(v) { return Math.hypot(v.x, v.y); }
  function normalize(v) { const l = len(v) || 1; return { x: v.x / l, y: v.y / l }; }
  function dot(a, b) { return a.x * b.x + a.y * b.y; }

  function normalizeLayers() {
    state.layers.forEach(layer => {
      layer.radius = clamp(Number(layer.radius) || 1, 1, 2000);
      layer.n = clamp(Number(layer.n) || 1, 1, 5);
    });
    state.layers.sort((a, b) => a.radius - b.radius);
  }

  function renderLayers() {
    normalizeLayers();
    layerList.innerHTML = "";
    state.layers.forEach((layer, index) => {
      const row = document.createElement("div");
      row.className = "layer-row";
      row.innerHTML = `
        <span class="layer-swatch" style="background:${COLORS[index % COLORS.length]}"></span>
        <label>半径<input type="number" min="1" max="2000" step="1" value="${layer.radius}" data-key="radius"></label>
        <label>折射率 n<input type="number" min="1" max="5" step="0.001" value="${layer.n}" data-key="n"></label>
        <button class="remove-layer" type="button" title="删除此层" aria-label="删除第 ${index + 1} 层" ${state.layers.length === 1 ? "disabled" : ""}>×</button>`;
      row.querySelectorAll("input").forEach(input => input.addEventListener("change", () => {
        layer[input.dataset.key] = Number(input.value);
        normalizeLayers(); renderLayers(); fitView(); syncUrl();
      }));
      row.querySelector("button").addEventListener("click", () => {
        if (state.layers.length <= 1) return;
        state.layers.splice(index, 1); renderLayers(); fitView(); syncUrl();
      });
      layerList.appendChild(row);
    });
  }

  function syncControls() {
    sourceX.value = Math.round(state.source.x * 100) / 100;
    sourceY.value = Math.round(state.source.y * 100) / 100;
    sourceAngle.value = state.source.angle;
    rayCount.value = state.source.rays;
    snapEnabled.checked = state.snap.enabled;
    snapRadius.value = state.snap.radius;
    angleOutput.value = `${state.source.angle}°`;
    rayCountOutput.value = state.source.rays;
    angleField.style.opacity = state.source.type === "radial" ? ".45" : "1";
    document.querySelectorAll("#source-types button").forEach(button => button.classList.toggle("active", button.dataset.value === state.source.type));
    zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
  }

  function fitView() {
    const maxR = Math.max(...state.layers.map(l => l.radius), state.snap.enabled ? state.snap.radius : 0, len(state.source));
    const margin = 90;
    const fitScale = Math.min((canvas.clientWidth - margin) / (maxR * 2 || 1), (canvas.clientHeight - margin) / (maxR * 2 || 1));
    view = { cx: canvas.clientWidth / 2, cy: canvas.clientHeight / 2, scale: Math.max(.12, fitScale) * state.zoom };
    draw();
  }

  function resizeCanvas() {
    const rect = wrap.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fitView();
  }

  function worldToScreen(p) { return { x: view.cx + p.x * view.scale, y: view.cy - p.y * view.scale }; }
  function screenToWorld(p) { return { x: (p.x - view.cx) / view.scale, y: (view.cy - p.y) / view.scale }; }
  function mediumAt(p) {
    const r = len(p);
    for (const layer of state.layers) if (r < layer.radius - EPS) return layer.n;
    return 1;
  }
  function nearestBoundary(p, d) {
    let best = null;
    for (const layer of state.layers) {
      const b = 2 * dot(p, d);
      const c = dot(p, p) - layer.radius * layer.radius;
      const disc = b * b - 4 * c;
      if (disc < 0) continue;
      const root = Math.sqrt(disc);
      for (const t of [(-b - root) / 2, (-b + root) / 2]) {
        if (t > EPS * 20 && (!best || t < best.t)) best = { t, radius: layer.radius };
      }
    }
    return best;
  }
  function bend(direction, normal, n1, n2) {
    let n = normal;
    let cosI = -dot(n, direction);
    if (cosI < 0) { n = { x: -n.x, y: -n.y }; cosI = -dot(n, direction); }
    const eta = n1 / n2;
    const k = 1 - eta * eta * (1 - cosI * cosI);
    if (k < 0) {
      return { direction: normalize({ x: direction.x + 2 * cosI * n.x, y: direction.y + 2 * cosI * n.y }), reflected: true };
    }
    return { direction: normalize({ x: eta * direction.x + (eta * cosI - Math.sqrt(k)) * n.x, y: eta * direction.y + (eta * cosI - Math.sqrt(k)) * n.y }), reflected: false };
  }
  function traceRay(origin, direction) {
    const segments = [];
    let p = { x: origin.x, y: origin.y };
    let d = normalize(direction);
    for (let i = 0; i < MAX_SEGMENTS; i++) {
      const hit = nearestBoundary(p, d);
      if (!hit) {
        segments.push({ a: p, b: { x: p.x + d.x * 1600, y: p.y + d.y * 1600 }, reflected: false });
        break;
      }
      const q = { x: p.x + d.x * hit.t, y: p.y + d.y * hit.t };
      const n1 = mediumAt({ x: q.x - d.x * EPS * 50, y: q.y - d.y * EPS * 50 });
      const n2 = mediumAt({ x: q.x + d.x * EPS * 50, y: q.y + d.y * EPS * 50 });
      const result = bend(d, normalize(q), n1, n2);
      segments.push({ a: p, b: q, reflected: result.reflected });
      d = result.direction;
      p = { x: q.x + d.x * EPS * 50, y: q.y + d.y * EPS * 50 };
    }
    return segments;
  }

  function rayAngles() {
    const base = state.source.angle * Math.PI / 180;
    if (state.source.type === "line") return [base];
    const span = state.source.type === "fan" ? Math.PI : Math.PI * 2;
    const count = Math.max(3, state.source.rays);
    return Array.from({ length: count }, (_, i) => base - span / 2 + span * i / (state.source.type === "radial" ? count : count - 1));
  }

  function drawGrid(w, h) {
    const stepWorld = pickGridStep(70 / view.scale);
    const step = stepWorld * view.scale;
    const ox = ((view.cx % step) + step) % step;
    const oy = ((view.cy % step) + step) % step;
    ctx.beginPath();
    for (let x = ox; x < w; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
    for (let y = oy; y < h; y += step) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
    ctx.strokeStyle = "#edf0f1"; ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, view.cy); ctx.lineTo(w, view.cy); ctx.moveTo(view.cx, 0); ctx.lineTo(view.cx, h);
    ctx.strokeStyle = "#dce2e5"; ctx.stroke();
  }
  function pickGridStep(target) {
    const power = Math.pow(10, Math.floor(Math.log10(target || 1)));
    for (const m of [1, 2, 5, 10]) if (m * power >= target) return m * power;
    return power * 10;
  }

  function draw() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#fbfcfc"; ctx.fillRect(0, 0, w, h);
    drawGrid(w, h);
    const center = worldToScreen({ x: 0, y: 0 });
    [...state.layers].reverse().forEach((layer, reverseIndex) => {
      const index = state.layers.length - reverseIndex - 1;
      ctx.beginPath(); ctx.arc(center.x, center.y, layer.radius * view.scale, 0, Math.PI * 2);
      ctx.fillStyle = COLORS[index % COLORS.length] + "b8"; ctx.fill();
      ctx.strokeStyle = "#596c76"; ctx.lineWidth = 1.2; ctx.stroke();
    });
    state.layers.forEach((layer, index) => {
      const label = worldToScreen({ x: 0, y: layer.radius });
      ctx.fillStyle = "#4f6069"; ctx.font = "600 11px Inter, sans-serif"; ctx.textAlign = "center";
      ctx.fillText(`n ${layer.n.toFixed(3)}`, label.x, label.y + 16 + index * 2);
    });

    if (state.snap.enabled) {
      ctx.beginPath(); ctx.arc(center.x, center.y, state.snap.radius * view.scale, 0, Math.PI * 2);
      ctx.setLineDash([6, 6]); ctx.strokeStyle = "#087f8c"; ctx.lineWidth = 1.4; ctx.stroke(); ctx.setLineDash([]);
    }

    let calculations = 0;
    ctx.save(); ctx.globalCompositeOperation = "multiply";
    for (const angle of rayAngles()) {
      const segments = traceRay(state.source, { x: Math.cos(angle), y: Math.sin(angle) });
      calculations += Math.max(0, segments.length - 1);
      segments.forEach(segment => {
        const a = worldToScreen(segment.a), b = worldToScreen(segment.b);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = segment.reflected ? "#d95d39" : "#f0a91f";
        ctx.lineWidth = segment.reflected ? 1.35 : 1.05;
        ctx.globalAlpha = state.source.type === "line" ? .95 : .46;
        if (segment.reflected) ctx.setLineDash([4, 3]);
        ctx.stroke(); ctx.setLineDash([]);
      });
    }
    ctx.restore();
    traceCount.textContent = calculations.toLocaleString("zh-CN");

    const source = worldToScreen(state.source);
    const direction = { x: Math.cos(state.source.angle * Math.PI / 180), y: -Math.sin(state.source.angle * Math.PI / 180) };
    ctx.beginPath(); ctx.moveTo(source.x, source.y); ctx.lineTo(source.x + direction.x * 28, source.y + direction.y * 28);
    ctx.strokeStyle = "#23343b"; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(source.x, source.y, 8, 0, Math.PI * 2); ctx.fillStyle = "#ffd166"; ctx.fill();
    ctx.strokeStyle = "#24353d"; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(center.x, center.y, 2.5, 0, Math.PI * 2); ctx.fillStyle = "#5b6d75"; ctx.fill();
  }

  function setSourcePosition(p) {
    if (state.snap.enabled) {
      const unit = normalize(p);
      state.source.x = unit.x * state.snap.radius;
      state.source.y = unit.y * state.snap.radius;
    } else { state.source.x = p.x; state.source.y = p.y; }
    syncControls(); draw(); syncUrl();
  }
  function pointerPosition(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
  function sourceHit(p) {
    const s = worldToScreen(state.source);
    return Math.hypot(p.x - s.x, p.y - s.y) <= 18;
  }
  function showToast(message) {
    clearTimeout(toastTimer); toast.textContent = message; toast.classList.add("show");
    toastTimer = setTimeout(() => toast.classList.remove("show"), 1800);
  }

  document.getElementById("add-layer").addEventListener("click", () => {
    if (state.layers.length >= 6) return showToast("最多支持 6 层介质");
    const outer = Math.max(...state.layers.map(l => l.radius));
    state.layers.push({ radius: outer + 60, n: 1.2 }); renderLayers(); fitView(); syncUrl();
  });
  document.querySelectorAll("#source-types button").forEach(button => button.addEventListener("click", () => {
    state.source.type = button.dataset.value;
    if (state.source.type === "line") state.source.rays = 1;
    else if (state.source.rays < 3) state.source.rays = 61;
    syncControls(); draw(); syncUrl();
  }));
  [sourceX, sourceY].forEach(input => input.addEventListener("change", () => {
    state.source.x = Number(sourceX.value) || 0; state.source.y = Number(sourceY.value) || 0;
    if (state.snap.enabled) setSourcePosition(state.source); else { draw(); syncUrl(); }
  }));
  sourceAngle.addEventListener("input", () => { state.source.angle = Number(sourceAngle.value); syncControls(); draw(); syncUrl(); });
  rayCount.addEventListener("input", () => { state.source.rays = Number(rayCount.value); syncControls(); draw(); syncUrl(); });
  snapEnabled.addEventListener("change", () => { state.snap.enabled = snapEnabled.checked; if (state.snap.enabled) setSourcePosition(state.source); else { draw(); syncUrl(); } });
  snapRadius.addEventListener("change", () => { state.snap.radius = clamp(Number(snapRadius.value) || 0, 0, 2000); if (state.snap.enabled) setSourcePosition(state.source); else { draw(); syncUrl(); } });
  document.getElementById("zoom-in").addEventListener("click", () => { state.zoom = clamp(state.zoom * 1.2, .4, 3); syncControls(); fitView(); syncUrl(); });
  document.getElementById("zoom-out").addEventListener("click", () => { state.zoom = clamp(state.zoom / 1.2, .4, 3); syncControls(); fitView(); syncUrl(); });
  document.getElementById("fit-view").addEventListener("click", () => { state.zoom = 1; syncControls(); fitView(); syncUrl(); });
  document.getElementById("reset-button").addEventListener("click", () => { Object.assign(state, clone(DEFAULT_STATE)); renderLayers(); syncControls(); fitView(); syncUrl(); showToast("已恢复默认设置"); });
  document.getElementById("share-button").addEventListener("click", async () => {
    syncUrl();
    try { await navigator.clipboard.writeText(location.href); showToast("配置链接已复制"); }
    catch (_) { showToast("当前配置已写入地址栏"); }
  });

  canvas.addEventListener("pointerdown", event => {
    const p = pointerPosition(event);
    if (!sourceHit(p)) return;
    dragging = true; canvas.setPointerCapture(event.pointerId); canvas.style.cursor = "grabbing";
  });
  canvas.addEventListener("pointermove", event => {
    const p = pointerPosition(event);
    const world = screenToWorld(p);
    coordinates.textContent = `x ${world.x.toFixed(1)} · y ${world.y.toFixed(1)}`;
    if (dragging) setSourcePosition(world);
    else canvas.style.cursor = sourceHit(p) ? "grab" : "crosshair";
  });
  canvas.addEventListener("pointerup", () => { dragging = false; canvas.style.cursor = "crosshair"; });
  canvas.addEventListener("pointercancel", () => { dragging = false; });

  renderLayers(); syncControls(); syncUrl();
  new ResizeObserver(resizeCanvas).observe(wrap);
})();
