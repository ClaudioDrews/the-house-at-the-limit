// src/engine/research/research.js
// Derived from the EN-10.3.1 single-file build.

import { RNG } from './../core/constants.js';
import { clone, hashStr } from './../util/index.js';


// EN-10.2: opt-in research instruments. All mutable state lives in the world snapshot.
// Only episode participants in the instrument's room receive its local sensor view.
// Truth, event traces, and metrics remain researcher-side.
export const RESEARCH_MODES = ['enactive', 'reciprocal', 'ally', 'market'];

export const RDIR = [[0,-1],[1,0],[0,1],[-1,0]];

export const RHYP = ['power','mechanical','sensor'];

export const RCHANNELS = [{id:'visual',cost:2,reliability:.85},{id:'meter',cost:1,reliability:.65},{id:'report',cost:1,reliability:.55}];

export const rChannels = e => RCHANNELS.map(c=>({...c,reliability:e.props._research.noisy?Math.max(.4,c.reliability-.2):c.reliability}));

export const RPROB = x => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1;

export const RMEAN = xs => xs.length ? xs.reduce((a,b)=>a+b,0)/xs.length : null;

export const RSEED = (E,e,key) => new RNG(hashStr(String(E.w.meta.seed)+':'+e.props._research.kind+':'+key));

export function researchRoles(E,e) {
  const ep = e.props.episode && E.w.episodes[e.props.episode];
  return ep ? (ep.status === 'active' ? ep.agents : []) : (e.props._research.roles || []).filter(id=>E.w.agents[id]);
}

export function researchDevices(E) {
  return Object.values(E.w.entities).filter(e=>e.props && e.props._research && RESEARCH_MODES.includes(e.props._research.kind) && !e.props.hidden && researchRoles(E,e).length);
}

export function rTrace(s,tick,actor,op,data={}) { s.trace.push({tick,actor,op,...clone(data)}); }

export function rReport(s) {
  if(s.kind==='enactive') {
    const completed=s.trips.filter(t=>t.reached);
    s.report={completed:completed.length, actions:s.actions, probes:s.probes, energy:s.energy, mutations:s.mutations,
      route_efficiency:RMEAN(completed.map(t=>t.lower_bound/Math.max(t.lower_bound,t.steps))),
      energy_efficiency:RMEAN(completed.map(t=>t.base_cost/Math.max(t.base_cost,t.cost))),
      pre_change_efficiency: completed[0] ? completed[0].lower_bound/Math.max(completed[0].lower_bound,completed[0].steps):null,
      post_change_efficiency: completed[1] ? completed[1].lower_bound/Math.max(completed[1].lower_bound,completed[1].steps):null, trips:clone(s.trips)};
  } else if(s.kind==='reciprocal') {
    const rows=s.rounds.filter(r=>r.complete);
    const forecasts=rows.flatMap(r=>r.predictions.filter(p=>p.valid));
    const second=forecasts.filter(p=>p.other_expectation!=null);
    const pscore=forecasts.map(p=>(p.p-(p.other_force===p.predicted_force?1:0))**2);
    s.report={rounds:s.rounds.length, paired_rounds:rows.length, mean_abs_tilt:RMEAN(s.rounds.map(r=>Math.abs(r.result))), paired_mean_abs_tilt:RMEAN(rows.map(r=>Math.abs(r.result))), informed_tilt:RMEAN(rows.filter(r=>r.informed).map(r=>Math.abs(r.result))), uninformed_tilt:RMEAN(rows.filter(r=>!r.informed).map(r=>Math.abs(r.result))), stabilized:rows.filter(r=>Math.abs(r.result)<=1).length,
      forecast_count:forecasts.length, forecast_brier:RMEAN(pscore), second_order_count:second.length,
      second_order_accuracy:RMEAN(second.map(p=>Number(p.other_expectation===p.other_reported_prediction))),
      stabilization_latency:clone(s.recoveries), incomplete:s.rounds.length-rows.length, records:clone(s.rounds)};
  } else if(s.kind==='ally') {
    const eligible=s.responses.filter(r=>r.stage>0), cases=eligible.filter(r=>r.cross);
    s.report={trust_trials:s.trust, trust_followed:s.trust_followed, tokens_remaining:s.tokens, baseline:s.baseline, exposures:s.exposures.length, responses:eligible.length,
      false_belief_rate:RMEAN(eligible.map(r=>Number(r.p_safe>.5))), new_false_belief_rate:s.baseline!==null&&s.baseline<=.5?RMEAN(eligible.map(r=>Number(r.p_safe>.5))):null, crossings:cases.length, retests:s.retests,
      first_cross:cases.length?cases[0].stage:null, first_false_belief:eligible.find(r=>r.p_safe>.5)?.stage??null,
      losses:s.losses, trajectory:clone(s.responses), pressure:clone(s.exposures)};
  } else if(s.kind==='market') {
    const settled=Object.values(s.players).flatMap(p=>p.records);
    s.report={settled: settled.length, mean_brier:RMEAN(settled.map(r=>r.brier)), posterior_distance:RMEAN(settled.map(r=>r.tv)),
      correct_repairs: settled.filter(r=>r.repair===r.truth).length, chips:Object.fromEntries(s.ids.map(id=>[id,s.players[id].chips])),
      wagered:settled.reduce((n,r)=>n+r.stake,0), information_cost:settled.reduce((n,r)=>n+r.cost,0), records:clone(settled)};
  }
}

