// Just enough CSV: commas, quotes, and doubled quotes inside quotes.
export function parseCsv(text) {
  const rows = [[]];
  let [cell, quoted] = ['', false];
  const next = () => { rows.at(-1).push(cell); cell = ''; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') next();
    else if (c === '\n') { next(); rows.push([]); } else if (c !== '\r') cell += c;
  }
  if (cell || rows.at(-1).length) next();
  const [head, ...rest] = rows.filter((r) => r.length > 1);
  return rest.map((r) => Object.fromEntries(head.map((name, i) => [name, r[i] ?? ''])));
}
