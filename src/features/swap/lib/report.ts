// 把调度结果渲染成可重演的中文赛程文本。
import type { SwapPlan, ScheduleEvent } from '../model/types.ts';

const ms = (v:number) => `${(v/1000).toFixed(2)}s`;
const ruleName:Record<string,string>={
 'axle-gate':'车轴门宽限制',
 'part-contention':'共享备件互斥',
 'swap-reservation':'换车预约窗口',
 'unreachable':'资源死锁',
};
const kindName:Record<string,string>={
 release:'放行',drive:'行驶',queue:'排队申请','wait-part':'等备件','wait-bay':'等维修位',
 unmount:'拆卸',handback:'交回',mount:'装车','swap-wait':'换车等待',swap:'换车作业',done:'完赛',
};

export function renderReport(plan:SwapPlan):string {
 const {brief,replay,chosen,rejected}=plan;
 const lines:string[]=[];
 const carName=(id:string)=>brief.cars.find(c=>c.id===id)?.label??id;
 lines.push('═══════════════════════════════════════════════════════════');
 lines.push('            队伍换车试验 · 完整可重演赛程');
 lines.push('═══════════════════════════════════════════════════════════');
 lines.push('【输入报价】');
 for(const r of brief.routes) {
  lines.push(`  ${r.id}（${carName(r.car)}）行驶 ${r.driveMs.map(ms).join(' → ')}，报价合计 ${ms(r.quoteMs)}`);
 }
 lines.push('【共享资源】 维修位 ×1；轮组 W ×1（初始装在 '+carName(brief.wheels.mountedOn)+'）；'
  +brief.parts.map(p=>`${p.id} ×1`).join('、'));
 lines.push('【换车预约】 赛段 '+brief.swaps[0].stageAfter+' 前，窗口 ['
  +ms(brief.swaps[0].reserveFrom)+', '+ms(brief.swaps[0].reserveTo)+')，真实换手 '
  +ms(brief.swaps[0].handoverMs));
 lines.push('');
 lines.push('【选定路线】 '+Object.entries(chosen).map(([c,r])=>`${carName(c)} → ${r}`).join('；'));
 lines.push('');

 // 按车辆分组的赛段腿。
 lines.push('── 赛段时刻（行驶区间与随车车轴）──────────────────────────');
 for(const leg of replay.legs) {
  lines.push(`  ${ms(leg.start).padStart(7)} → ${ms(leg.end).padStart(7)}  ${carName(leg.car)} 赛段 ${leg.stage}`
   +`（${leg.optionId}，车轴 ${leg.axle}）`);
 }
 lines.push('');

 // 完整事件时间线。
 lines.push('── 事件时间线（可逐步重演）────────────────────────────────');
 const real=new Set<ScheduleEvent['kind']>(['drive','unmount','mount','swap','wait-part','wait-bay','swap-wait']);
 const col=(v:number)=>ms(v).padStart(7);
 for(const e of replay.events) {
  const span=e.endT>e.t?`${col(e.t)} → ${col(e.endT)}`:`${col(e.t)}          `;
  const who=e.car?carName(e.car)+' ':'  全队  ';
  const tag=real.has(e.kind)?'[真实用时]':'[不占钟]  ';
  lines.push(`  ${span}  ${tag} ${(kindName[e.kind]??e.kind).padEnd(4)} ${who}${e.detail}`);
 }
 lines.push('');

 // 资源台账：真实已装 vs 排队等待 vs 货架。
 lines.push('── 资源数量台账（真实已装 / 只是排队 / 货架可用）──────────');
 for(const p of brief.parts) {
  lines.push(`  ${p.id}（${p.label}）`);
  for(const row of replay.resourceLedger.filter(r=>r.part===p.id)) {
   lines.push(`    t=${ms(row.t).padStart(7)}  已装=${row.counts.installed}  排队等待=${row.counts.queued}  货架=${row.counts.onShelf}`);
  }
 }
 lines.push('');

 // 等待分解：明确哪部分等待付出真实用时。
 lines.push('── 等待用时分解（排队占位不耗时，资源等待全是真实钟面）────');
 for(const w of replay.waits) {
  lines.push(`  ${carName(w.car)}：等备件 ${ms(w.waitPartMs)}，等维修位 ${ms(w.waitBayMs)}，换车窗口空等 ${ms(w.swapIdleMs)}`);
 }
 const swap=brief.swaps[0];
 lines.push(`  说明：维修位在 [${ms(swap.reserveFrom)}, ${ms(swap.reserveTo)}) 被预约且空着，`
  +`车辆提前到齐后的“换车等待”仍计入真实用时；真正换手只占 ${ms(swap.handoverMs)}，`
  +`窗口其余时间是预约造成的空等。`);
 lines.push('');

 // 失效备选及限制来源。
 lines.push('── 备选无效原因（哪条限制使其失效）────────────────────────');
 if(!rejected.length)lines.push('  （无被否决的备选）');
 for(const r of rejected) {
  lines.push(`  ✗ ${r.optionId||'组合'}（${r.car?carName(r.car):'联合执行'}）被【${ruleName[r.rule]??r.rule}】否决`);
  for(const sent of r.evidence.split('；'))lines.push('      '+sent);
 }
 lines.push('');
 lines.push(`总赛程 makespan = ${ms(replay.makespan)}`);
 lines.push('═══════════════════════════════════════════════════════════');
 return lines.join('\n');
}