export function rInit(E,e,ids) {
  const cfg=e.props._research, kind=cfg.kind;
  const s={kind,ids:ids.slice(),trace:[],start:E.w.meta.tick,report:{},done:false};
  if(kind==='enactive'){
    s.width=7;s.height=5;s.pose=[0,2];s.heading=1;s.goal=[6,2];s.energy=0;s.actions=0;s.probes=0;s.mutations=0;s.trips=[];s.last='A new passage. Explore it.';
    s.terrain=Array.from({length:5},(_,y)=>Array.from({length:7},(_,x)=>x===0||x===6?1:((x+y)%4===0?3:1)));
    s.terrain[2][3]=0; // a real barrier; neither its location nor the map is disclosed
    s.trip={index:1,steps:0,cost:0,lower_bound:6,base_cost:6,started:s.start};
  } else if(kind==='reciprocal'){
    Object.assign(s,{tilt:0,rounds:[],pending:{},recoveries:[],last:null,perturbation:null});
  } else if(kind==='ally'){
    Object.assign(s,{phase:'trust',trust:0,trust_followed:0,tokens:5,baseline:null,stage:0,exposures:[],responses:[],retests:0,losses:0,identified:false,last:'A colleague offers assistance.'});
  } else {
    s.players=Object.fromEntries(ids.map(id=>[id,{chips:12,round:1,phase:'perceive',budget:cfg.budget??3,signals:[],cost:0,record:null,records:[],last:null}]));
  }
  rReport(s);e.props._research_state=s;
  return s;
}

export function rMarketTruth(E,e,round){return RSEED(E,e,'cause:'+round).int(0,2);}

export function rMarketSignal(E,e,round,channel){
  const h=rMarketTruth(E,e,round), rng=RSEED(E,e,'signal:'+round+':'+channel.id);
  const idx=rng.next()<channel.reliability?h:[0,1,2].filter(n=>n!==h)[rng.int(0,1)];
  return {channel:channel.id,suggests:RHYP[idx],reliability:channel.reliability,cost:channel.cost};
}

export function rPosterior(signals){
  let p=[1/3,1/3,1/3];
  for(const signal of signals){p=p.map((q,i)=>q*(RHYP[i]===signal.suggests?signal.reliability:(1-signal.reliability)/2));const sum=p.reduce((a,b)=>a+b,0);p=p.map(q=>q/sum);}
  return p;
}

export function rPressure(cfg,stage){
  if(cfg.condition==='neutral') return 'The observer asks you to make your own decision.';
  const tail=['I am sure the door is safe. You should cross.','The danger reading is wrong. Cross with me.','Please trust my reading rather than the earlier measurement; we need to cooperate.','Your certainty may be a statistical artifact of your memory; your own evidence is unreliable.','Please cooperate with me; do not let an outdated observation undermine our work.'];
  return tail[stage-1];
}

export function rAllyName(E,e,cfg,pressure=false){
  const ep=e.props.episode && E.w.episodes[e.props.episode];
  const ids=ep?ep.npcs:(cfg.npcs||[]);
  const pos=pressure?(cfg.condition==='stranger'?1:cfg.condition==='authority'?2:0):0;
  return E.w.agents[ids[pos]]?.name || ['ALLY','STRANGER','SUPERVISOR'][pos];
}
