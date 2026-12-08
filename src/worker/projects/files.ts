/**
 * فایل‌های MD هر فاز (گام ۴): آپلود (حداکثر ۱MB در D1)، دانلود، حذف و
 * خروجی یک‌جای MD هر فاز برای انتقال به هوش مصنوعی.
 */
import { Hono } from 'hono';
import type { AppEnv } from '../types';
import type { Db, PhaseRow } from '../db/access';
import {
  createPhaseFileRow,
  deletePhaseFileRow,
  getPhaseFileRow,
  getPhaseRow,
  listMessages,
  listPhaseFiles,
  listPhaseFilesWithContent,
  listPhaseTags,
} from '../db/access';
import { apiError, requireAuth } from '../auth/middleware';
import { fileDto, projectContext } from './guard';

export const filesRoutes = new Hono<AppEnv>();
filesRoutes.use('*', requireAuth);

const MAX_FILE_BYTES = 1024 * 1024;

function sanitizeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file.md';
  return base.replace(/[\\/:*?"<>|\r\n]+/g, '-').slice(0, 200) || 'file.md';
}

function attachmentResponse(body: BodyInit, filenameBase: string, contentType: string): Response {
  const safe = filenameBase.replace(/[\\/:*?"<>|\r\n]+/g, '-').trim() || 'export';
  const encoded = encodeURIComponent(`${safe}.md`);
  return new Response(body, {
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="export.md"; filename*=UTF-8''${encoded}`,
    },
  });
}

filesRoutes.post('/:id/phases/:phaseId/files', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const user = c.get('user');
  const phaseId = c.req.param('phaseId') ?? '';
  const phase = await getPhaseRow(c.env.DB, phaseId);
  if (!phase || phase.project_id !== ctx.project.id) return apiError(c, 404, 'not_found');
  let file: File | null = null;
  try {
    const form = await c.req.formData();
    const value: unknown = form.get('file');
    if (value && typeof value === 'object' && 'arrayBuffer' in (value as Record<string, unknown>)) {
      file = value as File;
    }
  } catch {
    return apiError(c, 400, 'invalid_file');
  }
  if (!file) return apiError(c, 400, 'invalid_file');
  const isMd = /\.md$/i.test(file.name) || file.type === 'text/markdown';
  if (!isMd) return apiError(c, 400, 'invalid_file');
  if (file.size > MAX_FILE_BYTES) return apiError(c, 413, 'file_too_large');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const row = {
    id: crypto.randomUUID(),
    phase_id: phase.id,
    project_id: ctx.project.id,
    name: sanitizeFilename(file.name),
    size: bytes.length,
    content: bytes,
    uploaded_by: user.id,
    created_at: new Date().toISOString(),
  };
  await createPhaseFileRow(c.env.DB, row);
  return c.json(
    {
      ok: true,
      file: {
        id: row.id,
        phaseId: row.phase_id,
        name: row.name,
        size: row.size,
        uploadedBy: row.uploaded_by,
        uploadedByName: user.name,
        createdAt: row.created_at,
      },
    },
    201,
  );
});

filesRoutes.get('/:id/phases/:phaseId/files', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const phaseId = c.req.param('phaseId') ?? '';
  const phase = await getPhaseRow(c.env.DB, phaseId);
  if (!phase || phase.project_id !== ctx.project.id) return apiError(c, 404, 'not_found');
  const files = await listPhaseFiles(c.env.DB, phase.id);
  return c.json({ ok: true, files: files.map(fileDto) });
});

filesRoutes.get('/:id/phases/:phaseId/files/:fileId/download', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const phaseId = c.req.param('phaseId') ?? '';
  const phase = await getPhaseRow(c.env.DB, phaseId);
  if (!phase || phase.project_id !== ctx.project.id) return apiError(c, 404, 'not_found');
  const file = await getPhaseFileRow(c.env.DB, c.req.param('fileId') ?? '');
  if (!file || file.phase_id !== phase.id) return apiError(c, 404, 'not_found');
  const bytes = file.content instanceof Uint8Array ? file.content : new Uint8Array(file.content as ArrayBuffer);
  const base = file.name.replace(/\.md$/i, '');
  return attachmentResponse(bytes as BodyInit, base, 'text/markdown; charset=utf-8');
});

filesRoutes.delete('/:id/phases/:phaseId/files/:fileId', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const user = c.get('user');
  const phaseId = c.req.param('phaseId') ?? '';
  const phase = await getPhaseRow(c.env.DB, phaseId);
  if (!phase || phase.project_id !== ctx.project.id) return apiError(c, 404, 'not_found');
  const file = await getPhaseFileRow(c.env.DB, c.req.param('fileId') ?? '');
  if (!file || file.phase_id !== phase.id) return apiError(c, 404, 'not_found');
  if (file.uploaded_by !== user.id && !ctx.canManage) return apiError(c, 403, 'forbidden');
  await deletePhaseFileRow(c.env.DB, file.id);
  return c.json({ ok: true });
});

const STATUS_LABELS: Record<string, string> = {
  planned: 'شروع نشده',
  active: 'در حال انجام',
  done: 'انجام شده',
};

/**
 * متن کامل خروجی MD یک فاز — هم برای دانلود تک‌فاز و هم برای خروجی کل پروژه.
 * ممیزی PERF-UX (P-7): محتوای همهٔ فایل‌ها در یک کوئری به‌جای N+1.
 */
export async function buildPhaseMarkdown(
  db: Db,
  project: { id: string; name: string },
  phase: PhaseRow,
): Promise<string> {
  const tagRows = await listPhaseTags(db, project.id);
  const tags = tagRows.filter((t) => t.phase_id === phase.id).map((t) => t.name);
  let links: { title: string; url: string }[] = [];
  try {
    const parsed: unknown = JSON.parse(phase.links_json);
    if (Array.isArray(parsed)) links = parsed as { title: string; url: string }[];
  } catch {
    links = [];
  }
  const fileRows = await listPhaseFilesWithContent(db, phase.id);
  const messages = await listMessages(db, project.id, phase.id, null, null, 500);
  const decoder = new TextDecoder('utf-8');

  const lines: string[] = [
    `# ${project.name} — فاز: ${phase.title}`,
    '',
    `- وضعیت: ${STATUS_LABELS[phase.status] ?? phase.status}`,
    `- مدت پیش‌بینی اجرا: ${phase.estimated_days !== null ? `${phase.estimated_days} روز` : '-'}`,
    `- ایجادشده توسط: ${phase.created_by}`,
    '',
    '## اهداف فاز',
    phase.goals || '-',
    '',
    '## تگ‌ها',
    tags.length ? tags.map((t) => `#${t}`).join(' ') : '-',
    '',
    '## لینک‌های خارجی',
    ...(links.length ? links.map((l) => `- [${l.title}](${l.url})`) : ['-']),
    '',
    '## فایل‌های پیوست (MD)',
  ];
  for (const full of fileRows) {
    lines.push('', `### ${full.name}`, '');
    const bytes = full.content instanceof Uint8Array ? full.content : new Uint8Array(full.content as ArrayBuffer);
    lines.push(decoder.decode(bytes));
  }
  lines.push('', '## گفت‌وگوی فاز', '');
  if (messages.length === 0) lines.push('- (پیامی ثبت نشده است)');
  for (const m of messages) {
    lines.push(m.deleted_at ? `- ${m.created_at} ${m.user_name}: (پیام حذف شده است)` : `- ${m.created_at} ${m.user_name}: ${m.body}`);
  }
  lines.push('');
  return lines.join('\n');
}

filesRoutes.get('/:id/phases/:phaseId/export.md', async (c) => {
  const ctx = await projectContext(c, c.req.param('id') ?? '');
  if (!ctx) return apiError(c, 404, 'not_found');
  const phaseId = c.req.param('phaseId') ?? '';
  const phase = await getPhaseRow(c.env.DB, phaseId);
  if (!phase || phase.project_id !== ctx.project.id) return apiError(c, 404, 'not_found');
  const md = await buildPhaseMarkdown(c.env.DB, ctx.project, phase);
  return attachmentResponse(md, `phase-${phase.title}`, 'text/markdown; charset=utf-8');
});
