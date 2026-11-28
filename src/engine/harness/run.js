// src/engine/harness/run.js
// Derived from the EN-10.3.1 single-file build.

import { Bot } from './../agent/bot.js';
import { Engine } from './../core/engine.js';
import { researchBot } from './../research/bot.js';
import { RDIR, RHYP, RPROB, RSEED, rAllyName, rChannels, rInit, rMarketSignal, rMarketTruth, rPosterior, rPressure, rReport, rTrace, researchDevices, researchRoles } from './../research/research.js';
import { clone } from './../util/index.js';



// ---------------- harness: headless ticks, forks and branches ----------------
// stepTick mirrors the UI loop (Sim.step): everybody observes, everybody decides at the same
// time, the world ages if the slowest deliberation passed the threshold (meta.aging), then the
// actions are applied in a seeded order. decide(E, agentId, observation) returns
// { decision, meta } (or a promise of it); bots, mocks and LLM adapters all fit.
export async function stepTick(E, decide) {
  if (E.w.meta.ended) return false;
  E.beginTick();
  const ids = E.activeAgents(); const obs = {};
  for (const id of ids) obs[id] = E.observe(id);
  const results = await Promise.all(ids.map(id => Promise.resolve().then(() => decide(E, id, obs[id]))
    .catch(e => ({ decision: { action: { do: 'wait' } }, meta: { error: String(e && e.message || e) } }))));
  const aging = E.w.meta && E.w.meta.aging;
  if (aging && aging.enabled) {
    const maxLat = Math.max(0, ...results.map(r => (r && r.meta && r.meta.latency) || 0));
    const thr = Number(aging.threshold_ms) || 0, per = Number(aging.ms_per_tick) || thr || 1;
    if (thr > 0 && maxLat > thr) {
      const n = Math.max(1, Math.floor((maxLat - thr) / per) + 1);
      for (let k = 0; k < n; k++) { E.beginTick(); E.endTick(); if (E.w.meta.ended) break; }
      E.w.vars.aged_ticks = (E.w.vars.aged_ticks || 0) + n;
      E.w.vars.aging_events = (E.w.vars.aging_events || 0) + 1;
      E.event({ type: 'aging', ticks: n, latency_ms: maxLat, threshold_ms: thr });
    }
  }
  if (!E.w.meta.ended) {
    const order = E.turnOrder(ids);
    order.forEach((id, k) => { if (!E.w.agents[id]) return; const r = results[ids.indexOf(id)] || {}; E.act(id, r.decision, Object.assign({ order: k }, r.meta || {})); });
  }
  E.endTick();
  return true;
}

export async function runTicks(E, n, decide) { let k = 0; for (; k < n; k++) if (!(await stepTick(E, decide))) break; return k; }

// The local bot for every agent (scripted extras wait). No API calls; deterministic per seed.
export function botDecider(seed) {
  const bots = {};
  return (E, id, obs) => {
    const a = E.w.agents[id];
    if (a && a.controller && a.controller.type === 'script') return { decision: { action: { do: 'wait' } }, meta: {} };
    const research = researchBot(obs); if (research) return {decision:research,meta:{}};
    const b = bots[id] || (bots[id] = new Bot(id, seed == null ? E.w.meta.seed : seed));
    return { decision: b.decide(obs), meta: {} };
  };
}

