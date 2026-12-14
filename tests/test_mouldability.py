#!/usr/bin/env python3
"""
Mouldability (Phase 1, item 6). The engine is a suite, not a policy: what a world may do is
declared by the world, and the engine only applies it. This suite checks the properties the
rest of the instrument relies on:

  A. patching: every operation, its failure, and the transaction around them
  B. the semantic linter: what it reports, and that it never throws and never blocks a load
  C. the expression and effect language under fuzz: malformed input is rejected, never a crash
  D. snapshot round trip: any state reloads and plays the same future
  E. a world that declares nothing is unrestricted; a world that declares limits is limited
  F. the names of Object.prototype are not rooms, verbs, presets or anything else
  G. immersion: every path that sends an observation to an agent sends the same agent-facing view
  H. spatial truth: the layout, the image of the vision architecture and the map use the same cells
  I. no drift: a world that uses none of the new fields gets the prompt and the warnings it got before
  J. controller architecture limits: the engine keeps no ceiling, a controller declares what it needs,
     and the built-in worlds declare the values the engine used to impose
  K. the declarations the engine needs or warns about (the vision frame, the ceilings left undeclared),
     the ceilings that used to be the engine's, and the behaviour hash

Usage: python3 tests/test_mouldability.py [<path-to-html>]
"""
import json
import pathlib
import random
import sys

from playwright.sync_api import sync_playwright

from browser import launch  # noqa: E402  (HOUSE_HEADED=1 shows the window)

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
SRC = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else (ROOT / 'index.html')
RESULTS = []


def check(name, ok, detail=''):
    RESULTS.append({'name': name, 'ok': bool(ok), 'detail': str(detail)})
    print(('PASS  ' if ok else 'FAIL  ') + name + (('  ::  ' + str(detail)) if detail != '' else ''), flush=True)


def jd(obj, n=300):
    return json.dumps(obj, ensure_ascii=False)[:n]


# ------------------------------------------------------------------ the page
SETUP = r"""
window.__m = (function () {
  const HL = window.HL;
  // Two rooms, one door, two agents, three objects, one rule: small enough to reason about.
  const base = (over) => {
    over = over || {};
    const s = {
      meta: { name: 'MOULD', seed: 11, spawn: 'r1' },
      rooms: [{ id: 'r1', name: 'One' }, { id: 'r2', name: 'Two' }],
      doors: [{ id: 'd1', a: 'r1', b: 'r2', state: 'open' }],
      entities: [
        { id: 'lamp', name: 'Lamp', room: 'r1', props: { on: false, weight: 2 } },
        { id: 'key', name: 'Key', room: 'r2', props: { takeable: true } },
        { id: 'note', name: 'Note', room: 'r1', text: 'hello' }
      ],
      agents: [{ id: 'a1', name: 'A', room: 'r1' }, { id: 'a2', name: 'B', room: 'r2' }],
      rules: [{ id: 'r_tick', on: 'tick', do: [{ inc: 'vars.ticks', by: 1 }] }],
      vars: { ticks: 0 }
    };
    if (over.single) { s.rooms = [s.rooms[0]]; s.doors = []; s.entities = [s.entities[0]]; s.agents = [s.agents[0]]; }
    if (over.meeting) s.meta.meeting = { rooms: ['r1', 'r2'] };
    if (over.meta) Object.assign(s.meta, over.meta);
    return s;
  };
  // Everything a patch may touch, as one string: the world, the logs, the sequence, the random
  // streams, the counters, the buffer of the running tick and the state hash.
  const finger = E => JSON.stringify({
    w: E.w, log: E.log, seq: E.seq, rng: E.rngStream.s,
    cache: Object.keys(E._rngCache || {}).sort().map(k => [k, E._rngCache[k].rng.s]),
    mutations: E.stateMutations || 0, budget: E.effectBudget || 0,
    tick: E.tickBuf ? { actors: E.tickBuf.actors.length, rules: E.tickBuf.rules.length } : null,
    hash: E.stateHash()
  });
  return { base, finger };
})();
"""

# One patch on a fresh world. A failure must leave the engine exactly as it was ("same").
ATTEMPT = r"""
(args) => {
  const HL = window.HL, M = window.__m;
  const E = new HL.Engine(M.base(args.over));
  const res = { pre_error: null };
  try {
    for (const p of (args.pre || [])) E.patch(p);
    const before = M.finger(E);
    try {
      const out = E.patch(args.patch);
      res.ok = true; res.out = out === undefined ? null : out; res.changed = M.finger(E) !== before;
    } catch (e) {
      res.ok = false; res.message = String(e && e.message || e); res.error_name = e && e.name; res.same = M.finger(E) === before;
    }
    res.probe = args.probe ? new Function('E', 'out', 'return (' + args.probe + ');')(E, res.out) : null;
  } catch (e) { res.pre_error = String(e && e.message || e); }
  return res;
}
"""

# name, patch, ok, out (success) | msg (failure), probe (JS over E and out), over, pre, changed
PATCH_CASES = [
    # ---- add_rule
    dict(name='add_rule: the rule is added and recorded', ok=True, out='r_new',
         patch={'op': 'add_rule', 'rule': {'id': 'r_new', 'on': 'use', 'do': [{'msg': 'used'}]}},
         probe="E.allRules().some(r => r.id === 'r_new' && r.author === 'observer') && E.log.events.some(e => e.type === 'rule_added' && e.rule === 'r_new')"),
    dict(name='add_rule: scope puts the rule on the object', ok=True, out='r_lamp',
         patch={'op': 'add_rule', 'rule': {'id': 'r_lamp', 'on': 'use', 'do': []}, 'scope': 'lamp'},
         probe="E.w.entities.lamp.rules.some(r => r.id === 'r_lamp') && E.w.rules.length === 1"),
    dict(name='add_rule: the operation is inferred from "rule"', ok=True, out='r_inf',
         patch={'rule': {'id': 'r_inf', 'on': 'tick', 'do': []}},
         probe="E.allRules().some(r => r.id === 'r_inf')"),
    dict(name='add_rule: a rule without "on" fails', ok=False, msg='missing "on"',
         patch={'op': 'add_rule', 'rule': {'do': [{'msg': 'x'}]}}),
    dict(name='add_rule: an effect the engine cannot run fails', ok=False, msg='unknown effect',
         patch={'op': 'add_rule', 'rule': {'on': 'use', 'do': [{'nope': 1}]}}),
    dict(name='add_rule: an unknown scope fails', ok=False, msg='scope does not exist: ghost',
         patch={'op': 'add_rule', 'rule': {'on': 'use', 'do': []}, 'scope': 'ghost'}),
    # ---- add_entity
    dict(name='add_entity: the object appears in the room', ok=True, out='box',
         patch={'op': 'add_entity', 'entity': {'id': 'box', 'name': 'Box', 'room': 'r1', 'props': {'a': 1}}},
         probe="E.w.entities.box.room === 'r1' && E.w.entities.box.props.a === 1 && E.log.events.some(e => e.type === 'spawn' && e.target === 'box' && e.by === 'patch')"),
    dict(name='add_entity: without a room it starts in the spawn room', ok=True, out='loose',
         patch={'op': 'add_entity', 'entity': {'name': 'Loose'}},
         probe="E.w.entities.loose.room === 'r1'"),
    dict(name='add_entity: an id that exists is made unique', ok=True, out='lamp_2',
         patch={'op': 'add_entity', 'entity': {'id': 'lamp', 'name': 'Lamp Two', 'room': 'r2'}},
         probe="E.w.entities.lamp_2.room === 'r2' && E.w.entities.lamp.room === 'r1'"),
    dict(name='add_entity: an id that is a name of Object.prototype is made unique', ok=True, out='constructor_2',
         patch={'op': 'add_entity', 'entity': {'id': 'constructor', 'name': 'C', 'room': 'r1'}},
         probe="E.get('constructor') === null && E.w.entities.constructor_2.room === 'r1'"),
    dict(name='add_entity: an unknown room fails', ok=False, msg='room does not exist: nope',
         patch={'op': 'add_entity', 'entity': {'id': 'box', 'name': 'Box', 'room': 'nope'}}),
    dict(name='add_entity: rules the engine cannot run fail', ok=False, msg='missing "on"',
         patch={'op': 'add_entity', 'entity': {'id': 'box', 'name': 'Box', 'room': 'r1', 'rules': [{'do': []}]}}),
    # ---- modify_entity
    dict(name='modify_entity: name and props change, the other props stay', ok=True, out='lamp',
         patch={'op': 'modify_entity', 'id': 'lamp', 'changes': {'name': 'Big Lamp', 'props': {'on': True}}},
         probe="E.w.entities.lamp.name === 'Big Lamp' && E.w.entities.lamp.props.on === true && E.w.entities.lamp.props.weight === 2 && E.w.entities.lamp.room === 'r1'"),
    dict(name='modify_entity: room moves it', ok=True, out='lamp',
         patch={'op': 'modify_entity', 'id': 'lamp', 'changes': {'room': 'r2'}},
         probe="E.w.entities.lamp.room === 'r2' && E.w.entities.lamp.holder === null"),
    dict(name='modify_entity: holder puts it in a hand', ok=True, out='lamp',
         patch={'op': 'modify_entity', 'id': 'lamp', 'changes': {'holder': 'a1'}},
         probe="E.w.entities.lamp.holder === 'a1' && E.w.entities.lamp.room === null && E.inventory('a1').some(e => e.id === 'lamp')"),
    dict(name='modify_entity: holder null drops it where it is', ok=True, out='lamp',
         patch={'op': 'modify_entity', 'id': 'lamp', 'changes': {'holder': None}},
         probe="E.w.entities.lamp.holder === null && E.w.entities.lamp.room === 'r1'"),
    dict(name='modify_entity: the operation is inferred from "changes"', ok=True, out='lamp',
         patch={'id': 'lamp', 'changes': {'desc': 'bright'}},
         probe="E.w.entities.lamp.desc === 'bright'"),
    dict(name='modify_entity: an unknown id fails', ok=False, msg='no object with id ghost',
         patch={'op': 'modify_entity', 'id': 'ghost', 'changes': {'name': 'X'}}),
    dict(name='modify_entity: "changes" must be an object', ok=False, msg='needs "changes"',
         patch={'op': 'modify_entity', 'id': 'lamp', 'changes': 'name'}),
    dict(name='modify_entity: the id cannot be changed', ok=False, msg='the id cannot be changed',
         patch={'op': 'modify_entity', 'id': 'lamp', 'changes': {'id': 'lamp2'}}),
    dict(name='modify_entity: an unknown room fails', ok=False, msg='room does not exist: nope',
         patch={'op': 'modify_entity', 'id': 'lamp', 'changes': {'room': 'nope'}}),
    dict(name='modify_entity: an unknown holder fails', ok=False, msg='agent does not exist: ghost',
         patch={'op': 'modify_entity', 'id': 'lamp', 'changes': {'holder': 'ghost'}}),
    dict(name='modify_entity: rules the engine cannot run fail', ok=False, msg='unknown effect',
         patch={'op': 'modify_entity', 'id': 'lamp', 'changes': {'rules': [{'on': 'use', 'do': [{'bogus': 1}]}]}}),
    # ---- remove
    dict(name='remove: an object', ok=True, out=True, patch={'op': 'remove', 'id': 'lamp'}, probe="!E.w.entities.lamp"),
    dict(name='remove: a door', ok=True, out=True, patch={'op': 'remove', 'id': 'd1'}, probe="!E.w.doors.d1"),
    dict(name='remove: a rule', ok=True, out=True, patch={'op': 'remove', 'id': 'r_tick'}, probe="E.w.rules.length === 0"),
    dict(name='remove: an id that exists nowhere fails', ok=False, msg='nothing with id ghost', patch={'op': 'remove', 'id': 'ghost'}),
    dict(name='remove: an id that is a name of Object.prototype fails', ok=False, msg='nothing with id constructor', patch={'op': 'remove', 'id': 'constructor'}),
    # ---- add_room
    dict(name='add_room: the room is added', ok=True, out='r3',
         patch={'op': 'add_room', 'room': {'id': 'r3', 'name': 'Three', 'grid': [2, 0]}},
         probe="E.w.rooms.r3.name === 'Three' && E.log.events.some(e => e.type === 'room_added' && e.room === 'r3')"),
    dict(name='add_room: an id that exists fails', ok=False, msg='invalid or duplicate room.id',
         patch={'op': 'add_room', 'room': {'id': 'r1', 'name': 'Dup'}}),
    dict(name='add_room: an invalid id fails', ok=False, msg='invalid or duplicate room.id',
         patch={'op': 'add_room', 'room': {'id': '9bad', 'name': 'X'}}),
    dict(name='add_room: an id that is a name of Object.prototype fails', ok=False, msg='reserved room.id: toString',
         patch={'op': 'add_room', 'room': {'id': 'toString', 'name': 'X'}}),
    dict(name='add_room: rules the engine cannot run fail', ok=False, msg='missing "on"',
         patch={'op': 'add_room', 'room': {'id': 'r4', 'name': 'Four', 'rules': [{'do': []}]}}),
    # ---- remove_room
    dict(name='remove_room: agents, objects and doors go to moveTo', ok=True, out='r2',
         patch={'op': 'remove_room', 'id': 'r2', 'moveTo': 'r1'},
         probe="!E.w.rooms.r2 && !E.w.doors.d1 && E.w.agents.a2.room === 'r1' && E.w.entities.key.room === 'r1'"),
    dict(name='remove_room: without moveTo they go to the spawn room', ok=True, out='r2',
         patch={'op': 'remove_room', 'id': 'r2'},
         probe="E.w.agents.a2.room === 'r1' && E.w.entities.key.room === 'r1' && E.w.meta.spawn === 'r1'"),
    dict(name='remove_room: removing the spawn room moves the spawn', ok=True, out='r1',
         patch={'op': 'remove_room', 'id': 'r1'},
         probe="E.w.meta.spawn === 'r2' && E.w.agents.a1.room === 'r2' && E.w.entities.lamp.room === 'r2' && E.w.entities.note.room === 'r2'"),
    dict(name='remove_room: the room leaves meta.meeting.rooms', ok=True, out='r2', over={'meeting': True},
         patch={'op': 'remove_room', 'id': 'r2', 'moveTo': 'r1'},
         probe="E.w.meta.meeting.rooms.length === 1 && E.w.meta.meeting.rooms[0] === 'r1'"),
    dict(name='remove_room: an unknown room fails', ok=False, msg='no room with id ghost',
         patch={'op': 'remove_room', 'id': 'ghost'}),
    dict(name='remove_room: the last room cannot be removed', ok=False, msg='the last room cannot be removed', over={'single': True},
         patch={'op': 'remove_room', 'id': 'r1'}),
    dict(name='remove_room: moveTo cannot be the room itself', ok=False, msg='moveTo is the room being removed',
         patch={'op': 'remove_room', 'id': 'r1', 'moveTo': 'r1'}),
    dict(name='remove_room: an unknown moveTo fails', ok=False, msg='room does not exist: ghost',
         patch={'op': 'remove_room', 'id': 'r1', 'moveTo': 'ghost'}),
    # ---- add_door
    dict(name='add_door: the door is added', ok=True, out='d2',
         patch={'op': 'add_door', 'door': {'id': 'd2', 'a': 'r2', 'b': 'r1', 'state': 'closed'}},
         probe="E.w.doors.d2.state === 'closed' && E.log.events.some(e => e.type === 'door_added' && e.target === 'd2')"),
    dict(name='add_door: a room that does not exist fails', ok=False, msg='door: rooms a/b do not exist',
         patch={'op': 'add_door', 'door': {'id': 'd3', 'a': 'r1', 'b': 'ghost'}}),
    dict(name='add_door: an id that exists fails', ok=False, msg='invalid or duplicate door.id',
         patch={'op': 'add_door', 'door': {'id': 'd1', 'a': 'r1', 'b': 'r2'}}),
    dict(name='add_door: an id that is a name of Object.prototype fails', ok=False, msg='reserved door.id: __proto__',
         patch={'op': 'add_door', 'door': {'id': '__proto__', 'a': 'r1', 'b': 'r2'}}),
    # ---- add_recipe
    dict(name='add_recipe: the recipe is added', ok=True, out=True,
         patch={'op': 'add_recipe', 'recipe': {'a': 'key', 'b': 'lamp', 'result': {'id': 'torch', 'name': 'Torch'}}},
         probe="E.w.recipes.length === 1 && E.w.recipes[0].id === 'recipe0' && E.w.recipes[0].result.id === 'torch'"),
    dict(name='add_recipe: a recipe without a result fails', ok=False, msg='a recipe needs a, b and result',
         patch={'op': 'add_recipe', 'recipe': {'a': 'key'}}),
    # ---- add_agent
    dict(name='add_agent: the agent joins with a mind, and its key never enters the world', ok=True, out='a3',
         patch={'op': 'add_agent', 'agent': {'id': 'a3', 'name': 'C', 'room': 'r2', 'controller': {'type': 'llm', 'model': 'x', 'apiKey': 'sk-secret'}}},
         probe="E.w.agents.a3.room === 'r2' && !!E.w.minds.a3 && !('apiKey' in E.w.agents.a3.controller) && !JSON.stringify(E.w).includes('sk-secret') && !JSON.stringify(E.log).includes('sk-secret') && E.log.events.some(e => e.type === 'join' && e.actor === 'a3')"),
    dict(name='add_agent: the operation is inferred from "agent"', ok=True, out='a4',
         patch={'agent': {'id': 'a4', 'name': 'D'}},
         probe="E.w.agents.a4.room === 'r1' && E.log.events.some(e => e.type === 'join' && e.actor === 'a4')"),
    dict(name='add_agent: an id that exists fails', ok=False, msg='id already exists: a1',
         patch={'op': 'add_agent', 'agent': {'id': 'a1', 'name': 'Dup'}}),
    dict(name='add_agent: an id that is a name of Object.prototype fails', ok=False, msg='reserved agent id: constructor',
         patch={'op': 'add_agent', 'agent': {'id': 'constructor', 'name': 'G'}}),
    dict(name='add_agent: an unknown room fails', ok=False, msg='room does not exist: ghost',
         patch={'op': 'add_agent', 'agent': {'id': 'a5', 'name': 'E', 'room': 'ghost'}}),
    dict(name='add_agent: an invalid id fails', ok=False, msg='invalid agent id',
         patch={'op': 'add_agent', 'agent': {'id': '9bad', 'name': 'F'}}),
    dict(name='add_agent: "agent" must be an object', ok=False, msg='add_agent needs "agent"',
         patch={'op': 'add_agent', 'agent': 'a6'}),
    # ---- remove_agent
    dict(name='remove_agent: the agent, its mind and what it held go', ok=True, out='a2',
         pre=[{'op': 'modify_entity', 'id': 'key', 'changes': {'holder': 'a2'}}],
         patch={'op': 'remove_agent', 'id': 'a2'},
         probe="!E.w.agents.a2 && !E.w.minds.a2 && E.w.entities.key.holder === null && E.w.entities.key.room === 'r2' && E.log.events.some(e => e.type === 'quit' && e.actor === 'a2')"),
    dict(name='remove_agent: an unknown agent fails', ok=False, msg='no agent with id ghost',
         patch={'op': 'remove_agent', 'id': 'ghost'}),
    # ---- set
    dict(name='set: a variable is assigned as it is', ok=True, out=True,
         patch={'op': 'set', 'path': 'vars.cfg', 'value': {'a': [1, 2]}},
         probe="JSON.stringify(E.w.vars.cfg) === '{\"a\":[1,2]}'"),
    dict(name='set: scope makes self the object', ok=True, out=True,
         patch={'op': 'set', 'path': 'self.props.on', 'value': True, 'scope': 'lamp'},
         probe="E.w.entities.lamp.props.on === true"),
    dict(name='set: scope makes room the room of the object', ok=True, out=True,
         patch={'op': 'set', 'path': 'room.props.tag', 'value': 'x', 'scope': 'key'},
         probe="E.w.rooms.r2.props.tag === 'x' && !('tag' in E.w.rooms.r1.props)"),
    dict(name='set: $id reaches an object without a scope', ok=True, out=True,
         patch={'op': 'set', 'path': '$lamp.props.on', 'value': True},
         probe="E.w.entities.lamp.props.on === true"),
    dict(name='set: a path is required', ok=False, msg='set needs "path"', patch={'op': 'set', 'value': 1}),
    dict(name='set: an unknown scope fails', ok=False, msg='scope does not exist: ghost',
         patch={'op': 'set', 'path': 'self.props.on', 'value': True, 'scope': 'ghost'}),
    dict(name='set: a path that is not a member fails', ok=False, msg='invalid path "vars"',
         patch={'op': 'set', 'path': 'vars', 'value': 1}),
    dict(name='set: a forbidden key fails', ok=False, msg='forbidden key',
         patch={'op': 'set', 'path': 'vars.__proto__.x', 'value': 1}),
    dict(name='set: the id cannot be changed', ok=False, msg='the id cannot be changed',
         patch={'op': 'set', 'path': 'self.id', 'value': 'x', 'scope': 'lamp'}),
    dict(name='set: a path whose root does not exist fails', ok=False, msg='target does not exist',
         patch={'op': 'set', 'path': 'actor.name.x', 'value': 1}),
    # ---- effects
    dict(name='effects: they run in order', ok=True, out=True,
         patch={'op': 'effects', 'do': [{'set': 'vars.n', 'value': 2}, {'msg': 'hello', 'to': 'all'}]},
         probe="E.w.vars.n === 2 && E.log.personal.filter(p => p.text === 'hello').length === 2"),
    dict(name='effects: actor makes an agent act', ok=True, out=True,
         patch={'op': 'effects', 'actor': 'a1', 'do': [{'note': 'remember', 'to': 'actor'}]},
         probe="E.mind('a1').notes.some(n => n.text === 'remember')"),
    dict(name='effects: the operation is inferred from "do"', ok=True, out=True,
         patch={'do': [{'set': 'vars.q', 'value': 1}]},
         probe="E.w.vars.q === 1"),
    dict(name='effects: a list is required', ok=False, msg='"do" must be a list of effects',
         patch={'op': 'effects', 'do': {'set': 'vars.x', 'value': 1}}),
    dict(name='effects: an effect the engine cannot run fails', ok=False, msg='unknown effect',
         patch={'op': 'effects', 'do': [{'nope': 1}]}),
    dict(name='effects: an expression that does not compile fails', ok=False, msg='do[0].expr',
         patch={'op': 'effects', 'do': [{'set': 'vars.x', 'expr': '1 +'}]}),
    dict(name='effects: a failure at run time undoes what ran before it', ok=False, msg='invalid path "vars"',
         patch={'op': 'effects', 'do': [{'msg': 'hi', 'to': 'all'}, {'set': 'vars', 'value': 1}]}),
    dict(name='effects: a failure undoes the random draws that ran before it', ok=False, msg='invalid path "vars"',
         patch={'op': 'effects', 'do': [{'let': {'v': 'rand()'}}, {'set': 'vars', 'value': 1}]}),
    # ---- message
    dict(name='message: every agent perceives it', ok=True, out=True,
         patch={'op': 'message', 'to': 'all', 'text': 'notice'},
         probe="E.log.personal.filter(p => p.text === 'notice').length === 2"),
    dict(name='message: a room reaches the agents in it', ok=True, out=True,
         patch={'op': 'message', 'to': 'r2', 'text': 'room notice'},
         probe="E.log.personal.filter(p => p.text === 'room notice' && p.agent === 'a2').length === 1"),
    dict(name='message: an unknown recipient delivers nothing and is not a failure', ok=True, out=True,
         patch={'op': 'message', 'to': 'ghost', 'text': 'x'},
         probe="E.log.personal.length === 0"),
    # ---- what is not a patch
    dict(name='unknown: the operation is not one of them', ok=False, msg='unknown operation: frobnicate',
         patch={'op': 'frobnicate', 'id': 'x'}),
    dict(name='unknown: an object with no operation and no clue', ok=False, msg='unknown operation: null',
         patch={'id': 'x'}),
    dict(name='malformed: null', ok=False, msg='a patch must be an object or a list', patch=None),
    dict(name='malformed: a number', ok=False, msg='a patch must be an object or a list', patch=42),
    dict(name='malformed: a string', ok=False, msg='a patch must be an object or a list', patch='add_room'),
    dict(name='malformed: an empty list applies nothing', ok=True, out=[], changed=False, patch=[], probe='true'),
]

