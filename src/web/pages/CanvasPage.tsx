/**
 * بوم ایده‌ها (گام ۵) — React Flow با ذخیره خودکار debounce.
 * بارگذاری تنبل از App.tsx؛ استایل شیشه‌ای هم‌سبک با بقیه سایت و چیدمان
 * مینیمال با فضای باز: نوار بالای باریک، پنل ویرایش فقط هنگام انتخاب کارت.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  BackgroundVariant,
  addEdge,
  useEdgesState,
  useNodesState,
} from '@xyflow/react';
import type {
  Edge,
  EdgeChangeset,
  Node,
  NodeChangeset,
  NodeProps,
  OnConnect,
  ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { api, ApiError } from '../api';
import type { CanvasDoc, PublicUser } from '../api';
import { t, toFaDate } from '../i18n';
import { inputCls, inputStyle } from '../ui';

type CardData = { title: string; body: string; color: string };
type IdeaNode = Node<CardData>;

const COLORS = ['', '#8B2CFF', '#00D9FF', '#F000D8', '#315BFF'];

function IdeaNodeCard({ data, selected }: NodeProps<IdeaNode>) {
  return (
    <div
      className="glass rounded-2xl px-4 py-3"
      style={{
        minWidth: '11rem',
        maxWidth: '16rem',
        borderRadius: 18,
        boxShadow: selected
          ? '0 0 0 1.5px var(--accent-2), 0 0 28px color-mix(in srgb, var(--accent-2) 30%, transparent), var(--shadow)'
          : undefined,
      }}
    >
      <Handle type="target" position={Position.Left} />
      <div className="flex items-start gap-2.5">
        <span
          className="mt-1.5 h-2.5 w-2.5 flex-none rounded-full"
          style={{
            background: data.color || 'var(--accent)',
            boxShadow: data.color ? `0 0 8px ${data.color}` : '0 0 8px var(--accent)',
          }}
        />
        <div className="min-w-0">
          <p className="text-sm font-bold" style={{ color: data.title ? undefined : 'var(--muted)' }}>
            {data.title || t.canvas.cardTitle}
          </p>
          {data.body ? (
            <p className="mt-1 line-clamp-4 whitespace-pre-wrap text-xs" style={{ color: 'var(--muted)' }}>
              {data.body}
            </p>
          ) : null}
        </div>
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { idea: IdeaNodeCard };

/** حذف فیلدهای داخلی React Flow قبل از ذخیره — سند تمیز و کوچک. */
function toDoc(nodes: IdeaNode[], edges: Edge[]): CanvasDoc {
  return {
    nodes: nodes.map((n) => ({
      id: n.id,
      type: n.type ?? 'idea',
      position: { x: n.position.x, y: n.position.y },
      data: {
        title: n.data?.title ?? '',
        body: n.data?.body ?? '',
        color: n.data?.color ?? '',
      },
    })),
    edges: edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      ...(e.sourceHandle !== undefined ? { sourceHandle: e.sourceHandle } : {}),
      ...(e.targetHandle !== undefined ? { targetHandle: e.targetHandle } : {}),
    })),
  };
}

