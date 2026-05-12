export interface Resource {
  id: string;
  name: string;
  group?: string;
  parentId?: string;
  isGroup?: boolean;
  collapsed?: boolean;
  capacityProfile?: string;
  calendar?: string;
  rowHeight?: number;
}

export interface Operation {
  id: string;
  orderId?: string;
  resourceId: string;
  startSec: number;
  endSec: number;
  qty: number;
  colour?: string;
  locked?: boolean;
  progress?: number;
  setup?: number;
  teardown?: number;
  deadlineSec?: number;
  changeoverSec?: number;
}

export interface DependencyLink {
  fromOpId: string;
  toOpId: string;
  type: 'FS' | 'SS' | 'FF' | 'SF';
  offsetSec: number;
}

export interface Calendar {
  resourceId: string;
  dayMask: number; // Bitmask? Or string? schema says dayMask
  workingIntervals: { from: number; to: number }[]; // Seconds from midnight
}

export interface KPI {
  resourceId: string;
  date: string; // ISO Date YYYY-MM-DD
  loadPct: number;
  inventoryQty: number;
  latenessMin: number;
}

export interface DragPayload {
  opId: string;
  newResourceId: string;
  newStartSec: number;
  newEndSec: number;
}

export interface ScheduleSnapshot {
  resources: Resource[];
  operations: Operation[];
  links: DependencyLink[];
  kpis: KPI[];
}
