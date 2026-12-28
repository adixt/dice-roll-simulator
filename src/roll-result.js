export function formatModifier(value) {
  return value >= 0 ? `+${value}` : String(value);
}

export function summarizeRoll(results, modifier) {
  const modText = modifier === 0 ? '' : formatModifier(modifier);
  const tens = results.find(die => die.type === 'K%');
  const units = results.find(die => die.type === 'K10');
  const surviving = results.filter(die => !die.lost);
  const lost = results.length - surviving.length;
  const abyss = lost ? `🕳️ PRZEPAŚĆ (${lost})` : '';
  const isPercentile = results.length === 2 && tens && units && lost === 0;
  const counts = new Map();
  for (const { type } of results) counts.set(type, (counts.get(type) ?? 0) + 1);
  const notation = Array.from(counts, ([type, count]) => `${count}${type}`).join('+') + modText;
  const detail = results.map(({ type, label, lost }) => `${type}:${lost ? '🕳️' : label}`).join(', ');

  if (isPercentile) {
    const base = (tens.num + units.num) || 100;
    const total = base + modifier;
    const adjustment = modText ? ` → ${base}${modText}` : '';
    const display = `K100: ${total} (${tens.label}+${units.num}${adjustment})`;
    return { display, outcome: '', criticalHits: [], entry: { notation, total, detail } };
  }

  if (lost && !surviving.length) {
    return { display: abyss, outcome: '', criticalHits: [], entry: { notation, total: '—', detail } };
  }

  const sum = surviving.reduce((total, die) => total + die.num, 0);
  const total = sum + modifier;
  const criticalHits = surviving.filter(die => die.type === 'K20' && die.num === 20);
  let display = `Suma: ${total}${modText ? ` (${sum}${modText})` : ''}`;
  let outcome = '';
  if (criticalHits.length) {
    display += ' ★ KRYTYK!';
    outcome = 'crit';
  } else if (surviving.some(die => die.type === 'K20' && die.num === 1)) {
    display += ' 💀 PECH!';
    outcome = 'fumble';
  }
  if (lost) display += ` • ${abyss}`;
  return { display, outcome, criticalHits, entry: { notation, total, detail } };
}

export function recordRoll(history, entry) {
  history.unshift(entry);
  if (history.length > 10) history.pop();
}

export function formatPostRollStatus(closedRoll, postRollLost, totalLost) {
  if (closedRoll && postRollLost > 0) {
    return `${closedRoll.display} • po rzucie spadło: ${postRollLost}`;
  }
  if (!closedRoll && totalLost > 0) {
    return `Stan stołu: 🕳️ PRZEPAŚĆ (${totalLost})`;
  }
  return closedRoll?.display ?? 'Wynik: —';
}

export function formatCockedStatus(ambiguousDice, baseDisplay = '') {
  const types = ambiguousDice.map(die => die.type).join(', ');
  if (baseDisplay) {
    const label = ambiguousDice.length === 1 ? 'przechylona' : 'przechylone';
    return `${baseDisplay} • ⚠️ ${label} (${types})`;
  }
  if (ambiguousDice.length === 1) {
    return `Kość przechylona (${ambiguousDice[0].type}) — ponów rzut`;
  }
  return `Przechylone kości (${ambiguousDice.length}: ${types}) — ponów rzut`;
}

