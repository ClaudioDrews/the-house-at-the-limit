// src/app/harness/commands-log.js
// The commands of the LOG tab: the filters, the options of the log bar, the lines it shows and
// what a decision opens.

import { App } from '../app.js';
import { $, pad } from '../util/dom.js';
import { H } from './core.js';

function chips() {
  return Object.values(App.E.w.agents).map(a => ({ id: a.id, name: a.name, hidden: App.st.hide.has(a.id) }))
    .concat([{ id: '__world', name: 'world', hidden: App.st.hide.has('__world') }]);
}

H.def('log.filters', 'The chips of the log bar: every inhabitant and the world, and which of them are hidden.', {}, () => ({ hidden: [...App.st.hide], chips: chips() }), { writes: false });

H.def('log.filter', 'Show or hide the lines of one inhabitant, or of the world, in the log (a chip of the log bar).', { agent: ['string', true, null, 'an inhabitant id, or "__world"'], on: ['boolean', true, null, 'true to show its lines, false to hide them'] }, a => {
  const ids = chips().map(c => c.id);
  if (ids.indexOf(a.agent) < 0) throw H.fail('bad_args', 'unknown filter: ' + a.agent + ' (the chips: ' + ids.join(', ') + ')');
  if (a.on) App.st.hide.delete(a.agent); else App.st.hide.add(a.agent);
  App.renderFilters(); App.applyFilters();
  return { hidden: [...App.st.hide], chips: chips() };
});

const option = (name, key, title) => H.def(name, title, { on: ['boolean', true, null, 'true to turn it on, false to turn it off'] }, a => { App.setLogOpt(key, a.on); return { [key]: !!App.st[key] }; });
option('log.prompts', 'showPrompts', 'Expand prompts: open the prompt and the response under every decision (the log bar, SETTINGS).');
option('log.rules', 'showRules', 'Show the rules that fired (the log bar, SETTINGS).');
option('log.auto', 'auto', 'Autoscroll: follow the last line of the log (the log bar, SETTINGS).');

H.def('log.clear', 'Clear the screen of the log (the data is kept).', {}, () => { $('#log').innerHTML = ''; App.st.lastTick = -1; return { cleared: true }; });

H.def('log.lines', 'The lines the log shows, oldest first: the last n, or the last n of one inhabitant. Hidden lines are left out unless hidden is true.', { n: ['number', false, 50, 'how many lines (1-900)'], agent: ['string', false, null, 'only the lines of this inhabitant'], hidden: ['boolean', false, false, 'include the lines the filters hide'] }, a => {
  const n = Math.max(1, Math.min(900, Math.floor(a.n))), out = [], kids = [...$('#log').children];
  for (let i = kids.length - 1; i >= 0 && out.length < n; i--) {
    const el = kids[i];
    if (a.agent && el.dataset.agent !== a.agent) continue;
    if (!a.hidden && el.style.display === 'none') continue;
    out.push({ agent: el.dataset.agent || null, kind: el.className, text: String(el.textContent || '').replace(/\s+/g, ' ').trim() });
  }
  return out.reverse();
}, { writes: false });

H.def('log.detail', 'What a decision of the log opens: the prompt and the response of a model, or the observation and the decision of a bot. The line is opened in the log when it is still on screen.', { tick: ['number', true, null, 'the tick of the decision'], agent: ['string', true, null, 'the inhabitant'], open: ['boolean', false, true, 'open the line in the log'] }, a => {
  const d = [...(App.E.log.decisions || [])].reverse().find(x => x.tick === a.tick && x.agent === a.agent);
  if (!d) throw H.fail('refused', 'no decision of ' + a.agent + ' at tick ' + a.tick);
  let opened = false;
  if (a.open) {
    const want = 't' + pad(a.tick);
    for (const el of [...$('#log').children].reverse()) {
      if (el.dataset.agent !== a.agent || !el.classList.contains('ln')) continue;
      const t = el.querySelector('.t');
      if (!t || t.textContent !== want) continue;
      const det = el.querySelector('details');
      if (det) {
        det.open = true;
        const pre = det.querySelector('pre');
        if (pre && !pre.textContent) pre.textContent = App.promptDetail(d);
        opened = true;
      }
      break;
    }
  }
  return { tick: d.tick, agent: d.agent, name: d.name, controller: d.controller, model: d.model, status: d.status, action: d.action, result: d.result, error: d.error || null, opened, detail: App.promptDetail(d) };
});

H.cover('log', [
  ['#logFilters .chip[data-f]', 'log.filter'],
  ['#optPrompts', 'log.prompts'], ['#optRules', 'log.rules'], ['#optAuto', 'log.auto'],
  ['#btnClearView', 'log.clear'],
  ['#log details', 'log.detail'],
  ['#log details > summary', 'log.detail', 'the toggle of a decision line: the command opens the line and returns what it shows'],
]);