export default function CanvasPage({
  id,
  theme,
}: {
  id: string;
  me: PublicUser;
  theme: 'dark' | 'light';
}) {
  const [nodes, setNodes, onNodesChangeInternal] = useNodesState<IdeaNode>([]);
  const [edges, setEdges, onEdgesChangeInternal] = useEdgesState<Edge>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [projectName, setProjectName] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const nodesRef = useRef<IdeaNode[]>([]);
  const edgesRef = useRef<Edge[]>([]);
  nodesRef.current = nodes;
  edgesRef.current = edges;

  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const timerRef = useRef<number | undefined>(undefined);
  const instanceRef = useRef<ReactFlowInstance<IdeaNode, Edge> | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const flush = useCallback(async () => {
    if (savingRef.current || !dirtyRef.current) return;
    dirtyRef.current = false;
    savingRef.current = true;
    setSaveState('saving');
    try {
      const res = await api.putCanvas(id, toDoc(nodesRef.current, edgesRef.current));
      setUpdatedAt(res.canvas.updatedAt);
      setSaveState(dirtyRef.current ? 'saving' : 'saved');
    } catch {
      dirtyRef.current = true;
      setSaveState('error');
    } finally {
      savingRef.current = false;
      if (dirtyRef.current && saveState !== 'error') void flush();
      else if (dirtyRef.current && !savingRef.current) {
        /* در حالت خطا، تلاش دستی یا تغییر بعدی دوباره‌امتحان می‌کند */
      }
    }
  }, [id, saveState]);

  const schedule = useCallback(() => {
    dirtyRef.current = true;
    if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = undefined;
      void flush();
    }, 1000);
  }, [flush]);

  // بارگذاری اولیه — بدون PUT تا کاربر تغییری ندهد.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [canvasRes, projRes] = await Promise.all([api.getCanvas(id), api.getProject(id)]);
        if (cancelled) return;
        const doc = canvasRes.canvas.doc;
        setNodes(doc.nodes.map((n) => ({ ...n, selected: false })) as IdeaNode[]);
        setEdges(doc.edges.map((e) => ({ ...e, selected: false })));
        setUpdatedAt(canvasRes.canvas.updatedAt);
        setProjectName(projRes.project.name);
        setLoading(false);
      } catch (err) {
        if (cancelled) return;
        setLoadError(
          err instanceof ApiError ? err.code : 'internal',
        );
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  // flush هنگام ترک صفحه — بهترین تلاش با keepalive.
  useEffect(() => {
    const handler = () => {
      if (!dirtyRef.current) return;
      try {
        void fetch(`/api/projects/${id}/canvas`, {
          method: 'PUT',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', Origin: window.location.origin },
          body: JSON.stringify({ doc: toDoc(nodesRef.current, edgesRef.current) }),
          keepalive: true,
        });
      } catch {
        /* در بدترین حالت، ذخیره بعدی جبران می‌کند */
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [id]);

  useEffect(() => () => {
    if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
  }, []);

  // v13: خود hook تغییرات را اعمال می‌کند؛ ما فقط «ذخیره‌پذیر»ها را زمان‌بندی
  // می‌کنیم (select و dimensions باعث PUT اضافه نمی‌شوند).
  const onNodesChange = useCallback(
    (changes: NodeChangeset<IdeaNode>) => {
      onNodesChangeInternal(changes);
      for (const ch of changes) {
        if (
          ch.type === 'position' ||
          ch.type === 'remove' ||
          ch.type === 'add' ||
          ch.type === 'replace' ||
          ch.type === 'update' ||
          ch.type === 'data'
        ) {
          schedule();
          break;
        }
      }
    },
    [onNodesChangeInternal, schedule],
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChangeset<Edge>) => {
      onEdgesChangeInternal(changes);
      for (const ch of changes) {
        if (ch.type === 'remove' || ch.type === 'add' || ch.type === 'replace') {
          schedule();
          break;
        }
      }
    },
    [onEdgesChangeInternal, schedule],
  );

  const onConnect: OnConnect = useCallback(
    (connection) => {
      if (!connection.source || !connection.target || connection.source === connection.target) return;
      setEdges((eds) => {
        if (eds.some((e) => e.source === connection.source && e.target === connection.target)) return eds;
        const id = `e_${connection.source}_${connection.target}_${Date.now().toString(36)}`;
        return addEdge({ ...connection, id }, eds);
      });
      schedule();
    },
    [schedule],
  );

  const addCardAt = useCallback(
    (position: { x: number; y: number }) => {
      const node: IdeaNode = {
        id: `n_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'idea',
        position,
        data: { title: '', body: '', color: '' },
        selected: true,
      };
      setNodes((nds) => [...nds.map((n) => ({ ...n, selected: false })), node]);
      setSelectedId(node.id);
      schedule();
    },
    [schedule],
  );

  const addAtCenter = useCallback(() => {
    const inst = instanceRef.current;
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (!inst || !rect) return;
    addCardAt(inst.screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 3 }));
  }, [addCardAt]);

  const onDoubleClick = useCallback(
    (event: ReactMouseEvent) => {
      const target = event.target as HTMLElement;
      if (!target.classList.contains('react-flow__pane')) return;
      const inst = instanceRef.current;
      if (!inst) return;
      addCardAt(inst.screenToFlowPosition({ x: event.clientX, y: event.clientY }));
    },
    [addCardAt],
  );

  const selectedNode = selectedId ? nodes.find((n) => n.id === selectedId) ?? null : null;

  const patchData = useCallback(
    (patch: Partial<CardData>) => {
      if (!selectedId) return;
      setNodes((nds) => nds.map((n) => (n.id === selectedId ? { ...n, data: { ...n.data, ...patch } } : n)));
      schedule();
    },
    [selectedId, schedule],
  );

  const removeSelectedCard = useCallback(() => {
    if (!selectedId) return;
    if (!window.confirm(t.canvas.confirm)) return;
    setNodes((nds) => nds.filter((n) => n.id !== selectedId));
    setEdges((eds) => eds.filter((e) => e.source !== selectedId && e.target !== selectedId));
    setSelectedId(null);
    schedule();
  }, [selectedId, schedule]);

  const removeEdge = useCallback(
    (edgeId: string) => {
      if (!window.confirm(t.canvas.confirm)) return;
      setEdges((eds) => eds.filter((e) => e.id !== edgeId));
      schedule();
    },
    [schedule],
  );

  const fitView = useCallback(() => {
    void instanceRef.current?.fitView({ padding: 0.2, duration: 300 });
  }, []);

  if (loadError) {
    return (
      <section className="glass mt-10 px-8 py-12 text-center">
        <p role="alert">{loadError === 'not_found' ? t.apiErrors.not_found : t.apiErrors.internal}</p>
        <a href={`/projects/${id}`} className="mt-6 inline-block font-bold" style={{ color: 'var(--accent-2)' }}>
          {t.canvas.backToProject}
        </a>
      </section>
    );
  }

  const saveChip =
    saveState === 'error' ? (
      <span className="flex items-center gap-2 text-xs font-bold" style={{ color: 'var(--accent-3)' }}>
        {t.canvas.saveError}
        <button
          type="button"
          onClick={() => void flush()}
          className="glass-pill rounded-full px-3 py-1 text-[11px] transition hover:opacity-80"
        >
          {t.canvas.retry}
        </button>
      </span>
    ) : saveState === 'saving' ? (
      <span className="text-xs" style={{ color: 'var(--muted)' }}>
        {t.canvas.saving}
      </span>
    ) : saveState === 'saved' ? (
      <span className="text-xs font-bold" style={{ color: 'var(--accent-2)' }}>
        ✓ {t.canvas.saved}
      </span>
    ) : updatedAt ? (
      <span className="hidden text-[11px] sm:inline" style={{ color: 'var(--muted)' }}>
        {t.canvas.updatedAt}: {toFaDate(new Date(updatedAt))}
      </span>
    ) : null;

  return (
    <div className="mt-6">
      {/* نوار بالای باریک — مینیمال، فقط دسترسی‌های لازم */}
      <div className="mb-3 flex flex-wrap items-center gap-2.5">
        <a
          href={`/projects/${id}`}
          className="glass-pill rounded-full px-4 py-2 text-sm font-bold transition hover:opacity-80"
        >
          → {t.canvas.backToProject}
        </a>
        <h1 className="text-lg font-bold sm:text-xl">{projectName || t.canvas.title}</h1>
        <span className="hidden text-sm" style={{ color: 'var(--muted)' }}>
          · {t.canvas.title}
        </span>
        <span className="flex-1" />
        {saveChip}
        <button type="button" onClick={fitView} className="glass-pill rounded-full px-4 py-2 text-sm font-bold transition hover:opacity-80">
          ⤢ {t.canvas.fitView}
        </button>
        <button
          type="button"
          onClick={addAtCenter}
          className="rounded-full px-5 py-2 text-sm font-bold text-white transition hover:opacity-90"
          style={{ background: 'linear-gradient(135deg, var(--accent), var(--accent-2))' }}
        >
          {t.canvas.addCard}
        </button>
      </div>
      <p className="mb-3 text-xs" style={{ color: 'var(--muted)' }}>
        {t.canvas.hint}
      </p>

      {/* بوم تمام‌ارتفاع با حاشیه شیشه‌ای — فضای باز و سخاوتمندانه */}
      <div
        ref={wrapperRef}
        className="glass relative h-[calc(100dvh-15rem)] min-h-[480px] overflow-hidden !rounded-3xl"
        onDoubleClick={onDoubleClick}
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeClick={(_, node) => setSelectedId(node.id)}
          onPaneClick={() => setSelectedId(null)}
          onEdgeDoubleClick={(_, edge) => removeEdge(edge.id)}
          onInit={(instance) => {
            instanceRef.current = instance as ReactFlowInstance<IdeaNode, Edge>;
          }}
          forceColorMode={theme}
          fitView
          fitViewOptions={{ padding: 0.2 }}
          minZoom={0.2}
          maxZoom={2}
          deleteKeyCode={null}
          zoomOnDoubleClick={false}
          proOptions={{ hideAttribution: false }}
        >
          <Background variant={BackgroundVariant.Dots} gap={26} size={1.4} color="var(--muted)" />
          <Controls showInteractive={false} position="bottom-right" />
          <MiniMap
            pannable
            zoomable
            position="bottom-left"
            nodeColor={(n) => (n.data as CardData | undefined)?.color || '#8B2CFF'}
            maskColor="rgba(5, 7, 19, 0.55)"
            style={{ width: 148, height: 96 }}
          />
        </ReactFlow>

        {loading ? (
          <div className="absolute inset-0 grid place-items-center" style={{ background: 'color-mix(in srgb, var(--bg) 55%, transparent)' }}>
            <p style={{ color: 'var(--muted)' }}>{t.common.loading}</p>
          </div>
        ) : null}

        {/* پنل ویرایش — فقط هنگام انتخاب کارت، شناور و کم‌حجم */}
        {selectedNode && !loading ? (
          <div className="glass absolute left-3 top-3 z-10 w-[min(20rem,calc(100%-1.5rem))] rounded-3xl p-4" style={{ background: 'color-mix(in srgb, var(--bg) 82%, transparent)' }}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold">{t.canvas.cardTitle}</h2>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                aria-label="✕"
                className="glass-pill grid h-7 w-7 place-items-center rounded-full text-xs transition hover:opacity-80"
              >
                ✕
              </button>
            </div>
            <label className="mb-3 block">
              <span className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--muted)' }}>
                {t.canvas.cardTitle}
              </span>
              <input
                className={`${inputCls} !py-2 text-sm`}
                style={inputStyle}
                value={selectedNode.data?.title ?? ''}
                maxLength={200}
                autoFocus={!selectedNode.data?.title}
                onChange={(e) => patchData({ title: e.target.value })}
              />
            </label>
            <label className="mb-3 block">
              <span className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--muted)' }}>
                {t.canvas.cardBody}
              </span>
              <textarea
                rows={4}
                className={`${inputCls} !py-2 text-sm`}
                style={inputStyle}
                value={selectedNode.data?.body ?? ''}
                maxLength={5000}
                onChange={(e) => patchData({ body: e.target.value })}
              />
            </label>
            <div className="mb-4">
              <span className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--muted)' }}>
                {t.canvas.color}
              </span>
              <div className="flex gap-2">
                {COLORS.map((color) => (
                  <button
                    key={color || 'default'}
                    type="button"
                    onClick={() => patchData({ color })}
                    aria-label={color || t.canvas.color}
                    className="h-7 w-7 rounded-full transition hover:scale-110"
                    style={{
                      background: color || 'var(--accent)',
                      border:
                        (selectedNode.data?.color ?? '') === color
                          ? '2px solid var(--text)'
                          : '1px solid var(--glass-border)',
                    }}
                  />
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={removeSelectedCard}
              className="w-full rounded-full px-4 py-2 text-xs font-bold text-white transition hover:opacity-90"
              style={{ background: 'var(--accent-3)' }}
            >
              {t.canvas.deleteCard}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