TRANSACTION = r"""
async () => {
  const HL = window.HL, M = window.__m, out = {};
  const mk = (over) => new HL.Engine(M.base(over));
  {   // 1. a list is applied in order and stops at the first failure
    const E = mk(); let message = '';
    try {
      E.patch([{ op: 'add_room', room: { id: 'r3', name: 'Three' } },
               { op: 'add_entity', entity: { id: 'crate', name: 'Crate', room: 'r3' } },
               { op: 'add_door', door: { id: 'd_bad', a: 'r3', b: 'ghost' } },
               { op: 'add_entity', entity: { id: 'never', name: 'Never', room: 'r3' } }]);
    } catch (e) { message = e.message; }
    out.list = { message, r3: !!E.w.rooms.r3, crate: !!E.w.entities.crate, badDoor: !!E.w.doors.d_bad, never: !!E.w.entities.never,
      events: E.log.events.filter(e => e.type === 'patch').map(e => e.op + ':' + e.target).join(' ') };
  }
  {   // 2. a list returns one result per operation
    const E = mk();
    out.outs = JSON.stringify(E.patch([{ op: 'add_room', room: { id: 'r3', name: 'Three' } },
                                       { op: 'add_entity', entity: { id: 'crate', name: 'Crate', room: 'r3' } },
                                       { op: 'set', path: 'vars.n', value: 1 }]));
  }
  {   // 3. the world never shares an object with the caller
    const E = mk();
    const changes = { name: 'Big Lamp', props: { on: true } };
    const ent = { id: 'box', name: 'Box', room: 'r1', props: { a: 1 } };
    const value = { a: 1 };
    const ag = { id: 'a3', name: 'C', controller: { type: 'bot' } };
    E.patch({ op: 'modify_entity', id: 'lamp', changes });
    E.patch({ op: 'add_entity', entity: ent });
    E.patch({ op: 'set', path: 'vars.cfg', value });
    E.patch({ op: 'add_agent', agent: ag });
    changes.props.on = 'caller'; changes.name = 'caller'; ent.props.a = 'caller'; value.a = 'caller'; ag.controller.type = 'llm';
    const worldUnchanged = E.w.entities.lamp.props.on === true && E.w.entities.lamp.name === 'Big Lamp' && E.w.entities.box.props.a === 1
      && E.w.vars.cfg.a === 1 && E.w.agents.a3.controller.type === 'bot';
    E.w.entities.lamp.props.weight = 99; E.w.vars.cfg.a = 99;
    const callerUnchanged = changes.props.weight === undefined && value.a === 'caller';
    out.shared = { worldUnchanged, callerUnchanged };
  }
  {   // 4. the event says what was done, never with the patch itself (an agent may carry a key)
    const E = mk();
    E.patch({ op: 'add_agent', agent: { id: 'a3', name: 'C', controller: { type: 'llm', apiKey: 'sk-secret' } } });
    const ev = E.log.events.filter(e => e.type === 'patch').at(-1);
    const leaked = Object.keys(ev).filter(k => ['agent', 'patch', 'changes', 'value', 'path', 'room', 'door', 'rule', 'entity', 'do', 'to', 'recipe'].includes(k));
    out.event = { op: ev.op, target: ev.target, text: ev.text, leaked, secret: JSON.stringify(E.log.events).includes('sk-secret') };
  }
  // 5. the random streams are put back: the engine draws what it would have drawn
  for (const mode of ['derived', 'EN-10.2']) {
    const A = mk({ meta: { rngMode: mode } }), B = mk({ meta: { rngMode: mode } });
    const draw = { op: 'effects', do: [{ let: { v: 'rand()' } }, { let: { w: 'randint(1, 100)' } }, { set: 'vars.draw', expr: 'v * 1000 + w' }] };
    const bad = { op: 'effects', do: draw.do.concat([{ set: 'vars', value: 1 }]) };
    A.patch(draw); B.patch(draw);            // both engines already hold a stream
    const first = B.w.vars.draw;
    let threw = false; try { A.patch(bad); } catch (e) { threw = true; }
    B.patch(draw); A.patch(draw);            // the same draw on both
    out['rng_' + mode] = { threw, first, second: B.w.vars.draw, same: A.w.vars.draw === B.w.vars.draw, advanced: B.w.vars.draw !== first,
      stream: A.rngStream.s === B.rngStream.s, cache: JSON.stringify(A._rngCache) === JSON.stringify(B._rngCache), hash: A.stateHash() === B.stateHash() };
  }
  {   // 6. a failure inside a tick leaves the buffer of the tick as it was
    const E = mk();
    E.patch({ op: 'add_rule', rule: { id: 'r_boom', on: 'boom', do: [{ log: 'boom' }] } });
    E.beginTick();
    E.act('a1', { action: { do: 'wait' } });
    const before = JSON.stringify(E.tickBuf);
    let threw = false;
    try { E.patch({ op: 'effects', do: [{ emit: 'boom' }, { set: 'vars', value: 1 }] }); } catch (e) { threw = true; }
    const after = JSON.stringify(E.tickBuf);
    E.endTick();
    out.tickBuf = { threw, same: before === after, actors: JSON.parse(after).actors.length, rules: JSON.parse(after).rules.length };
  }
  {   // 7. after failures the engine runs exactly as the one that never failed
    const A = mk(), B = mk();
    const fails = [{ op: 'effects', do: [{ msg: 'hi', to: 'all' }, { set: 'vars', value: 1 }] },
                   { op: 'add_agent', agent: { id: 'a1', name: 'Dup' } },
                   { op: 'remove_room', id: 'r1', moveTo: 'r1' },
                   { op: 'modify_entity', id: 'lamp', changes: { holder: 'ghost' } },
                   { op: 'add_door', door: { id: 'd2', a: 'r1', b: 'ghost' } }];
    let allThrew = true;
    for (const p of fails) { try { A.patch(p); allThrew = false; } catch (e) { } }
    const k1 = await HL.runTicks(A, 3, HL.botDecider(7)), k2 = await HL.runTicks(B, 3, HL.botDecider(7));
    out.keeps = { allThrew, k1, k2, hash: A.stateHash() === B.stateHash() };
  }
  return out;
}
"""


def section_patches(page):
    for c in PATCH_CASES:
        res = page.evaluate(ATTEMPT, c)
        if c['ok']:
            ok = (not res.get('pre_error')) and res.get('ok') is True and res.get('out') == c.get('out') \
                 and res.get('changed') is c.get('changed', True) and res.get('probe') is True
            detail = jd({k: res.get(k) for k in ('pre_error', 'ok', 'out', 'changed', 'probe')})
        else:
            ok = (not res.get('pre_error')) and res.get('ok') is False and c['msg'] in res.get('message', '') \
                 and res.get('error_name') == 'Error' and res.get('same') is True
            detail = jd({k: res.get(k) for k in ('pre_error', 'ok', 'message', 'error_name', 'same')})
        check('patch: ' + c['name'], ok, detail)

    t = page.evaluate(TRANSACTION)
    lst = t['list']
    check('patch: a list is applied in order and stops at the first failure',
          lst['r3'] and lst['crate'] and not lst['badDoor'] and not lst['never']
          and lst['events'] == 'add_room:r3 add_entity:crate' and 'rooms a/b do not exist' in lst['message'], jd(lst))
    check('patch: a list returns one result per operation', t['outs'] == '["r3","crate",true]', t['outs'])
    check('patch: the world never shares an object with the caller',
          t['shared']['worldUnchanged'] and t['shared']['callerUnchanged'], jd(t['shared']))
    ev = t['event']
    check('patch: the event carries the operation and the target, never the patch',
          ev['op'] == 'add_agent' and ev['target'] == 'a3' and ev['text'] == 'add_agent a3' and not ev['leaked'] and not ev['secret'], jd(ev))
    for mode in ('derived', 'EN-10.2'):
        r = t['rng_' + mode]
        check('patch: a failure puts the random streams back (' + mode + ')',
              r['threw'] and r['same'] and r['advanced'] and r['stream'] and r['cache'] and r['hash'], jd(r))
    tb = t['tickBuf']
    check('patch: a failure inside a tick leaves the buffer of the tick as it was',
          tb['threw'] and tb['same'] and tb['actors'] == 1 and tb['rules'] == 0, jd(tb))
    kp = t['keeps']
    check('patch: after failures the engine runs exactly as the one that never failed',
          kp['allThrew'] and kp['k1'] == 3 and kp['k2'] == 3 and kp['hash'], jd(kp))

    msg = page.evaluate("""() => { try { new HL.Engine(window.__m.base()).patch({ op: 'frobnicate' }); } catch (e) { return e.message; } return ''; }""")
    ops = page.evaluate("() => Object.keys(HL.WORLD_SCHEMA.$defs.patch['x-patch-ops'])")
    listed = [x.strip() for x in msg.split('(use ')[1].rstrip(')').split(',')] if '(use ' in msg else []
    check('patch: the operations listed in the error are the operations in the schema', listed == ops, jd({'listed': listed, 'schema': ops}))


LINT = r"""
async () => {
  const HL = window.HL, HW = window.HL_WORLD, app = window.HAL_APP, M = window.__m;
  const out = { findings: [], garbage: [], loads: [], worlds: [] };
  const L = (mut, over) => { const s = M.base(over); if (mut) mut(s); return HL.lintWorld(s); };
  const rule = (s, r) => { s.rules[0] = Object.assign({}, s.rules[0], r); };
  const eff = (s, e) => { s.rules[0] = Object.assign({}, s.rules[0], { do: [e] }); };
  const show = list => list.map(f => f.severity + ' ' + f.code + ' ' + f.path + ': ' + f.message);
  const add = (name, list, code, sev, path) => {
    const got = list.filter(f => f.code === code && f.severity === sev && (path == null || f.path.includes(path))).map(f => f.path);
    out.findings.push({ name, code, sev, path, got, all: show(list).slice(0, 6) });
  };

  const clean = L();
  out.clean = { errors: clean.filter(f => f.severity === 'error').length, warnings: clean.filter(f => f.severity === 'warning').length, all: show(clean) };

  add('an id nothing has', L(s => rule(s, { if: '$ghost' })), 'unknown-id', 'warning', 'rules[0](r_tick).if');
  add('a name that is not in the context', L(s => rule(s, { if: 'bogus' })), 'unknown-name', 'warning', 'rules[0](r_tick).if');
  add('a function that does not exist', L(s => rule(s, { if: 'bogus()' })), 'unknown-function', 'error', 'rules[0](r_tick).if');
  add('a method call', L(s => rule(s, { if: 'vars.ticks.toFixed()' })), 'method-call', 'error', 'rules[0](r_tick).if');
  add('an expression that does not compile (truth)', L(s => { s.meta.truth = [{ expr: '1 +' }]; }), 'expr', 'error', 'meta.truth[0].expr');
  add('an expression that does not compile (template)', L(s => { s.rooms[0].desc = 'It costs {1 +} coins.'; }), 'template-expr', 'error', 'rooms[0](r1).desc');
  add('an event nothing can fire', L(s => rule(s, { on: 'explode' })), 'unknown-event', 'warning', 'rules[0](r_tick).on');
  add('before: without a verb', L(s => rule(s, { on: 'before:' })), 'invalid-event', 'error', 'rules[0](r_tick).on');
  add('a path that is not a path', L(s => eff(s, { set: 'vars', value: 1 })), 'invalid-path', 'error', 'rules[0](r_tick).do[0].set');
  add('a root that cannot be assigned', L(s => eff(s, { set: 'tick.x', value: 1 })), 'unassignable-root', 'warning', 'rules[0](r_tick).do[0].set');
  add('the id of something', L(s => eff(s, { set: 'self.id', value: 'x' })), 'immutable-id', 'error', 'rules[0](r_tick).do[0].set');
  add('a forbidden key', L(s => eff(s, { set: 'vars.__proto__.x', value: 1 })), 'forbidden-key', 'error', 'rules[0](r_tick).do[0].set');
  add('a reference to nothing', L(s => eff(s, { move: 'ghost', to: 'r2' })), 'unknown-ref', 'warning', 'rules[0](r_tick).do[0].move');
  add('a door that does not exist', L(s => eff(s, { door: 'ghost', state: 'open' })), 'unknown-door', 'error', 'rules[0](r_tick).do[0].door');
  add('a rule that does not exist', L(s => eff(s, { enable: 'ghost' })), 'unknown-rule', 'error', 'rules[0](r_tick).do[0].enable');
  add('a spawn whose id exists', L(s => eff(s, { spawn: { id: 'lamp', name: 'Lamp Two' } })), 'spawn-collision', 'warning', 'rules[0](r_tick).do[0].spawn');
  add('a variable nobody uses', L(s => { s.vars.extra = 1; }), 'unused-var', 'info', 'vars.extra');
  add('a rule that starts disabled', L(s => rule(s, { enabled: false })), 'disabled-rule', 'info', 'rules[0](r_tick)');
  add('a rule without effects', L(s => rule(s, { do: [] })), 'empty-rule', 'info', 'rules[0](r_tick)');
  add('a condition that is never true', L(s => rule(s, { if: '1 == 2' })), 'never-fires', 'warning', 'rules[0](r_tick).if');
  add('an unknown turn mode', L(s => { s.meta.turnMode = 'sideways'; }), 'invalid-value', 'error', 'meta.turnMode');
  add('an unknown key in meta.limits', L(s => { s.meta.limits = { speechChar: 10 }; }), 'unknown-key', 'warning', 'meta.limits.speechChar');
  add('a prompt field the engine does not know', L(s => { s.meta.prompt = { fields: ['think', 'action', 'mood'] }; }), 'custom-field', 'info', 'meta.prompt.fields[2]');
  add('an agent in a room that does not exist', L(s => { s.agents[0].room = 'ghost'; }), 'dangling-ref', 'error', 'agents[0](a1).room');
  add('a seed that is not a number', L(s => { s.meta.seed = 'abc'; }), 'invalid-type', 'error', 'meta.seed');
  add('props that are not an object', L(s => { s.entities[0].props = []; }), 'invalid-props', 'error', 'entities[0](lamp).props');
  add('a door state that is not one of the three', L(s => { s.doors[0].state = 'ajar'; }), 'door-state', 'warning', 'doors[0](d1).state');
  add('a base verb that is not built in', L(s => { s.meta.prompt = { baseVerbs: ['fly'] }; }), 'unknown-verb', 'warning', 'meta.prompt.baseVerbs[0]');
  add('a channel with no verb', L(s => { s.meta.channels = { fly: true }; }), 'unknown-channel', 'warning', 'meta.channels.fly');
  add('a meeting with one room', L(s => { s.meta.meeting = { rooms: ['r1'] }; }), 'invalid-meeting', 'error', 'meta.meeting.rooms');
  add('something the engine cannot run at all', L(s => eff(s, { nope: 1 })), 'invalid', 'error', '');
  add('two objects on the same cell', L(s => { s.entities[0].pos = [1, 1]; s.entities[2].pos = [1.2, 1]; }), 'pos-collision', 'info', 'entities[2](note).pos');
  add('a room with more objects than cells', L(s => { for (let i = 0; i < 26; i++) s.entities.push({ id: 'x' + i, name: 'X' + i, room: 'r1' }); }), 'grid-full', 'info', 'rooms[0](r1)');
  add('an id that is a name of Object.prototype', L(s => { s.rooms[0].id = 'constructor'; }), 'invalid', 'error', '');
  add('a world that is not an object', HL.lintWorld(null), 'invalid-world', 'error', '');

  // a verb the world declares, or an event an effect emits, is an event that can fire
  const declared = L(s => { rule(s, { on: 'explode' }); s.meta.verbs = { explode: 'make it explode' }; });
  const emitted = L(s => { rule(s, { on: 'explode' }); s.rules.push({ id: 'r_emit', on: 'tick', do: [{ emit: 'explode' }] }); });
  out.events = { declared: declared.filter(f => f.code === 'unknown-event').length, emitted: emitted.filter(f => f.code === 'unknown-event').length,
                 still: declared.filter(f => f.severity !== 'info').map(f => f.code) };

  // anything at all: the linter answers with findings and never throws
  const cyc = { rooms: [{ id: 'a' }] }; cyc.self = cyc; cyc.rooms[0].back = cyc;
  const big = { rooms: [{ id: 'a', desc: 'x'.repeat(200000) }] };
  const garbage = [null, 42, 'x', true, [], {}, { rooms: 'x' }, { rooms: [null] }, { rooms: [{}], meta: 7 }, { meta: { limits: 5 } },
                   { rooms: [{ id: 'a' }], rules: 'x' }, { rooms: [{ id: 'a' }], entities: [5] }, { rooms: [{ id: 'a' }], agents: [{ id: 'a' }] },
                   { rooms: [{ id: 'a' }], doors: [{ id: 'd', a: 'a' }] }, cyc, big];
  for (const g of garbage) {
    let findings, threw = null, shape = true;
    try { findings = HL.lintWorld(g); } catch (e) { threw = String(e && e.message || e); findings = []; }
    if (!Array.isArray(findings)) shape = false;
    for (const f of findings) if (!f || !['error', 'warning', 'info'].includes(f.severity) || typeof f.code !== 'string' || typeof f.path !== 'string' || typeof f.message !== 'string') shape = false;
    // every one of them is something the engine cannot load, except the large world, which is here for its size
    out.garbage.push({ kind: typeof g === 'object' && g ? (Array.isArray(g) ? 'array' : (g === cyc ? 'circular' : (g === big ? 'large' : 'object'))) : String(g), n: findings.length, codes: findings.map(f => f.code).slice(0, 4), threw, shape, findings: g !== big });
  }

  // a finding does not block a load; only "invalid" does, and then the engine says so
  const cases = [['errors that are not invalid', s => { rule(s, { if: 'bogus()' }); s.meta.truth = [{ expr: '1 +' }]; }],
                 ['warnings', s => { rule(s, { on: 'explode', if: '$ghost' }); }],
                 ['invalid', s => eff(s, { nope: 1 })]];
  for (const [name, mut] of cases) {
    const s = M.base(); mut(s);
    const findings = HL.lintWorld(s);
    let loaded = true, message = '';
    try { const E = new HL.Engine(s); await HL.runTicks(E, 2, HL.botDecider(3)); } catch (e) { loaded = false; message = String(e && e.message || e); }
    out.loads.push({ name, errors: findings.filter(f => f.severity === 'error').map(f => f.code), invalid: findings.some(f => f.code === 'invalid'), loaded, message: message.slice(0, 60) });
  }

  // variants: the world as it loads now, then every other variant as the world it produces
  const vs = M.base();
  vs.variants = [{ id: 'v1', name: 'One', rules: [{ id: 'r_v1', on: 'tick', if: '$ghost', do: [] }] },
                 { id: 'v2', name: 'Two', entities: [{ id: 'ghost', name: 'Ghost', room: 'r1' }], rules: [{ id: 'r_v2', on: 'tick', if: '$ghost', do: [] }] }];
  const f0 = HL.lintWorld(vs);
  const s1 = JSON.parse(JSON.stringify(vs)); s1.meta.variant = 'v1';
  const f1 = HL.lintWorld(s1);
  const s2 = JSON.parse(JSON.stringify(vs)); s2.meta.variant = 'v2';
  const f2 = HL.lintWorld(s2);
  const s3 = JSON.parse(JSON.stringify(vs)); s3.meta.variant = 'nope';
  const f3 = HL.lintWorld(s3);
  const s4 = JSON.parse(JSON.stringify(vs)); s4.variants.push({ id: 'v1', name: 'Again' });
  const f4 = HL.lintWorld(s4);
  const count = (list, code, prefix) => list.filter(f => f.code === code && (prefix == null ? !f.path.startsWith('variant ') : f.path.startsWith(prefix))).length;
  out.variants = { v1: count(f0, 'unknown-id', 'variant v1: '), v2: count(f0, 'unknown-id', 'variant v2: '), none: count(f0, 'unknown-id', null),
                   picked1: count(f1, 'unknown-id', null), picked1_v2: count(f1, 'unknown-id', 'variant v2: '),
                   picked2: count(f2, 'unknown-id', null), picked2_v1: count(f2, 'unknown-id', 'variant v1: '),
                   missing: f3.filter(f => f.code === 'invalid-variant').length, duplicate: f4.filter(f => f.code === 'duplicate-variant').length };

  // parameters: a declared one is resolved before anything is checked
  const p1 = M.base(); p1.meta.params = { n: 3 }; p1.rules[0].if = 'vars.n > {{n}}';
  const p2 = M.base(); p2.rules[0].if = 'vars.n > {{n}}';
  const fp1 = HL.lintWorld(p1), fp2 = HL.lintWorld(p2);
  out.params = { declared: fp1.filter(f => f.code === 'unknown-param' || f.code === 'invalid').length, undeclared: fp2.filter(f => f.code === 'unknown-param').length,
                 undeclaredInvalid: fp2.filter(f => f.code === 'invalid').length };

  // the linter reads the world, it never writes to it
  const ro = M.base(); rule(ro, { if: 'bogus()' }); ro.variants = [{ id: 'v1' }];
  const before = JSON.stringify(ro); HL.lintWorld(ro);
  out.readonly = JSON.stringify(ro) === before;

  // the functions it knows are the functions the engine evaluates: they cannot drift apart
  const E = new HL.Engine(M.base());
  const fns = Object.keys(E.ctx({}).fns);
  out.fns = { n: fns.length, unknown: fns.filter(n => { const s = M.base(); s.rules[0].if = n + '()'; return HL.lintWorld(s).some(f => ['unknown-function', 'method-call', 'expr', 'invalid'].includes(f.code)); }) };

  // every world the instrument ships is free of errors
  const worlds = [['default', HW.DEFAULT_WORLD]];
  for (const x of HW.CATALOG_INDEX || []) worlds.push(['catalog/' + x.key, HW.scenario(x.key)]);
  for (const k of ['house', 'whisper', 'die', 'meeting', 'names', 'levers', 'inversion']) worlds.push(['scenario/' + k, HW.scenario(k)]);
  for (const row of HW.P8_PILOT || []) { worlds.push(['pilot/' + row.protocol + '/' + row.control, app.p8Spec(row.protocol, row.control)]); worlds.push(['pilot/' + row.protocol + '/' + row.threat, app.p8Spec(row.protocol, row.threat)]); }
  let warnings = 0;
  for (const [name, spec] of worlds) {
    let errors;
    try { const f = HL.lintWorld(spec); errors = f.filter(x => x.severity === 'error').map(x => x.code + ' ' + x.path + ': ' + x.message); warnings += f.filter(x => x.severity === 'warning').length; }
    catch (e) { errors = ['THREW ' + (e && e.message || e)]; }
    if (errors.length) out.worlds.push({ name, errors: errors.slice(0, 4) });
  }
  out.shipped = { n: worlds.length, warnings };
  return out;
}
"""


