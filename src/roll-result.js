export function formatModifier(value) {
  return value >= 0 ? `+${value}` : String(value);
}

export function summarizeRoll(results, modifier) {
  const modText = modifier === 0 ? '' : formatModifier(modifier);
  const tens = results.find(die => die.type === 'K%');
  const units = results.find(die => die.type === 'K10');
  const isPercentile = results.length === 2 && tens && units;
  const counts = new Map();
  for (const { type } of results) counts.set(type, (counts.get(type) ?? 0) + 1);
  const notation = Array.from(counts, ([type, count]) => `${count}${type}`).join('+') + modText;
  const detail = results.map(({ type, label }) => `${type}:${label}`).join(', ');

  if (isPercentile) {
    const base = (tens.num + units.num) || 100;
    const total = base + modifier;
    const adjustment = modText ? ` → ${base}${modText}` : '';
    const display = `K100: ${total} (${tens.label}+${units.num}${adjustment})`;
    return { display, outcome: '', criticalHits: [], entry: { notation, total, detail } };
  }

  const sum = results.reduce((total, die) => total + die.num, 0);
  const total = sum + modifier;
  const criticalHits = results.filter(die => die.type === 'K20' && die.num === 20);
  let display = `Suma: ${total}${modText ? ` (${sum}${modText})` : ''}`;
  let outcome = '';
  if (criticalHits.length) {
    display += ' ★ KRYTYK!';
    outcome = 'crit';
  } else if (results.some(die => die.type === 'K20' && die.num === 1)) {
    display += ' 💀 PECH!';
    outcome = 'fumble';
  }
  return { display, outcome, criticalHits, entry: { notation, total, detail } };
}

export function recordRoll(history, entry) {
  history.unshift(entry);
  if (history.length > 10) history.pop();
}
