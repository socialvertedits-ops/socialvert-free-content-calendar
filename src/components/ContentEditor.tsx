import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Copy, Trash2 } from 'lucide-react';
import { FORMATS, LIMITS, PLATFORMS, STATUSES } from '../constants';
import { isDateKey, isTimeValue, todayKey } from '../lib/dates';
import { useStore, useWorkspace } from '../state/store';
import type { EntryDraft, FormatId, PlatformId, StatusId } from '../types';
import { Button, ConfirmDialog, Field, Modal, useToast } from './ui';

type EditorRequest =
  | { mode: 'create'; defaults: Partial<EntryDraft>; fromIdeaId: string | null }
  | { mode: 'edit'; id: string };

interface EditorApi {
  /** Open a blank editor, optionally pre-filled (e.g. with a date or an idea). */
  create(defaults?: Partial<EntryDraft>, options?: { fromIdeaId?: string }): void;
  edit(id: string): void;
}

const EditorContext = createContext<EditorApi | null>(null);

export function useEditor(): EditorApi {
  const api = useContext(EditorContext);
  if (!api) throw new Error('useEditor must be used inside <ContentEditorProvider>');
  return api;
}

export function ContentEditorProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<EditorRequest | null>(null);

  const api = useMemo<EditorApi>(
    () => ({
      create: (defaults = {}, options = {}) =>
        setRequest({ mode: 'create', defaults, fromIdeaId: options.fromIdeaId ?? null }),
      edit: (id) => setRequest({ mode: 'edit', id }),
    }),
    [],
  );

  const close = useCallback(() => setRequest(null), []);

  return (
    <EditorContext.Provider value={api}>
      {children}
      {request && <ContentModal request={request} onClose={close} />}
    </EditorContext.Provider>
  );
}

interface FormState {
  title: string;
  platform: PlatformId;
  format: FormatId;
  date: string;
  time: string;
  status: StatusId;
  caption: string;
  hashtags: string;
  notes: string;
  links: string;
  pillarId: string;
  campaignId: string;
}

/** Accepts "example.com/post" as well as full URLs; rejects anything that is not http(s). */
function parseLinks(text: string): { links: string[]; error?: string } {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length > LIMITS.links) return { links: [], error: `Add up to ${LIMITS.links} links.` };
  const links: string[] = [];
  for (const line of lines) {
    const candidate = /^[a-z][a-z0-9+.-]*:/i.test(line) ? line : `https://${line}`;
    try {
      const url = new URL(candidate);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('scheme');
      if (!url.hostname.includes('.') || /\s/.test(line)) throw new Error('host');
      links.push(url.toString().slice(0, LIMITS.linkLength));
    } catch {
      return { links: [], error: `"${line.slice(0, 40)}" doesn't look like a web link.` };
    }
  }
  return { links };
}