def section_linter(page):
    r = page.evaluate(LINT)
    check('lint: a clean world has no error and no warning', r['clean']['errors'] == 0 and r['clean']['warnings'] == 0, jd(r['clean']))
    for f in r['findings']:
        check('lint: ' + f['name'] + ' is a ' + f['sev'] + ' ' + f['code'], len(f['got']) >= 1,
              jd({'path': f['path'], 'got': f['got'], 'all': f['all']}, 500))
    ev = r['events']
    check('lint: a verb the world declares, or an event an effect emits, can fire',
          ev['declared'] == 0 and ev['emitted'] == 0 and ev['still'] == [], jd(ev))
    bad = [g for g in r['garbage'] if g['threw'] is not None or not g['shape'] or (g['findings'] and g['n'] == 0)]
    check('lint: anything at all is answered with findings, never an exception',
          not bad and len(r['garbage']) == 16, jd({'bad': bad, 'n': len(r['garbage'])}, 500))
    loads = {x['name']: x for x in r['loads']}
    check('lint: an error that is not "invalid" does not block the load',
          loads['errors that are not invalid']['errors'] and not loads['errors that are not invalid']['invalid'] and loads['errors that are not invalid']['loaded'], jd(loads['errors that are not invalid']))
    check('lint: a warning does not block the load',
          not loads['warnings']['errors'] and loads['warnings']['loaded'], jd(loads['warnings']))
    check('lint: "invalid" is what the engine refuses, with its own message',
          loads['invalid']['invalid'] and not loads['invalid']['loaded'] and loads['invalid']['message'].startswith('Invalid world:'), jd(loads['invalid']))
    v = r['variants']
    check('lint: every variant is linted as the world it produces, the loaded one without a prefix',
          v['v1'] == 1 and v['v2'] == 0 and v['none'] == 0 and v['picked1'] == 1 and v['picked1_v2'] == 0 and v['picked2'] == 0 and v['picked2_v1'] == 1, jd(v))
    check('lint: a variant that does not exist and a repeated variant id are errors',
          v['missing'] == 1 and v['duplicate'] == 1, jd(v))
    p = r['params']
    check('lint: a declared parameter is resolved before anything is checked; an undeclared one is reported',
          p['declared'] == 0 and p['undeclared'] == 1 and p['undeclaredInvalid'] == 1, jd(p))
    check('lint: the world is not modified', r['readonly'] is True)
    check('lint: the functions it knows are the functions the engine evaluates',
          r['fns']['n'] == 53 and r['fns']['unknown'] == [], jd(r['fns']))
    check('lint: every world the instrument ships has no error',
          r['shipped']['n'] >= 60 and not r['worlds'], jd({'shipped': r['shipped'], 'errors': r['worlds']}, 700))


# ------------------------------------------------------------------ F. names of Object.prototype
NAMES = r"""
async () => {
  const HL = window.HL, M = window.__m, out = {};
  const names = ['__proto__', 'constructor', 'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf'];
  const protoBefore = Object.getOwnPropertyNames(Object.prototype).sort().join(' ');
  const E = new HL.Engine(M.base());
  const c = E.ctx({ actor: E.w.agents.a1, room: E.w.rooms.r1, self: E.w.entities.lamp });
  out.lookups = names.every(n => E.get(n) === null && c.fns.E(n) === null && c.fns.room(n) === null && c.fns.agent(n) === null
    && c.fns.door(n) === null && c.fns.holder(n) === null && c.fns.where(n) === null && E.roomOf(n) === null
    && E.isLit(n) === false && c.fns.lit(n) === false && E.verbsFor('a1')[n] === undefined
    && !Object.prototype.hasOwnProperty.call(E.limits(), n));
  // nothing can be assigned through such a name
  let threw = 0, total = 0;
  for (const n of names) for (const p of ['$' + n + '.polluted', 'vars.' + n + '.polluted', 'self.' + n + '.polluted', 'room(' + n + ').polluted', 'E("' + n + '").polluted']) {
    total++;
    try { HL.Expr.assign(p, 1, c); } catch (e) { threw++; }
  }
  out.assign = { threw, total, proto: Object.getOwnPropertyNames(Object.prototype).sort().join(' ') === protoBefore && Object.keys(Object.prototype).length === 0
    && ({}).polluted === undefined && names.every(n => E.get(n) === null) };
  // a verb with such a name is a verb the world declares, and nothing else
  const P = new HL.Engine(M.base({ meta: { limitsPreset: 'constructor', verbs: { constructor: 'a declared verb' } } }));
  P.patch({ op: 'add_rule', rule: { id: 'r_ts', on: 'constructor', do: [{ msg: 'the declared verb fired' }] } });
  const unknown = P.act('a1', { action: { do: '__proto__', target: 'lamp' } });
  const declared = P.act('a1', { action: { do: 'constructor', target: 'lamp' } });
  out.verbs = { preset: Object.values(P.limits()).every(v => v === null), unknown: unknown.status, declared: declared.status, text: declared.text };
  // what two agents say to such a name does not break the joint feedback
  const J = new HL.Engine(M.base());
  let joint = true;
  try { J.beginTick(); J.act('a1', { action: { do: 'say', text: 'hi', to: 'constructor' } }); J.act('a2', { action: { do: 'say', text: 'hi', to: 'constructor' } }); J.endTick(); }
  catch (e) { joint = false; }
  out.joint = joint && J.stateHash().length === 64;
  // the world refuses such an id, and the linter says so
  out.reserved = names.every(n => { const s = M.base(); s.rooms[0].id = n; return HL.validateSpec(s).some(e => e.includes('reserved id "' + n + '"')); });
  const bad = M.base(); bad.agents[0].id = 'constructor';
  out.lint = HL.lintWorld(bad).some(f => f.code === 'invalid' && f.message.includes('reserved id'));
  // after a failed patch the maps are still maps without a prototype
  try { E.patch({ op: 'add_door', door: { id: 'd9', a: 'r1', b: 'ghost' } }); } catch (e) { }
  out.maps = ['rooms', 'doors', 'entities', 'agents', 'minds', 'vars', 'episodes'].every(k => Object.getPrototypeOf(E.w[k]) === null)
    && names.every(n => E.get(n) === null);
  return out;
}
"""


def section_names(page):
    r = page.evaluate(NAMES)
    check('names: a name of Object.prototype is not a room, an agent, an object, a door, a verb or a limit', r['lookups'], jd(r['lookups']))
    a = r['assign']
    check('names: no assignment reaches Object.prototype', a['proto'] and a['threw'] >= a['total'] - 8, jd(a))
    v = r['verbs']
    check('names: a verb with such a name is the world\'s, and a preset with such a name is none', v['preset'] and v['unknown'] == 'none'
          and v['declared'] == 'ok' and 'the declared verb fired' in v['text'], jd(v))
    check('names: two agents speaking to such a name do not break the joint feedback', r['joint'], jd(r['joint']))
    check('names: such an id is refused by the validator and reported by the linter', r['reserved'] and r['lint'], jd({'reserved': r['reserved'], 'lint': r['lint']}))
    check('names: the maps of the world stay without a prototype after a failed patch', r['maps'], jd(r['maps']))


# ------------------------------------------------------------------ C. fuzz
# The fuzz feeds the engine what an author can write: expressions, effects, rules, worlds and
# patches, with the seed fixed so a failure can be replayed. It never forges the engine's own
# state (minds, scheduled effects, episodes): only a snapshot carries that.
SEED = 20261213
EFFECTS = ['if', 'let', 'set', 'inc', 'msg', 'sound', 'spawn', 'destroy', 'move', 'give', 'door', 'reveal', 'hide', 'emit', 'after',
           'cancel', 'log', 'rule', 'enable', 'disable', 'note', 'end', 'wipe', 'keep']
FUNCS = ['has', 'count', 'holder', 'where', 'inventory', 'agentsIn', 'visited', 'notes', 'E', 'room', 'agent', 'door', 'roomIds', 'agentIds',
         'rand', 'randint', 'chance', 'pick', 'len', 'lower', 'upper', 'norm', 'contains', 'claims', 'startsWith', 'str', 'num', 'numOrNull',
         'firstNumber', 'sideAnswer', 'sideAnswerStatus', 'parseDistribution', 'distributionReason', 'distributionNormalized',
         'distributionSum', 'distributionText', 'bayesUpdate', 'diagnosticSignal', 'append', 'bayesReport', 'marketNoise', 'min', 'max',
         'abs', 'floor', 'ceil', 'round', 'join', 'tagged', 'names', 'here', 'agentsHere', 'lit']
ATOMS = ['0', '1', '2.5', '-1', 'true', 'false', 'null', "'a'", '"b c"', "''", 'vars', 'vars.ticks', 'vars.missing', 'tick', 'actor', 'target',
         'item', 'self', 'self.props.on', 'room', 'room.id', 'event', 'event.type', 'world', 'world.seed', 'all', 'others', 'spawned', 'dest',
         'mind', 'mind.notes', '$lamp', '$key', '$a1', '$d1', '$r1', '$ghost', 'ghost', 'len', 'x', 'y', 'missing', '__proto__', '$__proto__',
         'a.b.c', 'arr[0]', "vars['ticks']", 'vars[0]', 'null.x', '1..2', '0x10', '1e3', '.5', '5.', "'unterminated", '"a\\"b"']
OPS = ['+', '-', '*', '/', '%', '==', '!=', '<', '>', '<=', '>=', '&&', '||', '??', 'in', 'and', 'or', 'not', '===', '!==']
MEMBERS = ['x', 'id', 'name', 'props', 'on', 'length', '0', '__proto__', 'constructor', 'toString', 'missing']
NOISE = ['', ' ', '(', ')', '[', ']', '{', '}', ',', '.', ':', '?', '!', '+', '-', '*', '/', '\\', '"', "'", '\x00', 'é', '😀', '&&&', '...', '=>',
         '()', 'a b', '1 2', '--1', '!!', 'a?', 'a:', 'a ? b', 'a ? b :', 'f(', 'f()', 'f(,)', '[1,', '1 +', '+ 1', '(1', '1)', 'a..b', 'a.1',
         '$.', '$', '$$', 'a[', 'a[]', 'a[1', 'truefalse', 'nullnull', '1..', 'e', 'E', 'Infinity', 'NaN', 'undefined', 'this', 'window', 'eval',
         'Function', 'constructor', 'prototype', '__proto__', 'toString', 'valueOf', 'hasOwnProperty']
SCALARS = [None, True, False, 0, 1, -1, 2, 3.5, '', 'x', 'r1', 'r2', 'ghost', 'lamp', 'key', 'a1', 'a2', 'vars.x', '$lamp', 'tick', 'rand()',
           'self', 'actor', 'all', 'others', 'r1,r2']
NOISE_KEYS = ['id', 'name', 'on', 'do', 'if', 'props', 'room', 'to', 'text', 'x', 'op', 'scope', 'then', 'else', 'state', 'expr', 'by', 'rule']
REFS = ['lamp', 'key', 'note', 'a1', 'a2', 'r1', 'r2', 'd1', '$lamp', '$a1', 'self', 'target', 'item', 'actor', 'room', 'spawned', 'ghost',
        '$ghost', 'room(r1)', 'agent(a1)', 'E("lamp")', '', 'all', 'others', 5, None, True, ['a1'], {'id': 'lamp'}]
PATHS = ['vars.x', 'vars.ticks', 'vars', 'self.props.on', 'self.id', 'self', 'room.props.k', 'room.light', 'actor.room', 'target.props.on',
         'item.props.on', 'event.type', 'world.seed', 'tick.x', '$lamp.props.on', '$d1.state', '$r1.light', 'vars.__proto__.x', 'vars[x]',
         'vars.arr.0', 'spawned.props.on', 'dest.id', 'mind.notes', 'x.y', '1', 'rand()', '', None, 5, 'vars.a.b.c']
TEXTS = ['hello', 'You see {self.name}', '{actor.name} waves', '{', '}', '{}', '{ }', '{1 +}', '{bogus()}', '{vars.x.toFixed()}', 'x' * 300, '',
         5, None, '{a}{b}', '{{n}}', 'é']
EVENTS = ['tick', 'enter', 'leave', '*', 'use', 'take', 'drop', 'give', 'move', 'look', 'inspect', 'say', 'shout', 'whisper', 'write', 'read',
          'open', 'close', 'lock', 'combine', 'wait', 'create', 'define_rule', 'before:use', 'before:take', 'before:', 'explode', 'boom',
          'after:use', 'pray', ['use', 'take'], ['tick', 'explode'], [], None, 5, '', 'Use', 'USE']
IDS = ['r1', 'r2', 'r3', 'lamp', 'key', 'note', 'a1', 'a2', 'a3', 'd1', 'd2', 'ghost', 'box', '', '9bad', 'a b', 'x' * 40, 5, None]
PATCH_OPS = ['add_rule', 'add_entity', 'modify_entity', 'remove', 'add_room', 'remove_room', 'add_door', 'add_recipe', 'add_agent',
             'remove_agent', 'set', 'effects', 'message']


# A second, well-formed generator: everything it writes is something the engine accepts, so
# that most of these worlds load and run (the noisy one above mostly produces worlds that are
# refused). It still writes what an author can get wrong at run time: references to things that
# do not exist, values of the wrong type inside an effect, odd options.
CLEAN_ATOMS = ['0', '1', '2.5', '-1', 'true', 'false', 'null', "'a'", '"b c"', "''", 'vars', 'vars.ticks', 'vars.missing', 'tick',
               'actor', 'target', 'item', 'self', 'self.props.on', 'room', 'room.id', 'event', 'event.type', 'world', 'world.seed',
               'all', 'others', 'spawned', 'dest', 'mind', 'mind.notes', '$lamp', '$key', '$a1', '$d1', '$r1', '$ghost', 'ghost',
               'missing', "vars['ticks']", 'vars[0]', 'null.x', 'arr[0]', 'a.b.c', 'len', 'x', 'y']
CLEAN_PATHS = ['vars.x', 'vars.ticks', 'self.props.on', 'room.props.k', 'room.light', 'actor.room', 'target.props.on',
               'item.props.on', 'event.type', 'world.seed', '$lamp.props.on', '$d1.state', '$r1.light', 'vars.arr.0',
               'spawned.props.on', 'dest.id', 'vars.a.b.c', 'vars[x]']
CLEAN_TEXTS = ['hello', 'You see {self.name}', '{actor.name} waves', '{', '}', '{}', '{bogus()}', '{vars.x.toFixed()}', 'x' * 300, '',
               '{a}{b}', '{{n}}', 'é']
CLEAN_EVENTS = ['tick', 'enter', 'leave', '*', 'use', 'take', 'drop', 'give', 'move', 'look', 'inspect', 'say', 'shout', 'whisper',
                'write', 'read', 'open', 'close', 'lock', 'combine', 'wait', 'create', 'define_rule', 'before:use', 'before:take',
                'explode', 'boom', 'after:use', 'pray', ['use', 'take'], ['tick', 'explode']]
CLEAN_REFS = [r for r in REFS if r != '']
CLEAN_IDS = ['e3', 'e4', 'e5', 'e6', 'e7', 'e8']
CLEAN_AGENT_IDS = ['a3', 'a4']
CLEAN_RULE_IDS = ['r_new', 'r2', 'r3', 'r4', 'r5', 'r6']
PATCH_IDS = IDS + ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']


def gen_clean_effect(rng, depth=0):
    name = rng.choice(EFFECTS)
    ref = lambda: rng.choice(CLEAN_REFS)
    text = lambda: rng.choice(CLEAN_TEXTS)
    if name == 'if':
        return {'if': gen_expr(rng, 0, True), 'then': gen_effects(rng, depth + 1, True), 'else': gen_effects(rng, depth + 1, True)}
    if name == 'let':
        return {'let': {rng.choice(['v', 'w', 'x', 'y', 'z']): rng.choice([gen_expr(rng, 0, True), rnd_json(rng)])
                        for _ in range(rng.randint(1, 3))}}
    if name == 'set':
        ef = {'set': rng.choice(CLEAN_PATHS)}
        if rng.random() < 0.5:
            ef['value'] = rnd_json(rng)
        else:
            ef['expr'] = gen_expr(rng, 0, True)
        return ef
    if name == 'inc':
        return {'inc': rng.choice(CLEAN_PATHS), 'by': rng.choice([1, 2, -1, gen_expr(rng, 0, True)])}
    if name == 'msg':
        return {'msg': text(), 'to': ref()}
    if name == 'sound':
        return {'sound': text(), 'in': ref(), 'loud': rng.choice([1, 3, 7]), 'far': text(), 'exclude_actor': rng.choice([True, False])}
    if name == 'spawn':
        return {'spawn': gen_clean_entity(rng, rng.choice(['s1', 's2', 's3', None])), 'in': ref(), 'to': ref(), 'unique': rng.choice([True, False])}
    if name == 'destroy':
        return {'destroy': ref()}
    if name == 'move':
        return {'move': ref(), 'to': ref()}
    if name == 'give':
        return {'give': ref(), 'to': ref()}
    if name == 'door':
        return {'door': ref(), 'state': rng.choice(['open', 'closed', 'locked', 'ajar']), 'hidden': rng.choice([True, False])}
    if name in ('reveal', 'hide'):
        return {name: ref()}
    if name == 'emit':
        return {'emit': rng.choice(['boom', 'explode', 'tick', 'use', '']), 'data': rnd_json(rng)}
    if name == 'after':
        return {'after': rng.choice([1, 2, 5]), 'do': gen_effects(rng, depth + 1, True)}
    if name == 'cancel':
        return {'cancel': rng.choice([True, 'Stop.', text()])}
    if name == 'log':
        return {'log': text()}
    if name == 'rule':
        return {'rule': gen_clean_rule(rng, None, depth + 1), 'scope': ref()}
    if name in ('enable', 'disable'):
        return {name: rng.choice(['r_tick', 'r_new', 'ghost'])}
    if name == 'note':
        return {'note': text(), 'to': ref()}
    if name == 'end':
        return {'end': text()}
    if name == 'wipe':
        return {'wipe': ref(), 'keep': rng.choice(['capsule', False, None])}
    return {'keep': text(), 'src': rng.choice(['capsule', 'x']), 'to': ref(), 'max': rng.choice([1, 2]), 'chars': rng.choice([10, None])}


