<script setup lang="ts">
import { computed } from 'vue';
import { ArrowLeftRight, Ban, CircleCheck } from 'lucide-vue-next';
import { solve, teamSwapBrief } from '../index';
import type { SwapPlan } from '../model/types';

const plan = computed(() => solve(teamSwapBrief));
const ok = computed(() => 'replay' in plan.value);
const sec = (v:number) => `${(v/1000).toFixed(2)}s`;
const ruleName:Record<string,string>={
 'axle-gate':'车轴门宽限制','part-contention':'共享备件互斥',
 'swap-reservation':'换车预约窗口','unreachable':'资源死锁',
};
const kindLabel:Record<string,string>={
 release:'放行',drive:'行驶',queue:'排队','wait-part':'等备件','wait-bay':'等维修位',
 unmount:'拆卸',handback:'交回',mount:'装车','swap-wait':'换车等待',swap:'换车',done:'完赛',
};
const realKinds=new Set(['drive','unmount','mount','swap','wait-part','wait-bay','swap-wait']);
const carName=(id:string|null)=>!id?'全队':teamSwapBrief.cars.find(c=>c.id===id)?.label??id;
</script>

<template>
 <section class="swap" aria-label="队伍换车试验">
  <h2><ArrowLeftRight :size="18" />队伍换车试验</h2>
  <template v-if="ok">
   <p class="chosen">
    选定路线：
    <b v-for="(route,car) in (plan as SwapPlan).chosen" :key="car">{{ carName(car) }} → {{ route }}　</b>
    总赛程 <b>{{ sec((plan as SwapPlan).replay.makespan) }}</b>
   </p>

   <h3>备选无效原因</h3>
   <ul class="rejected">
    <li v-for="(r,i) in (plan as SwapPlan).rejected" :key="i">
     <Ban :size="14" /><b>{{ r.optionId }}</b>（{{ carName(r.car) }}）被【{{ ruleName[r.rule] }}】否决
     <span>{{ r.evidence }}</span>
    </li>
   </ul>

   <h3>等待用时（排队占位不耗时，资源等待是真实钟面）</h3>
   <ul class="waits">
    <li v-for="w in (plan as SwapPlan).replay.waits" :key="w.car">
     <CircleCheck :size="14" />{{ carName(w.car) }}：等备件 {{ sec(w.waitPartMs) }}，
     等维修位 {{ sec(w.waitBayMs) }}，换车窗口空等 {{ sec(w.swapIdleMs) }}
    </li>
   </ul>

   <h3>资源数量台账（真实已装 / 排队等待 / 货架）</h3>
   <div class="ledger">
    <template v-for="p in teamSwapBrief.parts" :key="p.id">
     <div class="part" v-for="row in (plan as SwapPlan).replay.resourceLedger.filter(x=>x.part===p.id)" :key="p.id+row.t">
      <b>{{ p.id }}</b><time>{{ sec(row.t) }}</time>
      <span :class="{on:row.counts.installed}">已装 {{ row.counts.installed }}</span>
      <span :class="{on:row.counts.queued}">排队 {{ row.counts.queued }}</span>
      <span :class="{on:row.counts.onShelf}">货架 {{ row.counts.onShelf }}</span>
     </div>
    </template>
   </div>

   <h3>可重演事件时间线</h3>
   <ol class="timeline">
    <li v-for="(e,i) in (plan as SwapPlan).replay.events" :key="i" :class="{real:realKinds.has(e.kind)}">
     <time>{{ sec(e.t) }}<template v-if="e.endT>e.t"> → {{ sec(e.endT) }}</template></time>
     <em>{{ kindLabel[e.kind] ?? e.kind }}</em>
     <span class="who">{{ carName(e.car) }}</span>
     <span class="detail">{{ e.detail }}</span>
    </li>
   </ol>
  </template>
  <p v-else class="infeasible">当前报价组合无可行赛程。</p>
 </section>
</template>

<style scoped>
.swap{margin-top:18px;border:1px solid #3a352c;border-radius:10px;padding:14px;background:#211d16;}
h2{display:flex;gap:8px;align-items:center;margin:0 0 10px;font-size:16px;}
h3{font-size:13px;margin:14px 0 6px;color:#c9b48f;}
.chosen{font-size:13px;line-height:1.7;}
.chosen b,.waits b{color:#ffd098;font-variant-numeric:tabular-nums;}
ul{margin:0;padding-left:4px;list-style:none;font-size:12.5px;line-height:1.6;}
.rejected li{display:flex;gap:6px;flex-wrap:wrap;align-items:baseline;color:#e8a87c;}
.rejected li span{flex-basis:100%;padding-left:20px;color:#b8ac97;}
.waits li{display:flex;gap:6px;flex-wrap:wrap;align-items:center;}
.ledger{display:grid;gap:4px;font-size:12px;font-variant-numeric:tabular-nums;}
.part{display:flex;gap:10px;align-items:center;padding:3px 6px;border-radius:6px;background:#2a251c;}
.part time{color:#9aa0a6;min-width:64px;}
.part span{color:#7d7668;}
.part span.on{color:#9fd28f;}
.timeline{max-height:340px;overflow:auto;border:1px solid #332e25;border-radius:8px;padding:6px;}
.timeline li{display:grid;grid-template-columns:120px 56px 64px 1fr;gap:8px;padding:2px 4px;border-radius:5px;font-size:12px;}
.timeline li.real{background:#2c271d;}
.timeline time{color:#9aa0a6;font-variant-numeric:tabular-nums;}
.timeline em{font-style:normal;color:#ffd098;}
.timeline .who{color:#8fb8d8;}
.timeline .detail{color:#b8ac97;}
.infeasible{color:#e8a87c;}
</style>
