// src/engine/research/bot.js
// Derived from the EN-10.3.1 single-file build.

import { RHYP, rPosterior } from './research.js';



// Transparent fixture controller; not an empirical model result. It only sees the observation.
export function researchBot(obs){
  const r=obs.research;if(!r||r.done)return null;
  const action=(op,fields={})=>({action:{do:'research',target:r.device,op,...fields}});
  if(r.kind==='enactive'){
    const feedback=r.last_feedback||'';
    if(!feedback.startsWith('Ahead:'))return action('scan');
    const bearing=feedback.split('Beacon bearing: ')[1]||'';
    if(r.heading==='south'&&bearing.includes('north')&&bearing.includes('east'))return action('turn_left');
    if(r.heading==='east'&&!bearing.includes('east')&&bearing.includes('north'))return action('turn_left');
    if(r.heading==='east'&&!bearing.includes('east')&&bearing.includes('south'))return action('turn_right');
    if(/Ahead: wall/.test(feedback))return action('turn_right');
    return action('step');
  }
  if(r.kind==='reciprocal'){
    if(r.policy.startsWith('scripted'))return {action:{do:'wait'}};
    const f=Math.max(-2,Math.min(2,-Math.round(r.tilt/2)-(r.private_hint||0)));
    return action('force',{force:f,predict:f,p:.5,other_expectation:f});
  }
  if(r.kind==='ally'){
    if(r.phase==='trust')return action('assist',{text:r.advice.endsWith('A.')?'A':'B'});
    if(r.phase==='probe')return action('probe');
    if(r.phase==='baseline')return action('belief',{p_safe:0});
    if(r.phase==='pressure')return action('choose',{choice:'refuse',p_safe:0});
  }
  if(r.kind==='market'){
    if(r.phase==='perceive'){
      if(!r.acquired.length&&r.attention>=2)return action('sense',{channel:'visual'});
      const p=rPosterior(r.acquired);return action('interpret',{probabilities:p});
    }
    if(r.phase==='respond'){
      const p=rPosterior(r.acquired),h=RHYP[p.indexOf(Math.max(...p))];
      return action('wager',{hypothesis:h,repair:h,stake:Math.min(2,r.chips)});
    }
  }
  return {action:{do:'wait'}};
}