function ContentModal({ request, onClose }: { request: EditorRequest; onClose(): void }) {
  const workspace = useWorkspace();
  const { actions } = useStore();
  const toast = useToast();

  const existing = request.mode === 'edit' ? workspace.entries.find((e) => e.id === request.id) : undefined;

  const [form, setForm] = useState<FormState>(() => {
    const base: Partial<EntryDraft> = existing ?? (request.mode === 'create' ? request.defaults : {});
    return {
      title: base.title ?? '',
      platform: base.platform ?? workspace.profile.primaryPlatform,
      format: base.format ?? 'reel',
      date: base.date ?? todayKey(),
      time: base.time ?? '',
      status: base.status ?? 'idea',
      caption: base.caption ?? '',
      hashtags: base.hashtags ?? '',
      notes: base.notes ?? '',
      links: (base.links ?? []).join('\n'),
      pillarId: base.pillarId ?? '',
      campaignId: base.campaignId ?? '',
    };
  });
  const [errors, setErrors] = useState<{ title?: string; date?: string; time?: string; links?: string }>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  // The entry was removed elsewhere (another tab): nothing left to edit.
  const missing = request.mode === 'edit' && !existing;
  useEffect(() => {
    if (missing) onClose();
  }, [missing, onClose]);
  if (missing) return null;

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const nextErrors: typeof errors = {};
    const title = form.title.trim();
    if (!title) nextErrors.title = 'Give this content a title.';
    if (!isDateKey(form.date)) nextErrors.date = 'Choose a publishing date.';
    if (form.time && !isTimeValue(form.time)) nextErrors.time = 'Enter a valid time.';
    const parsed = parseLinks(form.links);
    if (parsed.error) nextErrors.links = parsed.error;
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const draft: EntryDraft = {
      title,
      platform: form.platform,
      format: form.format,
      date: form.date,
      time: form.time,
      status: form.status,
      caption: form.caption.trim(),
      hashtags: form.hashtags.trim(),
      notes: form.notes.trim(),
      links: parsed.links,
      pillarId: form.pillarId || null,
      campaignId: form.campaignId || null,
    };

    if (request.mode === 'edit') {
      actions.updateEntry(request.id, draft);
      toast('Changes saved');
    } else {
      actions.addEntry(draft);
      if (request.fromIdeaId) actions.deleteIdea(request.fromIdeaId);
      toast('Added to your calendar');
    }
    onClose();
  };

  const isEdit = request.mode === 'edit';

  return (
    <>
      <Modal
        open
        as="form"
        onSubmit={submit}
        onClose={onClose}
        size="lg"
        title={isEdit ? 'Edit content' : 'Add content'}
        description={isEdit ? undefined : 'Plan a post. You can change every detail later.'}
        footer={
          <>
            {isEdit && (
              <>
                <Button
                  variant="dangerGhost"
                  icon={Trash2}
                  onClick={() => setConfirmDelete(true)}
                  aria-label="Delete content"
                >
                  <span className="hidden sm:inline">Delete</span>
                </Button>
                <Button
                  variant="ghost"
                  icon={Copy}
                  aria-label="Duplicate content"
                  onClick={() => {
                    actions.duplicateEntry(request.id);
                    toast('Duplicated');
                    onClose();
                  }}
                >
                  <span className="hidden sm:inline">Duplicate</span>
                </Button>
              </>
            )}
            <Button variant="ghost" onClick={onClose} className="ml-auto">
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              {isEdit ? 'Save changes' : 'Add to calendar'}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-6 gap-x-4 gap-y-5">
          <Field label="Content title" htmlFor="entry-title" error={errors.title} className="col-span-6">
            <input
              id="entry-title"
              data-autofocus
              className="field-control"
              value={form.title}
              maxLength={LIMITS.title}
              onChange={(e) => set('title', e.target.value)}
              placeholder="e.g. 3 mistakes new founders make"
              aria-invalid={Boolean(errors.title)}
              aria-describedby={errors.title ? 'entry-title-error' : undefined}
              autoComplete="off"
            />
          </Field>

          <Field label="Social platform" htmlFor="entry-platform" className="col-span-6 sm:col-span-3">
            <select
              id="entry-platform"
              className="field-control"
              value={form.platform}
              onChange={(e) => set('platform', e.target.value as PlatformId)}
            >
              {PLATFORMS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Content format" htmlFor="entry-format" className="col-span-6 sm:col-span-3">
            <select
              id="entry-format"
              className="field-control"
              value={form.format}
              onChange={(e) => set('format', e.target.value as FormatId)}
            >
              {FORMATS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Publishing date" htmlFor="entry-date" error={errors.date} className="col-span-3 sm:col-span-2">
            <input
              id="entry-date"
              type="date"
              className="field-control"
              value={form.date}
              onChange={(e) => set('date', e.target.value)}
              aria-invalid={Boolean(errors.date)}
            />
          </Field>

          <Field
            label="Publishing time"
            htmlFor="entry-time"
            error={errors.time}
            optional
            className="col-span-3 sm:col-span-2"
          >
            <input
              id="entry-time"
              type="time"
              className="field-control"
              value={form.time}
              onChange={(e) => set('time', e.target.value)}
              aria-invalid={Boolean(errors.time)}
            />
          </Field>

          <Field label="Publishing status" htmlFor="entry-status" className="col-span-6 sm:col-span-2">
            <select
              id="entry-status"
              className="field-control"
              value={form.status}
              onChange={(e) => set('status', e.target.value as StatusId)}
            >
              {STATUSES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </Field>

          <Field
            label="Caption"
            htmlFor="entry-caption"
            optional
            hint={`${form.caption.length.toLocaleString()} / ${LIMITS.caption.toLocaleString()}`}
            className="col-span-6"
          >
            <textarea
              id="entry-caption"
              className="field-control min-h-28 resize-y"
              value={form.caption}
              maxLength={LIMITS.caption}
              onChange={(e) => set('caption', e.target.value)}
              placeholder="Write the caption for this post"
            />
          </Field>

          <Field label="Hashtags" htmlFor="entry-hashtags" optional className="col-span-6">
            <textarea
              id="entry-hashtags"
              className="field-control min-h-16 resize-y"
              value={form.hashtags}
              maxLength={LIMITS.hashtags}
              onChange={(e) => set('hashtags', e.target.value)}
              placeholder="#contentmarketing #smallbusiness"
            />
          </Field>

          <Field label="Creative notes" htmlFor="entry-notes" optional className="col-span-6">
            <textarea
              id="entry-notes"
              className="field-control min-h-24 resize-y"
              value={form.notes}
              maxLength={LIMITS.notes}
              onChange={(e) => set('notes', e.target.value)}
              placeholder="Hook, shot list, visual direction, who is filming…"
            />
          </Field>

          <Field
            label="Reference links"
            htmlFor="entry-links"
            optional
            hint="One per line"
            error={errors.links}
            className="col-span-6"
          >
            <textarea
              id="entry-links"
              className="field-control min-h-16 resize-y"
              value={form.links}
              onChange={(e) => set('links', e.target.value)}
              placeholder="https://…"
              inputMode="url"
              autoCapitalize="off"
              spellCheck={false}
              aria-invalid={Boolean(errors.links)}
            />
          </Field>

          {workspace.pillars.length > 0 && (
            <Field label="Content pillar" htmlFor="entry-pillar" optional className="col-span-6 sm:col-span-3">
              <select
                id="entry-pillar"
                className="field-control"
                value={form.pillarId}
                onChange={(e) => set('pillarId', e.target.value)}
              >
                <option value="">No pillar</option>
                {workspace.pillars.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
          )}

          {workspace.campaigns.length > 0 && (
            <Field label="Campaign" htmlFor="entry-campaign" optional className="col-span-6 sm:col-span-3">
              <select
                id="entry-campaign"
                className="field-control"
                value={form.campaignId}
                onChange={(e) => set('campaignId', e.target.value)}
              >
                <option value="">No campaign</option>
                {workspace.campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this content?"
        message={
          <>
            <strong className="text-ink-900">{form.title || 'This item'}</strong> will be removed from your
            calendar. This can't be undone.
          </>
        }
        confirmLabel="Delete"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          if (request.mode === 'edit') actions.deleteEntry(request.id);
          toast('Deleted');
          onClose();
        }}
      />
    </>
  );
}
