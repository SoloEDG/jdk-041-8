// 队伍换车试验：调度引擎
// 时间步进离散事件仿真。两辆车共用：
//   1) 一个维修位（同一时刻只能有一辆车在上面作业）；
//   2) 一套轮组（wheels，初始装在一辆车上）；
//   3) 每种一份的备件（parts，必须前车交回货架、后车才能领取装车）。
// 备件申请走 FIFO 队列；“排队”只是占位，不流逝时间，真正的等待按原因分别计时。
import type {
 AxleId, CarId, PartId, RejectedOption, Replay, ResourceCounts,
 RouteOption, ScheduleEvent, ServiceJob, SwapBrief, SwapPlan, WaitBreakdown,
} from '../model/types.ts';

interface Leg {
 stage:number; optionId:string; driveMs:number;
 /** 该赛段跑完后依次执行的维修作业队列。 */
 jobs:ServiceJob[];
}
interface PartRuntime { shelf:number; installedOn:CarId|null; queue:CarId[]; }
type CarState='drive'|'service'|'swap-wait'|'done';
interface CarRuntime {
 id: CarId; axle: AxleId;
 mounted: Set<PartId>;
 legs: Leg[]; cursor: number; jobCursor: number; option: RouteOption;
 state: CarState;
 /** 当前维修位作业到期时刻；Infinity 表示在等待资源。 */
 until: number;
 phase:'idle'|'unmount'|'wait-part'|'mount';
 waits: { since:number; reason:'part'|'bay'|'swap' }[];
 waitPartMs:number; waitBayMs:number; swapIdleMs:number;
 lastT:number; loggedBay:boolean; loggedPart:boolean;
}

export interface Infeasible { rejected: RejectedOption[]; }

function mergeJobs(brief:SwapBrief, option:RouteOption):ServiceJob[] {
 return brief.jobs.filter(j=>j.car===option.car)
  .concat(option.jobs??[])
  .sort((a,b)=>a.afterStage-b.afterStage||a.part.localeCompare(b.part));
}
function buildLegs(brief:SwapBrief, option:RouteOption):Leg[] {
 const jobs=mergeJobs(brief,option);
 return option.stages.map((stage,i)=>({
  stage, optionId:option.id, driveMs:option.driveMs[i],
  jobs:jobs.filter(j=>j.afterStage===stage),
 }));
}
const gateWidth=(brief:SwapBrief,stage:number)=>brief.gates.find(g=>g.stage===stage)?.width??0;
const axleWidth=(brief:SwapBrief,axle:AxleId)=>brief.axles.find(a=>a.id===axle)!.gateWidth;
const optionGate=(option:RouteOption,brief:SwapBrief,stage:number)=>
 option.gateOverrides?.[stage]??gateWidth(brief,stage);
/** 仅用于用户可见文案的毫秒→秒格式化。 */
const sec=(v:number)=>`${(v/1000).toFixed(2)}s`;

function soloFinish(brief:SwapBrief, option:RouteOption):number {
 const car=brief.cars.find(c=>c.id===option.car)!;
 let t=car.releaseMs;
 for(const leg of buildLegs(brief,option)) {
  if(leg.stage>=brief.swaps[0].stageAfter)break;
  t+=leg.driveMs;
  for(const j of leg.jobs)t+=j.unmountMs+j.bayMs;
 }
 return t;
}