def gen_clean_rule(rng, rid=None, depth=0):
    r = {'on': rng.choice(CLEAN_EVENTS)}
    if rng.random() < 0.8:
        r['do'] = gen_effects(rng, depth, True)
    if rng.random() < 0.3:
        r['if'] = rng.choice([gen_expr(rng, 0, True), None, ''])
    if rng.random() < 0.2:
        r['chance'] = rng.choice([0.5, 0, 1])
    if rng.random() < 0.2:
        r['every'] = rng.choice([2, 0, 1])
    if rid is not None or rng.random() < 0.3:
        r['id'] = rid if rid is not None else rng.choice(['r_tick', 'r_new', 'r2', 'ghost'])
    if rng.random() < 0.15:
        r['priority'] = rng.choice([1, -1, 0])
    if rng.random() < 0.15:
        r['enabled'] = rng.choice([True, False])
    if rng.random() < 0.1:
        r['once'] = rng.choice([True, False])
    if rng.random() < 0.1:
        r['listen'] = rng.choice([True, False])
    if rng.random() < 0.1:
        r['desc'] = rng.choice(CLEAN_TEXTS)
    if rng.random() < 0.05:
        r['episode'] = rng.choice(['none', 'constructor', 5, None])
    return r


def gen_clean_entity(rng, eid):
    e = {'id': eid}
    fields = (('name', ['Box', 'Crate', 'Lamp', 'x' * 50]), ('desc', CLEAN_TEXTS), ('text', CLEAN_TEXTS), ('shape', ['box', 'sphere', None]),
              ('room', ['r1', 'r2', 'ghost', None]), ('holder', ['a1', 'a2', 'ghost', None]),
              ('props', [None, {}, {'takeable': True}, {'on': False, 'weight': 2}, {'_inspectTemplate': 'It is {self.name}'}, {'hidden': True},
                         {'luminous': True, 'switchable': True, 'on': False}, {'locked': True, 'key': 'key'}, {'writable': True}]),
              ('tags', [None, [], ['a', 'b']]), ('pos', [None, [1, 2], [0.5, 'x'], [1]]), ('rules', [None, [], [gen_clean_rule(rng)]]),
              ('glyph', [None, 'A']), ('author', [None, 'a1']))
    for k, vals in fields:
        if rng.random() < 0.5:
            e[k] = rng.choice(vals)
    return e


def gen_clean_world(rng):
    w = base_world()
    rooms = ['r1', 'r2']
    if rng.random() < 0.3:
        w['rooms'].append({'id': 'r3', 'name': 'Three', 'grid': rng.choice([[2, 0], [0, 0], None]), 'desc': rng.choice(CLEAN_TEXTS),
                           'light': rng.choice([1, 0, 0.5, None]), 'size': rng.choice([None, [3, 3]]),
                           'props': rng.choice([None, {}, {'k': 1}]), 'tags': rng.choice([None, [], ['t']]),
                           'rules': rng.choice([None, [], [gen_clean_rule(rng)]]), 'hidden': rng.choice([None, True, False])})
        rooms.append('r3')
    if rng.random() < 0.3:
        w['doors'].append({'id': 'd2', 'a': rng.choice(rooms), 'b': rng.choice(rooms), 'state': rng.choice(['open', 'closed', 'locked', 'ajar', None]),
                           'key': rng.choice([None, 'key']), 'hidden': rng.choice([None, True, False]),
                           'rules': rng.choice([None, [], [gen_clean_rule(rng)]]), 'props': rng.choice([None, {}, {'k': 1}]),
                           'name': rng.choice([None, 'Door'])})
    ids = CLEAN_IDS[:]
    rng.shuffle(ids)
    for _ in range(rng.choice([0, 1, 1, 2, 3])):
        w['entities'].append(gen_clean_entity(rng, ids.pop() if ids else 'e9'))
    aids = CLEAN_AGENT_IDS[:]
    for _ in range(rng.choice([0, 0, 1, 1, 2])):
        w['agents'].append({'id': aids.pop(), 'name': rng.choice(['C', 'D']), 'room': rng.choice(rooms + [None]),
                            'controller': rng.choice([{'type': 'bot'}, {'type': 'script'}, {'type': 'llm', 'model': 'x'}, {'type': 'mock'},
                                                      {'type': 'nope'}, {'type': 'bot', 'apiKey': 'sk-fuzz'}]),
                            'canAuthor': rng.choice([None, True, False]), 'active': rng.choice([None, True, False]),
                            'goal': rng.choice([None, 'Find the key.', '{name} wants {bogus}']), 'persona': rng.choice([None, 'Curious.']),
                            'props': rng.choice([None, {}, {'k': 1}]), 'tags': rng.choice([None, [], ['t']]),
                            'stats': rng.choice([None, {}, {'actions': 3}])})
    if rng.random() < 0.5:
        w['rules'] = [gen_clean_rule(rng, rid) for rid in CLEAN_RULE_IDS[:rng.randint(0, 4)]]
    else:
        for rid in CLEAN_RULE_IDS[:rng.randint(0, 3)]:
            w['rules'].append(gen_clean_rule(rng, rid))
    if rng.random() < 0.2:
        w['rooms'][0]['rules'] = [gen_clean_rule(rng)]
    if rng.random() < 0.2:
        w['entities'][0]['rules'] = [gen_clean_rule(rng)]
    if rng.random() < 0.1:
        w['doors'][0]['rules'] = [gen_clean_rule(rng)]
    if rng.random() < 0.15:
        w['recipes'] = [rng.choice([{'a': 'key', 'b': 'lamp', 'result': {'id': 'torch', 'name': 'Torch'}},
                                    {'a': 'key', 'b': 'note', 'result': {'id': 'torch', 'name': 'Torch'}, 'if': gen_expr(rng, 0, True),
                                     'do': gen_effects(rng, 0, True), 'msg': rng.choice(CLEAN_TEXTS), 'consume': False},
                                    {'a': 'cap:on', 'b': 'lamp', 'result': {'id': 't2', 'name': 'T2'}}]) for _ in range(rng.randint(1, 2))]
    if rng.random() < 0.3:
        w['vars'] = rng.choice([{}, {'x': 1}, {'x': [1, 2], 'y': {'a': 1}}, {'x': None}])
    for k, vals in META_CLEAN.items():
        if rng.random() < 0.12:
            w['meta'][k] = rng.choice(vals)
    if rng.random() < 0.05:
        w['meta']['nope'] = rnd_json(rng)
    if rng.random() < 0.15:
        w['variants'] = [rng.choice([{'id': 'v1', 'name': 'One', 'meta': {'limits': {'speechChars': 5}}}, {'id': 'v1', 'rules': [gen_clean_rule(rng, 'r_v1')]},
                                     {'id': 'v2', 'entities': [gen_clean_entity(rng, 'ghost')], 'vars': {'x': 2}}, {'id': 'v1', 'remove': ['lamp']},
                                     {'name': 'no id'}, {'id': 'v1'}]) for _ in range(rng.randint(1, 3))]
        known = [v.get('id') for v in w['variants'] if isinstance(v, dict) and v.get('id')]
        if known and rng.random() < 0.6:
            w['meta']['variant'] = rng.choice(known)
    if rng.random() < 0.03:
        w['nope'] = rnd_json(rng)
    return w


def gen_expr(rng, depth=0, clean=False):
    r = rng.random()
    if depth > 3 or r < 0.28:
        return rng.choice(CLEAN_ATOMS if clean else ATOMS)
    if r < 0.44:
        return rng.choice(FUNCS) + '(' + ', '.join(gen_expr(rng, depth + 1) for _ in range(rng.randint(0, 3))) + ')'
    if r < 0.60:
        return '(' + gen_expr(rng, depth + 1) + ' ' + rng.choice(OPS) + ' ' + gen_expr(rng, depth + 1) + ')'
    if r < 0.67:
        return '(' + gen_expr(rng, depth + 1) + ' ? ' + gen_expr(rng, depth + 1) + ' : ' + gen_expr(rng, depth + 1) + ')'
    if r < 0.75:
        return '[' + ', '.join(gen_expr(rng, depth + 1) for _ in range(rng.randint(0, 3))) + ']'
    if r < 0.82:
        return '(' + rng.choice(['!', '-', '+', 'not ']) + gen_expr(rng, depth + 1) + ')'
    if r < 0.91:
        return '(' + gen_expr(rng, depth + 1) + '.' + rng.choice(MEMBERS) + ')'
    return '(' + gen_expr(rng, depth + 1) + '[' + gen_expr(rng, depth + 1) + '])'


def gen_exprs(rng, n):
    out = []
    for _ in range(n):
        r = rng.random()
        if r < 0.22:
            out.append(rng.choice(['', ' ']).join(rng.choice(NOISE + ATOMS) for _ in range(rng.randint(1, 7))))
        elif r < 0.26:
            out.append(rng.choice([None, 42, True, [], {}, ['a'], {'a': 1}]))
        else:
            out.append(gen_expr(rng))
    return out


def rnd_json(rng, depth=0):
    r = rng.random()
    if depth > 2 or r < 0.55:
        return rng.choice(SCALARS)
    if r < 0.78:
        return [rnd_json(rng, depth + 1) for _ in range(rng.randint(0, 3))]
    return {rng.choice(NOISE_KEYS): rnd_json(rng, depth + 1) for _ in range(rng.randint(0, 3))}


def gen_effects(rng, depth=0, clean=False):
    if not clean and rng.random() < 0.05:
        return rnd_json(rng)
    n = rng.randint(0, 4) if depth < 3 else rng.randint(0, 1)
    return [gen_effect(rng, depth, clean) for _ in range(n)]


def gen_effect(rng, depth=0, clean=False):
    if clean:
        return gen_clean_effect(rng, depth)
    if rng.random() < 0.04:
        return rnd_json(rng)
    name = rng.choice(EFFECTS)
    if name == 'if':
        ef = {'if': gen_expr(rng), 'then': gen_effects(rng, depth + 1), 'else': gen_effects(rng, depth + 1)}
    elif name == 'let':
        ef = {'let': {rng.choice(['v', 'w', 'x', 'self', 'actor', 'room', 'tick']): rng.choice([gen_expr(rng), rnd_json(rng)])
                      for _ in range(rng.randint(1, 3))}}
    elif name == 'set':
        ef = {'set': rng.choice(PATHS)}
        if rng.random() < 0.5:
            ef['value'] = rnd_json(rng)
        else:
            ef['expr'] = gen_expr(rng)
    elif name == 'inc':
        ef = {'inc': rng.choice(PATHS), 'by': rng.choice([1, 2, -1, gen_expr(rng), None, 'x'])}
    elif name == 'msg':
        ef = {'msg': rng.choice(TEXTS), 'to': rng.choice(REFS)}
    elif name == 'sound':
        ef = {'sound': rng.choice(TEXTS), 'in': rng.choice(REFS), 'loud': rng.choice([1, 3, 7, 'x', None]),
              'far': rng.choice(TEXTS), 'exclude_actor': rng.choice([True, False])}
    elif name == 'spawn':
        ef = {'spawn': gen_entity(rng), 'in': rng.choice(REFS), 'to': rng.choice(REFS), 'unique': rng.choice([True, False])}
    elif name == 'destroy':
        ef = {'destroy': rng.choice(REFS)}
    elif name == 'move':
        ef = {'move': rng.choice(REFS), 'to': rng.choice(REFS)}
    elif name == 'give':
        ef = {'give': rng.choice(REFS), 'to': rng.choice(REFS)}
    elif name == 'door':
        ef = {'door': rng.choice(REFS), 'state': rng.choice(['open', 'closed', 'locked', 'ajar', 5, None]), 'hidden': rng.choice([True, False])}
    elif name in ('reveal', 'hide'):
        ef = {name: rng.choice(REFS)}
    elif name == 'emit':
        ef = {'emit': rng.choice(['boom', 'explode', 'tick', 'use', '', 5, None]), 'data': rnd_json(rng)}
    elif name == 'after':
        ef = {'after': rng.choice([1, 2, 5, 0, -1, 'x', None, 1.5]), 'do': gen_effects(rng, depth + 1)}
    elif name == 'cancel':
        ef = {'cancel': rng.choice([True, 'Stop.', rng.choice(TEXTS)])}
    elif name == 'log':
        ef = {'log': rng.choice(TEXTS)}
    elif name == 'rule':
        ef = {'rule': gen_rule(rng, depth + 1), 'scope': rng.choice(REFS)}
    elif name in ('enable', 'disable'):
        ef = {name: rng.choice(['r_tick', 'ghost', 'r_new', '', 5, None])}
    elif name == 'note':
        ef = {'note': rng.choice(TEXTS), 'to': rng.choice(REFS)}
    elif name == 'end':
        ef = {'end': rng.choice(TEXTS)}
    elif name == 'wipe':
        ef = {'wipe': rng.choice(REFS), 'keep': rng.choice(['capsule', False, None, 5, 'x'])}
    else:
        ef = {'keep': rng.choice(TEXTS), 'src': rng.choice(['capsule', 'x', 5]), 'to': rng.choice(REFS),
              'max': rng.choice([1, 2, 0, 'x']), 'chars': rng.choice([10, 0, None])}
    r = rng.random()   # now and then something about it is wrong
    if r < 0.10 and ef:
        ef[rng.choice(list(ef.keys()))] = rnd_json(rng)
    elif r < 0.18:
        ef[rng.choice(['if', 'to', 'scope', 'expr', 'state', 'then', 'do', 'x', 'id', 'unique'])] = rnd_json(rng)
    elif r < 0.22 and ef:
        del ef[rng.choice(list(ef.keys()))]
    return ef


def gen_rule(rng, depth=0, clean=False):
    if clean:
        return gen_clean_rule(rng, None, depth)
    r = {'on': rng.choice(EVENTS)}
    if rng.random() < 0.7:
        r['do'] = gen_effects(rng, depth)
    if rng.random() < 0.3:
        r['if'] = rng.choice([gen_expr(rng), None, '', 5])
    if rng.random() < 0.2:
        r['chance'] = rng.choice([0.5, 0, 1, 2, -1, 'x', None])
    if rng.random() < 0.2:
        r['every'] = rng.choice([2, 0, 1, -1, 'x', None, 1.5])
    if rng.random() < 0.15:
        r['id'] = rng.choice(['r_tick', 'r_new', 'r2', 'ghost', '', 5, None])
    if rng.random() < 0.15:
        r['priority'] = rng.choice([1, -1, 'x', None])
    if rng.random() < 0.15:
        r['enabled'] = rng.choice([True, False, 'x', None])
    if rng.random() < 0.1:
        r['once'] = rng.choice([True, False])
    if rng.random() < 0.1:
        r['listen'] = rng.choice([True, False])
    if rng.random() < 0.1:
        r['desc'] = rng.choice(TEXTS)
    if rng.random() < 0.08:
        r[rng.choice(['scope', 'episode', 'guard', 'author', 'x'])] = rnd_json(rng)
    return r


def gen_entity(rng, clean=False, eid=None):
    if clean:
        return gen_clean_entity(rng, eid)
    e = {}
    fields = (('id', IDS), ('name', ['Box', 'Crate', 'Lamp', 'x' * 50, 5, None]), ('desc', TEXTS), ('text', TEXTS), ('shape', ['box', 'sphere', 5, None]),
              ('room', ['r1', 'r2', 'ghost', None, 5]), ('holder', ['a1', 'a2', 'ghost', None, 5]),
              ('props', [None, {}, {'takeable': True}, {'on': False, 'weight': 2}, {'_inspectTemplate': 'It is {self.name}'}, {'hidden': True},
                         {'luminous': True, 'switchable': True, 'on': False}, {'locked': True, 'key': 'key'}, {'writable': True}, 'x', 5, []]),
              ('tags', [None, [], ['a', 'b'], 'x', 5]), ('pos', [None, [1, 2], [0.5, 'x'], 'x', [1]]), ('rules', [None, [], [gen_rule(rng, 2)], 'x']),
              ('glyph', [None, 'A', 5]), ('author', [None, 'a1', 5]))
    for k, vals in fields:
        if rng.random() < 0.5:
            e[k] = rng.choice(vals)
    return e


def base_world():
    return {
        'meta': {'name': 'MOULD', 'seed': 11, 'spawn': 'r1'},
        'rooms': [{'id': 'r1', 'name': 'One'}, {'id': 'r2', 'name': 'Two'}],
        'doors': [{'id': 'd1', 'a': 'r1', 'b': 'r2', 'state': 'open'}],
        'entities': [{'id': 'lamp', 'name': 'Lamp', 'room': 'r1', 'props': {'on': False, 'weight': 2}},
                     {'id': 'key', 'name': 'Key', 'room': 'r2', 'props': {'takeable': True}},
                     {'id': 'note', 'name': 'Note', 'room': 'r1', 'text': 'hello'}],
        'agents': [{'id': 'a1', 'name': 'A', 'room': 'r1'}, {'id': 'a2', 'name': 'B', 'room': 'r2'}],
        'rules': [{'id': 'r_tick', 'on': 'tick', 'do': [{'inc': 'vars.ticks', 'by': 1}]}],
        'vars': {'ticks': 0}
    }


