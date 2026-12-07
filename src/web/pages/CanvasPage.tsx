/**
 * بوم ایده‌ها (گام ۵) — React Flow با ذخیره خودکار debounce.
 * بارگذاری تنبل از App.tsx؛ استایل شیشه‌ای هم‌سبک با بقیه سایت و چیدمان
 * مینیمال با فضای باز: نوار بالای باریک، پنل ویرایش فقط هنگام انتخاب کارت.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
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
import type { CanvasDoc, ProjectTag, PublicUser } from '../api';
import { t, toFaDate } from '../i18n';
import { Avatar, inputCls, inputStyle } from '../ui';
import { shouldApplyRemote } from '../canvasSync';
import { useRoomSocket } from '../useRoomSocket';
import type { RoomSocketEvent } from '../useRoomSocket';

type CardData = { title: string; body: string; color: string; tags?: string[] };
type IdeaNode = Node<CardData>;

const COLORS = ['', '#8B2CFF', '#00D9FF', '#F000D8', '#315BFF'];

function IdeaNodeCard({ data, selected }: NodeProps<IdeaNode>) {
  const projectTags = useContext(TagsContext);
  const cardTags = (data.tags ?? [])
    .map((id) => projectTags.find((tg) => tg.id === id))
    .filter((tg): tg is ProjectTag => !!tg)
    .slice(0, 5);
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
          {cardTags.length ? (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {cardTags.map((tg) => (
                <span
                  key={tg.id}
                  className="rounded-full px-1.5 py-0.5 text-[9px] font-bold"
                  style={{ background: tg.color || 'var(--accent)', color: '#fff' }}
                >
                  {tg.name}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { idea: IdeaNodeCard };

/** تگ‌های پروژه برای نمایش روی کارت — فقط نمایشی؛ در سند ذخیره نمی‌شود. */
const TagsContext = createContext<ProjectTag[]>([]);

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
        ...(n.data?.tags && n.data.tags.length ? { tags: [...n.data.tags] } : {}),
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
  me,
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
  const [saveErrorCode, setSaveErrorCode] = useState<string | null>(null);
  useEffect(() => {
    if (saveState !== 'saved') return;
    const timer = window.setTimeout(() => setSaveState('idle'), 2500);
    return () => window.clearTimeout(timer);
  }, [saveState]);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [projectName, setProjectName] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [exportMenu, setExportMenu] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [remoteNotice, setRemoteNotice] = useState(false);
  const [projectTags, setProjectTags] = useState<ProjectTag[]>([]);
  const [filterTags, setFilterTags] = useState<string[]>([]);
  const [lastSavedBy, setLastSavedBy] = useState<string | null>(null);

  const nodesRef = useRef<IdeaNode[]>([]);
  const edgesRef = useRef<Edge[]>([]);
  nodesRef.current = nodes;
  edgesRef.current = edges;

  const dirtyRef = useRef(false);
  const errorRef = useRef(false);
  const savingRef = useRef(false);
  const timerRef = useRef<number | undefined>(undefined);
  const instanceRef = useRef<ReactFlowInstance<IdeaNode, Edge> | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  /** آخرین updatedAt اعمال‌شده — قاعدهٔ ضد revert گام ۶ (۲.۳ سند بررسی). */
  const lastAppliedRef = useRef('');
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const noticeTimerRef = useRef<number | undefined>(undefined);

  const flush = useCallback(async () => {
    if (savingRef.current || !dirtyRef.current) return;
    dirtyRef.current = false;
    savingRef.current = true;
    errorRef.current = false;
    setSaveState('saving');
    try {
      const res = await api.putCanvas(id, toDoc(nodesRef.current, edgesRef.current));
      if (res.canvas.updatedAt) lastAppliedRef.current = res.canvas.updatedAt;
      setUpdatedAt(res.canvas.updatedAt);
      setLastSavedBy(me.name);
      setSaveState(dirtyRef.current ? 'saving' : 'saved');
    } catch (err) {
      dirtyRef.current = true;
      errorRef.current = true;
      setSaveErrorCode(err instanceof ApiError ? err.code : 'internal');
      setSaveState('error');
    } finally {
      savingRef.current = false;
      // در حالت خطا خودکار تکرار نکن (حلقهٔ بی‌نهایت در برابر 429)؛
      // تلاش دستی با دکمهٔ retry یا تغییر بعدی کاربر دوباره امتحان می‌کند.
      if (dirtyRef.current && !errorRef.current) void flush();
    }
  }, [id, saveState, me.name]);

  const schedule = useCallback(() => {
    dirtyRef.current = true;
    if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = undefined;
      void flush();
    }, 1000);
  }, [flush]);

  // گام ۸ — باز شدن مستقیم با ?focus=<nodeId> (پرش از جستجوی پروژه)
  useEffect(() => {
    if (loading) return;
    const params = new URLSearchParams(window.location.search);
    const focusId = params.get('focus');
    if (!focusId) return;
    const node = nodes.find((n) => n.id === focusId);
    if (!node) return;
    instanceRef.current?.setCenter(node.position.x, node.position.y, { zoom: 1.1, duration: 400 });
    setSelectedId(focusId);
    params.delete('focus');
    const qs = params.toString();
    window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, nodes]);

  // بارگذاری اولیه — بدون PUT تا کاربر تغییری ندهد. اگر رویداد WS زودتر
  // رسیده باشد (lastApplied جدیدتر است) GET قدیمی‌تر اعمال نمی‌شود.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [canvasRes, projRes, tagsRes] = await Promise.all([
          api.getCanvas(id),
          api.getProject(id),
          api.listTags(id),
        ]);
        if (cancelled) return;
        const ts = canvasRes.canvas.updatedAt ?? '';
        if (ts >= lastAppliedRef.current) {
          const doc = canvasRes.canvas.doc;
          setNodes(doc.nodes.map((n) => ({ ...n, selected: false })) as IdeaNode[]);
          setEdges(doc.edges.map((e) => ({ ...e, selected: false })));
          setUpdatedAt(canvasRes.canvas.updatedAt);
          lastAppliedRef.current = ts;
          const members = projRes.project.members ?? [];
          setLastSavedBy(
            canvasRes.canvas.updatedBy
              ? members.find((m) => m.userId === canvasRes.canvas.updatedBy)?.name ?? null
              : null,
          );
        }
        setProjectName(projRes.project.name);
        setProjectTags(tagsRes.tags);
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

  /**
   * گام ۶ — اعمال سند دور (قواعد ۲.۳ سند بررسی): فقط وقتی تمیزیم و
   * updatedAt جدیدتر است؛ echo خودِ ما و رویدادهای کهنه هرگز revert نمی‌کنند.
   */
  const applyRemote = useCallback(
    (doc: CanvasDoc, remoteUpdatedAt: string | null, actorName?: string | null) => {
      if (!remoteUpdatedAt) return;
      if (!shouldApplyRemote(remoteUpdatedAt, lastAppliedRef.current, dirtyRef.current, savingRef.current)) return;
      lastAppliedRef.current = remoteUpdatedAt;
      if (actorName) setLastSavedBy(actorName);
      setNodes(doc.nodes.map((n) => ({ ...n, selected: n.id === selectedIdRef.current })) as IdeaNode[]);
      setEdges(doc.edges.map((e) => ({ ...e, selected: false })));
      setSelectedId((prev) => (prev && doc.nodes.some((n) => n.id === prev) ? prev : null));
      setUpdatedAt(remoteUpdatedAt);
      setSaveState('idle');
      // P1-2: اعلان کوتاه «به‌روزرسانی از کاربر دیگر» — فقط وقتی واقعاً سند دور اعمال شد.
      setRemoteNotice(true);
      if (noticeTimerRef.current !== undefined) window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = window.setTimeout(() => setRemoteNotice(false), 4000);
    },
    [setNodes, setEdges],
  );

  const handleRoomEvent = useCallback(
    (event: RoomSocketEvent) => {
      if (event.type === 'canvas_updated') {
        applyRemote(event.canvas.doc as CanvasDoc, event.canvas.updatedAt, event.actor?.name ?? null);
        return;
      }
      // پینگ سند بزرگ — اگر جدیدتر است و تمیزیم، GET می‌کنیم.
      if (event.updatedAt <= lastAppliedRef.current) return;
      if (dirtyRef.current || savingRef.current) return;
      void (async () => {
        try {
          const res = await api.getCanvas(id);
          applyRemote(res.canvas.doc, res.canvas.updatedAt);
        } catch {
          /* پولینگ ۳۰ ثانیه بعدی جبران می‌کند */
        }
      })();
    },
    [applyRemote, id],
  );

  const { live, online } = useRoomSocket(id, handleRoomEvent);

  const refreshRemote = useCallback(() => {
    if (dirtyRef.current || savingRef.current || loading) return;
    void (async () => {
      try {
        const res = await api.getCanvas(id);
        applyRemote(res.canvas.doc, res.canvas.updatedAt);
      } catch {
        /* پولینگ بعدی جبران می‌کند */
      }
    })();
  }, [id, applyRemote, loading]);

  // P1-1: پس از هر اتصال/اتصال مجدد WS یک GET — پنجرهٔ کور بین GET اولیه و
  // onopen به صفر می‌رود؛ قواعد lastApplied جلوی اعمال تکراری/قدیمی را می‌گیرد.
  useEffect(() => {
    if (live) refreshRemote();
  }, [live, refreshRemote]);

  // P1-4: شبکه ایمنی هر ۳۰ ثانیه — در تب مخفی متوقف و هنگام بازگشت تازه می‌شود.
  useEffect(() => {
    let paused = document.hidden;
    const timer = window.setInterval(() => {
      if (!paused) refreshRemote();
    }, 30000);
    const onVisibility = () => {
      paused = document.hidden;
      if (!paused) refreshRemote();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refreshRemote]);

  useEffect(() => () => {
    if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
    if (noticeTimerRef.current !== undefined) window.clearTimeout(noticeTimerRef.current);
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

  // فیلتر تگ — فقط نما (hidden)؛ در سند ذخیره نمی‌شود و PUT نمی‌دهد.
  const rfNodes = useMemo(() => {
    if (filterTags.length === 0) return nodes;
    return nodes.map((n) => ({
      ...n,
      data: { ...n.data },
      hidden: !(n.data?.tags ?? []).some((tg) => filterTags.includes(tg)),
    }));
  }, [nodes, filterTags]);

  const selectedNode = selectedId ? nodes.find((n) => n.id === selectedId) ?? null : null;

  const patchData = useCallback(
    (patch: Partial<CardData>) => {
      if (!selectedId) return;
      setNodes((nds) => nds.map((n) => (n.id === selectedId ? { ...n, data: { ...n.data, ...patch } } : n)));
      schedule();
    },
    [selectedId, schedule],
  );

  const toggleTag = useCallback(
    (tagId: string) => {
      if (!selectedId) return;
      setNodes((nds) =>
        nds.map((n) => {
          if (n.id !== selectedId) return n;
          const cur = n.data?.tags ?? [];
          const next = cur.includes(tagId) ? cur.filter((t) => t !== tagId) : [...cur, tagId].slice(0, 5);
          return { ...n, data: { ...n.data, tags: next } };
        }),
      );
      schedule();
    },
    [selectedId, schedule, setNodes],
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

  // P1-3: بستن منوی خروجی با Escape.
  useEffect(() => {
    if (!exportMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenu(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [exportMenu]);

  /**
   * گام ۶ — خروجی PNG/PDF (ایدهٔ کاربر): fitView تا کل محتوا در قاب بیاید،
   * بعد عکس از ناحیهٔ نقاشی (بدون کنترل‌ها/minimap/پنل) و ساخت فایل سمت
   * مرورگر با import تنبل — صفر هزینهٔ باندل تا کلیک.
   */
  const exportImage = useCallback(
    async (format: 'png' | 'pdf') => {
      if (exporting || loading || nodesRef.current.length === 0) return;
      setExporting(true);
      setExportError(null);
      const target = wrapperRef.current;
      try {
        if (!target) throw new Error('no-target');
        await instanceRef.current?.fitView({ padding: 0.2, duration: 0 });
        // صبر کوتاه تا رندر viewport و فونت‌ها آماده شوند.
        await new Promise((r) => window.setTimeout(r, 320));
        if (document.fonts) await document.fonts.ready;
        target.classList.add('is-exporting');
        void target.offsetWidth; // اعمال فوری CSS پنهان‌سازی قبل از کپی DOM
        try {
          const { toPng } = await import('html-to-image');
          const rect = target.getBoundingClientRect();
          const pixelRatio = Math.max(1, Math.min(2, 8192 / Math.max(rect.width, rect.height)));
          const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#ffffff';
          let dataUrl: string;
          try {
            dataUrl = await toPng(target, { pixelRatio, backgroundColor: bg });
          } catch {
            // P2-3: یک بار با کیفیت پایین‌تر قبل از تسلیم
            dataUrl = await toPng(target, { pixelRatio: 1, backgroundColor: bg });
          }
          const base =
            (projectName || t.canvas.title).replace(/[\\/:*?"<>|]+/g, '').trim() || 'canvas';
          if (format === 'png') {
            const a = document.createElement('a');
            a.href = dataUrl;
            a.download = `${base}.png`;
            a.click();
          } else {
            const { jsPDF } = await import('jspdf');
            const w = Math.max(1, rect.width);
            const h = Math.max(1, rect.height);
            const pageW = Math.max(w, h);
            const pageH = Math.min(w, h);
            const scale = Math.min(pageW / w, pageH / h);
            const pdf = new jsPDF({
              orientation: 'landscape',
              unit: 'px',
              format: [pageW, pageH],
              hotfixes: ['px_scaling'],
            });
            pdf.addImage(dataUrl, 'PNG', (pageW - w * scale) / 2, (pageH - h * scale) / 2, w * scale, h * scale);
            pdf.save(`${base}.pdf`);
          }
        } finally {
          target.classList.remove('is-exporting');
        }
      } catch {
        setExportError(t.canvas.exportError);
        window.setTimeout(() => setExportError(null), 4000);
      } finally {
        setExporting(false);
        setExportMenu(false);
      }
    },
    [exporting, loading, projectName],
  );

  if (loadError) {
    return (
      <section className="glass mt-10 px-8 py-12 text-center">
        <h1 className="text-xl font-bold">{loadError === 'not_found' ? t.apiErrors.not_found : t.apiErrors.internal}</h1>
        <a href={`/projects/${id}`} className="mt-6 inline-block font-bold" style={{ color: 'var(--accent-2-ink)' }}>
          {t.canvas.backToProject}
        </a>
      </section>
    );
  }

  const saveChip =
    saveState === 'error' ? (
      <span className="flex items-center gap-2 text-xs font-bold" style={{ color: 'var(--accent-3-ink)' }}>
        {saveErrorCode === 'rate_limited' ? t.apiErrors.rate_limited : t.canvas.saveError}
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
      <span className="text-xs font-bold" style={{ color: 'var(--accent-2-ink)' }}>
        ✓ {t.canvas.saved}
        {lastSavedBy ? ` — ${lastSavedBy}` : ''}
      </span>
    ) : updatedAt ? (
      <span className="hidden text-[11px] sm:inline" style={{ color: 'var(--muted)' }}>
        {t.canvas.updatedAt}: {toFaDate(new Date(updatedAt))}
        {lastSavedBy ? ` — ${lastSavedBy}` : ''}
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
        {remoteNotice ? (
          <span className="glass-pill rounded-full px-3 py-1 text-[11px] font-bold" style={{ color: 'var(--accent-2-ink)' }}>
            ⇄ {t.canvas.remoteUpdated}
          </span>
        ) : null}
        {/* وضعیت اتصال زنده — چت و بوم هر دو از همان RoomSocket */}
        <span className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--muted)' }}>
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-full"
            style={{ background: live ? 'var(--accent-2)' : 'var(--muted)', boxShadow: live ? '0 0 8px var(--accent-2)' : undefined }}
          />
          {live ? t.chat.onlineNow : t.common.connecting}
        </span>
        {/* presence — از hello/presence همان اتصال WS بوم (گام ۶) */}
        {online.map((u) => (
          <span key={u.userId} className="relative inline-block" title={u.name}>
            <Avatar
              userId={u.userId}
              name={u.name}
              hasAvatar={u.hasAvatar}
              avatarUpdatedAt={u.avatarUpdatedAt}
              className="h-6 w-6 text-[9px]"
            />
            <span
              className="absolute -bottom-0.5 -left-0.5 h-2 w-2 rounded-full"
              style={{ background: 'var(--accent-2)', border: '1px solid var(--glass-bg)' }}
            />
          </span>
        ))}
        <button type="button" onClick={fitView} className="glass-pill rounded-full px-4 py-2 text-sm font-bold transition hover:opacity-80">
          ⤢ {t.canvas.fitView}
        </button>
        {/* خروجی PNG/PDF — منوی کوچک شیشه‌ای؛ روی بوم خالی غیرفعال */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setExportMenu((v) => !v)}
            disabled={nodes.length === 0 || loading || exporting}
            className="glass-pill rounded-full px-4 py-2 text-sm font-bold transition hover:opacity-80 disabled:opacity-40"
            title={nodes.length === 0 ? t.canvas.exportEmpty : undefined}
            aria-haspopup="menu"
            aria-expanded={exportMenu}
          >
            ⇩ {exporting ? t.canvas.exporting : t.canvas.export}
          </button>
          {exportMenu && !exporting ? (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setExportMenu(false)} />
              <div
                role="menu"
                aria-label={t.canvas.export}
                className="glass absolute right-0 top-full z-50 mt-2 w-44 rounded-2xl p-1.5"
                style={{ background: 'color-mix(in srgb, var(--bg) 90%, transparent)' }}
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void exportImage('png')}
                  className="w-full rounded-xl px-3 py-2 text-start text-sm font-bold transition hover:opacity-80"
                >
                  🖼 {t.canvas.exportPng}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void exportImage('pdf')}
                  className="w-full rounded-xl px-3 py-2 text-start text-sm font-bold transition hover:opacity-80"
                >
                  📄 {t.canvas.exportPdf}
                </button>
              </div>
            </>
          ) : null}
        </div>
        {exportError ? (
          <span className="text-[11px] font-bold" style={{ color: 'var(--accent-3-ink)' }}>
            {exportError}
          </span>
        ) : null}
        <button
          type="button"
          onClick={addAtCenter}
          className="rounded-full px-5 py-2 text-sm font-bold text-white transition hover:opacity-90"
          style={{ background: 'linear-gradient(135deg, var(--accent), var(--accent-2))' }}
        >
          {t.canvas.addCard}
        </button>
      </div>
      {projectTags.length > 0 ? (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold" style={{ color: 'var(--muted)' }}>
            {t.canvas.filter}:
          </span>
          <button
            type="button"
            onClick={() => setFilterTags([])}
            className="rounded-full px-3 py-1 text-[11px] font-bold transition hover:opacity-80"
            style={
              filterTags.length === 0
                ? { background: 'linear-gradient(135deg, var(--accent), var(--accent-2))', color: '#fff' }
                : { ...inputStyle, color: 'var(--muted)' }
            }
          >
            {t.canvas.filterAll}
          </button>
          {projectTags.map((tg) => {
            const active = filterTags.includes(tg.id);
            return (
              <button
                key={tg.id}
                type="button"
                onClick={() =>
                  setFilterTags((prev) => (prev.includes(tg.id) ? prev.filter((x) => x !== tg.id) : [...prev, tg.id]))
                }
                className="flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold transition hover:opacity-80"
                style={
                  active
                    ? { background: tg.color || 'var(--accent)', color: '#fff' }
                    : { ...inputStyle, color: 'var(--muted)' }
                }
              >
                <span className="h-2 w-2 rounded-full" style={{ background: tg.color || 'var(--accent)' }} />
                {tg.name}
              </button>
            );
          })}
        </div>
      ) : null}
      <p className="mb-3 text-xs" style={{ color: 'var(--muted)' }}>
        {t.canvas.hint}
      </p>

      {/* بوم تمام‌ارتفاع با حاشیه شیشه‌ای — فضای باز و سخاوتمندانه */}
      <div
        ref={wrapperRef}
        className="glass relative h-[calc(100dvh-15rem)] min-h-[480px] overflow-hidden !rounded-3xl"
        onDoubleClick={onDoubleClick}
      >
        <TagsContext.Provider value={projectTags}>
        <ReactFlow
          nodes={rfNodes}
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
        </TagsContext.Provider>

        {loading ? (
          <div className="absolute inset-0 grid place-items-center" style={{ background: 'color-mix(in srgb, var(--bg) 55%, transparent)' }}>
            <p style={{ color: 'var(--muted)' }}>{t.common.loading}</p>
          </div>
        ) : null}

        {/* پنل ویرایش — فقط هنگام انتخاب کارت، شناور و کم‌حجم */}
        {selectedNode && !loading ? (
          <div className="glass export-hide absolute left-3 top-3 z-10 w-[min(20rem,calc(100%-1.5rem))] rounded-3xl p-4" style={{ background: 'color-mix(in srgb, var(--bg) 82%, transparent)' }}>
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
            <div className="mb-4">
              <span className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--muted)' }}>
                {t.canvas.tags}
              </span>
              {projectTags.length === 0 ? (
                <p className="text-[11px]" style={{ color: 'var(--muted)' }}>
                  {t.canvas.noTags}
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {projectTags.map((tg) => {
                    const active = (selectedNode.data?.tags ?? []).includes(tg.id);
                    return (
                      <button
                        key={tg.id}
                        type="button"
                        onClick={() => toggleTag(tg.id)}
                        className="rounded-full px-2.5 py-1 text-[11px] font-bold transition hover:opacity-80"
                        style={{
                          background: active
                            ? tg.color || 'var(--accent)'
                            : 'color-mix(in srgb, var(--glass-bg) 80%, transparent)',
                          color: active ? '#fff' : 'var(--muted)',
                          border: `1px solid ${active ? 'transparent' : 'var(--glass-border)'}`,
                        }}
                      >
                        {tg.name}
                      </button>
                    );
                  })}
                </div>
              )}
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
