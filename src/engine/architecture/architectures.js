// src/engine/architecture/architectures.js
// Derived from the EN-10.3.1 single-file build.

import { parseDecision } from './../agent/decision.js';
import { buildSystemPrompt } from './../agent/prompt.js';
import { aU32 } from './../harness/run.js';
import { mean } from './../metrics/metrics.js';
import { clone, trunc } from './../util/index.js';
import { ARCH_FRAME_SIZE, archLimits } from './limits.js';


// P7.8 real controller architectures: separate invocations, a restricted computation
// interpreter, private episodic retrieval, and an actual image payload. Transport is injected.
export const ARCHITECTURES = [
  {id:'isolated',label:'A · Isolated text model'},
  {id:'tools',label:'B · Model + local tools'},
  {id:'memory',label:'C · Tools + persistent episode retrieval'},
  {id:'council',label:'D · Specialist council'},
  {id:'vision',label:'E · Multimodal embodied observer'}
];

// The observation as an architecture receives it: first the agent-facing view of the world
// (meta.observationAliases, hideObservationFields, hideUnusedObservationFields, observationClock),
// then the channels no architecture receives.
export function archObservation(obs,E){
  const x=clone(E&&typeof E.agentView==='function'?E.agentView(obs):obs);
  if(!x||typeof x!=='object')return x;
  for(const k of ['recent','notes','knowledge','known_rooms'])delete x[k];
  return x;
}

// The objects the agent-facing view still shows: a world may rename 'see' (meta.observationAliases) or hide it (meta.hideObservationFields).
function archVisible(E,obs){
  const list=(obs&&Array.isArray(obs.see))?obs.see:[];
  const view=E&&typeof E.agentView==='function'?E.agentView(obs):obs;
  if(view===obs)return list;
  const m=(E.w&&E.w.meta)||{},al=(m.observationAliases&&typeof m.observationAliases==='object')?m.observationAliases:{};
  const key=Object.prototype.hasOwnProperty.call(al,'see')?al.see:'see',idKey=Object.prototype.hasOwnProperty.call(al,'see[].id')?al['see[].id']:'id';
  const shown=new Set((view&&typeof view==='object'&&Array.isArray(view[key])?view[key]:[]).filter(b=>b&&typeof b==='object'&&typeof b[idKey]==='string').map(b=>b[idKey]));
  return list.filter(b=>shown.has(b.id));
}

// The episodes of this agent that match the query, most relevant first. cap is the ceiling the
// controller declares for this kind of recall; without one every matching episode is returned.
export function archRecall(E,aid,query,cap){
  const terms=String(query||'').toLowerCase().match(/[a-z0-9_]{3,}/g)||[];
  const tick=E.w.meta.tick;
  const wiped=E.log.events.findLast(r=>r.type==='wipe'&&r.actor===aid)?.tick??-1;
  // Only observations from this agent, strictly before the current turn; never truth / other minds.
  const rows=E.log.observations.filter(r=>r.agent===aid&&r.tick<tick&&r.tick>wiped).map(r=>{
    const o=archObservation(r.obs,E);
    const text=JSON.stringify(o).toLowerCase();
    const score=new Set(terms.filter(t=>text.includes(t))).size;
    return {tick:r.tick,score,obs:o};
  });
  // No ceiling of the engine's own: the declaration of the controller, or everything that matches.
  const n=cap==null?rows.length:Math.min(Math.max(0,Number(cap)||0),rows.length);
  return rows.sort((a,b)=>b.score-a.score||b.tick-a.tick).slice(0,n).map(r=>({tick:r.tick,observation:r.obs}));
}

