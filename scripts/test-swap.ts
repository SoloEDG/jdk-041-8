// 换车试验调度引擎的可回归断言（npm run swap:test）。
// 不依赖测试框架：用 node:assert 校验三类约束、资源守恒与等待记账。
// 直接从引擎/夹具模块导入，绕开 barrel 里的 .vue UI（Node 无法加载 SFC）。
import assert from 'node:assert/strict';
import { solve, simulate } from '../src/features/swap/lib/engine.ts';
import { teamSwapBrief } from '../src/features/swap/model/fixtures.ts';
import type { SwapPlan } from '../src/features/swap/model/types.ts';

const isPlan=(p:unknown):p is SwapPlan=>
 typeof p==='object'&&p!==null&&'replay'in p&&'chosen'in p;

// 1) 整体求解：选定 R1+R2，否决 R4（车轴）与 R3（备件互斥）。
const plan=solve(teamSwapBrief);
assert.ok(isPlan(plan),'应存在可行赛程');
if(isPlan(plan)) {
 assert.equal(plan.chosen.red,'R1');
 assert.equal(plan.chosen.blue,'R2');
 const rules=plan.rejected.map(r=>`${r.optionId}:${r.rule}`).sort();
 assert.deepEqual(rules,['R3:part-contention','R4:axle-gate']);
}

// 2) 车轴门宽：R4 在换手后由标准轴（42）过 44 主门，必须被否决。
const r4=simulate(teamSwapBrief,{red:'R4',blue:'R2'});
assert.ok('infeasible'in r4&&r4.infeasible.some(r=>r.rule==='axle-gate'),'R4 应触发车轴门宽否决');

// 3) 备件互斥：R1+R3 单独可行、联合不可行。
const r3=simulate(teamSwapBrief,{red:'R1',blue:'R3'});
assert.ok('infeasible'in r3&&r3.infeasible.some(r=>r.rule==='part-contention'),'R1+R3 应触发备件互斥');

// 4) 可行赛程的资源守恒：每种零件 已装+货架 恒为 1（排队是占位，不改变实物数量）。
if(isPlan(plan)) {
 for(const pid of teamSwapBrief.parts.map(p=>p.id)) {
  for(const row of plan.replay.resourceLedger.filter(r=>r.part===pid)) {
   const physical=row.counts.installed+row.counts.onShelf;
   assert.equal(physical,1,`${pid} 实物数量守恒（已装+货架=1），排队 ${row.counts.queued} 只是占位`);
  }
 }
 // 排队数量永远不超过 1（每种零件全队一份，最多一辆车在等）。
 for(const row of plan.replay.resourceLedger)assert.ok(row.counts.queued<=1);

 // 5) 换手在预约窗口起点开始，真实换手 1.4s；空等是真实用时。
 const swap=teamSwapBrief.swaps[0];
 const swapEvent=plan.replay.events.find(e=>e.kind==='swap')!;
 assert.equal(swapEvent.t,swap.reserveFrom);
 assert.equal(swapEvent.endT-swapEvent.t,swap.handoverMs);
 const redWait=plan.replay.waits.find(w=>w.car==='red')!;
 assert.ok(redWait.swapIdleMs>0,'红狮提前到齐后的换车空等必须计入真实用时');
 assert.equal(redWait.swapIdleMs,swap.reserveFrom-23800,'红狮 23.8s 到齐，空等到 40s');

 // 6) 蓝隼等维修位的真实用时：9.0→10.8（红狮连续两个拆卸作业占着）1.8s，
 //    21.8→23.8 又等 2.0s，合计 3.8s。事件 endT 只反映单次释放点，累计以 waits 台账为准。
 const blueWait=plan.replay.waits.find(w=>w.car==='blue')!;
 assert.equal(blueWait.waitBayMs,3800);

 // 7) 车轴确实随车交换：换手后红狮持标准轴、蓝隼持宽轴。
 const post=plan.replay.legs.filter(l=>l.stage===3);
 assert.equal(post.find(l=>l.car==='red')!.axle,'axle-mid');
 assert.equal(post.find(l=>l.car==='blue')!.axle,'axle-wide');
}

console.log('✓ 全部换车试验断言通过');