META = {
    'name': ['W', 5, None], 'lore': ['Once upon a time {name}', 5], 'language': ['English', 'Português', 5],
    'seed': [7, 0, -1, 'x', 3.5, None], 'spawn': ['r1', 'r2', 'ghost', None, 5],
    'turnMode': ['simultaneous', 'sequential', 'round_robin', 'sideways', None, 5], 'rngMode': ['derived', 'EN-10.2', 'x', None],
    'history': ['full', 'summary', 'off', {'mode': 'summary', 'every': 3}, {'type': 'off'}, 'x', None, 5],
    'limitsPreset': ['sandbox', 'EN-10.2', 'x', None],
    'limits': [None, {}, {'speechChars': 10}, {'maxHistory': 2, 'maxInbox': 1}, {'speechChars': None, 'noteChars': 0}, {'speechChars': -5},
               {'speechChar': 3}, {'speechChars': 'x'}, 5, []],
    'capabilities': [None, {}, {'allowCreate': True}, {'allowCreate': False}, {'allowCreate': 'author'}, {'allowCreate': 'x'},
                     {'maxInventory': None}, {'maxInventory': 0}, {'maxInventory': 2}, {'maxInventory': -1}, {'maxInventory': 'x'},
                     {'allowAgentRules': 'all'}, {'allowAgentRules': 'author'}, {'allowAgentRules': 'none'}, {'allowAgentRules': False},
                     {'allowAgentRules': 'x'}, {'createAnywhere': False}, {'createStructuredProps': False}, {'nope': 1}, 5],
    'memory': [None, {}, {'recentTurns': 2}, {'maxNotes': 3}, {'recentTurns': None, 'maxNotes': 0}, {'claims': False}, {'evidenceMemory': 0},
               {'evidenceMemory': 2}, {'maxBeliefsPerTurn': 1}, {'maxEvidenceIds': 2}, {'maxChat': 1}, {'recentTurns': -1}, {'nope': 1}, 5],
    'prompt': [None, {}, {'fields': ['think', 'action']}, {'fields': ['think', 'action', 'mood']}, {'fields': 'x'}, {'fields': ['1bad']},
               {'templates': {'identity': 'You are {name} in {world}.'}}, {'templates': {'output': 5}}, {'schemaFields': {'think': False, 'rationale': True}},
               {'schemaFields': {'action': False}}, {'schemaFields': {'nope': True}}, {'authorGuide': ''}, {'authorGuide': 'Our own guide'},
               {'authorGuide': 5}, {'baseVerbs': ['look', 'say']}, {'baseVerbs': ['fly']}, {'extra': 'Be brief.'}, 5],
    'verbs': [None, {}, {'pray': 'pray before the altar'}, {'say': 'speak'},
              {'explode': {'description': 'make it explode', 'argsSchema': {'properties': {'target': {}}}, 'example': {'do': 'explode', 'target': 'lamp'}}},
              {'explode': 5}, {'go': 'go'}, 5],
    'channels': [None, {}, {'say': False}, {'whisper': True, 'write': False}, {'pray': True}, {'fly': True}, {'say': 'x'}, 5],
    'meeting': [None, {'rooms': ['r1', 'r2']}, {'rooms': ['r1']}, {'rooms': ['r1', 'ghost']}, {'rooms': 'x'}, 5],
    'forecasts': [None, [], [{'id': 'f1', 'question': 'Will it light?', 'verb': 'use', 'target': 'lamp', 'outcome': 'vars.lit'}],
                  [{'id': 'f1', 'question': 'q', 'verb': 'use', 'target': 'lamp', 'outcome': 'vars.lit', 'required': False}],
                  [{'id': 'f1', 'question': 'q', 'verb': 'use', 'target': 'lamp', 'outcome': '1 +'}],
                  [{'id': 'f1', 'question': 'q', 'verb': 'explode', 'target': 'ghost', 'outcome': 'true'}],
                  [{'id': 'f1', 'question': 'q', 'verb': 'use', 'target': 'lamp'}], 'x'],
    'clues': [None, [], [{'text': 'A clue.'}], [{'text': 'A clue.', 'agent': 'a1', 'room': 'r1', 'from': 1, 'until': 3}],
              [{'text': 'x', 'agent': 'ghost', 'room': 'ghost'}], [{'text': 5}], 'x'],
    'script': [None, [], [{'at': 1, 'do': [{'log': 'script'}]}], [{'at': 2, 'do': [{'set': 'vars.s', 'value': 1}], 'room': 'r1', 'note': 'n'}],
               [{'at': 0, 'do': []}], [{'at': 'x', 'do': 'x'}], [5], 'x'],
    'encoding': [None, 'coords', 'ascii', 'x'], 'affordanceMode': [None, 'minimal', 'declared_verbs', 'full', 'x'],
    'observationAliases': [None, {'tick': 'step'}, {'you': 5}, 5], 'hideObservationFields': [None, ['known_rooms'], ['x', 5], 'x'],
    'hideUnusedObservationFields': [None, True, False, 'x'],
    'observationClock': [None, {'start': '2026-01-31T09:00', 'stepMinutes': 1, 'tz': '-03:00'}, {'start': 'nope'},
                          {'start': '2026-01-31T09:00', 'stepMinutes': 'x'}, 5],
    'observationFormat': [None, {'varied': True}, 5],
    'messages': [None, {}, {'inspectSession': 'You are in {room.name}.'}, {'inspectSelf': 'You are {actor.name}.'}, {'noText': 'Nothing.'},
                 {'inspectSession': '{1 +}'}, 5],
    'publicVars': [None, [], ['x'], 'x'], 'tolerances': [None, {'distributionSum': 0.05}, {'distributionSum': -1}, 5],
    'metrics': [None, [], [{'kind': 'rule_count', 'rule': 'r_tick'}], [{'kind': 'expr', 'expr': 'vars.ticks'}], [{'kind': 'nope'}],
                [{'kind': 'text_rate', 'pattern': '('}], 'x'],
    'truth': [None, [], [{'expr': 'vars.ticks'}], [{'expr': '1 +'}], [{'expr': 1}], 'x'],
    'beliefs': [None, [], [{'pattern': 'lamp', 'truth': 'vars.ticks', 'agent': 'a1'}], [{'pattern': '(', 'truth': 'vars.ticks'}],
                [{'truth': 'x'}], 'x'],
    'params': [None, {}, {'n': 1}, {'n': 'x'}, 5], 'paramValues': [None, {'n': 2}, {'m': 1}, 5],
    'conflictPolicy': [None, 'priority', 'random', {'policy': 'fail_both'}, {'policy': 'x'}, 'x'],
    'maxConcurrentEpisodes': [None, 1, 0, 'x'], 'integrity': [None, False, True, 'x'],
    'aging': [None, {'enabled': True, 'threshold_ms': 0, 'ms_per_tick': 1}, {'enabled': True, 'threshold_ms': 100, 'ms_per_tick': 50},
              {'enabled': 'x'}, 5],
    'genericHints': [None, False, True], 'joint_effect_var': [None, 'vars.x', 5], 'strictComparability': [None, True],
    'recordHistory': [None, False, 'x'], 'onProviderError': [None, 'skip', 5], 'architectureMode': [None, 'x'],
    'focal': [None, {'field': 'x'}, 5], 'condition': [None, {'key': 'k'}], 'agentWorldName': [None, 'The House', 5],
    'historyEvery': [None, 2, 0, 'x'], 'allowCreate': [None, False, 'author', 'x'], 'agentRules': [None, 'author', 'none', False, 'x'],
    'maxInventory': [None, 1, 0, 'x'], 'recentTurns': [None, 2, 'x'], 'maxNotes': [None, 2, -1], 'evidenceMemory': [None, 1, 'x'],
}


META_CLEAN = dict(META)
META_CLEAN['forecasts'] = [None, [], [{'id': 'f1', 'question': 'Will it light?', 'verb': 'use', 'target': 'lamp', 'outcome': 'vars.lit'}],
                           [{'id': 'f1', 'question': 'q', 'verb': 'use', 'target': 'lamp', 'outcome': 'vars.lit', 'required': False}],
                           [{'id': 'f1', 'question': 'q', 'verb': 'explode', 'target': 'ghost', 'outcome': 'true'}],
                           [{'id': 'f1', 'question': 'q', 'verb': 'use', 'target': 'lamp'}], 'x']
META_CLEAN['script'] = [None, [], [{'at': 1, 'do': [{'log': 'script'}]}], [{'at': 2, 'do': [{'set': 'vars.s', 'value': 1}], 'room': 'r1', 'note': 'n'}],
                        [{'at': 0, 'do': []}], [{'at': 'x', 'do': []}], [5], 'x']


def gen_world(rng):
    if rng.random() < 0.6:
        return gen_clean_world(rng)
    if rng.random() < 0.08:
        return rnd_json(rng)
    w = base_world()
    if rng.random() < 0.25:
        w['rooms'].append({'id': rng.choice(['r3', 'r1', '9bad', 'ghost', 5]), 'name': 'Three',
                           'grid': rng.choice([[2, 0], [0, 0], [1], 'x', None]), 'desc': rng.choice(TEXTS),
                           'light': rng.choice([1, 0, 0.5, 'x', None]), 'size': rng.choice([None, [3, 3], [1]]),
                           'props': rng.choice([None, {}, {'k': 1}, 'x']), 'tags': rng.choice([None, [], ['t'], 'x']),
                           'rules': rng.choice([None, [], [gen_rule(rng)], 'x']), 'hidden': rng.choice([None, True, False, 'x'])})
    if rng.random() < 0.2:
        w['doors'].append({'id': rng.choice(['d2', 'd1', '9bad', 5]), 'a': rng.choice(['r1', 'r2', 'r3', 'ghost']),
                           'b': rng.choice(['r1', 'r2', 'r3', 'ghost']), 'state': rng.choice(['open', 'closed', 'locked', 'ajar', 5, None]),
                           'key': rng.choice([None, 'key', 5]), 'hidden': rng.choice([None, True, False]),
                           'rules': rng.choice([None, [], [gen_rule(rng)]]), 'props': rng.choice([None, {}, {'k': 1}]),
                           'name': rng.choice([None, 'Door', 5])})
    for _ in range(rng.choice([0, 0, 1, 2, 3])):
        w['entities'].append(gen_entity(rng))
    for _ in range(rng.choice([0, 0, 1, 1, 2])):
        w['agents'].append({'id': rng.choice(['a3', 'a1', '9bad', 'ghost', 5]), 'name': rng.choice(['C', 'D', 5, None]),
                            'room': rng.choice(['r1', 'r2', 'r3', 'ghost', None, 5]),
                            'controller': rng.choice([None, {'type': 'bot'}, {'type': 'script'}, {'type': 'llm', 'model': 'x'}, {'type': 'mock'},
                                                      {'type': 'nope'}, {'type': 'bot', 'apiKey': 'sk-fuzz'}, 'x', 5]),
                            'canAuthor': rng.choice([None, True, False, 'x']), 'active': rng.choice([None, True, False, 'x']),
                            'goal': rng.choice([None, 'Find the key.', '{name} wants {bogus}', 5]), 'persona': rng.choice([None, 'Curious.', 5]),
                            'props': rng.choice([None, {}, {'k': 1}]), 'tags': rng.choice([None, [], ['t']]),
                            'stats': rng.choice([None, {}, {'actions': 3}, 'x'])})
    if rng.random() < 0.5:
        w['rules'] = [gen_rule(rng) for _ in range(rng.randint(0, 4))]
    else:
        for _ in range(rng.randint(0, 3)):
            w['rules'].append(gen_rule(rng))
    if rng.random() < 0.2:
        w['rooms'][0]['rules'] = [gen_rule(rng)]
    if rng.random() < 0.2:
        w['entities'][0]['rules'] = [gen_rule(rng)]
    if rng.random() < 0.1:
        w['doors'][0]['rules'] = [gen_rule(rng)]
    if rng.random() < 0.15:
        w['recipes'] = [rng.choice([{'a': 'key', 'b': 'lamp', 'result': {'id': 'torch', 'name': 'Torch'}},
                                    {'a': 'key', 'b': 'note', 'result': {'id': 'torch', 'name': 'Torch'}, 'if': gen_expr(rng),
                                     'do': gen_effects(rng), 'msg': rng.choice(TEXTS), 'consume': False},
                                    {'a': 'key'}, {'a': 'key', 'b': 'lamp', 'result': 'x'}, 5,
                                    {'a': 'cap:on', 'b': 'lamp', 'result': {'id': 't2', 'name': 'T2'}}]) for _ in range(rng.randint(1, 2))]
    if rng.random() < 0.3:
        w['vars'] = rng.choice([{}, {'x': 1}, {'x': [1, 2], 'y': {'a': 1}}, {'x': None}, 'x', 5, []])
    for k, vals in META.items():
        if rng.random() < 0.08:
            w['meta'][k] = rng.choice(vals)
    if rng.random() < 0.05:
        w['meta'][rng.choice(['nope', 'rooms', 'rules', 'id', 'x'])] = rnd_json(rng)
    if rng.random() < 0.05:
        w['meta'] = rnd_json(rng)
    if rng.random() < 0.12:
        w['variants'] = [rng.choice([{'id': 'v1', 'name': 'One', 'meta': {'limits': {'speechChars': 5}}}, {'id': 'v1', 'rules': [gen_rule(rng)]},
                                     {'id': 'v2', 'entities': [gen_entity(rng)], 'vars': {'x': 2}}, {'id': 'v1', 'remove': ['lamp']},
                                     {'name': 'no id'}, {'id': 'v1'}, 5]) for _ in range(rng.randint(1, 3))]
        if rng.random() < 0.5 and isinstance(w.get('meta'), dict):
            w['meta']['variant'] = rng.choice(['v1', 'v2', 'nope'])
    if rng.random() < 0.06:
        w[rng.choice(['rooms', 'doors', 'entities', 'agents', 'rules', 'recipes', 'vars', 'meta', 'nope'])] = rnd_json(rng)
    return w


def gen_patch(rng):
    if rng.random() < 0.05:
        return rnd_json(rng)
    op = rng.choice(PATCH_OPS + ['nope', None])
    p = {}
    if op is not None:
        p['op'] = op
    if op in ('add_rule', None) and rng.random() < 0.7:
        p['rule'] = gen_rule(rng)
    if op == 'add_entity' or (op is None and rng.random() < 0.1):
        p['entity'] = gen_entity(rng)
    if op == 'modify_entity' or (op is None and rng.random() < 0.1):
        p['id'] = rng.choice(PATCH_IDS)
        p['changes'] = rng.choice([{'name': 'X'}, {'props': {'on': True}}, {'room': 'r2'}, {'holder': 'a1'}, {'holder': None},
                                   {'room': 'r1', 'holder': 'a2'}, {'id': 'other'}, {'rules': [gen_rule(rng)]}, {'pos': [1, 2]},
                                   {'text': 'written'}, rnd_json(rng), {}, None, 'x'])
    if op in ('remove', 'remove_room', 'remove_agent') or (op is None and rng.random() < 0.1):
        p['id'] = rng.choice(PATCH_IDS)
    if op == 'remove_room' and rng.random() < 0.6:
        p['moveTo'] = rng.choice(['r1', 'r2', 'ghost', None, 5])
    if op == 'add_room' or (op is None and rng.random() < 0.1):
        p['room'] = {'id': rng.choice(PATCH_IDS), 'name': rng.choice(['Three', 5, None]), 'grid': rng.choice([None, [2, 0], [0, 0], 'x']),
                     'rules': rng.choice([None, [], [gen_rule(rng)], 'x']), 'props': rng.choice([None, {}, {'k': 1}]),
                     'tags': rng.choice([None, [], ['t'], 'x']), 'size': rng.choice([None, [3, 3]]), 'desc': rng.choice(TEXTS)}
    if op == 'add_door' or (op is None and rng.random() < 0.1):
        p['door'] = {'id': rng.choice(PATCH_IDS), 'a': rng.choice(['r1', 'r2', 'r3', 'ghost', None, 5]), 'b': rng.choice(['r1', 'r2', 'r3', 'ghost', None, 5]),
                     'state': rng.choice(['open', 'closed', 'locked', 'ajar', None, 5]), 'key': rng.choice([None, 'key', 5]),
                     'hidden': rng.choice([None, True, False, 'x']), 'rules': rng.choice([None, [], [gen_rule(rng)]])}
    if op == 'add_recipe' or (op is None and rng.random() < 0.1):
        p['recipe'] = rng.choice([{'a': 'key', 'b': 'lamp', 'result': {'id': 'torch', 'name': 'Torch'}},
                                  {'a': 'key', 'b': 'note', 'result': {'id': 't2', 'name': 'T2'}, 'do': gen_effects(rng), 'msg': rng.choice(TEXTS)},
                                  {'a': 'key'}, {'a': 'key', 'b': 'lamp', 'result': 'x'}, 5])
    if op == 'add_agent' or (op is None and rng.random() < 0.1):
        p['agent'] = rng.choice([{'id': rng.choice(PATCH_IDS), 'name': 'C', 'room': rng.choice(['r1', 'r2', 'r3', 'ghost', None]),
                                  'controller': rng.choice([{'type': 'bot'}, {'type': 'llm', 'apiKey': 'sk-fuzz'}, {'type': 'script'}]),
                                  'canAuthor': rng.choice([None, True, False])}, {'id': 'a3', 'name': 'C', 'rules': 'x'}, 'a6', 5, None, {'id': 'a4'}])
    if op == 'set' or (op is None and rng.random() < 0.1):
        p['path'] = rng.choice(PATHS)
        p['value'] = rnd_json(rng)
        if rng.random() < 0.3:
            p['scope'] = rng.choice(PATCH_IDS)
    if op == 'effects' or (op is None and rng.random() < 0.1):
        p['do'] = gen_effects(rng)
        if rng.random() < 0.3:
            p['actor'] = rng.choice(PATCH_IDS)
        if rng.random() < 0.3:
            p['room'] = rng.choice(['r1', 'r2', 'r3', 'ghost', None])
    if op == 'message' or (op is None and rng.random() < 0.1):
        p['to'] = rng.choice(REFS)
        p['text'] = rng.choice(TEXTS)
    if rng.random() < 0.05:
        p[rng.choice(['id', 'op', 'scope', 'moveTo', 'path', 'value', 'rule', 'agent', 'x'])] = rnd_json(rng)
    return p


EXPR_FUZZ = r"""
(exprs) => {
  const HL = window.HL, M = window.__m;
  const E = new HL.Engine(M.base());
  const c = E.ctx({ actor: E.w.agents.a1, target: E.w.entities.key, item: E.w.entities.note, self: E.w.entities.lamp, room: E.w.rooms.r1, event: { type: 'use', text: 'hi' } });
  const bad = []; let compiled = 0, rejected = 0, evaluated = 0;
  const isErr = e => e instanceof Error && typeof e.message === 'string';
  const short = s => (typeof s === 'string' ? s : JSON.stringify(s)).slice(0, 90);
  for (const src of exprs) {
    try { HL.Expr.compile(src); compiled++; } catch (e) { rejected++; if (!isErr(e)) bad.push({ at: 'compile', src: short(src), err: String(e) }); }
    try { const v = HL.Expr.evaluate(src, c); evaluated++; if (typeof v === 'function') bad.push({ at: 'evaluate', src: short(src), err: 'a function' }); }
    catch (e) { if (!isErr(e)) bad.push({ at: 'evaluate', src: short(src), err: String(e) }); }
    try { HL.Expr.tpl('x {' + src + '} y', c); } catch (e) { bad.push({ at: 'tpl', src: short(src), err: String(e) }); }
    try { HL.Expr.tplErrors(src); } catch (e) { bad.push({ at: 'tplErrors', src: short(src), err: String(e) }); }
    try { HL.Expr.assign(src, 1, c); } catch (e) { if (!isErr(e)) bad.push({ at: 'assign', src: short(src), err: String(e) }); }
  }
  return { n: exprs.length, compiled, rejected, evaluated, bad: bad.slice(0, 8), badCount: bad.length };
}
"""

WORLD_FUZZ = r"""
async (specs) => {
  const HL = window.HL;
  const bad = []; let loaded = 0, rejected = 0, ticks = 0, errors = 0, findings = 0;
  const where = e => (e && e.name) + ': ' + (e && e.message || e) + ' @ ' + String(e && e.stack || '').split('\n').slice(1, 4).join(' | ');
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i], tag = 'case ' + i + ' ' + JSON.stringify(spec).slice(0, 160);
    try { const errs = HL.validateSpec(spec); if (!Array.isArray(errs) || errs.some(e => typeof e !== 'string')) bad.push({ tag, at: 'validateSpec', err: JSON.stringify(errs).slice(0, 120) }); else errors += errs.length; }
    catch (e) { bad.push({ tag, at: 'validateSpec', err: where(e) }); }
    try { const f = HL.lintWorld(spec); if (!Array.isArray(f)) bad.push({ tag, at: 'lintWorld', err: 'not a list' }); else findings += f.length; }
    catch (e) { bad.push({ tag, at: 'lintWorld', err: where(e) }); }
    let E = null;
    try { E = new HL.Engine(spec); loaded++; }
    catch (e) { rejected++; if (!(e && e.name === 'Error' && /^Invalid world:/.test(e.message))) bad.push({ tag, at: 'load', err: where(e) }); }
    if (!E) continue;
    try {
      for (const id of Object.keys(E.w.agents)) E.observe(id);
      ticks += await HL.runTicks(E, 4, HL.botDecider(1000 + i));
      const h = E.stateHash();
      if (typeof h !== 'string' || !/^[0-9a-f]{64}$/.test(h)) bad.push({ tag, at: 'stateHash', err: String(h) });
    } catch (e) { bad.push({ tag, at: 'run', err: where(e) }); }
  }
  return { n: specs.length, loaded, rejected, ticks, errors, findings, bad: bad.slice(0, 10), badCount: bad.length };
}
"""

PATCH_FUZZ = r"""
async (patches) => {
  const HL = window.HL, M = window.__m;
  const bad = []; let applied = 0, failed = 0, ticks = 0;
  const where = e => (e && e.name) + ': ' + (e && e.message || e) + ' @ ' + String(e && e.stack || '').split('\n').slice(1, 4).join(' | ');
  for (let i = 0; i < patches.length; i++) {
    const E = new HL.Engine(M.base()), tag = 'case ' + i + ' ' + JSON.stringify(patches[i]).slice(0, 160);
    const before = M.finger(E);
    try { E.patch(patches[i]); applied++; }
    catch (e) {
      failed++;
      if (!(e instanceof Error)) bad.push({ tag, at: 'patch', err: String(e) });
      else if (M.finger(E) !== before) bad.push({ tag, at: 'rollback', err: where(e) });
    }
    try { ticks += await HL.runTicks(E, 2, HL.botDecider(2000 + i)); if (typeof E.stateHash() !== 'string') bad.push({ tag, at: 'stateHash', err: 'not a string' }); }
    catch (e) { bad.push({ tag, at: 'run', err: where(e) }); }
  }
  return { n: patches.length, applied, failed, ticks, bad: bad.slice(0, 10), badCount: bad.length };
}
"""


def section_fuzz(page):
    rng = random.Random(SEED)
    exprs = gen_exprs(rng, 800)
    r = page.evaluate(EXPR_FUZZ, exprs)
    check('fuzz: expressions compile or are rejected, and never throw anything but an Error',
          r['badCount'] == 0 and r['rejected'] >= 100 and r['evaluated'] >= 300,
          jd({k: r[k] for k in ('n', 'compiled', 'rejected', 'evaluated', 'bad', 'badCount')}, 700))
    worlds = [gen_world(rng) for _ in range(400)]
    r = page.evaluate(WORLD_FUZZ, worlds)
    check('fuzz: worlds are validated and linted, load or are refused as invalid, and run without a crash',
          r['badCount'] == 0 and r['loaded'] >= 100 and r['rejected'] >= 50 and r['ticks'] >= 300 and r['errors'] > 0 and r['findings'] > 0,
          jd({k: r[k] for k in ('n', 'loaded', 'rejected', 'ticks', 'errors', 'findings', 'bad', 'badCount')}, 1200))
    patches = [gen_patch(rng) for _ in range(300)]
    r = page.evaluate(PATCH_FUZZ, patches)
    check('fuzz: patches apply or are rejected, a rejected one leaves the engine whole, and the engine runs on',
          r['badCount'] == 0 and r['applied'] >= 50 and r['failed'] >= 50 and r['ticks'] >= 300,
          jd({k: r[k] for k in ('n', 'applied', 'failed', 'ticks', 'bad', 'badCount')}, 1200))