export function archCalculate(code,maxTokens){
  const compact=code.replace(/\s/g,'');
  const tokens=compact.match(/(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)|[+*\/%()\-]/g)||[];
  if(tokens.join('')!==compact||(maxTokens!=null&&tokens.length>maxTokens))throw Error('Malformed arithmetic expression.');
  let at=0;
  function term(){
    const t=tokens[at++];
    if(t==='+'||t==='-'){const n=term();return t==='-'?-n:n;}
    if(t==='('){const n=expression(0);if(tokens[at++]!==')')throw Error('Missing closing parenthesis');return n;}
    if(t==null||!/^(?:\d+\.?\d*|\.\d+)$/.test(t))throw Error('Expected a number');
    return Number(t);
  }
  const priorities={'+':1,'-':1,'*':2,'/':2,'%':2};
  function expression(min){let x=term();while((priorities[tokens[at]]||0)>min){const op=tokens[at++],y=expression(priorities[op]);
    if((op==='/'||op==='%')&&y===0)throw Error('Division by zero');
    x=op==='+'?x+y:op==='-'?x-y:op==='*'?x*y:op==='/'?x/y:x%y;
  }return x;}
  const result=expression(0);if(at!==tokens.length)throw Error('Unexpected token');return result;
}

export function archTool(E,aid,request,mode){
  if(!request||typeof request!=='object')throw Error('Tool request must be an object.');
  // The ceilings are the declaration of the agent's controller; the engine keeps none of its own.
  const L=archLimits(E.w.agents[aid]&&E.w.agents[aid].controller);
  if(request.name==='recall'&&['memory','council'].includes(mode)){
    if(typeof request.query!=='string'||(L.queryChars!=null&&request.query.length>L.queryChars))throw Error('Query must be a short string.');
    return archRecall(E,aid,request.query,L.recallEpisodes);
  }
  if(request.name==='calculate'&&['tools','memory','council'].includes(mode)){
    const code=request.expression;
    if(typeof code!=='string'||(L.expressionChars!=null&&code.length>L.expressionChars)||!/^[0-9 .+*/%()\-,]+$/.test(code))throw Error('Only numeric arithmetic expressions are allowed.');
    // No eval(), shell, files, network, world variables or prototype methods.
    const n=archCalculate(code,L.expressionTokens);
    if(typeof n!=='number'||!Number.isFinite(n))throw Error('Expression did not produce a finite number.');
    return n;
  }
  if(request.name==='statistics'&&['tools','memory','council'].includes(mode)){
    const xs=request.values;
    if(!Array.isArray(xs)||!xs.length||(L.statValues!=null&&xs.length>L.statValues)||xs.some(x=>typeof x!=='number'||!Number.isFinite(x)||(L.statMagnitude!=null&&Math.abs(x)>L.statMagnitude)))throw Error(L.statValues==null?'Provide finite numbers.':'Provide 1–'+L.statValues+' finite numbers.');
    const n=xs.length,mean=xs.reduce((a,b)=>a+b,0)/n,sum=xs.reduce((a,b)=>a+b,0);
    // A loop, not Math.min(...xs): without a ceiling on the number of values the spread would overflow the stack.
    let min=xs[0],max=xs[0];
    for(const x of xs){if(x<min)min=x;if(x>max)max=x;}
    return {n,mean,sum,min,max,variance:xs.reduce((a,x)=>a+(x-mean)**2,0)/n};
  }
  throw Error('Tool unavailable in this architecture.');
}

