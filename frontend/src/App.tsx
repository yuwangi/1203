import React, { useState, useEffect, useRef, useMemo } from 'react'
import { GanttChart } from './components/GanttChart'
import type { Resource, Operation, DependencyLink, KPI } from './types/gantt'
import { io } from 'socket.io-client'
import { Loader2, Download, Upload, FilePlus, Undo2, Redo2 } from 'lucide-react'
import { Modal } from './components/ui/Modal'
import { ConfirmDialog } from './components/ui/ConfirmDialog'
import { ToastProvider, useToast } from './components/ui/Toast'
import logger from './lib/logger'
import ErrorBoundary from './components/ui/ErrorBoundary'

// Initialize socket
const socket = io('http://localhost:8000');

function GanttApp() {
  const { toast } = useToast();
  const [resources, setResources] = useState<Resource[]>([]);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [links, setLinks] = useState<DependencyLink[]>([]);
  const [kpis, setKpis] = useState<KPI[]>([]);
  const [loading, setLoading] = useState(true);
  
  const [detailModalOp, setDetailModalOp] = useState<Operation | null>(null);
  const [deleteConfirmOpId, setDeleteConfirmOpId] = useState<string | null>(null);
  const [newProjectConfirmOpen, setNewProjectConfirmOpen] = useState(false);
  const [addResourceModalOpen, setAddResourceModalOpen] = useState(false);
  const [newResourceName, setNewResourceName] = useState('');
  
  const [addOpModalOpen, setAddOpModalOpen] = useState(false);
  const [newOpData, setNewOpData] = useState(() => ({
      resourceId: '',
      qty: 100,
      startSec: Math.floor(Date.now() / 1000)
  }));

  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [scrollTop, setScrollTop] = useState(0);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const timer = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 60000);
    return () => clearInterval(timer);
  }, []);

  // History State
  const [history, setHistory] = useState<{o: Operation[], l: DependencyLink[]}[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const historyInitialized = useRef(false);

  // Drag-and-drop reordering state
  const dragItemRef = useRef<number | null>(null);
  const dragOverItemRef = useRef<number | null>(null);

  // Sync to backend utility
  const syncToBackend = async (ops: Operation[], lnks: DependencyLink[]) => {
      try {
          await fetch('http://localhost:8000/schedule/import', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ resources, operations: ops, links: lnks })
          });
      } catch (e) {
          logger.error("Sync failed", e);
      }
  };

  const saveHistory = (newOps: Operation[], newLinks: DependencyLink[]) => {
      setHistory((prev) => {
          const next = prev.slice(0, historyIndex + 1);
          next.push({ o: [...newOps], l: [...newLinks] });
          return next;
      });
      setHistoryIndex((prev) => prev + 1);
  };

  useEffect(() => {
    // Fetch initial data
    fetch('http://localhost:8000/schedule')
      .then(res => res.json())
      .then(data => {
        const ops = data.operations || [];
        const lnks = data.links || [];
        setResources(data.resources || []);
        setOperations(ops);
        setLinks(lnks);
        setKpis(data.kpis || []);
        setLoading(false);
        
        if (!historyInitialized.current && ops.length > 0) {
            setHistory([{ o: [...ops], l: [...lnks] }]);
            setHistoryIndex(0);
            historyInitialized.current = true;
        }
      })
      .catch(err => {
        logger.error("Failed to fetch schedule", err);
        toast("获取排程数据失败", "error");
        setLoading(false);
      });

    // Socket listeners
    socket.on('connect', () => {
      logger.info('Connected to server');
    });

    socket.on('schedule:update', (event: { type: string, payload: { opId?: string } }) => {
      logger.debug('Received update:', event);
      if (event.type === 'drag' || event.type === 'import') {
        fetch('http://localhost:8000/schedule')
          .then(res => res.json())
          .then(data => {
             setOperations(data.operations);
             if (event.type === 'import') setLinks(data.links);
          });
      } else if (event.type === 'delete') {
         setOperations((prev: Operation[]) => prev.filter((o: Operation) => o.id !== event.payload.opId));
      } else if (event.type === 'clear') {
         setOperations([]);
         setLinks([]);
      }
    });

    return () => {
      socket.off('connect');
      socket.off('schedule:update');
    };
  }, [toast]);

  const handleDeleteOperation = (opId: string) => {
      const newOps = operations.filter(o => o.id !== opId);
      setOperations(newOps);
      saveHistory(newOps, links);
      syncToBackend(newOps, links);
      toast("工单已删除", "success");
      setDeleteConfirmOpId(null);
  };

  const doNewProject = async () => {
      setNewProjectConfirmOpen(false);
      try {
          const res = await fetch('http://localhost:8000/schedule/clear', { method: 'POST' });
          if (res.ok) {
              setOperations([]);
              setLinks([]);
              toast("新建项目成功", "success");
          }
      } catch {
          toast("新建项目失败", "error");
      }
  };

  const handleAddResource = async () => {
    if (!newResourceName.trim()) return;
    const newRes: Resource = {
      id: `res-${Math.random().toString(36).substring(2, 11)}`,
      name: newResourceName.trim()
    };
    const updatedResources = [...resources, newRes];
    setResources(updatedResources);
    try {
        await fetch('http://localhost:8000/schedule/import', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ resources: updatedResources, operations, links })
        });
        toast("添加资源成功", "success");
        setAddResourceModalOpen(false);
        setNewResourceName('');
    } catch {
        toast("添加资源失败", "error");
    }
  };

  const handleAddOperation = async () => {
    if (!newOpData.resourceId) {
        toast("请选择资源", "error");
        return;
    }
    const newOp: Operation = {
      id: `op-${Math.random().toString(36).substring(2, 11)}`,
      resourceId: newOpData.resourceId,
      startSec: newOpData.startSec,
      endSec: newOpData.startSec + 3600,
      qty: newOpData.qty,
      colour: '#' + Math.floor(Math.random()*16777215).toString(16).padStart(6, '0'),
      progress: 0
    };
    const updatedOps = [...operations, newOp];
    setOperations(updatedOps);
    saveHistory(updatedOps, links);
    syncToBackend(updatedOps, links);
    toast("添加工单成功", "success");
    setAddOpModalOpen(false);
  };

  const handleExportJSON = () => {
      const data = { resources, operations, links };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gantt_project_${new Date().toISOString().split('T')[0]}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast("已导出项目文件", "success");
  };

  const handleImportJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async (evt) => {
          try {
              const data = JSON.parse(evt.target?.result as string);
              const res = await fetch('http://localhost:8000/schedule/import', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(data)
              });
              if (res.ok) {
                  toast("导入项目成功", "success");
                  window.location.reload();
              } else {
                  toast("导入项目失败", "error");
              }
          } catch {
              toast("解析文件失败", "error");
          }
      };
      reader.readAsText(file);
      e.target.value = '';
  };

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

  if (loading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-blue-500" />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-slate-100 font-sans">
      <div className="h-14 bg-white/80 backdrop-blur-md border-b flex items-center justify-between px-6 shadow-sm z-20 shrink-0">
          <div className="flex items-center gap-3">
              <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center text-white font-bold text-xl">L</div>
              <h1 className="font-bold text-xl text-slate-800 tracking-tight">龙猫排程系统</h1>
          </div>
          <div className="flex items-center gap-4">
              <div className="flex items-center border-r border-slate-200 pr-4 gap-1">
                  <button 
                      onClick={() => {
                          if (historyIndex > 0) {
                              const prevState = history[historyIndex - 1];
                              setOperations(prevState.o);
                              setLinks(prevState.l);
                              setHistoryIndex(historyIndex - 1);
                              syncToBackend(prevState.o, prevState.l);
                          }
                      }}
                      disabled={historyIndex <= 0}
                      className="p-1 text-slate-500 hover:text-indigo-600 disabled:opacity-30 transition-colors"
                      title="撤销"
                  ><Undo2 className="w-5 h-5" /></button>
                  <button 
                      onClick={() => {
                          if (historyIndex < history.length - 1) {
                              const nextState = history[historyIndex + 1];
                              setOperations(nextState.o);
                              setLinks(nextState.l);
                              setHistoryIndex(historyIndex + 1);
                              syncToBackend(nextState.o, nextState.l);
                          }
                      }}
                      disabled={historyIndex >= history.length - 1}
                      className="p-1 text-slate-500 hover:text-indigo-600 disabled:opacity-30 transition-colors"
                      title="重做"
                  ><Redo2 className="w-5 h-5" /></button>
              </div>

              <div className="flex items-center gap-2">
                  <button onClick={() => setNewProjectConfirmOpen(true)} className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 transition-colors"><FilePlus className="w-4 h-4" />新建项目</button>
                  <label className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 cursor-pointer"><Upload className="w-4 h-4" />导入JSON<input type="file" accept=".json" className="hidden" onChange={handleImportJSON} /></label>
                  <button onClick={handleExportJSON} className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md transition-colors"><Download className="w-4 h-4" />导出JSON</button>
                  <button 
                      onClick={() => {
                          const byRes: Record<string, Operation[]> = {};
                          operations.forEach(o => { if (!byRes[o.resourceId]) byRes[o.resourceId] = []; byRes[o.resourceId].push(o); });
                          const updates: Operation[] = [];
                          for (const resId in byRes) {
                              const ops = [...byRes[resId]].sort((a,b) => a.startSec - b.startSec);
                              for (let i = 1; i < ops.length; i++) {
                                  if (ops[i].startSec < ops[i-1].endSec) {
                                      const overlap = ops[i-1].endSec - ops[i].startSec;
                                      ops[i].startSec += overlap; ops[i].endSec += overlap;
                                      updates.push(ops[i]);
                                  }
                              }
                          }
                          if (updates.length > 0) {
                              const next = operations.map(o => updates.find(u => u.id === o.id) || o);
                              setOperations(next); saveHistory(next, links);
                              fetch('http://localhost:8000/schedule/batch-drag', {
                                  method: 'POST', headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ updates: updates.map(op => ({ opId: op.id, newResourceId: op.resourceId, newStartSec: op.startSec, newEndSec: op.endSec, locked: op.locked })) })
                              }).then(() => toast(`自动解决 ${updates.length} 个冲突`, "success")).catch(() => toast("自动解决冲突失败", "error"));
                          } else toast("未检测到冲突", "success");
                      }}
                      className="px-3 py-1.5 text-sm font-medium text-white bg-amber-600 hover:bg-amber-700 rounded-md transition-colors shadow-sm"
                  >解决冲突</button>
                  <button 
                      onClick={() => {
                          if (resources.length === 0) { toast("请先添加资源", "error"); return; }
                          setNewOpData({ resourceId: resources[0].id, qty: 100, startSec: Math.floor(Date.now() / 1000) });
                          setAddOpModalOpen(true);
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-white bg-green-600 hover:bg-green-700 rounded-md shadow-sm"
                  ><FilePlus className="w-4 h-4" />添加工单</button>
              </div>
          </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        <div className="w-[300px] border-r bg-white flex flex-col z-10 shadow-lg">
            <div className="h-[40px] border-b bg-gray-50 flex items-center justify-between px-4 font-bold text-sm text-gray-700">
                资源列表 <button onClick={() => setAddResourceModalOpen(true)} className="p-1 hover:bg-slate-200 rounded transition-colors text-indigo-600"><FilePlus className="w-4 h-4" /></button>
            </div>
            <div className="flex-1 overflow-auto" onScroll={(e) => setScrollTop((e.target as HTMLDivElement).scrollTop)}>
                {visibleResources.map((res, index) => (
                    <div 
                        key={res.id} draggable className={`h-[50px] border-b flex items-center px-4 hover:bg-slate-50 transition-all cursor-move group ${res.isGroup ? 'bg-slate-50/50 font-bold' : ''}`}
                        style={{ paddingLeft: `${16 + res.depth * 16}px` }}
                        onDragStart={() => (dragItemRef.current = index)} onDragEnter={() => (dragOverItemRef.current = index)}
                        onDragEnd={() => {
                            if (dragItemRef.current !== null && dragOverItemRef.current !== null) {
                                const newR = [...resources];
                                const s = resources.findIndex(r => r.id === visibleResources[dragItemRef.current!].id);
                                const t = resources.findIndex(r => r.id === visibleResources[dragOverItemRef.current!].id);
                                if (s !== -1 && t !== -1) {
                                    const [item] = newR.splice(s, 1); newR.splice(t, 0, item);
                                    setResources(newR);
                                    fetch('http://localhost:8000/schedule/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ resources: newR, operations, links }) });
                                }
                            }
                            dragItemRef.current = null; dragOverItemRef.current = null;
                        }}
                        onDragOver={(e) => e.preventDefault()}
                        onClick={() => { if (res.isGroup) setCollapsedGroups(prev => { const n = new Set(prev); if (n.has(res.id)) n.delete(res.id); else n.add(res.id); return n; }); }}
                    >
                        {res.isGroup && <span className="mr-2 text-xs text-slate-400 group-hover:text-indigo-600">{collapsedGroups.has(res.id) ? '▶' : '▼'}</span>}
                        <span className={res.isGroup ? 'text-slate-800' : 'text-slate-600 group-hover:text-indigo-600'}>{res.name}</span>
                    </div>
                ))}
            </div>
        </div>
        
        <GanttChart 
            resources={resources} operations={operations} links={links} kpis={kpis} collapsedGroups={collapsedGroups} scrollTop={scrollTop} nowSec={nowSec}
            onToggleGroup={(id) => setCollapsedGroups(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; })}
            onOperationUpdate={(op) => {
                const next = operations.map(o => o.id === op.id ? op : o);
                setOperations(next); saveHistory(next, links);
                fetch('http://localhost:8000/schedule/drag', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ opId: op.id, newResourceId: op.resourceId, newStartSec: op.startSec, newEndSec: op.endSec, locked: op.locked }) });
            }}
            onBatchOperationUpdate={(updates) => {
                const next = operations.map(o => updates.find(u => u.id === o.id) || o);
                setOperations(next); saveHistory(next, links);
                fetch('http://localhost:8000/schedule/batch-drag', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ updates: updates.map(op => ({ opId: op.id, newResourceId: op.resourceId, newStartSec: op.startSec, newEndSec: op.endSec, locked: op.locked })) }) });
            }}
            onDeleteOperation={(id) => setDeleteConfirmOpId(id)}
            onViewDetails={(op) => setDetailModalOp(op)}
            onSplitOperation={(id, time) => {
                const t = operations.find(o => o.id === id); if (!t) return;
                const op1 = { ...t, endSec: time, qty: Math.floor(t.qty/2) };
                const op2 = { ...t, id: `op-${Math.random().toString(36).substring(2,11)}`, startSec: time, qty: Math.ceil(t.qty/2) };
                const next = operations.filter(o => o.id !== id).concat([op1, op2]);
                setOperations(next); saveHistory(next, links); syncToBackend(next, links); toast("已拆分工单", "success");
            }}
        />

        <Modal isOpen={!!detailModalOp} onClose={() => setDetailModalOp(null)} title="工单详情">
            {detailModalOp && (
                <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-4 text-sm">
                        <div className="text-gray-500">工单号</div><div className="font-medium">{detailModalOp.id}</div>
                        <div className="text-gray-500">资源</div><div className="font-medium">{resources.find(r => r.id === detailModalOp.resourceId)?.name || detailModalOp.resourceId}</div>
                        <div className="text-gray-500">开始时间</div><div className="font-medium">{new Date(detailModalOp.startSec * 1000).toLocaleString()}</div>
                        <div className="text-gray-500">结束时间</div><div className="font-medium">{new Date(detailModalOp.endSec * 1000).toLocaleString()}</div>
                        <div className="text-gray-500">数量</div><div className="font-medium">{detailModalOp.qty}</div>
                        <div className="text-gray-500">锁定状态</div>
                        <div className="flex items-center gap-2">
                            <input type="checkbox" checked={detailModalOp.locked} onChange={(e) => {
                                const next = { ...detailModalOp, locked: e.target.checked }; setDetailModalOp(next);
                                setOperations(prev => { const nextOps = prev.map(o => o.id === next.id ? next : o); saveHistory(nextOps, links); return nextOps; });
                                fetch('http://localhost:8000/schedule/drag', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ opId: next.id, locked: next.locked }) });
                            }} className="w-4 h-4 text-blue-600 rounded" />
                            <span className={detailModalOp.locked ? "text-red-500 font-medium" : "text-green-500 font-medium"}>{detailModalOp.locked ? "已锁定" : "未锁定"}</span>
                        </div>
                    </div>
                    <div className="flex justify-end pt-4"><button className="px-4 py-2 bg-blue-600 text-white rounded-lg" onClick={() => setDetailModalOp(null)}>关闭</button></div>
                </div>
            )}
        </Modal>

        <ConfirmDialog isOpen={!!deleteConfirmOpId} onClose={() => setDeleteConfirmOpId(null)} onConfirm={() => deleteConfirmOpId && handleDeleteOperation(deleteConfirmOpId)} title="确认删除" message="确定要删除该工单吗？" confirmText="删除" cancelText="取消" variant="danger" />
        <ConfirmDialog isOpen={newProjectConfirmOpen} onClose={() => setNewProjectConfirmOpen(false)} onConfirm={doNewProject} title="新建项目" message="确定要新建项目吗？" confirmText="新建" cancelText="取消" variant="danger" />

        <Modal isOpen={addResourceModalOpen} onClose={() => setAddResourceModalOpen(false)} title="添加新资源">
            <div className="space-y-4">
                <div><label className="block text-sm font-medium text-gray-700 mb-1">资源名称</label><input type="text" value={newResourceName} onChange={(e) => setNewResourceName(e.target.value)} className="w-full px-3 py-2 border rounded-md" placeholder="输入资源名称..." /></div>
                <div className="flex justify-end gap-2 pt-4"><button className="px-4 py-2 text-sm text-gray-600 bg-gray-100 rounded-md" onClick={() => setAddResourceModalOpen(false)}>取消</button><button className="px-4 py-2 text-sm text-white bg-indigo-600 rounded-md" onClick={handleAddResource}>添加</button></div>
            </div>
        </Modal>

        <Modal isOpen={addOpModalOpen} onClose={() => setAddOpModalOpen(false)} title="添加新工单">
            <div className="space-y-4">
                <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">资源</label>
                    <select value={newOpData.resourceId} onChange={(e) => setNewOpData({ ...newOpData, resourceId: e.target.value })} className="w-full px-3 py-2 border rounded-md">
                        {resources.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                </div>
                <div><label className="block text-sm font-medium text-gray-700 mb-1">开始时间</label><input type="datetime-local" value={new Date(newOpData.startSec * 1000).toISOString().slice(0, 16)} onChange={(e) => setNewOpData({ ...newOpData, startSec: Math.floor(new Date(e.target.value).getTime() / 1000) })} className="w-full px-3 py-2 border rounded-md" /></div>
                <div><label className="block text-sm font-medium text-gray-700 mb-1">数量</label><input type="number" value={newOpData.qty} onChange={(e) => setNewOpData({ ...newOpData, qty: parseInt(e.target.value) })} className="w-full px-3 py-2 border rounded-md" /></div>
                <div className="flex justify-end gap-2 pt-4"><button className="px-4 py-2 text-sm text-gray-600 bg-gray-100 rounded-md" onClick={() => setAddOpModalOpen(false)}>取消</button><button className="px-4 py-2 text-sm text-white bg-indigo-600 rounded-md" onClick={handleAddOperation}>添加</button></div>
            </div>
        </Modal>
      </div>
    </div>
  )
}

function App() {
    return (
        <ErrorBoundary>
            <ToastProvider>
                <GanttApp />
            </ToastProvider>
        </ErrorBoundary>
    )
}

export default App