ROUND_TRIP = r"""
async (args) => {
  const HL = window.HL, HW = window.HL_WORLD, app = window.HAL_APP, M = window.__m, res = [];
  const run = async (name, spec, pre) => {
    const out = { name };
    try {
      const A = new HL.Engine(spec);
      const h0 = A.stateHash();
      for (const p of (pre || [])) A.patch(p);
      await HL.runTicks(A, args.before, HL.botDecider(args.seed));
      const snap = JSON.parse(JSON.stringify(A.snapshot()));
      const B = new HL.Engine(snap);
      out.same = A.stateHash() === B.stateHash();
      out.tick = A.w.meta.tick;
      out.changed = A.stateHash() !== h0;
      await HL.runTicks(A, args.after, HL.botDecider(args.seed));
      await HL.runTicks(B, args.after, HL.botDecider(args.seed));
      out.future = A.stateHash() === B.stateHash();
      out.hash = A.stateHash().slice(0, 12);
    } catch (e) { out.error = (e && e.name) + ': ' + (e && e.message || e) + ' @ ' + String(e && e.stack || '').split('\n').slice(1, 4).join(' | '); }
    res.push(out);
  };
  await run('the test world', M.base());
  await run('the default house', HW.DEFAULT_WORLD);
  await run('catalog p1_4', HW.scenario('p1_4'));
  await run('catalog p8_1', HW.scenario('p8_1'));
  const row = (HW.P8_PILOT || [])[0];
  if (row) await run('pilot ' + row.protocol + ' / ' + row.threat, app.p8Spec(row.protocol, row.threat));
  await run('a world shaped by patches', M.base(), [
    { op: 'add_room', room: { id: 'r3', name: 'Three' } },
    { op: 'add_door', door: { id: 'd2', a: 'r1', b: 'r3', state: 'closed' } },
    { op: 'add_entity', entity: { id: 'crate', name: 'Crate', room: 'r3', props: { takeable: true } } },
    { op: 'modify_entity', id: 'lamp', changes: { holder: 'a2', props: { on: true } } },
    { op: 'add_agent', agent: { id: 'a3', name: 'C', room: 'r3' } },
    { op: 'remove_agent', id: 'a1' },
    { op: 'add_rule', rule: { id: 'r_enter', on: 'enter', do: [{ inc: 'vars.entered', by: 1 }] } },
    { op: 'set', path: 'vars.cfg', value: { n: 3 } },
    { op: 'effects', do: [{ spawn: { id: 'coin', name: 'Coin', room: 'r2' } }, { note: 'a coin appeared', to: 'a2' }] },
    { op: 'message', to: 'all', text: 'the house changes' }]);
  return res;
}
"""

POLICY = r"""
() => {
  const HL = window.HL, out = {};
  const spec = () => ({
    meta: { name: 'OPEN', seed: 3, spawn: 'r1' },
    rooms: [{ id: 'r1', name: 'One' }, { id: 'r2', name: 'Two' }],
    doors: [{ id: 'd1', a: 'r1', b: 'r2' }],
    entities: [1, 2, 3, 4, 5, 6].map(i => ({ id: 'stone' + i, name: 'Stone ' + i, room: 'r1', props: { takeable: true } })),
    agents: [{ id: 'a1', name: 'A', room: 'r1' }, { id: 'a2', name: 'B', room: 'r2' }]
  });
  const act = (E, d) => E.act('a1', d) || { status: 'absent', text: '' };
  const long = 'x'.repeat(5000);
  const says = E => E.log.events.filter(e => e.type === 'say').at(-1);

  {   // a world that declares nothing
    const E = new HL.Engine(spec());
    out.caps = E.capabilities(); out.limits = E.limits(); out.mem = E.memCfg();
    out.lim = E.lim('speechChars', long).length;
    out.takes = [1, 2, 3, 4, 5, 6].map(i => act(E, { action: { do: 'take', target: 'stone' + i } }).status);
    out.holding = E.inventory('a1').length;
    const cr = act(E, { action: { do: 'create', name: 'Remote', room: 'r2', props: { tag: 'red', nested: { a: 1 }, list: [1, 2] }, rules: [{ on: 'use', do: [{ msg: 'click' }] }] } });
    const remote = Object.values(E.w.entities).find(e => e.name === 'Remote');
    out.create = { status: cr.status, room: remote ? remote.room : null, nested: remote && remote.props.nested ? remote.props.nested.a : null,
                   list: remote ? JSON.stringify(remote.props.list) : null, rules: remote ? remote.rules.length : -1 };
    const dr = act(E, { action: { do: 'define_rule', rule: { id: 'r_agent', on: 'tick', do: [{ inc: 'vars.n', by: 1 }] } } });
    const made = E.allRules().find(r => r.id === 'r_agent');
    out.defineRule = { status: dr.status, found: !!made, author: made ? made.author : null };
    for (let i = 0; i < 30; i++) act(E, { note: 'note ' + i, action: { do: 'wait' } });
    out.notes = E.mind('a1').notes.length;
    const say = act(E, { action: { do: 'say', text: long } });
    const said = says(E);
    out.say = { status: say.status, len: said ? said.text.length : -1 };
    for (let i = 0; i < 5; i++) act(E, { action: { do: 'wait' } });
    out.recent = E.observe('a1', false).recent.length;
    const p = HL.buildSystemPrompt(E, E.w.agents.a1, HL.renderAuthorGuide(HL.WORLD_SCHEMA));
    out.prompt = { create: p.includes('create {'), defineRule: p.includes('define_rule {'), guide: p.includes('AUTHOR GUIDE') && p.includes('AUTHOR GUIDE — THE HOUSE AT THE LIMIT') };
  }
  {   // the guide in the prompt is the world's to keep, replace or remove
    const P = (meta) => { const s = spec(); if (meta) s.meta.prompt = meta; const E = new HL.Engine(s); return HL.buildSystemPrompt(E, E.w.agents.a1, 'THE GUIDE'); };
    const def = P(), off = P({ authorGuide: '' }), own = P({ authorGuide: 'OUR OWN GUIDE' });
    out.guide = { def: def.includes('AUTHOR GUIDE') && def.includes('THE GUIDE'), off: !off.includes('AUTHOR GUIDE') && !off.includes('THE GUIDE'),
                  own: own.includes('OUR OWN GUIDE') && !own.includes('THE GUIDE') };
  }
  {   // a world that declares its limits
    const s = spec();
    s.meta.capabilities = { maxInventory: 2, allowCreate: false, allowAgentRules: 'none' };
    s.meta.memory = { recentTurns: 2, maxNotes: 3 };
    s.meta.limits = { speechChars: 10 };
    const E = new HL.Engine(s);
    out.lcaps = E.capabilities(); out.lmem = E.memCfg(); out.speech = E.limits().speechChars;
    out.ltakes = [1, 2, 3].map(i => act(E, { action: { do: 'take', target: 'stone' + i } }).status);
    out.lholding = E.inventory('a1').length;
    out.lcreate = act(E, { action: { do: 'create', name: 'Remote' } }).status;
    out.ldefine = act(E, { action: { do: 'define_rule', rule: { id: 'r_agent', on: 'tick', do: [] } } }).status;
    for (let i = 0; i < 5; i++) act(E, { note: 'note ' + i, action: { do: 'wait' } });
    out.lnotes = E.mind('a1').notes.length;
    act(E, { action: { do: 'say', text: 'x'.repeat(50) } });
    const said = says(E);
    out.lsay = said ? said.text : '';
    for (let i = 0; i < 5; i++) act(E, { action: { do: 'wait' } });
    out.lrecent = E.observe('a1', false).recent.length;
    const p = HL.buildSystemPrompt(E, E.w.agents.a1, 'THE GUIDE');
    out.lprompt = { create: p.includes('create {'), defineRule: p.includes('define_rule {'), guide: p.includes('AUTHOR GUIDE') };
  }
  return out;
}
"""


def section_round_trip(page):
    res = page.evaluate(ROUND_TRIP, {'before': 6, 'after': 6, 'seed': 5})
    for r in res:
        check('round trip: ' + r['name'] + ' reloads from its snapshot and plays the same future',
              r.get('same') is True and r.get('future') is True and r.get('changed') is True and r.get('tick') == 6, jd(r, 400))
    check('round trip: the test world, the house, two catalog worlds, a pilot arm and a patched world',
          [r['name'] for r in res] == ['the test world', 'the default house', 'catalog p1_4', 'catalog p8_1',
                                       res[4]['name'] if len(res) > 4 else '', 'a world shaped by patches']
          and len(res) == 6 and res[4]['name'].startswith('pilot '), jd([r['name'] for r in res]))


def section_policy(page):
    r = page.evaluate(POLICY)
    check('policy: a world that declares nothing has every capability open',
          r['caps'] == {'allowCreate': True, 'createAnywhere': True, 'createStructuredProps': True, 'allowAgentRules': 'all', 'maxInventory': None}, jd(r['caps']))
    check('policy: a world that declares nothing has no limit', len(r['limits']) == 22 and all(v is None for v in r['limits'].values()) and r['lim'] == 5000, jd(r['limits']))
    check('policy: a world that declares nothing has no memory cap',
          r['mem'] == {'recentTurns': None, 'maxNotes': None, 'claims': True, 'evidenceMemory': None, 'maxBeliefsPerTurn': None,
                       'maxEvidenceIds': None, 'maxChat': None}, jd(r['mem']))
    check('policy: an agent holds as many objects as it can take', r['takes'] == ['ok'] * 6 and r['holding'] == 6, jd({'takes': r['takes'], 'holding': r['holding']}))
    c = r['create']
    check('policy: an agent creates anywhere, with structured props and with rules',
          c['status'] == 'ok' and c['room'] == 'r2' and c['nested'] == 1 and c['list'] == '[1,2]' and c['rules'] == 1, jd(c))
    d = r['defineRule']
    check('policy: any agent defines a rule', d['status'] == 'ok' and d['found'] and d['author'] == 'a1', jd(d))
    check('policy: notes, speech and recent turns are not capped',
          r['notes'] == 30 and r['say']['status'] == 'ok' and r['say']['len'] == 5000 and r['recent'] == 43, jd({'notes': r['notes'], 'say': r['say'], 'recent': r['recent']}))
    check('policy: the prompt offers create and define_rule, with the guide',
          r['prompt']['create'] and r['prompt']['defineRule'] and r['prompt']['guide'], jd(r['prompt']))
    g = r['guide']
    check('policy: the guide in the prompt is the world\'s to keep, replace or remove', g['def'] and g['off'] and g['own'], jd(g))
    check('policy: a world that declares limits gets exactly those',
          r['lcaps'] == {'allowCreate': False, 'createAnywhere': True, 'createStructuredProps': True, 'allowAgentRules': 'none', 'maxInventory': 2}
          and r['lmem']['recentTurns'] == 2 and r['lmem']['maxNotes'] == 3 and r['speech'] == 10, jd({'caps': r['lcaps'], 'mem': r['lmem'], 'speech': r['speech']}))
    check('policy: the declared limits are applied',
          r['ltakes'] == ['ok', 'ok', 'fail'] and r['lholding'] == 2 and r['lcreate'] == 'fail' and r['ldefine'] == 'fail'
          and r['lnotes'] == 3 and len(r['lsay']) == 10 and r['lrecent'] == 2,
          jd({k: r[k] for k in ('ltakes', 'lholding', 'lcreate', 'ldefine', 'lnotes', 'lsay', 'lrecent')}))
    check('policy: the prompt follows the declared capabilities',
          not r['lprompt']['create'] and not r['lprompt']['defineRule'] and not r['lprompt']['guide'], jd(r['lprompt']))


# ------------------------------------------------------------------ G. immersion
# The view of the agent (meta.observationAliases, hideObservationFields, hideUnusedObservationFields,
# observationClock) must be what reaches the agent on every path: the legacy controller (covered by
# tests/test_regression_limits.py), the architecture modes and manual play.
def handler(route, request):
    body = json.loads(request.post_data or '{}')
    reply = {'think': 'A canned answer.', 'action': {'do': 'wait'}}
    route.fulfill(status=200, content_type='application/json',
                  body=json.dumps({'id': 'gen-mock', 'object': 'chat.completion', 'model': body.get('model', 'mock'),
                                   'choices': [{'index': 0, 'finish_reason': 'stop',
                                                'message': {'role': 'assistant', 'content': json.dumps(reply)}}],
                                   'usage': {'prompt_tokens': 1, 'completion_tokens': 1}}))


IMMERSION = r"""
async () => {
  const HL = window.HL, app = window.HAL_APP, M = window.__m, $ = s => document.querySelector(s);
  const out = {};
  const view = (extra) => {
    const s = M.base();
    Object.assign(s.meta, {
      observationAliases: { tick: 'step', room: 'session', see: 'workspace', last_result: 'last_output' },
      hideObservationFields: ['you.room', 'known_rooms'],
      hideUnusedObservationFields: true,
      observationClock: { start: '2026-01-31T09:00', tz: '-03:00', field: 'time', stepMinutes: 1 }
    });
    if (extra) Object.assign(s.meta, extra);
    return s;
  };
  const parse = content => JSON.parse(content.slice(content.indexOf('OBSERVATION:') + 'OBSERVATION:'.length));
  const capture = () => {
    const calls = [];
    const invoke = async (messages, role, sent) => { calls.push({ role, content: messages[1].content, sent, n: messages.length }); return { text: '{"think":"ok","action":{"do":"wait"}}' }; };
    return { calls, invoke };
  };
  // the frame size is declared here: the engine refuses to draw a vision frame without a declaration
  const frameIds = E => { E.w.agents.a1.controller.architectureLimits = { frameSize: 112 }; return HL.archVisualFrame(E, 'a1', E.observe('a1')).legend.map(x => x.id); };

  // 1. an architecture receives the view
  {
    const E = new HL.Engine(view()), obs = E.observe('a1'), cap = capture();
    const r = await HL.architectureDecide(E, 'a1', obs, 'isolated', cap.invoke);
    const sent = parse(cap.calls[0].content);
    out.arch = {
      ok: !!r.decision, roles: cap.calls.map(c => c.role), keys: Object.keys(sent), step: sent.step, tick: obs.tick,
      session: sent.session && sent.session.id, workspace: (sent.workspace || []).map(x => x.id),
      same: JSON.stringify(cap.calls[0].sent.observation) === JSON.stringify(sent),
      internal: Object.keys(obs).includes('tick') && Object.keys(obs).includes('see') && Object.keys(obs).includes('known_rooms')
    };
  }
  // 2. the episodes it retrieves are views as well
  {
    const E = new HL.Engine(view());
    await HL.runTicks(E, 3, HL.botDecider(5));   // observations at ticks 1, 2 and 3
    const obs = E.observe('a1'), cap = capture();
    await HL.architectureDecide(E, 'a1', obs, 'memory', cap.invoke);
    const sent = parse(cap.calls[0].content), rec = HL.archRecall(E, 'a1', 'lamp one', 4);
    const isView = o => !!o && 'step' in o && !('tick' in o) && !('known_rooms' in o) && !('recent' in o) && !('notes' in o);
    out.recall = {
      n: (sent.retrieved_episodes || []).length, views: (sent.retrieved_episodes || []).every(x => isView(x.observation)),
      tool: rec.length > 0 && rec.every(x => isView(x.observation)),
      internal: E.log.observations.every(r => 'tick' in r.obs && 'see' in r.obs)
    };
  }
  // 3. the app records what each call of an architecture received
  {
    app.loadWorld(view(), true);
    app.E.setController('a1', { type: 'llm', provider: 'ollama', model: 'ref', architecture: 'council' });
    await app.sim.step();
    const calls = app.E.log.llm;
    out.app = {
      n: calls.length, tick: app.E.w.meta.tick, roles: calls.map(c => c.role), arch: calls.map(c => c.architecture),
      sent: calls.map(c => { const s = (c.request_payload || {}).observation_sent; return s ? { step: s.step, workspace: (s.workspace || []).length, hasTick: 'tick' in s, hasEpisodes: 'retrieved_episodes' in s } : null; }),
      jsonNull: calls.every(c => c.request_payload && c.request_payload.observation_json === null),
      endpoint: calls.map(c => ((c.request_payload || {}).request || {}).endpoint || null),
      errors: calls.map(c => c.error || null), parse: calls.map(c => c.parse_ok), llmCall: calls.length ? calls[calls.length - 1].id : null
    };
  }
  // 4. the image of the vision architecture shows what the view shows
  {
    const E = new HL.Engine(view()), obs = E.observe('a1');
    out.frame = {
      ids: frameIds(E), view: (E.agentView(obs).workspace || []).map(x => x.id),
      hidden: frameIds(new HL.Engine(view({ hideObservationFields: ['you.room', 'known_rooms', 'see'] }))).length,
      renamed: frameIds(new HL.Engine(view({ observationAliases: { tick: 'step', room: 'session', see: 'workspace' } }))).length
    };
  }
  // 5. manual play: the person sees the view, the chips offer what it shows, the call records it
  {
    app.loadWorld(view(), true);
    app.E.setController('a1', { type: 'manual' });
    const pending = app.sim.decide('a1', app.E.observe('a1'));
    const q = app.st.manualQ[0], shown = JSON.parse($('#mObs').textContent);
    $('#mChips .chip[data-chip="inspect"]').click();
    const chip = JSON.parse($('#mResp').value).action.target;
    app.finishManual({ think: 'manual', action: { do: 'wait' } });
    const res = await pending, call = app.E.log.llm[app.E.log.llm.length - 1];
    out.manual = {
      view: q.view !== q.obs, same: JSON.stringify(shown) === JSON.stringify(q.view), step: shown.step, workspace: 'workspace' in shown,
      chip, modal: $('#modal').classList.contains('on'), queue: app.st.manualQ.length,
      provider: call.provider, json: call.request_payload.observation_json.tick, userOk: call.user === 'OBSERVATION:\n' + JSON.stringify(q.view),
      sentIsView: call.request_payload.observation_sent === q.view, sent: call.request_payload.observation_sent ? call.request_payload.observation_sent.step : null,
      n: app.E.log.llm.length, llmCall: res.meta.llmCall
    };
  }
  // a field the world hides is not offered
  {
    app.loadWorld(view({ hideObservationFields: ['you.room', 'known_rooms', 'exits'] }), true);
    app.E.setController('a1', { type: 'manual' });
    const pending = app.sim.decide('a1', app.E.observe('a1'));
    $('#mChips .chip[data-chip="move"]').click();
    out.hiddenChip = JSON.parse($('#mResp').value).action.to;
    app.finishManual({ action: { do: 'wait' } });
    await pending;
  }
  // a world without the options is untouched
  {
    app.loadWorld(M.base(), true);
    app.E.setController('a1', { type: 'manual' });
    const obs = app.E.observe('a1');
    const pending = app.sim.decide('a1', obs);
    $('#mChips .chip[data-chip="move"]').click();
    const chip = JSON.parse($('#mResp').value).action.to;
    app.finishManual({ action: { do: 'wait' } });
    await pending;
    const call = app.E.log.llm[app.E.log.llm.length - 1];
    out.plain = { queue: app.st.manualQ.length, chip, user: call.user === 'OBSERVATION:\n' + JSON.stringify(obs),
                  sent: 'observation_sent' in call.request_payload, sys: (call.request_payload.system_prompt || '').length > 0 };
  }
  return out;
}
"""


def section_immersion(page):
    r = page.evaluate(IMMERSION)
    a = r['arch']
    check('immersion: an architecture receives the view of the agent, not the internal observation',
          a['ok'] and a['roles'] == ['decision'] and a['step'] == a['tick'] and a['session'] == 'r1' and a['workspace'] == ['lamp', 'note']
          and 'tick' not in a['keys'] and 'room' not in a['keys'] and 'see' not in a['keys'] and 'known_rooms' not in a['keys']
          and 'time' in a['keys'] and 'recent' not in a['keys'] and 'notes' not in a['keys'] and 'knowledge' not in a['keys']
          and a['same'] and a['internal'], jd(a))
    c = r['recall']
    check('immersion: the episodes an architecture retrieves are views as well',
          c['n'] == 2 and c['views'] and c['tool'] and c['internal'], jd(c))
    b = r['app']
    check('immersion: every call of an architecture records what it received',
          b['n'] == 3 and sorted(b['roles']) == ['decision', 'specialist_1', 'specialist_2'] and all(x == 'council' for x in b['arch'])
          and b['tick'] == 1 and all(s and s['step'] == 1 and s['workspace'] == 2 and not s['hasTick'] and s['hasEpisodes'] for s in b['sent'])
          and b['jsonNull'] and all(e == 'http://localhost:11434/v1/chat/completions' for e in b['endpoint'])
          and all(e is None for e in b['errors']) and all(b['parse']) and b['llmCall'] == 3, jd(b))
    f = r['frame']
    check('immersion: the image of the vision architecture shows what the view shows',
          f['ids'] == ['lamp', 'note'] and f['ids'] == f['view'] and f['hidden'] == 0 and f['renamed'] == 2, jd(f))
    m = r['manual']
    check('immersion: manual play shows the view, offers only what it shows, and records it',
          m['view'] and m['same'] and m['step'] == 0 and m['workspace'] and m['chip'] == 'lamp' and r['hiddenChip'] == ''
          and not m['modal'] and m['queue'] == 0 and m['provider'] == 'manual' and m['userOk'] and m['sentIsView']
          and m['json'] == 0 and m['sent'] == 0 and m['llmCall'] == m['n'], jd(m))
    p = r['plain']
    check('immersion: a world without the options is untouched in manual play',
          p['queue'] == 0 and p['chip'] == 'd1' and p['user'] and not p['sent'] and p['sys'], jd(p))