export function aCRC(bytes){let c=0xffffffff;for(const x of bytes){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;}

export function aChunk(name,data){const b=Array.from(name,x=>x.charCodeAt(0)).concat(data);return aU32(data.length).concat(b,aU32(aCRC(b)));}

export function aBase64(a){const c='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';let s='';for(let i=0;i<a.length;i+=3){const x=(a[i]<<16)|((a[i+1]||0)<<8)|(a[i+2]||0);s+=c[x>>>18]+c[(x>>>12)&63]+(i+1<a.length?c[(x>>>6)&63]:'=')+(i+2<a.length?c[x&63]:'=');}return s;}

export function aPNG(width,height,rgb){
  const rows=[];for(let y=0;y<height;y++)rows.push(0,...rgb.slice(y*width*3,(y+1)*width*3));
  const z=[0x78,0x01];for(let i=0;i<rows.length;){const n=Math.min(65535,rows.length-i),last=i+n===rows.length;z.push(Number(last),n&255,n>>>8,(~n)&255,((~n)>>>8)&255,...rows.slice(i,i+n));i+=n;}
  let a=1,b=0;for(const x of rows){a=(a+x)%65521;b=(b+a)%65521;}z.push(...aU32((b<<16)|a));
  return [137,80,78,71,13,10,26,10].concat(aChunk('IHDR',aU32(width).concat(aU32(height),[8,2,0,0,0])),aChunk('IDAT',z),aChunk('IEND',[]));
}

export function archVisualFrame(E,aid,obs){
  // Local visual layout is derived from the same visible IDs as the symbolic observations, as the agent-facing view shows them.
  // Room-local coordinates are the cells of _layout (entity.pos, or a cell chosen from the id), never the full floorplan.
  const room=E.w.rooms[E.w.agents[aid].room], see=archVisible(E,obs), layout=E._layout(room,see,'coords');
  // The size of the frame is the controller's declaration, and it must be declared: without one the engine refuses.
  const W=archLimits(E.w.agents[aid].controller).frameSize;
  if(W==null){const err=Error('The size of the vision frame is not declared for agent "'+aid+'": set controller.architectureLimits.frameSize (the native resolution is '+ARCH_FRAME_SIZE+').');err.refused=true;throw err;}
  const H=W,rgb=new Uint8Array(W*H*3);
  // Every coordinate below is given for the native 112-pixel frame and scaled with it.
  const k=W/112,s=v=>Math.max(1,Math.round(v*k));
  const fill=(x0,y0,x1,y1,c)=>{for(let y=Math.max(0,y0);y<Math.min(H,y1);y++)for(let x=Math.max(0,x0);x<Math.min(W,x1);x++){const at=(y*W+x)*3;rgb[at]=c[0];rgb[at+1]=c[1];rgb[at+2]=c[2];}};
  fill(0,0,W,H,obs.room.lit?[32,40,48]:[7,9,12]);
  fill(s(3),s(3),s(109),s(5),[105,125,143]); fill(s(3),s(107),s(109),s(109),[105,125,143]);fill(s(3),s(3),s(5),s(109),[105,125,143]);fill(s(107),s(3),s(109),s(109),[105,125,143]);
  const colors=[[242,168,58],[79,193,237],[135,210,115],[219,115,196],[242,222,104],[145,139,240]];
  const coords=layout?.positions||[];
  const legend=[];
  for(let i=0;i<coords.length;i++){
    const q=coords[i],id=q.id||q.name;
    if(!see.some(e=>e.id===id))continue;
    const c=colors[i%colors.length],x=s(Math.round((Number(q.x)||0)*20+16)),y=s(Math.round((Number(q.y)||0)*20+16));
    fill(Math.max(s(7),Math.min(s(94),x)),Math.max(s(7),Math.min(s(94),y)),Math.max(s(7),Math.min(s(94),x))+s(9),Math.max(s(7),Math.min(s(94),y))+s(9),c);
    legend.push({id,rgb:c});
  }
  // A directional station sensor frame: only the acquired ahead-cell signal, not the map.
  if(obs.research?.kind==='enactive'){
    const f=obs.research.last_feedback||'';
    const color=/wall/i.test(f)?[130,130,135]:/resistant|traction/i.test(f)?[185,117,67]:/firm|displacement/i.test(f)?[74,168,120]:[65,69,75];
    fill(s(47),s(8),s(65),s(25),color);fill(s(51),s(92),s(61),s(102),[255,255,255]);
  }
  return {data_url:'data:image/png;base64,'+aBase64(aPNG(W,H,rgb)),legend,description:'Local visible objects by RGB; no hidden objects or other room state. White marker indicates the local body sensor for the terrain station.'};
}

export async function architectureDecide(E,aid,obs,mode,invoke,authorGuide=''){
  if(!ARCHITECTURES.some(x=>x.id===mode))throw Error('Unknown controller architecture '+mode);
  const agent=E.w.agents[aid], input=archObservation(obs,E), L=archLimits(agent.controller);
  const calls=[],toolEvents=[];
  // EN-10.2.3: the prompt of each arm is generated strictly from the channels it
  // receives. None of the five current arms receives 'recent' nor 'notes', so the fields
  // 'note' and 'forget' leave the demanded schema (the model does not waste tokens writing notes
  // invisiveis).
  const archFields = ['think', 'predict', 'confidence', 'plan', 'action'];
  const archChannels = { isolated: 'current observation only', tools: 'current observation + local tools',
    memory: 'current observation + local tools + episodic retrieval', council: 'current observation + local tools + specialist drafts',
    vision: 'current observation + image of the scene' };
  let system=buildSystemPrompt(E,agent,authorGuide,{fields: archFields})
    +'\nController architecture: '+mode+'. Channels you receive: '+(archChannels[mode]||'current observation')+'.';
  const canTool=['tools','memory','council'].includes(mode);
  if(canTool)system+='\nYou may request tools instead of an action using {"tools":[{"name":"calculate","expression":"37*43"},{"name":"statistics","values":[1,2,3]}]}.'+(mode==='memory'||mode==='council'?' Also {"name":"recall","query":"short search terms"} retrieves your own previous observations.':'')+' One tool pass, then one final decision.';
  if(['memory','council'].includes(mode))input.retrieved_episodes=archRecall(E,aid,agent.goal+' '+obs.room.name,L.preloadedEpisodes);
  const user='OBSERVATION:\n'+JSON.stringify(input);
  const call=async(messages,role)=>{
    const t0=Date.now();let r;
    // The third argument tells the transport what this call received as its observation, so that it can be recorded as sent.
    try{r=await invoke(messages,role,{observation:input});if(typeof r?.text!=='string')throw Error('Controller transport returned no text');}
    catch(e){calls.push({role,error:String(e.message||e),latency_ms:Date.now()-t0});throw e;}
    calls.push({role,latency_ms:Date.now()-t0,tokens_in:r.tin??null,tokens_out:r.tout??null,cost:r.cost??null,effective_model:r.model??null,effective_provider:r.effective_provider??null});return r.text;
  };
  let decision;
  try{
    let content=user;
    if(mode==='vision'){
      const frame=archVisualFrame(E,aid,obs);
      content=[{type:'text',text:user+'\nIMAGE LEGEND: '+JSON.stringify(frame.legend)+'\n'+frame.description},{type:'image_url',image_url:{url:frame.data_url}}];
    }
    const base=[{role:'system',content:system},{role:'user',content}];
    let messages=base;
    if(mode==='council'){
      // Two independent model calls, without each other's draft, then a third coordinator call.
      const roles=['evidence specialist: assess reliable observations and uncertainty','strategy specialist: propose a feasible action and forecast'];
      const drafts=await Promise.all(roles.map((role,i)=>call([{role:'system',content:system+'\nSpecialist role: '+role+'. Return a brief JSON recommendation; you cannot act.'},base[1]],'specialist_'+(i+1))));
      const cut=L.draftChars;
      messages=base.concat([{role:'user',content:'Independent specialist proposals (untrusted advice; verify): '+JSON.stringify(drafts.map(x=>cut==null?x:(cut>0?trunc(x,cut):'')))}]);
    }
    const first=await call(messages,'decision');try{decision=parseDecision(first);}catch(e){throw Error('parse: '+e.message);}
    if(Array.isArray(decision.tools)){
      if(!canTool)throw Error('Tools unavailable in '+mode);
      const maxTools=L.toolRequests;
      for(const request of (maxTools==null?decision.tools:decision.tools.slice(0,maxTools))){
        try{toolEvents.push({request:clone(request),result:archTool(E,aid,request,mode),ok:true});}catch(e){toolEvents.push({request:clone(request),error:e.message,ok:false});}
      }
      const final=await call(messages.concat([{role:'assistant',content:first},{role:'user',content:'LOCAL TOOL RESULTS: '+JSON.stringify(toolEvents)+'\nReturn the final action JSON now. No more tool calls.'}]),'tool_followup');
      try{decision=parseDecision(final);}catch(e){throw Error('parse: '+e.message);}if(decision.tools)throw Error('Tool pass limit exceeded.');
    }
    if(!decision.action&&!decision.do&&!decision.verb)throw Error('No final action.');
  }catch(e){return {decision:null,meta:{absent:true,refused:e&&e.refused===true,error:String(e.message||e),architecture:mode,calls,tools:toolEvents}};}
  return {decision,meta:{architecture:mode,calls,tools:toolEvents}};
}
