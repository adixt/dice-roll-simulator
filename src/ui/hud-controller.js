import { DICE_TYPES } from '../dice.js';
import { formatModifier } from '../roll-result.js';

const INTERACTIVE_SELECTOR = 'button, a, input, select, textarea, [contenteditable], [role="button"]';

export function createHudController(doc, win, handlers) {
  const hudTop = doc.querySelector('.hud-top');
  const hudBottom = doc.querySelector('.hud-bottom');
  const poolBar = doc.getElementById('poolBar');
  const resultEl = doc.getElementById('result');
  const announcer = doc.getElementById('rollAnnouncer');
  const historyList = doc.getElementById('historyList');
  const historyToggle = doc.getElementById('btnHistToggle');
  const historyBox = doc.getElementById('historyBox');
  const sidePanel = doc.getElementById('sidePanel');
  const panelToggle = doc.getElementById('btnPanelToggle');
  const panelClose = doc.getElementById('btnPanelClose');
  const resetCameraBtn = doc.getElementById('btnResetCamera');
  const reduceMotionBtn = doc.getElementById('btnReduceMotion');
  const rerollCockedBtn = doc.getElementById('btnRerollCocked');
  const swipeSvg = doc.getElementById('swipePreview');
  const swipeShaft = doc.getElementById('swipeShaft');
  const swipeHead = doc.getElementById('swipeHead');
  const swipeOrigin = doc.getElementById('swipeOrigin');
  const modifierLabel = doc.getElementById('modLabel');
  const burnStat = doc.getElementById('stBurn');
  const damageStat = doc.getElementById('stChar');
  const holeStat = doc.getElementById('stHoles');
  const tempStat = doc.getElementById('stTemp');
  const lostStat = doc.getElementById('stLost');
  const islandStat = doc.getElementById('stIslands');
  const sandStat = doc.getElementById('stSand');
  const punchStat = doc.getElementById('stPunch');
  const telMass = doc.getElementById('telMass');
  const telRest = doc.getElementById('telRest');
  const telFric = doc.getElementById('telFric');
  const muteBtn = doc.getElementById('btnMute');

  const isCompactViewport = () => win.innerWidth <= 900 || win.innerHeight <= 680;
  let lastCompact = isCompactViewport();
  let panelOpen = !lastCompact;
  let safeRect = { left: 0, top: 0, right: win.innerWidth, bottom: win.innerHeight };
  let reducedMotion = Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

  function renderToggle(button, active) {
    if (!button) return;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }

  function applyReducedMotion(active) {
    reducedMotion = Boolean(active);
    doc.body.classList.toggle('reduced-motion', reducedMotion);
    renderToggle(reduceMotionBtn, reducedMotion);
    handlers.onToggleReducedMotion?.(reducedMotion);
  }

  function setPanelOpen(open, { notify = true } = {}) {
    panelOpen = Boolean(open);
    sidePanel.classList.toggle('collapsed', !panelOpen);
    sidePanel.inert = !panelOpen;
    panelToggle.setAttribute('aria-expanded', String(panelOpen));
    renderToggle(panelToggle, panelOpen);
    if (notify) measureLayout();
  }

  function measureLayout() {
    const w = win.innerWidth;
    const h = win.innerHeight;
    const topRect = hudTop.getBoundingClientRect();
    const bottomRect = hudBottom.getBoundingClientRect();
    const panelTop = Math.max(8, Math.ceil(topRect.bottom + 8));
    const panelBottom = Math.max(panelTop + 80, Math.floor(bottomRect.top));

    doc.documentElement.style.setProperty('--panel-top', `${panelTop}px`);
    doc.documentElement.style.setProperty('--panel-bottom', `${panelBottom}px`);

    const compact = isCompactViewport();
    let left = 0;
    if (!compact && panelOpen) {
      const panelRect = sidePanel.getBoundingClientRect();
      left = Math.min(w * 0.45, Math.ceil(panelRect.right + 10));
    }

    safeRect = {
      left,
      top: Math.max(0, Math.ceil(topRect.bottom + 6)),
      right: w,
      bottom: Math.min(h, Math.floor(bottomRect.top - 6)),
    };
    handlers.onLayoutChange?.(safeRect);
    return safeRect;
  }

  function syncViewportLayout() {
    const compact = isCompactViewport();
    if (compact !== lastCompact) {
      lastCompact = compact;
      setPanelOpen(!compact, { notify: false });
    }
    measureLayout();
  }

  function renderPool(pool) {
    poolBar.innerHTML = DICE_TYPES.map(t => {
      const c = pool[t] || 0;
      const removeBtn = c > 0
        ? `<button class="die-remove" data-remove-type="${t}" aria-label="Usuń ${t}" title="Usuń ${t}">−</button>`
        : '';
      return `<span class="die-chip"><button class="die-btn" data-type="${t}" aria-label="Dodaj ${t}">${t}${c ? `<span class="badge">${c}</span>` : ''}</button>${removeBtn}</span>`;
    }).join('');
    poolBar.querySelectorAll('.die-btn').forEach(btn => {
      const type = btn.dataset.type;
      btn.addEventListener('click', () => handlers.onAddDie(type));
      btn.addEventListener('contextmenu', e => {
        e.preventDefault();
        handlers.onRemoveDie(type);
      });
    });
    poolBar.querySelectorAll('.die-remove').forEach(btn => {
      const type = btn.dataset.removeType;
      btn.addEventListener('click', () => handlers.onRemoveDie(type));
    });
    measureLayout();
  }

  function renderResult(text, outcome = '') {
    resultEl.className = outcome ? `result-pill ${outcome}` : 'result-pill';
    resultEl.textContent = text;
  }

  function announceResult(text) {
    if (!announcer) return;
    announcer.textContent = '';
    // Clearing before setting ensures screen readers re-announce identical consecutive rolls.
    win.requestAnimationFrame(() => {
      announcer.textContent = text;
    });
  }

  function renderCockedRoll(pending) {
    if (!pending) {
      rerollCockedBtn.hidden = true;
      return;
    }
    const count = pending.dieIds.length;
    rerollCockedBtn.textContent = count === 1
      ? `🔄 Ponów ${pending.dice[0].type}`
      : `🔄 Ponów przechylone (${count})`;
    rerollCockedBtn.hidden = false;
    measureLayout();
  }

  function renderSwipePreview(preview) {
    if (!preview || preview.speed <= 0) {
      swipeSvg.setAttribute('hidden', '');
      return;
    }
    const { startX, startY, endX, endY, normalizedStrength } = preview;
    const dx = endX - startX;
    const dy = endY - startY;
    const len = Math.hypot(dx, dy);
    if (len < 6) {
      swipeSvg.setAttribute('hidden', '');
      return;
    }
    const ux = dx / len;
    const uy = dy / len;
    const headLen = 14 + normalizedStrength * 8;
    const headHalfW = 7 + normalizedStrength * 4;
    const baseX = endX - ux * headLen;
    const baseY = endY - uy * headLen;
    const px = -uy;
    const py = ux;

    swipeOrigin.setAttribute('cx', startX.toFixed(1));
    swipeOrigin.setAttribute('cy', startY.toFixed(1));
    swipeShaft.setAttribute('x1', startX.toFixed(1));
    swipeShaft.setAttribute('y1', startY.toFixed(1));
    swipeShaft.setAttribute('x2', baseX.toFixed(1));
    swipeShaft.setAttribute('y2', baseY.toFixed(1));
    swipeShaft.style.strokeWidth = (3 + normalizedStrength * 4).toFixed(1);
    swipeHead.setAttribute(
      'points',
      `${endX.toFixed(1)},${endY.toFixed(1)} ${(baseX + px * headHalfW).toFixed(1)},${(baseY + py * headHalfW).toFixed(1)} ${(baseX - px * headHalfW).toFixed(1)},${(baseY - py * headHalfW).toFixed(1)}`
    );
    swipeSvg.removeAttribute('hidden');
  }

  function renderHistory(entries) {
    historyList.innerHTML = entries.map(h =>
      `<li><div class="h-top"><span>${h.notation}</span><span>= ${h.total}</span></div><div class="h-sub">${h.detail}</div></li>`
    ).join('');
  }

  function renderModifier(value) {
    modifierLabel.textContent = `Mod: ${formatModifier(value)}`;
  }

  function renderFireStats({ burnPct, charPct, holePct, maxTempC }) {
    burnStat.textContent = `${(burnPct * 100).toFixed(1)}%`;
    damageStat.textContent = `${(charPct * 100).toFixed(1)}%`;
    holeStat.textContent = `${(holePct * 100).toFixed(1)}%`;
    tempStat.textContent = `${maxTempC}°C`;
  }

  function renderTelemetry({ mass, restitution, friction }) {
    telMass.textContent = mass;
    telRest.textContent = restitution;
    telFric.textContent = friction;
  }

  function renderMute(muted) {
    muteBtn.textContent = muted ? '🔇' : '🔊';
  }

  for (const [id, handler] of [
    ['btnTorch', handlers.onToggleTorch],
    ['btnFlamingRoll', handlers.onToggleFlamingRoll],
    ['btnFlir', handlers.onToggleThermalView],
    ['togWind', handlers.onToggleWind],
    ['togRain', handlers.onToggleRain],
    ['togSand', handlers.onToggleSand],
    ['btnRing', handlers.onToggleRing],
  ]) {
    const button = doc.getElementById(id);
    button.addEventListener('click', () => {
      renderToggle(button, handler());
    });
  }

  doc.getElementById('btnResetTable').addEventListener('click', handlers.onResetFire);
  resetCameraBtn.addEventListener('click', () => handlers.onResetCamera?.());
  panelToggle.addEventListener('click', () => setPanelOpen(!panelOpen));
  panelClose.addEventListener('click', () => setPanelOpen(false));
  reduceMotionBtn.addEventListener('click', () => applyReducedMotion(!reducedMotion));
  rerollCockedBtn.addEventListener('click', () => handlers.onRerollCocked?.());

  const skinButtons = doc.querySelectorAll('#skinBtns button');
  skinButtons.forEach(button => button.addEventListener('click', () => {
    if (!handlers.onSelectSkin(button.dataset.skin)) return;
    skinButtons.forEach(x => x.classList.remove('active'));
    button.classList.add('active');
  }));

  const matButtons = doc.querySelectorAll('#matBtns button');
  matButtons.forEach(button => button.addEventListener('click', () => {
    handlers.onSelectMaterial(button.dataset.mat);
  }));

  doc.getElementById('btnRoll').addEventListener('click', () => handlers.onRoll());
  doc.getElementById('btnShake').addEventListener('click', () => handlers.onShake());
  doc.getElementById('btnClear').addEventListener('click', () => handlers.onClearPool());
  muteBtn.addEventListener('click', () => renderMute(handlers.onToggleMute()));

  historyToggle.addEventListener('click', () => {
    const collapsed = historyBox.classList.toggle('collapsed');
    historyBox.inert = collapsed;
    historyToggle.setAttribute('aria-expanded', String(!collapsed));
  });

  doc.getElementById('modPlus').addEventListener('click', () => handlers.onChangeModifier(1));
  doc.getElementById('modMinus').addEventListener('click', () => handlers.onChangeModifier(-1));

  doc.querySelectorAll('[data-preset]').forEach(btn => {
    btn.addEventListener('click', () => handlers.onSelectPreset(btn.dataset.preset));
  });

  win.addEventListener('keydown', e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target;
    if (target?.closest?.(INTERACTIVE_SELECTOR)) return;
    const inSceneContext = target === doc.body
      || target === doc.documentElement
      || target?.tagName === 'CANVAS';
    if (!inSceneContext) return;
    if (e.code === 'Space') {
      e.preventDefault();
      handlers.onRoll();
    } else if (e.code === 'KeyW') {
      handlers.onShake();
    }
  });

  win.addEventListener('resize', () => {
    handlers.onResize(win.innerWidth, win.innerHeight);
    syncViewportLayout();
  });
  win.addEventListener('orientationchange', () => {
    handlers.onResize(win.innerWidth, win.innerHeight);
    syncViewportLayout();
  });

  if (typeof win.ResizeObserver === 'function') {
    const observer = new win.ResizeObserver(() => measureLayout());
    observer.observe(hudTop);
    observer.observe(hudBottom);
  }

  // Apply initial responsive drawer state and reduced-motion preference.
  setPanelOpen(panelOpen, { notify: false });
  applyReducedMotion(reducedMotion);
  measureLayout();

  return {
    renderPool,
    renderResult,
    announceResult,
    renderCockedRoll,
    renderSwipePreview,
    renderHistory,
    renderModifier,
    renderFireStats,
    renderLostDice(count) { lostStat.textContent = String(count); },
    renderSurfaceStats(volume, islands, punches) {
      sandStat.textContent = `${Math.min(100, Math.round(volume * 100))}%`;
      islandStat.textContent = String(islands);
      punchStat.textContent = String(punches);
    },
    renderSand(active) { renderToggle(doc.getElementById('togSand'), active); },
    renderRing(active, available) {
      const button = doc.getElementById('btnRing');
      renderToggle(button, active);
      button.disabled = !available;
    },
    renderMaterial(material) {
      matButtons.forEach(button => button.classList.toggle('active', button.dataset.mat === material));
      renderToggle(doc.querySelector('[data-preset="sand-demo"]'), material === 'sand-demo');
    },
    setPanelOpen,
    measureLayout,
    getSafeRect() { return { ...safeRect }; },
    isReducedMotion() { return reducedMotion; },
    renderTelemetry,
    renderMute,
  };
}
