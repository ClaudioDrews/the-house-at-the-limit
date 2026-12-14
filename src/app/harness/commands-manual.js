// src/app/harness/commands-manual.js
// The commands of the manual dialog: the turn that waits for a reply, the chips, the reply box,
// SEND, WAIT, COPY, PUT ASIDE and ANSWER. A character of the user is answered by the user alone.

import { App } from '../app.js';
import { parseDecision } from '../api.js';
import { $ } from '../util/dom.js';
import { H } from './core.js';

function turn() {
  const q = App.st.manualQ[0];
  if (!q) throw H.fail('refused', 'no turn is waiting for a manual reply');
  return q;
}
function notHuman(q) {
  if (H.humanIds().indexOf(q.agent.id) >= 0) throw H.fail('refused', q.agent.name + ' is the character of the user: only they answer for it');
}
function chipEls() { return [...document.querySelectorAll('#mChips .chip')]; }

H.def('manual.queue', 'The turns waiting for a manual reply, in the order they are served.', {}, () => H.waitingList(), { writes: false });

H.def('manual.current', 'What the manual dialog shows for the turn it is waiting for: the system prompt, the observation as the inhabitant receives it, the reply in the box and the chips offered.', {}, () => {
  const q = turn();
  return { agent: q.agent.id, name: q.agent.name, tick: q.obs.tick, human: H.humanIds().indexOf(q.agent.id) >= 0, system: q.sys, observation: q.view, response: $('#mResp').value, chips: chipEls().map(c => c.dataset.chip) };
}, { writes: false });

H.def('manual.chip', 'Pick a chip of the manual dialog: it fills the reply box with that action.', { name: ['string', true, null, 'the chip (manual.current lists them)'] }, a => {
  turn();
  const el = chipEls().find(c => c.dataset.chip === a.name);
  if (!el) throw H.fail('bad_args', 'unknown chip: ' + a.name + ' (the chips: ' + chipEls().map(c => c.dataset.chip).join(', ') + ')');
  const on = $('#mChips').onclick;
  if (typeof on !== 'function') throw H.fail('failed', 'the dialog is not open');
  on({ target: el });
  return { chip: a.name, response: $('#mResp').value };
});

H.def('manual.set-response', 'Write the reply box of the manual dialog. It is not sent: manual.answer does that.', { text: ['string', true, null, 'the reply, as JSON'] }, a => { turn(); $('#mResp').value = a.text; return { response: $('#mResp').value }; });

H.def('manual.answer', 'SEND: answer the turn the dialog is waiting for. With decision, that decision is sent; with text, that text is parsed as the reply box is; with neither, what the box holds is sent. It is refused for the character of the user.', { decision: ['json', false, null, 'the decision: { "think": "...", "action": { "do": "look" } }'], text: ['string', false, null, 'the same, as JSON text'] }, a => {
  const q = turn();
  notHuman(q);
  let d = a.decision;
  if (d == null) {
    const text = a.text != null ? a.text : $('#mResp').value;
    try { d = parseDecision(text); }
    catch (e) { $('#mErr').textContent = e.message; throw H.fail('bad_args', 'the reply is not a valid decision: ' + e.message); }
  }
  $('#mErr').textContent = '';
  App.finishManual(d);
  return { answered: q.agent.id, name: q.agent.name, tick: q.obs.tick, waiting: H.waitingList() };
});

H.def('manual.wait', 'WAIT: answer the turn the dialog is waiting for with a wait. It is refused for the character of the user.', {}, () => {
  const q = turn();
  notHuman(q);
  App.finishManual({ think: '(manual: wait)', action: { do: 'wait' } });
  return { answered: q.agent.id, name: q.agent.name, tick: q.obs.tick, waiting: H.waitingList() };
});

H.def('manual.copy', 'COPY FULL PROMPT: the text the button copies — the system prompt and the observation of the turn the dialog is waiting for.', {}, () => {
  const q = turn();
  return { agent: q.agent.id, tick: q.obs.tick, text: q.sys + '\n\nOBSERVATION:\n' + JSON.stringify(q.view) };
}, { writes: false });

H.def('manual.aside', 'PUT ASIDE: put the dialog aside; the tick keeps waiting and the tabs can be used.', {}, () => { turn(); $('#modal').classList.add('aside'); return { aside: true }; });
H.def('manual.resume', 'ANSWER: bring the dialog back.', {}, () => { turn(); $('#modal').classList.remove('aside'); return { aside: false }; });

H.cover('manual', [
  ['#mCopy', 'manual.copy'], ['#mChips .chip[data-chip]', 'manual.chip'], ['#mResp', 'manual.set-response'],
  ['#mSend', 'manual.answer'], ['#mWait', 'manual.wait'], ['#mAside', 'manual.aside'], ['#mResume', 'manual.resume'],
  ['#modal details > summary', 'manual.current', 'a native toggle (no command opens it): the command returns what it shows'],
]);