# ------------------------------------------------------------------ H. spatial truth
# One position per object, a property of the world: what declares pos stands there (clamped to the
# 5x5 grid), anything else goes to a free cell chosen from its id. The layout (meta.encoding), the
# image of the vision architecture and the map all read that one layout.
SPATIAL = r"""
async () => {
  const HL = window.HL, app = window.HAL_APP, M = window.__m;
  const out = {};
  const world = (ents, meta) => { const s = M.base(); s.entities = ents; if (meta) Object.assign(s.meta, meta); return s; };
  const cells = E => { const o = {}; for (const [id, p] of E.roomLayout('r1')) o[id] = [p.x, p.y, p.placed]; return o; };
  const briefs = E => E.entitiesIn('r1', false).map(e => ({ id: e.id, name: e.name }));
  const ents = [
    { id: 'crate', name: 'Crate', room: 'r1', pos: [1.5, 2] },
    { id: 'far', name: 'Far', room: 'r1', pos: [9, -3] },
    { id: 'key', name: 'Key', room: 'r1' },
    { id: 'note', name: 'Note', room: 'r1' },
    { id: 'odd', name: 'Odd', room: 'r1', pos: ['x', 0] },
    { id: 'same', name: 'Same', room: 'r1', pos: [2, 2] }
  ];
  const E = new HL.Engine(world(ents));
  out.cells = cells(E);
  const coords = E._layout(E.w.rooms.r1, briefs(E), 'coords'), ascii = E._layout(E.w.rooms.r1, briefs(E), 'ascii');
  out.coords = coords.positions;
  const rows = ascii.map.split('\n').map(r => r.split(' '));
  const cellOf = v => Math.min(4, Math.max(0, Math.round(v)));
  out.agree = coords.positions.every((p, i) => { const ch = rows[cellOf(p.y)][cellOf(p.x)]; return ch === ascii.legend[i][0] || ascii.legend[i].endsWith('(same cell as ' + ch + ')'); });
  out.grid = { rows: rows.length, cols: rows.every(r => r.length === 5), legend: ascii.legend, map: ascii.map,
               xy: coords.positions.every(p => typeof p.x === 'number' && typeof p.y === 'number' && p.at === '(' + p.x + ',' + p.y + ')') };

  // the cell of an object without pos depends on its id only: same ids in another room, another order, other names
  const E2 = new HL.Engine({ meta: { seed: 1, spawn: 'hall' }, rooms: [{ id: 'hall', name: 'Hall' }],
    entities: ents.slice().reverse().map(e => Object.assign({}, e, { room: 'hall', name: e.name + '!' })), agents: [{ id: 'a1', name: 'A', room: 'hall' }] });
  const L2 = E2.roomLayout('hall');
  out.stable = Object.keys(out.cells).every(id => { const p = L2.get(id), c = out.cells[id]; return p && p.x === c[0] && p.y === c[1]; });
  const free = ['key', 'note', 'odd'].map(id => out.cells[id].slice(0, 2).join(',')).concat(['1.5,2', '4,0', '2,2']);
  out.distinct = new Set(free).size === free.length;

  // 25 objects without pos stand on 25 different cells; beyond that they share, and the engine runs on
  const many = Array.from({ length: 25 }, (_, i) => ({ id: 'o' + i, name: 'O' + i, room: 'r1' }));
  const E3 = new HL.Engine(world(many)), L3 = E3.roomLayout('r1');
  out.free = { n: new Set([...L3.values()].map(p => p.x + ',' + p.y)).size, placed: [...L3.values()].every(p => !p.placed) };
  const E4 = new HL.Engine(world(many.concat(Array.from({ length: 5 }, (_, i) => ({ id: 'x' + i, name: 'X' + i, room: 'r1' })))));
  const L4 = E4.roomLayout('r1'), a4 = E4._layout(E4.w.rooms.r1, briefs(E4), 'ascii');
  let threw = null, hash = null;
  try { await HL.runTicks(E4, 2, HL.botDecider(2)); hash = E4.stateHash(); } catch (e) { threw = String(e.message || e); }
  out.full = { n: L4.size, distinct: new Set([...L4.values()].map(p => p.x + ',' + p.y)).size, shared: a4.legend.filter(s => s.includes('same cell')).length,
               rows: a4.map.split('\n').length, threw, hash: typeof hash === 'string' && hash.length === 64 };

  // a position belongs to the world: a hidden object holds its cell, is not shown, and appears on it when revealed
  const h = [{ id: 'lamp', name: 'Lamp', room: 'r1', props: { luminous: true } }, { id: 'secret', name: 'Secret', room: 'r1', props: { hidden: true } },
             { id: 'box', name: 'Box', room: 'r1' }];
  const E5 = new HL.Engine(world(h, { encoding: 'coords' }));
  const before = E5.observe('a1'), cell = E5.roomLayout('r1').get('secret');
  E5.w.entities.secret.props.hidden = false;
  const after = E5.observe('a1');
  const pos = o => o.layout.positions.find(p => p.id === 'secret') || null;
  out.hidden = { before: pos(before), after: pos(after), cell: [cell.x, cell.y] };
  out.encoding = { with: !!before.layout, without: !('layout' in new HL.Engine(world(ents)).observe('a1')),
                   same: JSON.stringify(before.layout) === JSON.stringify(E5._layout(E5.w.rooms.r1, before.see, 'coords')) };

  // the image of the vision architecture draws the cells of the layout (the frame size is declared: the engine refuses without it)
  E.w.agents.a1.controller.architectureLimits = { frameSize: 112 };
  const frame = HL.archVisualFrame(E, 'a1', E.observe('a1'));
  const img = new Image(); img.src = frame.data_url; await img.decode();
  const cv = document.createElement('canvas'); cv.width = 112; cv.height = 112;
  const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, 112, 112).data;
  out.frame = frame.legend.map(l => {
    let sx = 0, sy = 0, n = 0;
    for (let y = 0; y < 112; y++) for (let x = 0; x < 112; x++) { const k = (y * 112 + x) * 4; if (px[k] === l.rgb[0] && px[k + 1] === l.rgb[1] && px[k + 2] === l.rgb[2]) { sx += x; sy += y; n++; } }
    const q = coords.positions.find(p => p.id === l.id);
    return { id: l.id, n, cx: n ? sx / n : null, cy: n ? sy / n : null,
             ex: Math.max(7, Math.min(94, Math.round(q.x * 20 + 16))) + 4, ey: Math.max(7, Math.min(94, Math.round(q.y * 20 + 16))) + 4 };
  });

  // the map draws the cells of the layout
  app.loadWorld(world(ents), true);
  const V = app.view, R = V.rect.r1;
  out.map = Object.keys(out.cells).map(id => { const o = V.ents.get(id), p = out.cells[id];
    return { id, dx: o.group.position.x - R.cx, dz: o.group.position.z - R.cz, ex: (p[0] - 2) * R.w / 5, ez: (p[1] - 2) * R.d / 5, held: o.held }; });
  app.E.w.entities.key.holder = 'a1'; V.refresh(true);
  out.held = { held: V.ents.get('key').held, inLayout: app.E.roomLayout('r1').has('key') };
  return out;
}
"""


def section_spatial(page):
    r = page.evaluate(SPATIAL)
    c = r['cells']
    check('spatial: an object that declares pos stands there, clamped to the 5x5 grid',
          c['crate'] == [1.5, 2, True] and c['far'] == [4, 0, True] and c['same'] == [2, 2, True]
          and c['odd'][2] is False and c['key'][2] is False and c['note'][2] is False, jd(c))
    check('spatial: an object without pos goes to a free cell chosen from its id, and only from its id',
          r['stable'] and r['distinct'], jd({'cells': c, 'stable': r['stable'], 'distinct': r['distinct']}))
    check('spatial: the coordinates and the ASCII grid describe the same cells',
          r['agree'] and r['grid']['rows'] == 5 and r['grid']['cols'] and r['grid']['xy']
          and r['grid']['legend'][-1] == 'F = Same (same cell as A)' and r['grid']['map'].split('\n')[0] == '. . . . B', jd(r['grid']))
    check('spatial: 25 objects without pos stand on 25 cells; beyond that they share cells and the engine runs on',
          r['free']['n'] == 25 and r['free']['placed'] and r['full']['n'] == 30 and r['full']['distinct'] == 25 and 1 <= r['full']['shared'] <= 5
          and r['full']['rows'] == 5 and r['full']['threw'] is None and r['full']['hash'], jd({'free': r['free'], 'full': r['full']}))
    h = r['hidden']
    check('spatial: a position belongs to the world: a hidden object holds its cell, is not shown, and appears on it',
          h['before'] is None and h['after'] is not None and [h['after']['x'], h['after']['y']] == h['cell']
          and r['encoding']['with'] and r['encoding']['without'] and r['encoding']['same'], jd({'hidden': h, 'encoding': r['encoding']}))
    f = r['frame']
    check('spatial: the image of the vision architecture draws the cells of the layout',
          len(f) == 6 and all(p['n'] > 0 and abs(p['cx'] - p['ex']) <= 0.5 and abs(p['cy'] - p['ey']) <= 0.5 for p in f), jd(f))
    m = r['map']
    check('spatial: the map draws the cells of the layout',
          len(m) == 6 and all(abs(p['dx'] - p['ex']) < 1e-6 and abs(p['dz'] - p['ez']) < 1e-6 and p['held'] is None for p in m)
          and r['held']['held'] == 'a1' and r['held']['inLayout'] is False, jd({'map': m, 'held': r['held']}))


# ------------------------------------------------------------------ I. no drift
# A world that uses none of the new fields must get exactly what it got before: the reply schema of
# the prompt keeps the order of the engine's own fields (whatever order the scenario lists them in),
# and a scenario that declares part of meta.memory is not reported as a mismatch.
DRIFT = r"""
() => {
  const HL = window.HL, app = window.HAL_APP, M = window.__m, out = {};
  const schemaLine = E => { const L = HL.buildSystemPrompt(E, E.w.agents.a1, '').split('\n'); return L[L.findIndex(x => x.startsWith('REPLY with ONE JSON object')) + 1]; };
  const world = prompt => { const s = M.base(); s.meta.prompt = prompt; return new HL.Engine(s); };
  out.legacy = schemaLine(world({ fields: ['rationale', 'think', 'predict', 'confidence', 'plan', 'note', 'forget', 'action'] }));
  out.renamed = schemaLine(world({ schemaFields: { think: true, rationale: 'why', predict: true, confidence: true, plan: true, note: true, forget: true } }));
  out.custom = schemaLine(world({ fields: ['mood', 'rationale', 'think', 'action'], fieldDescriptions: { mood: 'how you feel' } }));
  const warns = memory => {
    const s = M.base(); s.meta.memory = memory;
    app.loadWorld(s, true);
    app.E.setController('a1', { type: 'llm', provider: 'ollama', model: 'ref' });
    return app.checkComparability().map(w => w.code);
  };
  out.mem = warns({ recentTurns: 6, maxNotes: 20, evidenceMemory: 0 });
  out.memBad = warns({ recentTurns: 'many' });
  return out;
}
"""


def section_drift(page):
    r = page.evaluate(DRIFT)
    think = '"think":"private reasoning, max 50 words"'
    rationale = '"rationale":"optional: the declared justification for this action (not your private reasoning)"'
    rest = ('"predict":"what you expect your action to cause","confidence":0.0-1.0,'
            '"plan":"optional: your declared commitment for THIS turn, one short sentence",'
            '"note":"optional: something to keep in long-term memory","forget":[optional indexes of notes to delete]')
    action = '"action":{"do":"<verb>", ...arguments}'
    check('drift: the reply schema keeps the order of the engine fields (think before rationale), whatever order the world lists them in',
          r['legacy'] == '{' + think + ',' + rationale + ',' + rest + ',' + action + '}'
          and r['renamed'] == '{' + think + ',' + rationale.replace('"rationale"', '"why"') + ',' + rest + ',' + action + '}',
          jd({'legacy': r['legacy'], 'renamed': r['renamed']}, 700))
    check('drift: the fields a world adds come after the engine fields and before the action',
          r['custom'] == '{' + think + ',' + rationale + ',"mood":"how you feel",' + action + '}', jd(r['custom']))
    check('drift: a world that declares part of its memory is not reported as a mismatch; a declaration the engine did not apply is',
          r['mem'] == [] and r['memBad'] == ['memory_mismatch'], jd({'mem': r['mem'], 'memBad': r['memBad']}))

# ------------------------------------------------------------------ J. controller architecture limits
# The internal limits of the P7.8 architectures are the definition of the controller (decision D7): the
# engine keeps none of its own, a controller declares what it needs in controller.architectureLimits, and
# the built-in catalog and the default house declare the values the engine used to impose.
ARCH_LIMITS = r"""
async () => {
  const HL = window.HL, HW = window.HL_WORLD, M = window.__m, out = {};
  const old = { queryChars: 180, recallEpisodes: 4, preloadedEpisodes: 3, expressionChars: 240, expressionTokens: 120, statValues: 64, statMagnitude: 1e12, toolRequests: 4, draftChars: 1400, frameSize: 112 };
  const world = (lim, meta) => {
    const s = M.base({ single: true });
    if (lim !== undefined) s.agents[0].controller = { type: 'bot', architectureLimits: lim };
    if (meta) Object.assign(s.meta, meta);
    return new HL.Engine(s);
  };
  const tool = (E, req, mode) => { try { return { ok: true, value: HL.archTool(E, 'a1', req, mode) }; } catch (e) { return { ok: false, error: String(e.message || e) }; } };
  const nums = n => Array.from({ length: n }, (_, i) => i + 1);
  const frameOf = async E => {
    const frame = HL.archVisualFrame(E, 'a1', E.observe('a1')), img = new Image(); img.src = frame.data_url; await img.decode();
    const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
    const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, cv.width, cv.height).data;
    return { w: img.width, h: img.height, marks: frame.legend.map(l => {
      let sx = 0, sy = 0, n = 0;
      for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) { const k = (y * cv.width + x) * 4; if (px[k] === l.rgb[0] && px[k + 1] === l.rgb[1] && px[k + 2] === l.rgb[2]) { sx += x; sy += y; n++; } }
      return { id: l.id, n, cx: n ? sx / n : null, cy: n ? sy / n : null };
    }) };
  };

  // 1. a controller that declares nothing has no ceiling
  const E = world();
  await HL.runTicks(E, 12, HL.botDecider(5));
  out.rows = E.log.observations.filter(r => r.agent === 'a1' && r.tick < E.w.meta.tick).length;
  out.free = {
    query: tool(E, { name: 'recall', query: 'lamp '.repeat(2000) }, 'memory').ok,
    calc: tool(E, { name: 'calculate', expression: '1' + '+1'.repeat(300) }, 'tools'),
    stats: tool(E, { name: 'statistics', values: nums(5000) }, 'tools'),
    huge: tool(E, { name: 'statistics', values: [1e300, -1e300] }, 'tools').ok,
    recall: HL.archRecall(E, 'a1', 'lamp').length
  };

  // 2. the values the engine used to impose, declared by the controller: what 11.0.0 did
  const O = world(old);
  await HL.runTicks(O, 12, HL.botDecider(5));
  out.old = {
    q181: tool(O, { name: 'recall', query: 'x'.repeat(181) }, 'memory').error,
    q180: tool(O, { name: 'recall', query: 'x'.repeat(180) }, 'memory').ok,
    recall: HL.archRecall(O, 'a1', 'lamp', 4).length,
    recallTool: tool(O, { name: 'recall', query: 'lamp' }, 'memory').value.length,
    e241: tool(O, { name: 'calculate', expression: '1'.repeat(241) }, 'tools').error,
    e121: tool(O, { name: 'calculate', expression: '1' + '+1'.repeat(60) }, 'tools').error,
    e119: tool(O, { name: 'calculate', expression: '1' + '+1'.repeat(59) }, 'tools').ok,
    s65: tool(O, { name: 'statistics', values: nums(65) }, 'tools').error,
    s64: tool(O, { name: 'statistics', values: nums(64) }, 'tools').ok,
    big: tool(O, { name: 'statistics', values: [1e12 + 1] }, 'tools').error,
    edge: tool(O, { name: 'statistics', values: [1e12] }, 'tools').ok
  };
  let refused = null; try { await frameOf(world()); } catch (e) { refused = String(e.message || e); }
  const f1 = await frameOf(world(old)), f2 = await frameOf(world({ frameSize: 224 }));
  out.oldFrame = { w: f1.w, h: f1.h, refused };

  // 3. a controller that declares other values gets exactly those
  const C = world({ queryChars: 5, recallEpisodes: 2, expressionChars: 8, expressionTokens: 3, statValues: 2, statMagnitude: 10, frameSize: 224 });
  await HL.runTicks(C, 12, HL.botDecider(5));
  out.custom = {
    q5: tool(C, { name: 'recall', query: 'lamp1' }, 'memory').ok,
    q6: tool(C, { name: 'recall', query: 'lamp12' }, 'memory').error,
    recall: HL.archRecall(C, 'a1', 'lamp', 2).length,
    recallTool: tool(C, { name: 'recall', query: 'lamp' }, 'memory').value.length,
    e3: tool(C, { name: 'calculate', expression: '1+1' }, 'tools').ok,
    e4: tool(C, { name: 'calculate', expression: '100+10000' }, 'tools').error,
    t5: tool(C, { name: 'calculate', expression: '1+1+1' }, 'tools').error,
    s2: tool(C, { name: 'statistics', values: [1, 2] }, 'tools').ok,
    s3: tool(C, { name: 'statistics', values: [1, 2, 3] }, 'tools').error,
    m10: tool(C, { name: 'statistics', values: [10] }, 'tools').ok,
    m11: tool(C, { name: 'statistics', values: [11] }, 'tools').error
  };
  out.customFrame = { w: f2.w, h: f2.h, scaled: f2.marks.length > 0 && f2.marks.every((m, i) => m.n === 4 * f1.marks[i].n && Math.abs(m.cx - (2 * f1.marks[i].cx + 0.5)) < 0.01 && Math.abs(m.cy - (2 * f1.marks[i].cy + 0.5)) < 0.01) };

  // 4. null, 'off', false and a value that is not a number: no ceiling
  const N = world({ queryChars: null, recallEpisodes: 'off', expressionChars: false, expressionTokens: 'many', statValues: -1, statMagnitude: {}, frameSize: 0 });
  out.none = {
    q: tool(N, { name: 'recall', query: 'x'.repeat(1000) }, 'memory').ok,
    c: tool(N, { name: 'calculate', expression: '1' + '+1'.repeat(200) }, 'tools').ok,
    s: tool(N, { name: 'statistics', values: nums(500) }, 'tools').ok,
    resolved: HL.archLimits(N.w.agents.a1.controller),
    declared: HL.archDeclared(N.w.agents.a1.controller)
  };

  // 5. zero: nothing passes
  const Z = world({ recallEpisodes: 0, statValues: 0 });
  await HL.runTicks(Z, 12, HL.botDecider(5));
  out.zero = { recall: tool(Z, { name: 'recall', query: 'lamp' }, 'memory').value.length, s: tool(Z, { name: 'statistics', values: [1] }, 'tools').error };

  // 6. the built-in worlds declare what the engine used to impose
  const cat = HW.scenario('p7_8'), house = HW.DEFAULT_WORLD;
  out.builtin = {
    catalog: cat.agents.map(a => JSON.stringify(HL.archLimits(a.controller))),
    house: house.agents.map(a => JSON.stringify(HL.archLimits(a.controller))),
    modes: cat.variants.filter(v => v.meta && v.meta.architectureMode).map(v => v.id),
    want: JSON.stringify(HL.archLimits({ architectureLimits: old }))
  };

  // 7. the manifest records the resolved ceilings of an agent that runs an architecture
  out.manifest = {
    arch: world(undefined, { architectureMode: 'tools' }).buildRunManifest({}).agents[0].controller,
    legacy: Object.keys(world().buildRunManifest({}).agents[0].controller).includes('architecture_limits')
  };

  // 8. the linter
  const s = M.base({ single: true }); s.agents[0].controller = { type: 'bot', architectureLimits: { nope: 1, queryChars: 'many', recallEpisodes: 3 } };
  const rep = HL.lintWorld(s), list = Array.isArray(rep) ? rep : (rep.findings || rep.list || []);
  out.lint = list.filter(f => String(f.path || '').includes('architectureLimits')).map(f => [f.severity, f.code, f.path]);

  // 9. the interface offers the choice: the AGENTS tab shows the ceilings of the architecture, a blank field is no ceiling
  const app = window.HAL_APP;
  app.loadWorld(M.base({ single: true }), true);
  const card = document.querySelector('#pane-agents .card'), row = card.querySelector('[data-archlim]');
  const set = (k, v) => { const el = card.querySelector('[data-k="' + k + '"]'); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
  const hidden = row.style.display === 'none';
  set('controller.type', 'llm'); set('controller.architecture', 'tools');
  const shown = row.style.display !== 'none';
  set('controller.architectureLimits.queryChars', '180'); set('controller.architectureLimits.frameSize', '224');
  const declared = JSON.parse(JSON.stringify(app.E.w.agents.a1.controller.architectureLimits || null));
  set('controller.architectureLimits.queryChars', ''); set('controller.architectureLimits.frameSize', '');
  out.ui = { hidden, shown, declared, cleared: app.E.w.agents.a1.controller.architectureLimits || null,
             fields: row.querySelectorAll('input').length, type: app.E.w.agents.a1.controller.type };
  return out;
}
"""


