import { useState } from 'react';
import { Pencil, Plus, Shapes, Trash2 } from 'lucide-react';
import {
  Button,
  ColorPicker,
  ConfirmDialog,
  EmptyState,
  Field,
  IconButton,
  Modal,
  PageHeader,
  useToast,
} from '../components/ui';
import { LIMITS, SWATCHES } from '../constants';
import { useStore, useWorkspace } from '../state/store';
import type { Pillar, PillarDraft } from '../types';

export function Pillars() {
  const workspace = useWorkspace();
  const { actions } = useStore();
  const toast = useToast();
  const [editing, setEditing] = useState<{ id: string | null; draft: PillarDraft } | null>(null);
  const [error, setError] = useState('');
  const [pendingDelete, setPendingDelete] = useState<Pillar | null>(null);

  const total = workspace.entries.length;

  const open = (pillar?: Pillar) => {
    setError('');
    setEditing(
      pillar
        ? { id: pillar.id, draft: { name: pillar.name, description: pillar.description, color: pillar.color } }
        : {
            id: null,
            draft: {
              name: '',
              description: '',
              color: SWATCHES[workspace.pillars.length % SWATCHES.length]!,
            },
          },
    );
  };

  const patch = (changes: Partial<PillarDraft>) =>
    setEditing((e) => (e ? { ...e, draft: { ...e.draft, ...changes } } : e));

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const name = editing.draft.name.trim();
    if (!name) {
      setError('Name this pillar.');
      return;
    }
    const duplicate = workspace.pillars.some(
      (p) => p.id !== editing.id && p.name.toLowerCase() === name.toLowerCase(),
    );
    if (duplicate) {
      setError('You already have a pillar with this name.');
      return;
    }
    const draft = { ...editing.draft, name, description: editing.draft.description.trim() };
    if (editing.id) actions.updatePillar(editing.id, draft);
    else actions.addPillar(draft);
    toast(editing.id ? 'Pillar updated' : 'Pillar added');
    setEditing(null);
  };

  return (
    <>
      <PageHeader
        title="Content Pillars"
        subtitle="The core themes your content keeps coming back to."
        actions={
          <Button variant="primary" icon={Plus} onClick={() => open()}>
            New pillar
          </Button>
        }
      />

      {workspace.pillars.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={Shapes}
            title="Define your content pillars"
            message="Pillars are three to five themes, such as Education, Behind the scenes or Client wins. Tag content with a pillar to keep your mix balanced."
            action={
              <Button variant="primary" icon={Plus} onClick={() => open()}>
                Add your first pillar
              </Button>
            }
          />
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="pillar-list">
          {workspace.pillars.map((pillar) => {
            const count = workspace.entries.filter((e) => e.pillarId === pillar.id).length;
            const ideas = workspace.ideas.filter((i) => i.pillarId === pillar.id).length;
            const share = total > 0 ? Math.round((count / total) * 100) : 0;
            return (
              <li key={pillar.id} className="card flex flex-col p-4 md:p-5">
                <div className="flex items-start gap-3">
                  <span
                    className="mt-0.5 size-10 shrink-0 rounded-xl"
                    style={{ backgroundColor: pillar.color }}
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-base font-bold break-words">{pillar.name}</h3>
                    <p className="text-xs text-ink-500">
                      {count} {count === 1 ? 'post' : 'posts'} · {ideas} {ideas === 1 ? 'idea' : 'ideas'}
                    </p>
                  </div>
                  <div className="-mt-1 -mr-2 flex">
                    <IconButton icon={Pencil} label={`Edit pillar ${pillar.name}`} onClick={() => open(pillar)} />
                    <IconButton
                      icon={Trash2}
                      label={`Delete pillar ${pillar.name}`}
                      tone="danger"
                      onClick={() => setPendingDelete(pillar)}
                    />
                  </div>
                </div>
                {pillar.description && (
                  <p className="mt-3 text-sm leading-relaxed break-words whitespace-pre-line text-ink-600">
                    {pillar.description}
                  </p>
                )}
                <div className="mt-auto pt-4">
                  <div className="flex items-center justify-between text-xs text-ink-500">
                    <span>Share of your calendar</span>
                    <span className="font-semibold text-ink-800 tabular-nums">{share}%</span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-ink-100">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${share}%`, backgroundColor: pillar.color }}
                    />
                  </div>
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
        title={editing?.id ? 'Edit pillar' : 'New pillar'}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)} className="ml-auto">
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              {editing?.id ? 'Save changes' : 'Add pillar'}
            </Button>
          </>
        }
      >
        {editing && (
          <div className="space-y-5">
            <Field label="Pillar name" htmlFor="pillar-name" error={error}>
              <input
                id="pillar-name"
                data-autofocus
                className="field-control"
                value={editing.draft.name}
                maxLength={LIMITS.pillarName}
                onChange={(e) => {
                  setError('');
                  patch({ name: e.target.value });
                }}
                placeholder="e.g. Education"
                aria-invalid={Boolean(error)}
                autoComplete="off"
              />
            </Field>
            <Field label="What it covers" htmlFor="pillar-description" optional>
              <textarea
                id="pillar-description"
                className="field-control min-h-24 resize-y"
                value={editing.draft.description}
                maxLength={LIMITS.shortText}
                onChange={(e) => patch({ description: e.target.value })}
                placeholder="Tips and how-tos that teach our audience something useful"
              />
            </Field>
            <div>
              <p className="mb-2 text-[13px] font-semibold text-ink-800">Colour</p>
              <ColorPicker
                label="Pillar colour"
                colors={SWATCHES}
                value={editing.draft.color}
                onChange={(color) => patch({ color })}
              />
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete this pillar?"
        message={
          <>
            <strong className="text-ink-900">{pendingDelete?.name}</strong> will be removed. Content tagged
            with it stays in your calendar, without a pillar.
          </>
        }
        confirmLabel="Delete"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) actions.deletePillar(pendingDelete.id);
          setPendingDelete(null);
          toast('Pillar deleted');
        }}
      />
    </>
  );
}
