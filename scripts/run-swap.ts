// Node 运行入口：npm run swap
// 放在 src 之外，不参与前端构建；直接导入引擎模块以绕开 barrel 里的 .vue UI。
import { solve } from '../src/features/swap/lib/engine.ts';
import { renderReport } from '../src/features/swap/lib/report.ts';
import { teamSwapBrief } from '../src/features/swap/model/fixtures.ts';
import type { SwapPlan } from '../src/features/swap/model/types.ts';

const plan = solve(teamSwapBrief);
const isPlan = (p:unknown):p is SwapPlan =>
 typeof p==='object'&&p!==null&&'replay'in p&&'chosen'in p;

if(!isPlan(plan)) {
 console.error('没有可行赛程：');
 for(const r of plan.rejected)console.error(`- ${r.optionId}: ${r.rule} — ${r.evidence}`);
 throw new Error('infeasible');
}
console.log(renderReport(plan));
