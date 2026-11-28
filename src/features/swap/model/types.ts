// 队伍换车试验：领域类型
// 时间单位统一为毫秒（ms），与 timing/model/clock.ts 的赛会计时保持一致。

/** 车轴套装：决定一辆车当前能通过多宽的门。 */
export type AxleId = string;

/** 备件 / 轮组标识。 */
export type PartId = string;

/** 车辆标识。 */
export type CarId = string;

/** 门宽（赛段门），车轴的 gateWidth 必须 >= 门宽才合规。 */
export interface Gate {
 stage: number;
 width: number;
}

/** 车轴套装：物理装在车上的那套，门宽能力随车走。 */
export interface AxleSet {
 id: AxleId;
 /** 用这套轴能通过的最大门宽。 */
 gateWidth: number;
 label: string;
}

/** 一辆车的可行路线备选（报价的一部分）。 */
export interface RouteOption {
 id: string;
 car: CarId;
 /** 该路线依次经过的赛段编号。 */
 stages: number[];
 /** 每个赛段的行驶用时（与 stages 对齐）。 */
 driveMs: number[];
 /**
  * 跑完后在维修位需要的作业：
  * 需要的备件（必须先排队等到手才能开工）与维修位占用时长。
  * 报价口径的摘要；实际作业以 brief.jobs / route.jobs 为准，故可选。
  */
 service?: {
  part: PartId;
  /** 备件到手后的纯维修作业时长（维修位被真实占用）。 */
  bayMs: number;
 }[];
 /** 跑这条路线对车轴的最低门宽要求（取赛段门宽）。 */
 minGateWidth: number;
 /** 支线门宽覆盖：该路线在指定赛段实际遇到的门宽（默认取赛道 gates）。 */
 gateOverrides?: Record<number, number>;
 /** 报价：行驶 + 报价口径的维修用时合计。 */
 quoteMs: number;
 /** 仅该路线才需要的作业（如交回共享轮组）；按 afterStage 覆盖全局同段作业。 */
 jobs?: ServiceJob[];
}

/** 在指定路段预约的换车（换手）窗口。 */
export interface SwapReservation {
 id: string;
 /** 在哪两个赛段之间换手，stageAfter 表示换手后要进入的赛段。 */
 stageAfter: number;
 /** 维修位被预约锁定的窗口起点 / 终点。 */
 reserveFrom: number;
 reserveTo: number;
 /** 换车作业本身占用维修位的时长（窗口内真实作业）。 */
 handoverMs: number;
 /** 参与换手的两辆车（车连同当前车轴一起交换驾驶员）。 */
 cars: [CarId, CarId];
}

/** 一次性的维修位作业（换轮组 / 换备件）。 */
export interface ServiceJob {
 car: CarId;
 /** 跑完哪个赛段之后触发。 */
 afterStage: number;
 part: PartId;
 /**
  * swap：拆下旧件交回货架，再领取同编号备件装车（P1 全队一份，即同件流转）。
  * handback：只把车上的该零件拆下交回货架，本车不再装回（共享轮组交给后车）。
  * acquire：本车没有该件，直接排队领取货架上的备件装车（前提是前车已 handback）。
  */
 action: 'swap' | 'handback' | 'acquire';
 /** 备件到手后的纯作业时长。 */
 bayMs: number;
 /** 交回旧件之前，先拆轮组的耗时（占维修位但不碰备件）。 */
 unmountMs: number;
}

/** 报价与维修时刻的完整输入。 */
export interface SwapBrief {
 cars: { id: CarId; label: string; axle: AxleId; releaseMs: number }[];
 axles: AxleSet[];
 gates: Gate[];
 /** 共享备件池：每种备件全队只有一份；mountedOn 表示初始真实装在哪辆车上。 */
 parts: { id: PartId; label: string; mountedOn?: CarId }[];
 /** 共享轮组：全队一套，初始装在哪辆车上。 */
 wheels: { id: PartId; mountedOn: CarId };
 routes: RouteOption[];
 swaps: SwapReservation[];
 /** 全局维修作业：所有走该路线的车都要执行。 */
 jobs: ServiceJob[];
}

/** 资源在某一时刻的计数口径。 */
export interface ResourceCounts {
 /** 物理真实已装在车上的数量。 */
 installed: number;
 /** 只是排队等待（已申请、未到手）的数量。 */
 queued: number;
 /** 备件池货架上可立即领取的数量。 */
 onShelf: number;
}

/** 调度事件类型。 */
export type EventKind =
 | 'release' // 车辆放行
 | 'drive' // 赛段行驶
 | 'queue' // 申请备件，进入排队
 | 'wait-part' // 等备件（真实流逝的时间）
 | 'wait-bay' // 等维修位（真实流逝的时间）
 | 'unmount' // 拆轮组 / 交回旧件前的拆卸
 | 'handback' // 交回旧备件，备件回货架
 | 'mount' // 领取备件并装车（维修位真实作业）
 | 'swap-wait' // 换车窗口已预约但维修位空着的等待
 | 'swap' // 换车作业本身
 | 'done'; // 车辆完赛

export interface ScheduleEvent {
 t: number;
 endT: number;
 kind: EventKind;
 car: CarId | null;
 detail: string;
 /** 该事件是否让赛会时钟真实流逝（排队占位本身不算）。 */
 realTime: boolean;
}

/** 一条备选路线被判定无效的原因。 */
export interface RejectedOption {
 optionId: string;
 car: CarId;
 /** 是哪条限制使备选无效。 */
 rule:
  | 'axle-gate' // 车轴门宽不符合下一赛段
  | 'part-contention' // 同一备件互斥，两条路线不能同时执行
  | 'swap-reservation' // 换车预约窗口冲突
  | 'unreachable'; // 时刻上排不进赛程
 evidence: string;
}

export interface CarLeg {
 car: CarId;
 stage: number;
 optionId: string;
 start: number;
 end: number;
 axle: AxleId;
}

export interface WaitBreakdown {
 car: CarId;
 /** 等备件的真实用时。 */
 waitPartMs: number;
 /** 等维修位的真实用时。 */
 waitBayMs: number;
 /** 换车窗口里维修位空着、但本车仍在等的真实用时。 */
 swapIdleMs: number;
}

export interface Replay {
 events: ScheduleEvent[];
 legs: CarLeg[];
 /** 每个事件点之后的资源计数（真实已装 vs 排队等待）。 */
 resourceLedger: { t: number; part: PartId; counts: ResourceCounts }[];
 waits: WaitBreakdown[];
 makespan: number;
}

export interface SwapPlan {
 brief: SwapBrief;
 /** 每辆车选中的可行路线。 */
 chosen: Record<CarId, string>;
 rejected: RejectedOption[];
 replay: Replay;
}