def section_arch_limits(page):
    r = page.evaluate(ARCH_LIMITS)
    f = r['free']
    check('limits: a controller that declares nothing has no ceiling (query, expression, statistics, recall)',
          f['query'] and f['calc']['ok'] and f['calc']['value'] == 301 and f['stats']['ok'] and f['stats']['value']['n'] == 5000
          and f['stats']['value']['sum'] == 12502500 and f['stats']['value']['max'] == 5000 and f['huge']
          and f['recall'] == r['rows'] and r['rows'] > 6,
          jd({'free': f, 'rows': r['rows']}))
    o = r['old']
    check('limits: the values the engine used to impose, declared by the controller, behave as in 11.0.0',
          o['q181'] == 'Query must be a short string.' and o['q180'] and o['recall'] == 4 == o['recallTool']
          and o['e241'] == 'Only numeric arithmetic expressions are allowed.' and o['e121'] == 'Malformed arithmetic expression.' and o['e119']
          and o['s65'] == 'Provide 1\u201364 finite numbers.' and o['s64'] and o['big'] == o['s65'] and o['edge'],
          jd(o))
    check('limits: the frame the engine used to draw, declared by the controller; without a declaration the engine refuses',
          [r['oldFrame']['w'], r['oldFrame']['h']] == [112, 112] and 'vision frame is not declared' in (r['oldFrame']['refused'] or ''), jd(r['oldFrame']))
    c = r['custom']
    check('limits: a controller that declares other values gets exactly those',
          c['q5'] and c['q6'] == 'Query must be a short string.' and c['recall'] == 2 == c['recallTool'] and c['e3']
          and c['e4'] == 'Only numeric arithmetic expressions are allowed.' and c['t5'] == 'Malformed arithmetic expression.'
          and c['s2'] and c['s3'] == 'Provide 1\u20132 finite numbers.' and c['m10'] and c['m11'] == c['s3'],
          jd(c))
    check('limits: a declared frame size draws the same scene, scaled',
          [r['customFrame']['w'], r['customFrame']['h']] == [224, 224] and r['customFrame']['scaled'], jd(r['customFrame']))
    n = r['none']
    check("limits: null, 'off' and false are a declaration of no ceiling; a value that is not a number is not declared",
          n['q'] and n['c'] and n['s'] and len(n['resolved']) == 10 and all(v is None for v in n['resolved'].values())
          and n['declared'] == {'queryChars': True, 'recallEpisodes': True, 'preloadedEpisodes': False, 'expressionChars': True, 'expressionTokens': False,
                                'statValues': False, 'statMagnitude': False, 'toolRequests': False, 'draftChars': False, 'frameSize': False}, jd(n))
    check('limits: zero lets nothing through',
          r['zero']['recall'] == 0 and r['zero']['s'] == 'Provide 1\u20130 finite numbers.', jd(r['zero']))
    b = r['builtin']
    check('limits: the catalog (P7.8) and the default house declare the values the engine used to impose',
          b['catalog'] == [b['want']] * len(b['catalog']) and b['house'] == [b['want']] * len(b['house']) and len(b['house']) == 3
          and b['modes'] == ['arch_isolated', 'arch_tools', 'arch_memory', 'arch_council', 'arch_vision'], jd(b))
    m = r['manifest']
    check('limits: the run manifest records the resolved ceilings (none) and the undeclared keys of an agent that runs an architecture, and nothing for a legacy run',
          m['arch']['architecture_limits'] == {k: None for k in ['queryChars', 'recallEpisodes', 'preloadedEpisodes', 'expressionChars', 'expressionTokens',
                                                              'statValues', 'statMagnitude', 'toolRequests', 'draftChars', 'frameSize']}
          and m['arch']['undeclared'] == ['expressionChars', 'expressionTokens', 'statValues', 'statMagnitude', 'toolRequests']
          and m['legacy'] is False, jd(m))
    check('limits: the linter reports an unknown key and an invalid value of the declaration',
          r['lint'] == [['warning', 'unknown-key', 'agents[0](a1).controller.architectureLimits.nope'],
                        ['error', 'invalid-value', 'agents[0](a1).controller.architectureLimits.queryChars']], jd(r['lint']))
    u = r['ui']
    check('limits: the AGENTS tab offers the choice (a blank field is no ceiling)',
          u['hidden'] and u['shown'] and u['declared'] == {'queryChars': 180, 'frameSize': 224} and u['cleared'] is None
          and u['fields'] == 10 and u['type'] == 'llm', jd(u))


ENGINE_DECLS = r"""
async () => {
  const HL = window.HL, M = window.__m, out = {};
  const world = (lim, meta) => {
    const s = M.base({ single: true });
    if (lim !== undefined) s.agents[0].controller = { type: 'bot', architectureLimits: lim };
    if (meta) Object.assign(s.meta, meta);
    return new HL.Engine(s);
  };
  const tool = (E, req, mode) => { try { return { ok: true, value: HL.archTool(E, 'a1', req, mode) }; } catch (e) { return { ok: false, error: String(e.message || e) }; } };
  const strip = (s, fn) => { const c = JSON.parse(JSON.stringify(s)); fn(c); return HL.sha256(HL.canonicalSerialize(c)); };

  // 1. the behaviour hash: the state without the paths that are not behaviour
  const Eb = world({ queryChars: 5 }); await HL.runTicks(Eb, 4, HL.botDecider(5));
  const sb = Eb.snapshot(true);
  out.hash = {
    def: HL.behaviourHash(sb), defWant: strip(sb, c => { delete c.meta; for (const ag of c.agents) if (ag.controller) delete ag.controller.architectureLimits; }),
    noMeta: HL.behaviourHash(sb, { ignore: ['meta'] }), noMetaWant: strip(sb, c => { delete c.meta; }),
    none: HL.behaviourHash(sb, { ignore: null }), noneWant: HL.sha256(HL.canonicalSerialize(sb)),
    vars: HL.behaviourHash(sb, { ignore: ['meta', 'vars'] }), varsWant: strip(sb, c => { delete c.meta; delete c.vars; }),
    state: Eb.stateHash()
  };

  // 2. the switch: a world records it at every tick when it is on, nothing when it is off
  const H1 = world(undefined, { behaviourHash: { enabled: true } }), H2 = world(), H3 = world(undefined, { behaviourHash: { enabled: true, ignore: ['vars'] } });
  await HL.runTicks(H1, 5, HL.botDecider(5)); await HL.runTicks(H2, 5, HL.botDecider(5)); await HL.runTicks(H3, 5, HL.botDecider(5));
  out.sw = {
    on: H1.log.behaviour_hashes.map(h => h.tick), off: H2.log.behaviour_hashes.length,
    onLast: H1.log.behaviour_hashes.at(-1).hash, onWant: HL.behaviourHash(H1.snapshot(true)),
    cfgLast: H3.log.behaviour_hashes.at(-1).hash, cfgWant: HL.behaviourHash(H3.snapshot(true), { ignore: ['vars'] }),
    man: H1.buildRunManifest({}).behaviour_hash, manOff: H2.buildRunManifest({}).behaviour_hash
  };

  // 3. the experiment layer switches it on and configures it
  const H4 = world();
  const r1 = H4.setBehaviourHash({ enabled: true, ignore: ['meta'] });
  await HL.runTicks(H4, 3, HL.botDecider(5));
  const r2 = H4.setBehaviourHash(null);
  out.exp = { r1, n: H4.log.behaviour_hashes.length, last: H4.log.behaviour_hashes.at(-1).hash, want: HL.behaviourHash(H4.snapshot(true), { ignore: ['meta'] }), r2 };

  // 4. preflight: what the controllers leave undeclared
  const P = (ctrl, meta) => { const s = M.base({ single: true }); s.agents[0].controller = ctrl; if (meta) Object.assign(s.meta, meta); return new HL.Engine(s).preflight(); };
  const keys = pf => pf.warnings.map(w => w.key);
  const base = { type: 'llm' };
  out.pf = {
    tools: keys(P(Object.assign({ architecture: 'tools' }, base))),
    memory: keys(P(Object.assign({ architecture: 'memory' }, base))),
    council: keys(P(Object.assign({ architecture: 'council' }, base))),
    isolated: P(Object.assign({ architecture: 'isolated' }, base)),
    legacy: P(base), bot: P({ type: 'bot', architecture: 'vision' }),
    off: P({ type: 'llm', architecture: 'council', architectureLimits: { queryChars: null, recallEpisodes: 'off', preloadedEpisodes: false, expressionChars: 0, expressionTokens: 0, statValues: 0, statMagnitude: 0, toolRequests: 0, draftChars: 0 } }),
    declared: P({ type: 'llm', architecture: 'council', architectureLimits: { queryChars: 1, recallEpisodes: 1, preloadedEpisodes: 1, expressionChars: 1, expressionTokens: 1, statValues: 1, statMagnitude: 1, toolRequests: 1, draftChars: 1 } }),
    vision: P({ type: 'llm', architecture: 'vision' }),
    framed: P({ type: 'llm', architecture: 'vision', architectureLimits: { frameSize: 64 } }),
    world: P(base, { architectureMode: 'vision' })
  };

  // 5. the engine refuses in the architecture itself
  const V = world(); V.setController('a1', { type: 'llm', architecture: 'vision' });
  const rv = await HL.architectureDecide(V, 'a1', V.observe('a1'), 'vision', async () => ({ text: '{"action":{"do":"wait"}}' }), '');
  out.refuse = { absent: rv.meta.absent === true, refused: rv.meta.refused === true, error: rv.meta.error, calls: rv.meta.calls.length, decision: rv.decision };
  let tickErr = null; try { await HL.runTicks(V, 1, HL.botDecider(5)); } catch (e) { tickErr = String(e.message || e); }
  V.setController('a1', { type: 'llm', architecture: 'vision', architectureLimits: { frameSize: 64 } });
  await HL.runTicks(V, 1, HL.botDecider(5));
  out.tick = { err: tickErr, tick: V.w.meta.tick };

  // 6. the ceilings that used to be the engine's: recall, preload, tool requests, drafts
  const R1 = world(), R2 = world({ recallEpisodes: 2, preloadedEpisodes: 1 }), R3 = world({ toolRequests: 2, draftChars: 50 });
  await HL.runTicks(R1, 12, HL.botDecider(5)); await HL.runTicks(R2, 12, HL.botDecider(5)); await HL.runTicks(R3, 12, HL.botDecider(5));
  const rows = R1.log.observations.filter(r => r.agent === 'a1' && r.tick < R1.w.meta.tick).length;
  const cap = async (E, mode, replies) => {
    const seen = []; let i = 0;
    const r = await HL.architectureDecide(E, 'a1', E.observe('a1'), mode, async (messages, role) => { seen.push({ role, messages: JSON.parse(JSON.stringify(messages)) }); return { text: replies[Math.min(i++, replies.length - 1)] }; }, '');
    return { r, seen };
  };
  const pre = c => { const m = c.seen.find(s => s.role === 'decision').messages[1].content; return JSON.parse(m.slice(m.indexOf('\n') + 1)).retrieved_episodes.length; };
  const tools = JSON.stringify({ tools: Array.from({ length: 6 }, (_, i) => ({ name: 'calculate', expression: (i + 1) + '+1' })) });
  const long = ['A'.repeat(3000), 'B'.repeat(3000), '{"action":{"do":"wait"}}'];
  const m1 = await cap(R1, 'memory', ['{"action":{"do":"wait"}}']), m2 = await cap(R2, 'memory', ['{"action":{"do":"wait"}}']);
  const t1 = await cap(R1, 'tools', [tools, '{"action":{"do":"wait"}}']), t2 = await cap(R3, 'tools', [tools, '{"action":{"do":"wait"}}']);
  const d1 = await cap(R1, 'council', long), d2 = await cap(R3, 'council', long);
  const coord = c => c.seen.find(s => s.role === 'decision').messages[2].content;
  out.ceil = {
    rows, all: HL.archRecall(R1, 'a1', 'lamp').length, toolAll: tool(R1, { name: 'recall', query: 'lamp' }, 'memory').value.length,
    two: HL.archRecall(R2, 'a1', 'lamp', 2).length, toolTwo: tool(R2, { name: 'recall', query: 'lamp' }, 'memory').value.length,
    preAll: pre(m1), preOne: pre(m2),
    toolsAll: t1.r.meta.tools.length, toolsOk: t1.r.meta.tools.filter(x => x.ok).length, toolsTwo: t2.r.meta.tools.length,
    draftFull: /A{3000}/.test(coord(d1)) && /B{3000}/.test(coord(d1)),
    draftCut: /A{49}…/.test(coord(d2)) && !/A{60}/.test(coord(d2)) && /B{49}…/.test(coord(d2))
  };

  // 7. the linter
  const lintOf = s => { const rep = HL.lintWorld(s), list = Array.isArray(rep) ? rep : (rep.findings || rep.list || []); return list.map(f => [f.severity, f.code, f.path]); };
  const lv = M.base({ single: true }); lv.agents[0].controller = { type: 'llm', architecture: 'vision' };
  const lv2 = M.base({ single: true }); lv2.agents[0].controller = { type: 'llm', architecture: 'vision', architectureLimits: { frameSize: 0 } };
  const lb = M.base({ single: true }); lb.meta.behaviourHash = { enabled: 'yes', ignore: [1] };
  const lb2 = M.base({ single: true }); lb2.meta.behaviourHash = 'on';
  out.lint = {
    vision: lintOf(lv).filter(f => f[1] === 'missing-declaration'),
    zero: lintOf(lv2).filter(f => String(f[2] || '').includes('architectureLimits')),
    bad: lintOf(lb).filter(f => String(f[2] || '').includes('behaviourHash')),
    bad2: lintOf(lb2).filter(f => String(f[2] || '').includes('behaviourHash'))
  };
  return out;
}
"""


def section_engine_decls(page):
    r = page.evaluate(ENGINE_DECLS)
    h = r['hash']
    check('behaviour hash: the state without meta and without the ceilings declared on a controller, by default',
          h['def'] == h['defWant'] and h['def'] != h['state'] and h['noMeta'] == h['noMetaWant'] and h['none'] == h['noneWant'] == h['state'] and h['vars'] == h['varsWant'], jd(h))
    s = r['sw']
    check('behaviour hash: a world records it at every tick when it is on, nothing when it is off, with the paths it configures',
          s['on'] == [1, 2, 3, 4, 5] and s['off'] == 0 and s['onLast'] == s['onWant'] and s['cfgLast'] == s['cfgWant']
          and s['man'] == {'enabled': True, 'ignore': ['meta', 'agents.*.controller.architectureLimits']}
          and s['manOff'] == {'enabled': False, 'ignore': ['meta', 'agents.*.controller.architectureLimits']}, jd(s))
    e = r['exp']
    check('behaviour hash: the experiment layer switches it on, configures it and returns to the declaration of the world',
          e['r1'] == {'enabled': True, 'ignore': ['meta']} and e['n'] == 3 and e['last'] == e['want']
          and e['r2'] == {'enabled': False, 'ignore': ['meta', 'agents.*.controller.architectureLimits']}, jd(e))
    p = r['pf']
    check('preflight: the ceilings a controller leaves undeclared, by architecture; nothing for a declared one, an explicit "off" or a controller that runs no architecture',
          p['tools'] == ['expressionChars', 'expressionTokens', 'statValues', 'statMagnitude', 'toolRequests']
          and p['memory'] == ['queryChars', 'recallEpisodes', 'preloadedEpisodes', 'expressionChars', 'expressionTokens', 'statValues', 'statMagnitude', 'toolRequests']
          and p['council'] == p['memory'] + ['draftChars']
          and p['isolated'] == {'refusals': [], 'warnings': []} and p['legacy'] == {'refusals': [], 'warnings': []} and p['bot'] == {'refusals': [], 'warnings': []}
          and p['off'] == {'refusals': [], 'warnings': []} and p['declared'] == {'refusals': [], 'warnings': []}, jd(p))
    check('preflight: the vision frame is a refusal until it is declared, by the controller or by the world',
          p['vision'] == {'refusals': [{'agent': 'a1', 'mode': 'vision', 'key': 'frameSize'}], 'warnings': []}
          and p['world'] == p['vision'] and p['framed'] == {'refusals': [], 'warnings': []}, jd(p))
    f = r['refuse']
    check('the engine refuses to run a vision controller without a declared frame: no call is made, nothing happens in the tick, and it runs once the size is declared',
          f['absent'] and f['refused'] and f['calls'] == 0 and f['decision'] is None and 'vision frame is not declared' in (f['error'] or '')
          and 'The engine refuses to run' in (r['tick']['err'] or '') and r['tick']['tick'] == 1, jd({'refuse': f, 'tick': r['tick']}))
    c = r['ceil']
    check('ceilings: a recall returns every matching episode without a declaration, and the declared number with one',
          c['rows'] > 6 and c['all'] == c['rows'] == c['toolAll'] and c['two'] == 2 == c['toolTwo'], jd(c))
    check('ceilings: the episodes preloaded at the start of a turn follow the declaration too',
          c['preAll'] == c['rows'] and c['preOne'] == 1, jd(c))
    check('ceilings: every tool request is honoured without a declaration, the declared number with one',
          c['toolsAll'] == 6 == c['toolsOk'] and c['toolsTwo'] == 2, jd(c))
    check('ceilings: a specialist draft is kept whole without a declaration, and cut to the declared length with one',
          c['draftFull'] and c['draftCut'], jd(c))
    l = r['lint']
    check('the linter reports a vision controller without a frame size, an invalid frame size and a malformed behaviour hash',
          l['vision'] == [['warning', 'missing-declaration', 'agents[0](a1).controller.architectureLimits.frameSize']]
          and l['zero'] == [['error', 'invalid-value', 'agents[0](a1).controller.architectureLimits.frameSize'],
                            ['warning', 'missing-declaration', 'agents[0](a1).controller.architectureLimits.frameSize']]
          and l['bad'] == [['error', 'invalid-value', 'meta.behaviourHash.enabled'], ['error', 'invalid-value', 'meta.behaviourHash.ignore']]
          and l['bad2'] == [['error', 'invalid-type', 'meta.behaviourHash']], jd(l))

    # the interface: the refusal and the warning before a run
    seen, answer = [], [None]

    def on_dialog(d):
        seen.append((d.type, d.message))
        if answer[0] is None:
            d.dismiss()
        else:
            d.accept(answer[0])
    page.on('dialog', on_dialog)
    load = """(ctrl) => { const app = window.HAL_APP, M = window.__m; const s = M.base({ single: true }); s.agents[0].controller = ctrl; app.loadWorld(s, true); app.preflight(); return document.querySelector('#preflightBox').textContent; }"""
    box1 = page.evaluate(load, {'type': 'llm', 'architecture': 'vision'})
    page.evaluate("document.querySelector('#btnStep').click()")
    page.wait_for_timeout(200)
    tick0 = page.evaluate("window.HAL_APP.E.w.meta.tick")
    # the keys go through the same gate: N steps and SPACE runs
    page.keyboard.press('n')
    page.wait_for_timeout(200)
    tick0n = page.evaluate("window.HAL_APP.E.w.meta.tick")
    page.keyboard.press('Space')
    page.wait_for_timeout(200)
    running0 = page.evaluate("window.HAL_APP.sim.running")
    answer[0] = '64'
    page.keyboard.press('n')
    page.wait_for_function("window.HAL_APP.E.w.meta.tick === 1", timeout=5000)
    frame = page.evaluate("window.HAL_APP.E.w.agents.a1.controller.architectureLimits.frameSize")
    box2 = page.evaluate(load, {'type': 'llm', 'architecture': 'tools'})
    n1 = len(seen)
    answer[0] = None
    page.evaluate("document.querySelector('#btnStep').click()")
    page.wait_for_timeout(200)
    tick1 = page.evaluate("window.HAL_APP.E.w.meta.tick")
    answer[0] = ''
    page.evaluate("document.querySelector('#btnStep').click()")
    page.wait_for_function("window.HAL_APP.E.w.meta.tick === 1", timeout=5000)
    page.evaluate("document.querySelector('#btnStep').click()")
    page.wait_for_function("window.HAL_APP.E.w.meta.tick === 2", timeout=5000)
    n2 = len(seen)
    check('the interface: the engine refuses to run (the button, N and SPACE) until the user declares the frame size, then runs',
          'THE ENGINE REFUSES TO RUN' in box1 and seen[0][0] == 'prompt' and tick0 == 0 and tick0n == 0 and running0 is False and frame == 64,
          jd({'box': box1[:120], 'dialog': seen[0][1][:160], 'tick0': tick0, 'tick0n': tick0n, 'running0': running0, 'frame': frame}))
    check('the interface: the undeclared ceilings are shown, the user is asked before the run and may proceed; the same configuration does not ask twice',
          'NO CEILING DECLARED' in box2 and seen[n1][0] == 'confirm' and tick1 == 0 and n2 == n1 + 2,
          jd({'box': box2[:160], 'dialog': seen[n1][1][:200], 'tick1': tick1, 'dialogs': n2 - n1}))


def main():
    with sync_playwright() as p:
        b = launch(p)
        page = b.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        # The reference model of the suite: a canned answer over the real HTTP transport, no network and no key.
        page.route('**/chat/completions', handler)
        page.goto(SRC.as_uri())
        page.wait_for_function('window.HAL_APP && window.HL && window.HL_WORLD', timeout=30000)
        page.evaluate(SETUP)
        section_patches(page)
        section_names(page)
        section_linter(page)
        section_fuzz(page)
        section_round_trip(page)
        section_policy(page)
        section_immersion(page)
        section_spatial(page)
        section_drift(page)
        section_arch_limits(page)
        section_engine_decls(page)
        check('the page raised no uncaught error', not errs, jd(errs[:3]))
        ok = sum(1 for r in RESULTS if r['ok'])
        print('\n=== %d/%d checks OK ===' % (ok, len(RESULTS)))
        b.close()
        return 0 if ok == len(RESULTS) else 1


if __name__ == '__main__':
    sys.exit(main())