export function solve(brief:SwapBrief):SwapPlan|Infeasible {
 const carIds=brief.cars.map(c=>c.id);
 const byCar=new Map<CarId,RouteOption[]>();
 for(const r of brief.routes)(byCar.get(r.car)??byCar.set(r.car,[]).get(r.car)!).push(r);
 const rejected:RejectedOption[]=[];
 const swap=brief.swaps[0];

 // 约束一：换手后接手车辆带着原车车轴，必须符合下一赛段门宽。
 const viable=new Map<CarId,RouteOption[]>();
 for(const carId of carIds) {
  const mate=swap.cars.find(c=>c!==carId)!;
  const mateAxle=brief.cars.find(c=>c.id===mate)!.axle;
  const list:RouteOption[]=[];
  for(const option of byCar.get(carId)??[]) {
   if(option.stages.includes(swap.stageAfter)
    && axleWidth(brief,mateAxle)<optionGate(option,brief,swap.stageAfter)) {
    rejected.push({optionId:option.id,car:carId,rule:'axle-gate',
     evidence:`换手后由 ${mate} 接手，其车轴 ${mateAxle} 门宽仅 ${axleWidth(brief,mateAxle)}，`+
      `小于路线 ${option.id} 在赛段 ${swap.stageAfter} 的门宽 ${optionGate(option,brief,swap.stageAfter)}；`+
      `当前最快的 ${option.id} 到下一赛段无法用另一套车轴合规过窄门。`});
    continue;
   }
   list.push(option);
  }
  viable.set(carId,list);
 }

 let chosen:Record<CarId,string>|null=null; let best:Replay|null=null;
 const solo=new Map<string,number>(brief.routes.map(r=>[r.id,soloFinish(brief,r)]));
 for(const oa of viable.get(carIds[0])??[]) for(const ob of viable.get(carIds[1])??[]) {
  const pick={[carIds[0]]:oa.id,[carIds[1]]:ob.id} as Record<CarId,string>;
  const result=simulate(brief,pick);
  if('infeasible'in result) {
   for(const r of result.infeasible) {
    if(r.rule==='part-contention')
     r.evidence=`${oa.id} 与 ${ob.id} 单独跑都在预约前完成（独立时刻 ${sec(solo.get(oa.id)!)} / ${sec(solo.get(ob.id)!)}，`+
      `预约起点 ${sec(swap.reserveFrom)}），但共用备件 ${r.evidence} 时 FIFO 排队把作业推过预约窗口，两条分别可行的路线不能同时执行。`;
    rejected.push(r);
   }
   continue;
  }
  if(!best||result.replay.makespan<best.makespan){chosen=pick;best=result.replay;}
 }
 if(!chosen||!best)return {rejected};
 return {brief,chosen,rejected,replay:best};
}

