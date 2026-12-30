import { useState } from 'react';
import { CalendarPlus, Lightbulb, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEditor } from '../components/ContentEditor';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  IconButton,
  Modal,
  PageHeader,
  PlatformChip,
  useToast,
} from '../components/ui';
import { FORMATS, LIMITS, PLATFORMS, formatLabel } from '../constants';
import { todayKey } from '../lib/dates';
import { useStore, useWorkspace } from '../state/store';
import type { FormatId, Idea, IdeaDraft, PlatformId } from '../types';

const EMPTY: IdeaDraft = { title: '', notes: '', platform: null, format: null, pillarId: null };

export function Ideas() {
  const workspace = useWorkspace();
  const { actions } = useStore();
  const editor = useEditor();
  const toast = useToast();
  const [editing, setEditing] = useState<{ id: string | null; draft: IdeaDraft } | null>(null);
  const [error, setError] = useState('');
  const [pendingDelete, setPendingDelete] = useState<Idea | null>(null);

  const pillarName = (id: string | null) => workspace.pillars.find((p) => p.id === id);

  const open = (idea?: Idea) => {
    setError('');
    setEditing(
      idea
        ? {
            id: idea.id,
            draft: {
              title: idea.title,
              notes: idea.notes,
              platform: idea.platform,
              format: idea.format,
              pillarId: idea.pillarId,
            },
          }
        : { id: null, draft: EMPTY },
    );
  };

  const patch = (changes: Partial<IdeaDraft>) =>
    setEditing((e) => (e ? { ...e, draft: { ...e.draft, ...changes } } : e));

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const title = editing.draft.title.trim();
    if (!title) {
      setError('Give the idea a short title.');
      return;
    }
    const draft = { ...editing.draft, title, notes: editing.draft.notes.trim() };
    if (editing.id) actions.updateIdea(editing.id, draft);
    else actions.addIdea(draft);
    toast(editing.id ? 'Idea updated' : 'Idea saved');
    setEditing(null);
  };

  const schedule = (idea: Idea) =>
    editor.create(
      {
        title: idea.title,
        notes: idea.notes,
        date: todayKey(),
        status: 'idea',
        pillarId: idea.pillarId,
        ...(idea.platform ? { platform: idea.platform } : {}),
        ...(idea.format ? { format: idea.format } : {}),
      },
      { fromIdeaId: idea.id },
    );

  return (
    <>
      <PageHeader
        title="Content Ideas"
        subtitle="Capture ideas as they come. Schedule them when you're ready."
        actions={
          <Button variant="primary" icon={Plus} onClick={() => open()}>
            New idea
          </Button>
        }
      />

      {workspace.ideas.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={Lightbulb}
            title="No ideas yet"
            message="Jot down hooks, topics and formats you want to try. They wait here until you put them on the calendar."
            action={
              <Button variant="primary" icon={Plus} onClick={() => open()}>
                Add your first idea
              </Button>
            }
          />
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="idea-list">
          {workspace.ideas.map((idea) => {
            const pillar = pillarName(idea.pillarId);
            return (
              <li key={idea.id} className="card flex flex-col p-4">
                <h3 className="text-[15px] leading-snug font-bold break-words">{idea.title}</h3>
                {idea.notes && (
                  <p className="mt-1.5 line-clamp-4 text-sm leading-relaxed break-words whitespace-pre-line text-ink-600">
                    {idea.notes}
                  </p>
                )}
                {(idea.platform || idea.format || pillar) && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {idea.platform && <PlatformChip platform={idea.platform} />}
                    {idea.format && (
                      <span className="rounded-full bg-ink-100 px-2 py-0.5 text-[11px] font-medium text-ink-600">
                        {formatLabel(idea.format)}
                      </span>
                    )}
                    {pillar && (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-ink-100 px-2 py-0.5 text-[11px] font-medium text-ink-700">
                        <span className="size-2 rounded-full" style={{ backgroundColor: pillar.color }} />
                        {pillar.name}
                      </span>
                    )}
                  </div>
                )}
                <div className="mt-auto flex items-center gap-1 pt-4">
                  <Button size="sm" icon={CalendarPlus} onClick={() => schedule(idea)}>
                    Schedule
                  </Button>
                  <IconButton
                    icon={Pencil}
                    label={`Edit idea ${idea.title}`}
                    onClick={() => open(idea)}
                    className="ml-auto"
                  />
                  <IconButton
                    icon={Trash2}
                    label={`Delete idea ${idea.title}`}
                    tone="danger"
                    onClick={() => setPendingDelete(idea)}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Modal
        open={editing !== null}
        as="form"
        onSubmit={save}
        onClose={() => setEditing(null)}
        title={editing?.id ? 'Edit idea' : 'New idea'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)} className="ml-auto">
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              {editing?.id ? 'Save changes' : 'Save idea'}
            </Button>
          </>
        }
      >
        {editing && (
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Idea" htmlFor="idea-title" error={error} className="sm:col-span-2">
              <input
                id="idea-title"
                data-autofocus
                className="field-control"
                value={editing.draft.title}
                maxLength={LIMITS.title}
                onChange={(e) => {
                  setError('');
                  patch({ title: e.target.value });
                }}
                placeholder="e.g. Behind the scenes of a client shoot"
                aria-invalid={Boolean(error)}
                autoComplete="off"
              />
            </Field>
            <Field label="Notes" htmlFor="idea-notes" optional className="sm:col-span-2">
              <textarea
                id="idea-notes"
                className="field-control min-h-28 resize-y"
                value={editing.draft.notes}
                maxLength={LIMITS.notes}
                onChange={(e) => patch({ notes: e.target.value })}
                placeholder="Hook, angle, references…"
              />
            </Field>
            <Field label="Platform" htmlFor="idea-platform" optional>
              <select
                id="idea-platform"
                className="field-control"
                value={editing.draft.platform ?? ''}
                onChange={(e) => patch({ platform: (e.target.value || null) as PlatformId | null })}
              >
                <option value="">Not decided</option>
                {PLATFORMS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Format" htmlFor="idea-format" optional>
              <select
                id="idea-format"
                className="field-control"
                value={editing.draft.format ?? ''}
                onChange={(e) => patch({ format: (e.target.value || null) as FormatId | null })}
              >
                <option value="">Not decided</option>
                {FORMATS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </Field>
            {workspace.pillars.length > 0 && (
              <Field label="Content pillar" htmlFor="idea-pillar" optional className="sm:col-span-2">
                <select
                  id="idea-pillar"
                  className="field-control"
                  value={editing.draft.pillarId ?? ''}
                  onChange={(e) => patch({ pillarId: e.target.value || null })}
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
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete this idea?"
        message={
          <>
            <strong className="text-ink-900">{pendingDelete?.title}</strong> will be removed. This can't be
            undone.
          </>
        }
        confirmLabel="Delete"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) actions.deleteIdea(pendingDelete.id);
          setPendingDelete(null);
          toast('Idea deleted');
        }}
      />
    </>
  );
}
