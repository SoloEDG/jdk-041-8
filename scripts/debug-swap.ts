import { simulate } from '../src/features/swap/lib/engine.ts';
import { teamSwapBrief } from '../src/features/swap/model/fixtures.ts';

const brief = teamSwapBrief;
for (const pair of [['R1','R2'],['R1','R3'],['R4','R2'],['R4','R3']] as const) {
 const pick = { red: pair[0], blue: pair[1] };
 try {
  const r = simulate(brief, pick);
  if ('infeasible' in r) console.log(pair.join('+'), '=> 不可行:', r.infeasible.map(x=>x.rule+':'+x.evidence).join(' | '));
  else {
   console.log(pair.join('+'), '=> 可行 makespan', r.replay.makespan);
   for (const e of r.replay.events) console.log(`  ${e.t}-${e.endT} ${e.kind} ${e.car??''} ${e.detail}`);
   console.log('  台账:', JSON.stringify(r.replay.resourceLedger));
   console.log('  等待:', JSON.stringify(r.replay.waits));
  }
 } catch (e) { console.log(pair.join('+'), '=> 异常', (e as Error).message); }
}