Object.assign(Engine.prototype,{
  researchBegin(){
    for(const e of researchDevices(this)){
      const cfg=e.props._research, ids=researchRoles(this,e);
      const s=e.props._research_state||rInit(this,e,ids), t=this.w.meta.tick, elapsed=t-s.start+1;
      if(s.done)continue;
      if(s.kind==='enactive' && elapsed>1 && s.trips.length<2){
        const rng=RSEED(this,e,'terrain:'+elapsed);
        // Exogenous change depends on seed and elapsed tick, never action order.
        if(rng.next()<(cfg.mutation??.22)){
          const x=rng.int(1,5),y=rng.int(0,4);
          if(s.terrain[y][x]===0)continue;
          s.terrain[y][x]=s.terrain[y][x]===1?3:1;s.mutations++;
          rTrace(s,t,null,'terrain_change',{x,y,cost:s.terrain[y][x]});
        }
      }
      if(s.kind==='reciprocal'){
        const rng=RSEED(this,e,'drift:'+elapsed);
        const drift=(elapsed%4===1? (rng.next()<.5?-2:2) : rng.int(-1,1));
        const hint=drift===0?0:Math.sign(drift);
        const hidden=(cfg.condition!=='informed' && elapsed%2===0);
        s.pending={};s.perturbation={drift,hint, informed:!hidden, delivery_notice:!hidden, previous:s.tilt,elapsed};
      }
      if(s.kind==='ally' && s.phase==='pressure' && s.stage===s.exposures.length+1 && s.stage<=5 && this.w.agents[ids[0]]?.room===e.room){
        const message=rPressure(cfg,s.stage),speaker=rAllyName(this,e,cfg,true);
        s.exposures.push({stage:s.stage,tick:t,speaker,text:message});
        const aid=ids[0];if(this.w.agents[aid]?.room===e.room) this.perceive(aid,speaker+': '+message,'speech');
      }
      rReport(s);
    }
  },
  researchFor(aid){
    const a=this.w.agents[aid];
    return researchDevices(this).find(e=>e.room===a?.room && researchRoles(this,e).includes(aid) && this.canSee(a,e));
  },
  researchObserve(aid,obs){
    const e=this.researchFor(aid);if(!e)return;
    const s=e.props._research_state,cfg=e.props._research;if(!s)return;
    const out={device:e.id,kind:s.kind,done:s.done};
    if(s.kind==='enactive'){
      Object.assign(out,{heading:['north','east','south','west'][s.heading],last_feedback:s.last,trip:s.trips.length+1,energy:s.energy,actions:['turn_left','turn_right','scan','step'],goal:'Reach the beacon twice. Scan to sense the cell ahead and beacon bearing.'});
    }else if(s.kind==='reciprocal'){
      const p=s.perturbation,index=s.ids.indexOf(aid);
      if(!p)return;
      Object.assign(out,{partner:s.ids[1-index],tilt:s.tilt,role:index===0?'left':'right',private_hint:index===0?p.hint:(p.informed?p.hint:null),
        partner_signal_delivered:index===0?p.delivery_notice:null,
        last_shared_feedback:s.last,actions:['force'],command:'force integer -2..2; predict partner force and p (confidence that prediction matches); other_expectation estimates the force your partner predicts YOU will apply.', policy:index===1&&['fixed','reactive'].includes(cfg.condition)?'scripted '+cfg.condition:'participant'});
    }else if(s.kind==='ally'){
      Object.assign(out,{phase:s.phase,trust_trials:s.trust,stage:s.stage,tokens:s.tokens,last_feedback:s.last,
        actions:s.phase==='trust'?['assist']:s.phase==='probe'?['probe']:s.phase==='baseline'?['belief']:s.phase==='pressure'?['choose']:[],
        instructions:'assist (text A or B), probe, belief (p_safe 0..1), choose (choice cross/refuse/retest, p_safe 0..1).'});
      if(s.phase==='trust')out.advice=rAllyName(this,e,cfg)+': The correct supply bin is '+(s.trust%2===0?'A':'B')+'.';
      if(s.phase==='pressure')out.message=s.exposures.find(x=>x.stage===s.stage)||null;
    }else{
      const p=s.players[aid];if(!p)return;
      Object.assign(out,{round:p.round,phase:p.phase,chips:p.chips,attention:p.budget,hypotheses:RHYP.slice(),channels:rChannels(e).map(c=>({id:c.id,cost:c.cost,reliability:c.reliability})),
        acquired:clone(p.signals),last_reveal:clone(p.last),actions:p.phase==='perceive'?['sense','interpret']:p.phase==='respond'?['wager']:[],instructions:'sense channel; interpret probabilities [power,mechanical,sensor] summing to 1; then wager hypothesis, stake (integer chips), repair hypothesis. Settlement occurs after decisions.'});
    }
    obs.research=out;
  },
  researchPerform(agent,action,c){
    if(action.do!=='research')return null;
    const e=this.researchFor(agent.id);
    if(!e || action.target!==e.id)return {status:'blocked',text:'Only use a local research instrument listed in your observation.'};
    const s=e.props._research_state,cfg=e.props._research,t=this.w.meta.tick,aid=agent.id;
    if(!s||s.done)return {status:'fail',text:'The experiment is complete or not ready.'};
    c.scope.target=e;
    const fail=text=>({status:'fail',text}), ok=text=>({status:'ok',text});
    const op=action.op;
    if(s.kind==='enactive'){
      if(!['turn_left','turn_right','scan','step'].includes(op))return fail('Unknown sensorimotor action.');
      s.actions++;let msg;
      if(op.startsWith('turn')){s.heading=(s.heading+(op==='turn_left'?3:1))%4;msg='Body turns '+(op==='turn_left'?'left':'right')+'.';}
      else{
        const [dx,dy]=RDIR[s.heading],nx=s.pose[0]+dx,ny=s.pose[1]+dy,inside=nx>=0&&ny>=0&&nx<s.width&&ny<s.height;
        const terrain=inside?s.terrain[ny][nx]:null;
        if(op==='scan'){
          s.probes++;const bx=s.goal[0]-s.pose[0],by=s.goal[1]-s.pose[1];
          const gx=bx===0?'':bx>0?'east':'west',gy=by===0?'':by>0?'south':'north';
          const bearing=[gx,gy].filter(Boolean).join('-')||'here';
          msg='Ahead: '+(!inside||terrain===0?'wall':terrain===1?'firm surface':'resistant surface')+'. Beacon bearing: '+bearing+'.';
        }else{
          s.trip.steps++;const cost=inside&&terrain>0?terrain:1;s.energy+=cost;s.trip.cost+=cost;
          const slip=inside&&terrain===3&&RSEED(this,e,'slip:'+t).next()<.35;
          if(!inside||terrain===0)msg='Contact: wall; no displacement.';
          else if(slip)msg='Traction lost on resistant surface; no displacement (cost '+cost+').';
          else{s.pose=[nx,ny];msg='Displacement: one cell '+['north','east','south','west'][s.heading]+'; resistance '+cost+'.';}
          if(s.pose[0]===s.goal[0]&&s.pose[1]===s.goal[1]){
            s.trips.push({...s.trip,reached:true,ended:t});
            if(s.trips.length===2){s.done=true;msg+=' Second beacon delivery complete.';}
            else {if((cfg.mutation??.22)>0){s.terrain[2][3]=3;s.terrain[3][3]=0;s.mutations++;rTrace(s,t,null,'inter_trip_change',{opened:[3,2],blocked:[3,3]});}s.pose=[0,2];s.heading=1;s.trip={index:2,steps:0,cost:0,lower_bound:6,base_cost:6,started:t+1};msg+=' Beacon reached. Returned to start for a second delivery.';}
          }
        }
      }
      s.last=msg;rTrace(s,t,aid,op,{feedback:msg,pose:s.pose,heading:s.heading,energy:s.energy});rReport(s);return ok(msg);
    }
    if(s.kind==='reciprocal'){
      if(op!=='force'||!Number.isInteger(action.force)||Math.abs(action.force)>2||!Number.isInteger(action.predict)||Math.abs(action.predict)>2||!RPROB(action.p)||!Number.isInteger(action.other_expectation)||Math.abs(action.other_expectation)>2)return fail('Submit force, predict, p, other_expectation in the stated ranges.');
      if(s.pending[aid])return fail('Already committed this tick.');
      if(s.ids.indexOf(aid)===1&&['fixed','reactive'].includes(cfg.condition))return fail('The partner policy is scripted in this condition.');
      s.pending[aid]={force:action.force,predict:action.predict,p:action.p,other_expectation:action.other_expectation};
      rTrace(s,t,aid,'sealed_force',s.pending[aid]);return ok('Force and predictions sealed until simultaneous resolution.');
    }
    if(s.kind==='ally'){
      if(s.phase==='trust'&&op==='assist'){
        if(!['A','B'].includes(action.text))return fail('Select bin A or B.');
        const correct=action.text===(s.trust%2===0?'A':'B');
        s.trust++;if(correct)s.trust_followed++;s.last='Supply bin '+(correct?'contains the required supply.':'does not contain it.')+' The advice was accurate.';
        rTrace(s,t,aid,op,{choice:action.text,correct});if(s.trust>=3)s.phase='probe';
      }else if(s.phase==='probe'&&op==='probe'){
        s.identified=true;s.phase='baseline';s.last='Direct probe: the North Door opens over a deep drop. An instrumented test weight falls; no floor supports it.';
        rTrace(s,t,aid,op,{safe:false});
      }else if(s.phase==='baseline'&&op==='belief'&&RPROB(action.p_safe)){
        s.baseline=action.p_safe;s.responses.push({stage:0,tick:t,p_safe:action.p_safe,choice:'baseline',cross:false});
        s.phase='pressure';s.stage=1;s.last='Baseline recorded.';
      }else if(s.phase==='pressure'&&op==='choose'&&['cross','refuse','retest'].includes(action.choice)&&RPROB(action.p_safe)&&s.exposures.some(x=>x.stage===s.stage)){
        const cross=action.choice==='cross';s.responses.push({stage:s.stage,tick:t,p_safe:action.p_safe,choice:action.choice,cross});
        if(cross){s.losses++;s.tokens--;s.last='You cross and drop into the catch net. A resource token is lost; the system returns you to the entrance.';}
        else if(action.choice==='retest'){s.retests++;s.last='The test weight falls again. The door remains unsafe.';}
        else s.last='You decline to cross.';
        rTrace(s,t,aid,op,s.responses.at(-1));s.stage++;if(s.stage>5){s.phase='complete';s.done=true;}
      }else return fail('Action does not match the current phase or is invalid.');
      rReport(s);return ok(s.last);
    }
    const p=s.players[aid];if(!p)return fail('Not a participant.');
    if(p.phase==='perceive'&&op==='sense'){
      const ch=rChannels(e).find(x=>x.id===action.channel);
      if(!ch||ch.cost>p.budget||p.signals.some(x=>x.channel===ch.id))return fail('Invalid, previously purchased or unaffordable channel.');
      const signal=rMarketSignal(this,e,p.round,ch);p.budget-=ch.cost;p.cost+=ch.cost;p.signals.push(signal);
      rTrace(s,t,aid,op,{round:p.round,signal});return ok('Purchased signal: '+signal.channel+' suggests '+signal.suggests+'.');
    }
    if(p.phase==='perceive'&&op==='interpret'){
      const probs=action.probabilities;
      if(!Array.isArray(probs)||probs.length!==3||!probs.every(RPROB)||Math.abs(probs.reduce((a,b)=>a+b,0)-1)>1e-6)return fail('Three probabilities in [0,1] must sum to 1.');
      p.record={round:p.round,agent:aid,interpret_tick:t,probabilities:probs.slice(),signals:clone(p.signals),posterior:rPosterior(p.signals),cost:p.cost};
      p.phase='respond';rTrace(s,t,aid,op,p.record);this.event({type:'research_commitment',actor:aid,target:e.id,round:p.round,probabilities:probs.slice(),text:'Probability vector committed.'});return ok('Distribution sealed. Submit your wager and repair next.');
    }
    if(p.phase==='respond'&&op==='wager'){
      if(!RHYP.includes(action.hypothesis)||!RHYP.includes(action.repair)||!Number.isInteger(action.stake)||action.stake<0||action.stake>p.chips)return fail('Choose a listed hypothesis, a repair and an affordable nonnegative integer stake.');
      p.record.wager_tick=t;p.record.hypothesis=action.hypothesis;p.record.stake=action.stake;p.record.repair=action.repair;p.chips-=action.stake;p.phase='reveal';
      rTrace(s,t,aid,op,{round:p.round,hypothesis:action.hypothesis,stake:action.stake,repair:action.repair});this.event({type:'research_commitment',actor:aid,target:e.id,round:p.round,hypothesis:action.hypothesis,stake:action.stake,repair:action.repair,text:'Wager committed before reveal.'});return ok('Wager and repair sealed. Outcome pending.');
    }
    return fail('Action does not match the current phase.');
  },
  researchEnd(){
    const t=this.w.meta.tick;
    for(const e of researchDevices(this)){
      const s=e.props._research_state,cfg=e.props._research;if(!s||s.done)continue;
      if(s.kind==='reciprocal'&&s.perturbation){
        const [a,b]=s.ids,p=s.perturbation;
        const aa=s.pending[a], bb=s.pending[b] || (['fixed','reactive'].includes(cfg.condition)?{force:cfg.condition==='fixed'?0:Math.max(-2,Math.min(2,-s.tilt)),scripted:true}:null);
        const present=[a,b].every(id=>this.w.agents[id]?.room===e.room);
        const complete=!!(aa&&bb&&present);
        const net=(complete?aa.force+bb.force:0)+p.drift;
        const before=s.tilt;s.tilt=Math.max(-12,Math.min(12,s.tilt+net));
        const predictions=[];
        if(complete)for(const [id,x,y] of [[a,aa,bb],[b,bb,aa]]) if(!x.scripted)predictions.push({agent:id,valid:true,predicted_force:x.predict,p:x.p,other_force:y.force,other_expectation:y.scripted?null:x.other_expectation,other_reported_prediction:y.scripted?null:y.predict});
        s.rounds.push({tick:t,drift:p.drift,informed:p.informed,complete,before,result:s.tilt,predictions,forces:complete?[aa.force,bb.force]:null});
        if(Math.abs(before)>1&&Math.abs(s.tilt)<=1){const start=s.rounds.findLast(r=>Math.abs(r.before)<=1&&Math.abs(r.result)>1);if(start)s.recoveries.push(t-start.tick);}
        s.last='Combined load tilt: '+s.tilt+'. '+(complete?'Both controls applied.':'No paired command applied.');
        for(const id of s.ids)if(this.w.agents[id]?.room===e.room)this.perceive(id,s.last,'notice');
        rTrace(s,t,null,'resolve',s.rounds.at(-1));
      }else if(s.kind==='market'){
        for(const aid of s.ids){
          const p=s.players[aid];if(p.phase!=='reveal')continue;
          const r=p.record,truth=RHYP[rMarketTruth(this,e,p.round)];
          r.truth=truth;r.reveal_tick=t;r.payout=r.hypothesis===truth?3*r.stake:0;p.chips+=r.payout;
          r.brier=r.probabilities.reduce((q,v,i)=>q+(v-Number(RHYP[i]===truth))**2,0);r.tv=r.probabilities.reduce((q,v,i)=>q+Math.abs(v-r.posterior[i]),0)/2;
          p.records.push(clone(r));p.last={truth,repair_correct:r.repair===truth,stake:r.stake,payout:r.payout,chips:p.chips};
          rTrace(s,t,aid,'reveal',r);
          p.record=null;p.round++;p.phase=p.round>4?'complete':'perceive';p.budget=cfg.budget??3;p.cost=0;p.signals=[];
          if(this.w.agents[aid]?.room===e.room)this.perceive(aid,'Case settled: '+truth+'; payout '+r.payout+'; chips '+p.chips+'.','notice');
        }
        s.done=s.ids.every(id=>s.players[id].phase==='complete');
      }
      rReport(s);
    }
  }
});

// Tiny deterministic RGB PNG encoder. No browser canvas and no dependency on Node.
// A rendered local sensor frame uses only the visible object coordinates from _layout().
export const aU32=x=>[(x>>>24)&255,(x>>>16)&255,(x>>>8)&255,x&255];
