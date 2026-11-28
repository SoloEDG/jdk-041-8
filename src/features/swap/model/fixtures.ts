// 队伍换车试验：报价与维修时刻夹具
// 场景：红狮 / 蓝隼 两台车共用维修位、一套轮组 W、一份流转备件 P1；
// 在赛段 2 与赛段 3 之间预约换车，赛段 3 设主门与窄门支线。
import type { SwapBrief } from './types.ts';

export const teamSwapBrief: SwapBrief = {
 cars: [
  { id:'red',  label:'红狮 A', axle:'axle-wide', releaseMs:0 },
  { id:'blue', label:'蓝隼 B', axle:'axle-mid',  releaseMs:0 },
 ],
 axles: [
  { id:'axle-wide', gateWidth:46, label:'宽体车轴（可过 ≤46 门）' },
  { id:'axle-mid',  gateWidth:42, label:'标准车轴（可过 ≤42 门，过不了 44）' },
 ],
 // 换手后车轴随车交换：红狮驾驶员拿到蓝隼标准轴（42），蓝隼驾驶员拿到红狮宽轴（46）。
 // 赛段 3 主门宽 44（仅宽轴可过），窄门支线 28（标准轴可过）。
 gates: [
  { stage:1, width:40 },
  { stage:2, width:40 },
  { stage:3, width:44 },
 ],
 parts: [
  // P1 全队一份，初始真实装在红狮上；红狮赛段 1 后 handback 交回货架，蓝隼才能 acquire 装车。
  { id:'P1', label:'流转备件 P1（全队一份）', mountedOn:'red' },
  // P2 红狮自用（赛段 2）；P3 蓝隼自用（赛段 2）。各自一份，不与对方争用。
  { id:'P2', label:'红狮备件 P2', mountedOn:'red' },
  { id:'P3', label:'蓝隼备件 P3', mountedOn:'blue' },
  { id:'W',  label:'共享轮组 W（全队一套）', mountedOn:'red' },
 ],
 wheels: { id:'W', mountedOn:'red' },
 routes: [
  // —— 红狮 A 的两条报价 ——
  // R1：稳健路线，赛段 3 走 28 宽窄门支线，换手后的标准轴（42）可合规；赛段 1 后交回轮组 W。
  { id:'R1', car:'red', stages:[1,2,3], driveMs:[8000,7000,6000], minGateWidth:28,
   gateOverrides:{3:28},
   quoteMs:8000+7000+6000+2600+3800,
   service:[{part:'P1',bayMs:2600},{part:'P2',bayMs:3800}],
   // 赛段 1 后把共享轮组 W 拆下交回，蓝隼之后才能装。
   jobs:[{car:'red',afterStage:1,part:'W',action:'handback',unmountMs:1200,bayMs:0}] },
  // R4：红狮当前最快报价，赛段 3 仍走 44 宽主门；换手后拿到标准轴（42），过不了。
  { id:'R4', car:'red', stages:[1,2,3], driveMs:[7000,6200,5600], minGateWidth:44,
   gateOverrides:{3:44},
   quoteMs:7000+6200+5600+2600+3800,
   service:[{part:'P1',bayMs:2600},{part:'P2',bayMs:3800}] },
  // —— 蓝隼 B 的两条报价 ——
  // R2：稳健报价，赛段 1 完成较晚，排队等红狮交回 P1/W 后仍能在预约前完工。
  { id:'R2', car:'blue', stages:[1,2,3], driveMs:[9000,8000,6000], minGateWidth:40,
   quoteMs:9000+8000+6000+3000+4000 },
  // R3：蓝隼当前最快报价，赛段 1 早早完成并先抢维修位；与红狮共用维修位/备件时把作业推过预约窗口。
  { id:'R3', car:'blue', stages:[1,2,3], driveMs:[6000,7000,5800], minGateWidth:40,
   quoteMs:6000+7000+5800+3000+4000 },
 ],
 swaps: [
  { id:'swap-1', stageAfter:3, reserveFrom:40000, reserveTo:43000, handoverMs:1400,
   cars:['red','blue'] },
 ],
 // 全局维修作业：
 // 红狮赛段 1 交回 P1（handback）与 W（路线自带）；蓝隼赛段 1 acquire P1——必须等红狮先交回。
 // 赛段 2 两车各自使用自有备件，互不再争同一件。
 jobs: [
  { car:'red',  afterStage:1, part:'P1', action:'handback', unmountMs:1600, bayMs:0 },
  { car:'red',  afterStage:2, part:'P2', action:'swap',     unmountMs:2200, bayMs:3800 },
  { car:'blue', afterStage:1, part:'P1', action:'acquire',  unmountMs:0,    bayMs:3000 },
  { car:'blue', afterStage:2, part:'P3', action:'swap',     unmountMs:2400, bayMs:4000 },
 ],
};