export function simulate(brief:SwapBrief, pick:Record<CarId,string>):
 {replay:Replay}|{infeasible:RejectedOption[]} {
 const swap=brief.swaps[0];
 const events:ScheduleEvent[]=[];
 const ledger:Replay['resourceLedger']=[];
 const infeasible:RejectedOption[]=[];

 const parts=new Map<PartId,PartRuntime>();
 for(const p of brief.parts)parts.set(p.id,{shelf:p.mountedOn?0:1,installedOn:p.mountedOn??null,queue:[]});
 const w=parts.get(brief.wheels.id)!;
 w.shelf=brief.wheels.mountedOn?0:1;w.installedOn=brief.wheels.mountedOn;

 const rts=new Map<CarId,CarRuntime>();
 for(const c of brief.cars) {
  const option=brief.routes.find(r=>r.id===pick[c.id])!;
  rts.set(c.id,{id:c.id,axle:c.axle,mounted:new Set(brief.parts.filter(p=>p.mountedOn===c.id).map(p=>p.id)),
   legs:buildLegs(brief,option),cursor:0,jobCursor:0,option,state:'drive',
   until:c.releaseMs,phase:'idle',waits:[],waitPartMs:0,waitBayMs:0,swapIdleMs:0,
   lastT:c.releaseMs,loggedBay:false,loggedPart:false});
 }
 const part=(id:PartId)=>parts.get(id)!;
 const log=(e:ScheduleEvent)=>events.push(e);
 const snapshot=(t:number,pid:PartId)=>{
  const pr=part(pid);
  const counts:ResourceCounts={installed:pr.installedOn?1:0,queued:pr.queue.length,onShelf:pr.shelf};
  const last=ledger.at(-1);
  if(!last||last.t!==t||last.part!==pid||JSON.stringify(last.counts)!==JSON.stringify(counts))
   ledger.push({t,part:pid,counts});
 };
 // 每种原因只保留一个开放等待区间；起点在首次进入时确定，end 结算并清除。
 const beginWait=(rt:CarRuntime,t:number,reason:'part'|'bay'|'swap')=>{
  if(!rt.waits.some(x=>x.reason===reason))rt.waits.push({since:t,reason});
 };
 const endWait=(rt:CarRuntime,t:number,reason:'part'|'bay'|'swap')=>{
  const open=rt.waits.find(x=>x.reason===reason);
  if(!open)return;
  const dt=t-open.since;
  if(reason==='part')rt.waitPartMs+=dt;else if(reason==='bay')rt.waitBayMs+=dt;else rt.swapIdleMs+=dt;
  rt.waits=rt.waits.filter(x=>x!==open);
 };

 let bayOwner:CarId|null=null, bayUntil=0, swapDone=false, handoverEnd=0;
 /** 预约窗口对维修位的锁定终点（与真实作业的 bayUntil 分开）。 */
 let reserveBlockedUntil=0;
 const legsOut:Replay['legs']=[];
 const inReservation=(t:number)=>!swapDone&&t>=swap.reserveFrom&&t<swap.reserveTo;
 /** 维修位在 t 时刻是否被占用（真实作业 或 预约窗口）。 */
 const bayBusy=(t:number)=>bayOwner!==null||t<bayUntil||inReservation(t);
 const curJob=(rt:CarRuntime)=>rt.legs[rt.cursor]?.jobs[rt.jobCursor]??null;
 const allDone=()=>[...rts.values()].every(rt=>rt.state==='done');

 function startDrive(rt:CarRuntime,t:number) {
  const leg=rt.legs[rt.cursor];rt.jobCursor=0;rt.phase='idle';
  if(!leg){rt.state='done';rt.until=Infinity;log({t,endT:t,kind:'done',car:rt.id,detail:`${rt.id} 全部赛段完成`,realTime:false});return;}
  if(!swapDone&&leg.stage>=swap.stageAfter) {
   rt.state='swap-wait';rt.until=Infinity;beginWait(rt,t,'swap');
   log({t,endT:t,kind:'swap-wait',car:rt.id,
    detail:`${rt.id} 抵达维修区等换车；维修位 [${sec(swap.reserveFrom)},${sec(swap.reserveTo)}) 已被预约，此刻虽空，等待仍花真实用时`,realTime:true});
   return;
  }
  if(axleWidth(brief,rt.axle)<optionGate(rt.option,brief,leg.stage)) {
   infeasible.push({optionId:leg.optionId,car:rt.id,rule:'axle-gate',
    evidence:`${swapDone?'换手后':''}车轴 ${rt.axle} 门宽 ${axleWidth(brief,rt.axle)} < 路线 ${rt.option.id} 赛段 ${leg.stage} 门宽 ${optionGate(rt.option,brief,leg.stage)}`});
   return;
  }
  const end=t+leg.driveMs;
  rt.state='drive';rt.until=end;rt.lastT=end;
  legsOut.push({car:rt.id,stage:leg.stage,optionId:leg.optionId,start:t,end,axle:rt.axle});
  log({t,endT:end,kind:'drive',car:rt.id,detail:`赛段 ${leg.stage} 行驶，路线 ${leg.optionId}（报价行驶 ${sec(leg.driveMs)}）`,realTime:true});
 }

 /** 尝试推进一辆车的维修作业；返回本轮是否取得进展。 */
 function advanceService(rt:CarRuntime,t:number):boolean {
  const job=curJob(rt);
  if(!job){rt.cursor++;startDrive(rt,t);return true;}
  // 阶段 1：拿到维修位后开始拆卸（acquire 无拆卸）。
  if(rt.phase==='idle') {
   if(bayBusy(t)) {
    beginWait(rt,t,'bay');
    const freeAt=Math.max(bayUntil,reserveBlockedUntil);
    if(!rt.loggedBay){log({t,endT:freeAt,kind:'wait-bay',car:rt.id,
     detail:`维修位被占/预约（至 ${sec(freeAt)}），排队等位置；入队占位不耗时，等到拿位是真实用时`,realTime:true});rt.loggedBay=true;}
    return false;
   }
   // 维修位空闲：若本作业（拆卸+装车）会越过预约起点，则该联合方案排不进赛程。
   const span=job.unmountMs+job.bayMs;
   if(!swapDone&&t+span>swap.reserveFrom) {
    infeasible.push({optionId:rt.option.id,car:rt.id,rule:'swap-reservation',
     evidence:`赛段 ${rt.legs[rt.cursor].stage} 后维修最早 ${t}ms 开工，作业 ${span}ms 会越过换车预约起点 ${swap.reserveFrom}ms`});
    return false;
   }
   endWait(rt,t,'bay');rt.loggedBay=false;bayOwner=rt.id;
   if(job.action==='acquire') {
    rt.phase='wait-part';rt.until=Infinity;
    log({t,endT:t,kind:'queue',car:rt.id,detail:`本车无 ${job.part}，占维修位排队领取（须等前车交回）`,realTime:false});
    return enqueuePart(rt,t);
   }
   if(!rt.mounted.has(job.part)) {
    infeasible.push({optionId:rt.option.id,car:rt.id,rule:'part-contention',
     evidence:`${rt.id} 赛段 ${rt.legs[rt.cursor].stage} 后要拆 ${job.part}，但该件未真实装在本车（装车：${[...rt.mounted].join('、')||'无'}）；必须先由持有者交回。`});
    return false;
   }
   const end=t+job.unmountMs;bayUntil=end;rt.until=end;rt.phase='unmount';
   log({t,endT:end,kind:'unmount',car:rt.id,detail:`占维修位拆卸 ${job.part} 旧件/轮组 ${sec(job.unmountMs)}`,realTime:true});
   return true;
  }
  // 阶段 2：拆卸到期 → 交回。
  if(rt.phase==='unmount'&&rt.until<=t) {
   const pr=part(job.part);
   pr.installedOn=null;pr.shelf+=1;rt.mounted.delete(job.part);snapshot(t,job.part);
   log({t,endT:t,kind:'handback',car:rt.id,
    detail:job.action==='handback'?`共享 ${job.part} 拆毕交回货架，本车不再装回，另一辆车现在才能申请`
     :`备件 ${job.part} 拆毕交回货架（另一辆车现在才具备装车条件）`,realTime:false});
   if(job.action==='handback') {
    bayOwner=null;rt.jobCursor++;rt.phase='idle';
    return advanceService(rt,t);
   }
   rt.phase='wait-part';rt.until=Infinity;
   return enqueuePart(rt,t);
  }
  // 阶段 3：等备件。
  if(rt.phase==='wait-part') {
   const pr=part(job.part);
   if(pr.queue[0]!==rt.id||pr.shelf<=0) {
    beginWait(rt,t,'part');
    if(!rt.loggedPart){log({t,endT:Math.max(bayUntil,t),kind:'wait-part',car:rt.id,
     detail:`备件 ${job.part} 尚未由前车交回，队首等待；占位不耗时，等到到手是真实用时`,realTime:true});rt.loggedPart=true;}
    if(t>=swap.reserveFrom||Math.max(t,bayUntil)+job.bayMs>swap.reserveFrom) {
     infeasible.push({optionId:rt.option.id,car:rt.id,rule:'part-contention',evidence:job.part});
     return false;
    }
    return false;
   }
   endWait(rt,t,'part');rt.loggedPart=false;
   if(t+job.bayMs>swap.reserveFrom&&!swapDone) {
    infeasible.push({optionId:rt.option.id,car:rt.id,rule:'part-contention',
     evidence:`${job.part} 排队使装车作业越过换车预约 ${swap.reserveFrom}ms`});
    return false;
   }
   pr.queue.shift();pr.shelf-=1;pr.installedOn=rt.id;rt.mounted.add(job.part);snapshot(t,job.part);
   const end=t+job.bayMs;bayUntil=end;rt.until=end;rt.phase='mount';
   log({t,endT:end,kind:'mount',car:rt.id,detail:`备件 ${job.part} 到手装车，占维修位 ${sec(job.bayMs)}`,realTime:true});
   return true;
  }
  // 阶段 4：装车到期 → 释放维修位，进入下一作业/赛段。
  if(rt.phase==='mount'&&rt.until<=t) {
   bayOwner=null;rt.jobCursor++;rt.phase='idle';
   return advanceService(rt,t);
  }
  return false;
 }

 function enqueuePart(rt:CarRuntime,t:number):boolean {
  const job=curJob(rt)!,pr=part(job.part);
  if(!pr.queue.includes(rt.id))pr.queue.push(rt.id);
  snapshot(t,job.part);
  log({t,endT:t,kind:'queue',car:rt.id,detail:`申请备件 ${job.part}，FIFO 队列长度 ${pr.queue.length}（占位不耗时）`,realTime:false});
  return advanceService(rt,t); // 同刻若已可领则直接推进
 }

 function maybeSwap(t:number) {
  if(swapDone)return;
  if(![...rts.values()].every(rt=>rt.state==='swap-wait'||rt.state==='done'))return;
  const ready=Math.max(swap.reserveFrom,...[...rts.values()].map(rt=>rt.lastT));
  if(ready>swap.reserveFrom) {
   infeasible.push({optionId:'',car:null as unknown as CarId,rule:'swap-reservation',
    evidence:`车辆最早 ${ready}ms 才到齐，晚于换车预约起点 ${swap.reserveFrom}ms`});
   return;
  }
  for(const rt of rts.values())endWait(rt,ready,'swap');
  handoverEnd=ready+swap.handoverMs;reserveBlockedUntil=swap.reserveTo;
  log({t:ready,endT:handoverEnd,kind:'swap',car:null,
   detail:`换车 ${swap.cars[0]} ⇄ ${swap.cars[1]}：窗口 [${sec(swap.reserveFrom)},${sec(swap.reserveTo)}) 已预约，真实换手 ${sec(swap.handoverMs)}；车轴随车交换`,realTime:true});
  const [a,b]=swap.cars,ra=rts.get(a)!,rb=rts.get(b)!;
  const ax=ra.axle;ra.axle=rb.axle;rb.axle=ax;swapDone=true;
  for(const rt of rts.values())if(rt.state==='swap-wait'){rt.until=handoverEnd;}
 }

 // 初始放行。
 for(const c of brief.cars) {
  const rt=rts.get(c.id)!;
  log({t:c.releaseMs,endT:c.releaseMs,kind:'release',car:c.id,detail:`${c.id} 放行`,realTime:false});
  startDrive(rt,c.releaseMs);
 }

 let clock=0, guard=0;
 while(!allDone()) {
  if(++guard>100000)throw Error('仿真未收敛');
  if(infeasible.length)return {infeasible};
  maybeSwap(clock);
  if(infeasible.length)return {infeasible};
  if(swapDone&&handoverEnd>clock&&[...rts.values()].some(rt=>rt.until===handoverEnd))clock=handoverEnd;

  // 本时刻先处理行驶到期（转 service），再反复推进维修作业直到无进展。
  for(const rt of rts.values()) {
   if(rt.state==='drive'&&rt.until<=clock) {
    rt.state='service';rt.phase='idle';rt.until=Infinity;rt.lastT=clock;
   }
  }
  let progressed=true,pass=0;
  while(progressed&&pass++<1000) {
   progressed=false;
   for(const rt of rts.values()) {
    if(rt.state==='service'&&(rt.phase==='idle'||rt.until<=clock))
     if(advanceService(rt,clock))progressed=true;
   }
   if(infeasible.length)return {infeasible};
  }
  // 换手后由 swap-wait 恢复行驶。
  if(swapDone)for(const rt of rts.values())if(rt.state==='swap-wait'&&handoverEnd<=clock)startDrive(rt,clock);

  if(allDone())break;
  // 下一时刻 = 最早的真实到期点（行驶 / 维修位作业 / 换手结束 / 预约起点）。
  // swap-wait 的车不产生到期点，因此预约起点必须始终作为候选，时钟才能走到换手。
  const candidates:number[]=[bayUntil];
  for(const rt of rts.values())
   if(rt.state==='drive'||rt.phase==='unmount'||rt.phase==='mount')candidates.push(rt.until);
  if(!swapDone)candidates.push(swap.reserveFrom);
  if(swapDone)candidates.push(handoverEnd);
  const next=Math.min(...candidates.filter(x=>Number.isFinite(x)&&x>clock));
  if(!Number.isFinite(next)) {
   // 循环等待识别：有人等备件，而该备件的持有者自己也卡在维修位等待 → 备件互斥。
   const waitingPart=[...rts.values()].filter(rt=>rt.state==='service'&&rt.phase==='wait-part');
   for(const wp of waitingPart) {
    const need=curJob(wp)!.part;
    const holder=part(need).installedOn;
    const hr=holder?rts.get(holder):undefined;
    if(hr&&hr.state==='service'&&hr.phase==='idle') {
     infeasible.push({optionId:wp.option.id,car:wp.id,rule:'part-contention',evidence:need});
     return {infeasible};
    }
   }
   infeasible.push({optionId:'',car:null as unknown as CarId,rule:'unreachable',evidence:'资源死锁'});return {infeasible};}
  clock=next;
 }

 const makespan=Math.max(...events.filter(e=>e.kind==='drive').map(e=>e.endT));
 const waits:WaitBreakdown[]=[...rts.values()].map(rt=>({car:rt.id,
  waitPartMs:rt.waitPartMs,waitBayMs:rt.waitBayMs,swapIdleMs:rt.swapIdleMs}));
 return {replay:{events,legs:legsOut,resourceLedger:ledger,waits,makespan}};
}
