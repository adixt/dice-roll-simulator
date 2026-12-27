import { DICE_TYPES } from '../dice.js';
import { formatModifier } from '../roll-result.js';

export function createHudController(doc, win, handlers) {
  const poolBar = doc.getElementById('poolBar');
  const resultEl = doc.getElementById('result');
  const historyList = doc.getElementById('historyList');
  const historyToggle = doc.getElementById('btnHistToggle');
  const historyBox = doc.getElementById('historyBox');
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

  function renderPool(pool) {
    poolBar.innerHTML = DICE_TYPES.map(t => {
      const c = pool[t] || 0;
      return `<button class="die-btn" data-type="${t}">${t}${c ? `<span class="badge">${c}</span>` : ''}</button>`;
    }).join('');
    poolBar.querySelectorAll('.die-btn').forEach(btn => {
      const type = btn.dataset.type;
      btn.addEventListener('click', () => handlers.onAddDie(type));
      btn.addEventListener('contextmenu', e => {
        e.preventDefault();
        handlers.onRemoveDie(type);
      });
    });
  }

  function renderResult(text, outcome = '') {
    resultEl.className = outcome ? `result-pill ${outcome}` : 'result-pill';
    resultEl.textContent = text;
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

  function renderToggle(button, active) {
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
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
    if (e.code === 'Space') {
      e.preventDefault();
      handlers.onRoll();
    }
    if (e.code === 'KeyW') handlers.onShake();
  });

  win.addEventListener('resize', () => handlers.onResize(win.innerWidth, win.innerHeight));

  return {
    renderPool,
    renderResult,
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
    renderTelemetry,
    renderMute,
  };
}
