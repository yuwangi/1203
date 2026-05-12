import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Stage, Layer, Rect, Text, Group, Line, RegularPolygon } from 'react-konva';
import type { Resource, Operation, DependencyLink, KPI } from '../types/gantt';
import { CalendarManager } from '../lib/CalendarManager';
import type { KonvaEventObject } from 'konva/lib/Node';

interface GanttChartProps {
  resources: Resource[];
  operations: Operation[];
  links: DependencyLink[];
  kpis: KPI[];
  collapsedGroups: Set<string>;
  onToggleGroup: (groupId: string) => void;
  onOperationUpdate?: (op: Operation) => void;
  onBatchOperationUpdate?: (ops: Operation[]) => void;
  onDeleteOperation?: (opId: string) => void;
  onViewDetails?: (op: Operation) => void;
  onSplitOperation?: (opId: string, splitTimeSec: number) => void;
  scrollTop: number;
  nowSec: number;
}

const ROW_HEIGHT = 50;
const HEADER_HEIGHT = 40;
const calendar = new CalendarManager();

export const GanttChart: React.FC<GanttChartProps> = ({
  resources = [],
  operations = [],
  links = [],
  kpis = [],
  collapsedGroups,
  onToggleGroup,
  onOperationUpdate,
  onBatchOperationUpdate,
  onDeleteOperation,
  onViewDetails,
  onSplitOperation,
  scrollTop,
  nowSec
}) => {
  const [width, setWidth] = useState(window.innerWidth - 300);
  const [height, setHeight] = useState(window.innerHeight);

  const [resizingOpId, setResizingOpId] = useState<string | null>(null);
  const [resizeSide, setResizeSide] = useState<'left' | 'right' | null>(null);
  const [tempOp, setTempOp] = useState<Operation | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number, y: number, op: Operation } | null>(null);

  const [selectedOpIds, setSelectedOpIds] = useState<Set<string>>(new Set());
  const selectedOpIdsRef = useRef<Set<string>>(selectedOpIds);
  useEffect(() => { selectedOpIdsRef.current = selectedOpIds; }, [selectedOpIds]);

  const dragStartSelectedIds = useRef<string[]>([]);
  const dragNodesRef = useRef<any[]>([]);
  const [draggingOpId, setDraggingOpId] = useState<string | null>(null);

  useEffect(() => {
    const handleClick = () => setContextMenu(null);
    window.addEventListener('click', handleClick);
    return () => window.removeEventListener('click', handleClick);
  }, []);

  const handleOpMouseDown = (e: KonvaEventObject<MouseEvent>, opId: string) => {
    if (e.evt.button !== 0) return; 
    e.cancelBubble = true;
    const isMulti = e.evt.ctrlKey || e.evt.metaKey;

    const current = selectedOpIdsRef.current;
    let next: Set<string>;
    
    if (isMulti) {
        next = new Set(current);
        if (next.has(opId)) next.delete(opId);
        else next.add(opId);
    } else {
        if (current.has(opId)) {
            next = current;
        } else {
            next = new Set([opId]);
        }
    }

    if (next !== current) {
        selectedOpIdsRef.current = next;
        setSelectedOpIds(next);
    }
  };

  const [viewStartTime, setViewStartTime] = useState<number>(() => Math.floor(Date.now() / 1000) - 3600);
  const [pxPerSec, setPxPerSec] = useState<number>(60 / 3600);

  const [dataLoaded, setDataLoaded] = useState(false);
  useEffect(() => {
    if (!dataLoaded && operations.length > 0) {
        const minStart = Math.min(...operations.map(o => o.startSec));
        setViewStartTime(prev => {
            return (prev === Math.floor(Date.now() / 1000) - 3600) ? minStart - 3600 : prev;
        });
        setDataLoaded(true);
    }
  }, [operations, dataLoaded]);

  const [showKPIs, setShowKPIs] = useState(false);

  useEffect(() => {
    const handleResize = () => {
      setWidth(window.innerWidth - 300);
      setHeight(window.innerHeight);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const timeTicks = useMemo(() => {
    const ticks = [];
    const minPx = 60;
    let step = 3600;
    const availableSteps = [3600, 7200, 14400, 21600, 43200, 86400, 172800, 604800];
    for (const s of availableSteps) {
        if (s * pxPerSec >= minPx) {
            step = s;
            break;
        }
        step = s;
    }
    while(step * pxPerSec < minPx) { step *= 2; }
    let current = Math.ceil(viewStartTime / step) * step;
    const end = viewStartTime + (width / pxPerSec);
    while (current <= end) {
      ticks.push({ time: current, step });
      current += step;
    }
    return ticks;
  }, [viewStartTime, pxPerSec, width]);

  const formatTick = (tick: number, step: number) => {
    const date = new Date(tick * 1000);
    if (step >= 86400) return `${date.getMonth() + 1}/${date.getDate()}`;
    return `${date.getHours().toString().padStart(2, '0')}:00`;
  };

  const conflictOpIds = useMemo(() => {
    const conflicts = new Set<string>();
    const byRes: Record<string, Operation[]> = {};
    operations.forEach(o => {
        if (!byRes[o.resourceId]) byRes[o.resourceId] = [];
        byRes[o.resourceId].push(o);
    });
    for (const resId in byRes) {
        const ops = byRes[resId].sort((a,b) => a.startSec - b.startSec);
        for (let i = 0; i < ops.length; i++) {
            for (let j = i + 1; j < ops.length; j++) {
                if (ops[i].endSec > ops[j].startSec) {
                    conflicts.add(ops[i].id);
                    conflicts.add(ops[j].id);
                } else { break; }
            }
        }
    }
    return conflicts;
  }, [operations]);

  const visibleResources = useMemo(() => {
    const result: (Resource & { depth: number })[] = [];
    const build = (parentId: string | undefined, depth: number) => {
        const children = resources.filter(r => r.parentId === parentId);
        children.forEach(child => {
            result.push({ ...child, depth });
            if (child.isGroup && !collapsedGroups.has(child.id)) {
                build(child.id, depth + 1);
            }
        });
    };
    const roots = resources.filter(r => !r.parentId || !resources.some(p => p.id === r.parentId));
    roots.forEach(r => {
        result.push({ ...r, depth: 0 });
        if (r.isGroup && !collapsedGroups.has(r.id)) {
            build(r.id, 1);
        }
    });
    return result;
  }, [resources, collapsedGroups]);

  const displayOps = operations.map(op => (op.id === resizingOpId && tempOp) ? tempOp : op);

  const handleWheel = (e: KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const scaleBy = 1.1;
    const stage = e.target.getStage();
    if (!stage) return;
    const oldScale = pxPerSec;
    const pointer = stage.getPointerPosition();
    const mouseX = pointer ? pointer.x : width / 2;
    const mouseTime = viewStartTime + mouseX / oldScale;
    let newScale = e.evt.deltaY > 0 ? oldScale / scaleBy : oldScale * scaleBy;
    newScale = Math.max(1 / 3600, Math.min(newScale, 1000 / 3600));
    const newStartTime = mouseTime - mouseX / newScale;
    setPxPerSec(newScale);
    setViewStartTime(newStartTime);
  };

  const handleDragMove = (e: KonvaEventObject<DragEvent>) => {
    const stage = e.target.getStage();
    if (!stage) return;
    const dx = stage.x();
    if (dx !== 0) {
        setViewStartTime(prev => prev - dx / pxPerSec);
        stage.x(0);
    }
  };

  const handleStageMouseMove = (e: KonvaEventObject<MouseEvent>) => {
    if (!resizingOpId || !resizeSide || !tempOp) return;
    const stage = e.target.getStage();
    if (!stage) return;
    const ptr = stage.getPointerPosition();
    if (!ptr) return;
    const x = ptr.x;
    const timeAtCursor = viewStartTime + Math.round(x / pxPerSec);
    if (resizeSide === 'left') {
        const newStart = Math.min(timeAtCursor, tempOp.endSec - 60);
        setTempOp({ ...tempOp, startSec: newStart });
    } else {
        const newEnd = Math.max(timeAtCursor, tempOp.startSec + 60);
        setTempOp({ ...tempOp, endSec: newEnd });
    }
  };

  const handleStageMouseUp = () => {
    if (resizingOpId && tempOp) {
        if (onOperationUpdate) onOperationUpdate(tempOp);
    }
    setResizingOpId(null);
    setResizeSide(null);
    setTempOp(null);
  };

  return (
    <div className="flex flex-col flex-1 h-screen overflow-hidden bg-white text-slate-800 relative">
      <div className="h-10 border-b flex items-center px-4 justify-between bg-gray-50">
           <div className="font-bold">排程甘特图</div>
           <div className="flex gap-2">
               <button
                  onClick={() => setShowKPIs(!showKPIs)}
                  className={`px-3 py-1 rounded text-sm font-medium ${showKPIs ? 'bg-blue-100 text-blue-700' : 'bg-white border text-gray-600'}`}
               >
                   {showKPIs ? '隐藏 KPI' : '显示 KPI'}
               </button>
           </div>
      </div>

      {contextMenu && (
          <div
            className="absolute z-50 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-lg shadow-xl py-1 w-33 text-sm text-slate-700 font-sans"
            style={{ top: contextMenu.y - scrollTop, left: contextMenu.x }}
            onContextMenu={(e) => e.preventDefault()}
          >
              <div className="font-bold mb-1 border-b px-3 pb-2 pt-1 text-xs text-slate-400">工单 {contextMenu.op.id.substring(0,4)}</div>
              <button
                className="block w-full text-left px-3 py-1.5 hover:bg-slate-50 hover:text-indigo-600 transition-colors"
                onClick={() => {
                     if (onViewDetails) onViewDetails(contextMenu.op);
                     setContextMenu(null);
                }}
              >
                  查看详情
              </button>
              <button
                className="block w-full text-left px-3 py-1.5 hover:bg-slate-50 hover:text-indigo-600 transition-colors"
                onClick={() => {
                     if (onSplitOperation) {
                          const midTime = contextMenu.op.startSec + Math.floor((contextMenu.op.endSec - contextMenu.op.startSec) / 2);
                          onSplitOperation(contextMenu.op.id, midTime);
                     }
                     setContextMenu(null);
                }}
              >
                  拆分工单
              </button>
              <button
                className="block w-full text-left px-3 py-1.5 hover:bg-slate-50 hover:text-indigo-600 transition-colors"
                onClick={() => {
                     const isLocked = !!contextMenu.op.locked;
                     if (onOperationUpdate) {
                         onOperationUpdate({ ...contextMenu.op, locked: !isLocked });
                     }
                     setContextMenu(null);
                }}
              >
                  {contextMenu.op.locked ? '解锁工单' : '锁定工单'}
              </button>
              <div className="border-t border-slate-100 my-1"></div>
              <button
                className="block w-full text-left px-3 py-1.5 hover:bg-red-50 text-red-600 transition-colors"
                onClick={() => {
                    if (onDeleteOperation) {
                        Array.from(selectedOpIds).forEach(id => onDeleteOperation(id));
                    }
                    setContextMenu(null);
                }}
              >
                  删除
              </button>
          </div>
      )}

      <div className="flex-1 relative overflow-hidden">
        <Stage
            width={width}
            height={height}
            draggable={true}
            onWheel={handleWheel}
            onDragStart={(e) => {
                const stage = e.target.getStage();
                if (stage && e.target === stage) {
                   if (!e.evt.shiftKey) stage.stopDrag();
                }
            }}
            onDragMove={handleDragMove}
            onClick={(e) => {
                 const stage = e.target.getStage();
                 if (stage && e.target === stage) {
                     setSelectedOpIds(new Set());
                     setContextMenu(null);
                 }
            }}
            onMouseMove={handleStageMouseMove}
            onMouseUp={handleStageMouseUp}
            onContextMenu={(e) => {
                e.evt.preventDefault();
                setContextMenu(null);
            }}
        >
          <Layer>
            {visibleResources.map((res, index) => {
              const yPos = index * ROW_HEIGHT + HEADER_HEIGHT - scrollTop;
              if (yPos < HEADER_HEIGHT - ROW_HEIGHT || yPos > height) return null;
              
              return (
                <Group 
                    key={`bg-${res.id}`} 
                    y={yPos}
                    onClick={() => {
                       if (res.isGroup) onToggleGroup(res.id);
                    }}
                >
                    <Rect width={width} height={ROW_HEIGHT} fill={res.isGroup ? "#f1f5f9" : (index % 2 === 0 ? "#ffffff" : "#f8fafc")} />
                    <Text 
                        text={res.isGroup ? (collapsedGroups.has(res.id) ? '▶' : '▼') : ''} 
                        x={10 + res.depth * 20} y={ROW_HEIGHT/2 - 6} 
                        fontSize={12} fill="#64748b" 
                    />
                    <Text 
                        text={res.name} 
                        x={30 + res.depth * 20} y={ROW_HEIGHT/2 - 6} 
                        fontSize={14} fontStyle={res.isGroup ? "bold" : "normal"}
                        fill={res.isGroup ? "#1e293b" : "#475569"}
                    />
                    <Line points={[0, ROW_HEIGHT, width, ROW_HEIGHT]} stroke="#e2e8f0" strokeWidth={1} />
                </Group>
              );
            })}

            {(() => {
                const masks = [];
                let currentDayStart = Math.floor(viewStartTime / 86400) * 86400;
                const end = viewStartTime + (width / pxPerSec);
                while (currentDayStart <= end) {
                    const date = new Date(currentDayStart * 1000);
                    const day = date.getDay();
                    if (day === 0 || day === 6) {
                        const x = (currentDayStart - viewStartTime) * pxPerSec;
                        const w = 86400 * pxPerSec;
                        if (x + w > 0 && x < width) {
                            masks.push(
                                <Rect
                                    key={`mask-${currentDayStart}`}
                                    x={x} y={HEADER_HEIGHT} width={w} height={Math.min(height - HEADER_HEIGHT, visibleResources.length * ROW_HEIGHT)}
                                    fill="#cbd5e1" opacity={0.3}
                                />
                            );
                        }
                    }
                    currentDayStart += 86400;
                }
                return masks;
            })()}

            {timeTicks.map((tickObj: { time: number, step: number }) => {
                const tick = tickObj.time;
                const x = (tick - viewStartTime) * pxPerSec;
                if (x < -50 || x > width + 50) return null;
                return (
                    <Group key={`grid-${tick}`} x={x}>
                        <Line points={[0, HEADER_HEIGHT, 0, height]} stroke="#f1f5f9" strokeWidth={1} dash={[4, 4]} />
                        <Text text={formatTick(tick, tickObj.step)} y={12} fontSize={12} fill="#64748b" fontStyle="bold" x={-15} />
                    </Group>
                );
            })}

            {(() => {
                const x = (nowSec - viewStartTime) * pxPerSec;
                if (x >= -50 && x <= width + 50) {
                    return (
                        <Group x={x}>
                            <Line points={[0, HEADER_HEIGHT, 0, height]} stroke="#ef4444" strokeWidth={2} />
                            <Rect x={-26} y={0} width={52} height={20} fill="#ef4444" cornerRadius={4} />
                            <Text text="Current" fontSize={10} fill="white" x={-20} y={4} fontStyle="bold" />
                        </Group>
                    )
                }
                return null;
            })()}

            {links.map((link: DependencyLink, i: number) => {
               const fromOp = displayOps.find((o) => o.id === link.fromOpId);
               const toOp = displayOps.find((o) => o.id === link.toOpId);
               if (!fromOp || !toOp) return null;
               const fromResIndex = visibleResources.findIndex(r => r.id === fromOp.resourceId);
               const toResIndex = visibleResources.findIndex(r => r.id === toOp.resourceId);
               if (fromResIndex === -1 || toResIndex === -1) return null;
               const fromX = (fromOp.endSec - viewStartTime) * pxPerSec;
               const fromY = fromResIndex * ROW_HEIGHT + HEADER_HEIGHT + ROW_HEIGHT / 2 - scrollTop;
               const toX = (toOp.startSec - viewStartTime) * pxPerSec;
               const toY = toResIndex * ROW_HEIGHT + HEADER_HEIGHT + ROW_HEIGHT / 2 - scrollTop;
               const controlOffset = 20;
               return (
                  <Line
                    key={`link-${i}`}
                    name={`link-from-${link.fromOpId} link-to-${link.toOpId}`}
                    points={[fromX, fromY, fromX + controlOffset, fromY, toX - controlOffset, toY, toX, toY]}
                    stroke="#fbbf24" strokeWidth={2} tension={0.5} lineCap="round" lineJoin="round" bezier={true}
                  />
               );
            })}

             {showKPIs && (
                 <Group>
                    {visibleResources.map((res, rIdx) => {
                        const resKPIs = kpis.filter((k) => k.resourceId === res.id);
                        if (resKPIs.length === 0) return null;
                        const loadPoints: number[] = [];
                        const invPoints: number[] = [];
                        resKPIs.forEach((k) => {
                            const dateTime = new Date(k.date).getTime() / 1000;
                            const x = (dateTime - viewStartTime) * pxPerSec;
                            const yBase = rIdx * ROW_HEIGHT + HEADER_HEIGHT + ROW_HEIGHT - scrollTop;
                            const h = ROW_HEIGHT;
                            const loadVal = Math.min(k.loadPct, 200) / 100;
                            const loadY = yBase - (loadVal * h * 0.4);
                            loadPoints.push(x, loadY);
                            const invVal = Math.min(k.inventoryQty || 0, 1000) / 1000;
                            const invY = yBase - (invVal * h * 0.8);
                            invPoints.push(x, invY);
                        });
                        return (
                            <Group key={`kpi-group-${res.id}`}>
                                <Line points={loadPoints} stroke="#ef4444" strokeWidth={2} opacity={0.8} tension={0.4} />
                                <Line points={invPoints} stroke="#3b82f6" strokeWidth={2} opacity={0.8} tension={0.4} />
                            </Group>
                        );
                    })}
                 </Group>
             )}

            {displayOps.map((op: Operation) => {
                const resIndex = visibleResources.findIndex(r => r.id === op.resourceId);
                if (resIndex === -1) return null;
                const y = resIndex * ROW_HEIGHT + HEADER_HEIGHT + 8 - scrollTop;
                const h = ROW_HEIGHT - 16;
                if (y < HEADER_HEIGHT - ROW_HEIGHT || y > height) return null;

                const x = (op.startSec - viewStartTime) * pxPerSec;
                const w = (op.endSec - op.startSec) * pxPerSec;
                if (x + w < -100 || x > width + 100) return null;
                
                const isDragging = draggingOpId === op.id || (draggingOpId && selectedOpIds.has(op.id) && selectedOpIds.has(draggingOpId));
                const isConflict = conflictOpIds.has(op.id);
                const isOverdue = op.endSec < nowSec && (op.progress === undefined || op.progress < 100);

               return (
                  <React.Fragment key={op.id}>
                    {isDragging && (
                        <Rect x={x} y={y} width={Math.max(w, 4)} height={h} fill="#cbd5e1" cornerRadius={4} opacity={0.5} stroke="#94a3b8" strokeWidth={1} dash={[4, 4]} />
                    )}
                     <Group
                        x={x} y={y} name="op-group" id={op.id}
                        draggable={!op.locked && !resizingOpId}
                        onMouseDown={(e: KonvaEventObject<MouseEvent>) => handleOpMouseDown(e, op.id)}
                        onContextMenu={(e: KonvaEventObject<PointerEvent>) => {
                            e.evt.preventDefault(); e.cancelBubble = true;
                            if (!selectedOpIdsRef.current.has(op.id)) {
                                const next = new Set([op.id]);
                                setSelectedOpIds(next);
                                selectedOpIdsRef.current = next;
                            }
                            const stage = e.target.getStage();
                            if (stage) {
                                const p = stage.getPointerPosition();
                                if (p) setContextMenu({ x: p.x + 8, y: p.y + 32, op: op });
                            }
                        }}
                        dragBoundFunc={(pos: { x: number; y: number }) => {
                          const newY = Math.round((pos.y - HEADER_HEIGHT - 8 + scrollTop) / ROW_HEIGHT) * ROW_HEIGHT + HEADER_HEIGHT + 8 - scrollTop;
                          const minY = HEADER_HEIGHT + 8 - scrollTop;
                          const maxY = (visibleResources.length > 0 ? visibleResources.length - 1 : 0) * ROW_HEIGHT + HEADER_HEIGHT + 8 - scrollTop;
                          return { x: Math.max(0, pos.x), y: Math.max(minY, Math.min(newY, maxY)) };
                        }}
                        onDragStart={(e: KonvaEventObject<DragEvent>) => {
                            setDraggingOpId(op.id);
                            if (!selectedOpIdsRef.current.has(op.id)) {
                                const next = new Set([op.id]);
                                selectedOpIdsRef.current = next;
                                setSelectedOpIds(next);
                            }
                            
                            dragStartSelectedIds.current = Array.from(selectedOpIdsRef.current);
                            
                            const stage = e.target.getStage();
                            if (stage) {
                                dragNodesRef.current = dragStartSelectedIds.current.map((tid: string) => {
                                    const targetOp = operations.find((item) => item.id === tid);
                                    if (!targetOp || targetOp.locked) return null;
                                    
                                    const node = stage.findOne(`#${tid}`);
                                    if (!node) return null;
                                    
                                    const rIdx = visibleResources.findIndex(r => r.id === targetOp.resourceId);
                                    if (rIdx === -1) return null;

                                    return {
                                        id: tid,
                                        node,
                                        ox: (targetOp.startSec - viewStartTime) * pxPerSec,
                                        oy: rIdx * ROW_HEIGHT + HEADER_HEIGHT + 8 - scrollTop,
                                        op: targetOp,
                                        resIdx: rIdx,
                                        lines: stage.find('Line').filter((l: any) => {
                                            const n = l.name() || '';
                                            return n.includes(`link-from-${tid}`) || n.includes(`link-to-${tid}`);
                                        }).map((l: any) => ({
                                            node: l,
                                            isFrom: l.name().includes(`link-from-${tid}`),
                                            isTo: l.name().includes(`link-to-${tid}`)
                                        }))
                                    };
                                }).filter(Boolean);
                            }
                        }}
                        onDragMove={(e: KonvaEventObject<DragEvent>) => {
                            const dx = e.target.x() - x;
                            const dy = e.target.y() - y;
                            
                            dragNodesRef.current.forEach(item => {
                                if (item.id !== op.id) {
                                    item.node.position({ x: item.ox + dx, y: item.oy + dy });
                                }

                                item.lines.forEach((l: any) => {
                                    const pts = [...l.node.points()];
                                    if (l.isFrom) {
                                        const fromX = (item.op.endSec - viewStartTime) * pxPerSec + dx;
                                        const fromY = item.resIdx * ROW_HEIGHT + HEADER_HEIGHT + ROW_HEIGHT / 2 + dy - scrollTop;
                                        pts[0] = fromX; pts[1] = fromY; 
                                        pts[2] = fromX + 20; pts[3] = fromY;
                                    }
                                    if (l.isTo) {
                                        const toX = (item.op.startSec - viewStartTime) * pxPerSec + dx;
                                        const toY = item.resIdx * ROW_HEIGHT + HEADER_HEIGHT + ROW_HEIGHT / 2 + dy - scrollTop;
                                        pts[4] = toX - 20; pts[5] = toY;
                                        pts[6] = toX; pts[7] = toY;
                                    }
                                    l.node.points(pts);
                                });
                            });
                        }}
                        onDragEnd={(e: KonvaEventObject<DragEvent>) => {
                          setDraggingOpId(null);
                          const finalX = e.target.x();
                          const finalY = e.target.y();
                          const initialX = (op.startSec - viewStartTime) * pxPerSec;
                          const deltaX = finalX - initialX;

                          const originalRowIdx = resIndex;
                          const finalRowIdx = Math.round((finalY - HEADER_HEIGHT - 8 + scrollTop) / ROW_HEIGHT);
                          const rowOffset = finalRowIdx - originalRowIdx;
                          const deltaTime = Math.round(deltaX / pxPerSec);
                          
                          const ids = dragStartSelectedIds.current;
                          const updates: Operation[] = [];
                          
                          ids.forEach((tid: string) => {
                              const target = operations.find((o) => o.id === tid);
                              if (!target || target.locked) return;
                              
                              const currRIdx = visibleResources.findIndex(r => r.id === target.resourceId);
                              if (currRIdx === -1) return;
                              
                              let nextRIdx = currRIdx + rowOffset;
                              nextRIdx = Math.max(0, Math.min(nextRIdx, visibleResources.length > 0 ? visibleResources.length - 1 : 0));
                              const nextRes = visibleResources[nextRIdx];
                              
                              const newStart = calendar.snapToWorkingTime(target.startSec + deltaTime);

                              updates.push({
                                  ...target,
                                  resourceId: nextRes.id,
                                  startSec: newStart,
                                  endSec: newStart + (target.endSec - target.startSec)
                              });
                          });

                          if (updates.length === 1 && onOperationUpdate) {
                              onOperationUpdate(updates[0]);
                          } else if (updates.length > 1 && onBatchOperationUpdate) {
                              onBatchOperationUpdate(updates);
                          }
                          
                          dragNodesRef.current = [];
                          dragStartSelectedIds.current = [];
                        }}
                     >
                       <Rect width={Math.max(w, 4)} height={h} fill="black" cornerRadius={6} opacity={0.1} x={2} y={2} />
                       <Rect
                           width={Math.max(w, 4)} height={h} fill={op.colour || "#6366f1"} cornerRadius={4}
                           stroke={selectedOpIds.has(op.id) ? "#f59e0b" : (op.locked ? "#ef4444" : "#4f46e5")}
                           strokeWidth={selectedOpIds.has(op.id) ? 3 : (op.locked ? 2 : 0)}
                           shadowColor="black" shadowBlur={4} shadowOpacity={0.1} shadowOffsetY={2}
                       />
                       {isConflict && ( <Rect width={Math.max(w, 4)} height={h} cornerRadius={4} fill="rgba(239, 68, 68, 0.4)" /> )}
                       {op.progress !== undefined && op.progress > 0 && (
                           <Rect
                               x={0} y={h - 4} width={Math.max(w, 4) * (Math.min(op.progress, 100) / 100)} height={4}
                               fill="#10b981" cornerRadius={[0, 0, 4, 4]}
                           />
                       )}
                        {isOverdue && ( <Text text="⚠️" fontSize={12} fill="#ef4444" x={Math.max(w, 4) - 18} y={h/2 - 6} listening={false} /> )}
                        {op.locked && ( <Text text="🔒" fontSize={12} fill="white" x={Math.max(w, 4) - 34} y={h/2 - 6} listening={false} /> )}
                        <Text text={`工单 ${op.id.substring(0,4)}`} fill="white" fontSize={12} fontStyle="bold" x={6} y={h/2 - 6} listening={false} width={w - 40} ellipsis={true} />
                        
                        {/* Markers */}
                        {op.deadlineSec && (
                            <RegularPolygon
                                x={(op.deadlineSec - op.startSec) * pxPerSec}
                                y={h + 6} sides={4} radius={6} fill="#ef4444" stroke="white" strokeWidth={1}
                            />
                        )}
                        {op.changeoverSec && op.changeoverSec > 0 && (
                            <Rect
                                x={0} y={0} width={Math.min(op.changeoverSec * pxPerSec, w)} height={h}
                                fill="rgba(0,0,0,0.2)" cornerRadius={[4,0,0,4]}
                            />
                        )}

                       {!op.locked && (
                           <>
                               <Rect
                                   x={0} y={0} width={8} height={h} fill="transparent"
                                   onMouseEnter={(e: KonvaEventObject<MouseEvent>) => { const c = e.target.getStage()?.container(); if(c) c.style.cursor = 'ew-resize'; }}
                                   onMouseLeave={(e: KonvaEventObject<MouseEvent>) => { const c = e.target.getStage()?.container(); if(c) c.style.cursor = 'default'; }}
                                   onMouseDown={(e: KonvaEventObject<MouseEvent>) => { e.cancelBubble = true; setResizingOpId(op.id); setResizeSide('left'); setTempOp({ ...op }); }}
                               />
                               <Rect
                                   x={w - 8} y={0} width={8} height={h} fill="transparent"
                                   onMouseEnter={(e: KonvaEventObject<MouseEvent>) => { const c = e.target.getStage()?.container(); if(c) c.style.cursor = 'ew-resize'; }}
                                   onMouseLeave={(e: KonvaEventObject<MouseEvent>) => { const c = e.target.getStage()?.container(); if(c) c.style.cursor = 'default'; }}
                                   onMouseDown={(e: KonvaEventObject<MouseEvent>) => { e.cancelBubble = true; setResizingOpId(op.id); setResizeSide('right'); setTempOp({ ...op }); }}
                               />
                           </>
                       )}
                     </Group>
                  </React.Fragment>
               );
            })}
          </Layer>
        </Stage>
      </div>
    </div>
  );
};
