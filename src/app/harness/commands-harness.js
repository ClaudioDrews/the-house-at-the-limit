// src/app/harness/commands-harness.js
// The commands about the session itself: the status, the registry, the activity, the errors,
// eval and the permission for model calls.

import { App } from '../app.js';
import { H } from './core.js';

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

H.def('harness.status', 'Everything the harness needs to know: who drives, whether the user holds the house, whether model calls are allowed, the page, the world, the inhabitants, who is waited for, the last commands and what the user did since the last status.', {}, () => H.status(), { writes: false });
H.def('harness.commands', 'The registry: every command with its arguments.', {}, () => H.commands(), { writes: false });
H.def('harness.activity', 'The last commands the harness ran, newest last.', { n: ['number', false, 20, 'how many (1-200)'] }, a => H.activity(a.n), { writes: false });
H.def('harness.user-actions', 'The last actions of the user, newest last. Reading them here does not mark them as seen; harness.status does.', { n: ['number', false, 20, 'how many (1-200)'] }, a => H.userActions(a.n), { writes: false });
H.def('harness.errors', 'The errors of the page since it was loaded (uncaught errors, unhandled rejections, console.error).', { clear: ['boolean', false, false, 'empty the list after reading it'] }, a => H.pageErrors(a.clear), { writes: false });
H.def('harness.attach', 'Declare that a harness drives this page: the strip shows its name. The window transport sends it when the window opens.', { who: ['string', true, null, 'the name shown in the strip'] }, (a, ctx) => { H.attach(a.who, ctx.via); return H.status().harness; }, { writes: false });
H.def('harness.detach', 'Declare that the harness is done with this page: the strip goes away.', {}, () => { H.detach(); return H.status().harness; }, { writes: false });
H.def('harness.allow-paid', 'Allow or revoke model calls at a remote provider for this session. The harness asks the user first; the user can revoke it in the strip.', { on: ['boolean', true, null, 'true to allow, false to revoke'] }, a => { H.state.allowPaid = !!a.on; H.emit('allowPaid', H.state.allowPaid); return { allowPaid: H.state.allowPaid }; }, { writes: false });
// A hold of the user (STOP & HOLD in the strip, the pause of the run) is theirs to lift: the harness neither
// takes it over nor releases it.
const userHolds = () => H.state.held && H.state.heldBy !== 'harness'
  ? H.fail('held_by_user', 'the user holds the house (' + H.state.heldReason + '): only they release it (RELEASE in the strip, or RUN again)')
  : null;

H.def('harness.hold', 'Stop the simulation and hold the house: until it is released the harness may only read. The user does the same with STOP & HOLD in the strip, or by pausing the run; a hold of the user is theirs to lift (RELEASE in the strip, or RUN again). Refused while the user holds.', { reason: ['string', false, 'the harness stopped the simulation', 'why the house is held'] }, a => { const held = userHolds(); if (held) throw held; H.hold(a.reason, 'harness'); return H.status().harness; }, { writes: false });
H.def('harness.release', 'Release the hold the harness placed with harness.hold: the harness may drive the house again. A hold of the user is lifted by the user alone.', {}, () => { const held = userHolds(); if (held) throw held; H.release(); return H.status().harness; }, { writes: false });
H.def('harness.input', 'Declare the real input that follows as coming from the harness, not the user\'s: the next real click or key press that reaches the page within 1.5 s, with what belongs to that same gesture (a change it makes, and the click an Enter or a Space makes on a button or a box). A RUN/PAUSE the harness presses is its own, not a hold of the user. Typing (kind type) makes neither a click nor a key press, and declares nothing. Whatever the user does afterwards is theirs, however soon. Returns true.', { kind: ['string', false, 'input', 'click, key or type'] }, a => H.input(a.kind), { writes: false });
H.def('harness.eval', 'Run JavaScript in the page: an expression, or statements with an explicit return. app is the application, HL the engine API, harness this API. The result is JSON and a key-shaped string is redacted. It is not guarded: neither by the permission for model calls nor by what the commands refuse (the character of the user included).', { code: ['string', true, null, 'the code'] }, async a => {
  let fn;
  try { fn = new AsyncFunction('app', 'HL', 'harness', 'return (\n' + a.code + '\n);'); }
  catch (e) { fn = new AsyncFunction('app', 'HL', 'harness', a.code); }
  const out = await fn(App, window.HL, H);
  return out === undefined ? null : out;
});
