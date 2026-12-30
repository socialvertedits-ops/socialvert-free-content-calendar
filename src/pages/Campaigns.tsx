import { useState } from 'react';
import { CalendarRange, Megaphone, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEditor } from '../components/ContentEditor';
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
import { formatShortDate, formatShortDateYear, todayKey } from '../lib/dates';
import { useStore, useWorkspace } from '../state/store';
import type { Campaign, CampaignDraft } from '../types';

function campaignState(c: Campaign, today: string): { label: string; className: string } {
  if (c.endDate && c.endDate < today) return { label: 'Ended', className: 'bg-ink-100 text-ink-600' };
  if (c.startDate && c.startDate > today) return { label: 'Upcoming', className: 'bg-sky-50 text-sky-800' };
  if (c.startDate || c.endDate) return { label: 'Active', className: 'bg-emerald-50 text-emerald-800' };
  return { label: 'No dates', className: 'bg-ink-100 text-ink-600' };
}

function dateRange(c: Campaign): string {
  if (c.startDate && c.endDate) return `${formatShortDate(c.startDate)} – ${formatShortDateYear(c.endDate)}`;
  if (c.startDate) return `From ${formatShortDateYear(c.startDate)}`;
  if (c.endDate) return `Until ${formatShortDateYear(c.endDate)}`;
  return 'Dates not set';
}

export function Campaigns() {
  const workspace = useWorkspace();
  const { actions } = useStore();
  const editor = useEditor();
  const toast = useToast();
  const today = todayKey();
  const [editing, setEditing] = useState<{ id: string | null; draft: CampaignDraft } | null>(null);
  const [errors, setErrors] = useState<{ name?: string; endDate?: string }>({});
  const [pendingDelete, setPendingDelete] = useState<Campaign | null>(null);

  const open = (campaign?: Campaign) => {
    setErrors({});
    setEditing(
      campaign
        ? {
            id: campaign.id,
            draft: {
              name: campaign.name,
              goal: campaign.goal,
              startDate: campaign.startDate,
              endDate: campaign.endDate,
              notes: campaign.notes,
              color: campaign.color,
            },
          }
        : {
            id: null,
            draft: {
              name: '',
              goal: '',
              startDate: '',
              endDate: '',
              notes: '',
              color: SWATCHES[workspace.campaigns.length % SWATCHES.length]!,
            },
          },
    );
  };

  const patch = (changes: Partial<CampaignDraft>) =>
    setEditing((e) => (e ? { ...e, draft: { ...e.draft, ...changes } } : e));

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const found: typeof errors = {};
    const name = editing.draft.name.trim();
    if (!name) found.name = 'Name this campaign.';
    const { startDate, endDate } = editing.draft;
    if (startDate && endDate && endDate < startDate) found.endDate = 'The end date is before the start date.';
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const draft = {
      ...editing.draft,
      name,
      goal: editing.draft.goal.trim(),
      notes: editing.draft.notes.trim(),
    };
    if (editing.id) actions.updateCampaign(editing.id, draft);
    else actions.addCampaign(draft);
    toast(editing.id ? 'Campaign updated' : 'Campaign created');
    setEditing(null);
  };

  return (
    <>
      <PageHeader
        title="Campaigns"
        subtitle="Group content around a launch, promotion or theme."
        actions={
          <Button variant="primary" icon={Plus} onClick={() => open()}>
            New campaign
          </Button>
        }
      />

      {workspace.campaigns.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={Megaphone}
            title="No campaigns yet"
            message="Create a campaign for a product launch, a seasonal promotion or a content series, then link posts to it to track progress."
            action={
              <Button variant="primary" icon={Plus} onClick={() => open()}>
                Create your first campaign
              </Button>
            }
          />
        </div>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2" data-testid="campaign-list">
          {workspace.campaigns.map((campaign) => {
            const linked = workspace.entries.filter((e) => e.campaignId === campaign.id);
            const published = linked.filter((e) => e.status === 'published').length;
            const progress = linked.length > 0 ? Math.round((published / linked.length) * 100) : 0;
            const state = campaignState(campaign, today);
            return (
              <li key={campaign.id} className="card flex flex-col overflow-hidden">
                <div className="h-1.5" style={{ backgroundColor: campaign.color }} aria-hidden />
                <div className="flex flex-1 flex-col p-4 md:p-5">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold break-words">{campaign.name}</h3>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${state.className}`}>
                          {state.label}
                        </span>
                      </div>
                      <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-ink-500">
                        <CalendarRange className="size-3.5" aria-hidden />
                        {dateRange(campaign)}
                      </p>
                    </div>
                    <div className="-mt-1 -mr-2 flex">
                      <IconButton
                        icon={Pencil}
                        label={`Edit campaign ${campaign.name}`}
                        onClick={() => open(campaign)}
                      />
                      <IconButton
                        icon={Trash2}
                        label={`Delete campaign ${campaign.name}`}
                        tone="danger"
                        onClick={() => setPendingDelete(campaign)}
                      />
                    </div>
                  </div>
                  {campaign.goal && (
                    <p className="mt-3 text-sm leading-relaxed break-words text-ink-700">
                      <span className="font-semibold text-ink-900">Goal: </span>
                      {campaign.goal}
                    </p>
                  )}
                  {campaign.notes && (
                    <p className="mt-2 line-clamp-3 text-sm leading-relaxed break-words whitespace-pre-line text-ink-500">
                      {campaign.notes}
                    </p>
                  )}
                  <div className="mt-auto pt-4">
                    <div className="flex items-center justify-between text-xs text-ink-500">
                      <span>
                        {linked.length === 0
                          ? 'No content linked yet'
                          : `${published} of ${linked.length} published`}
                      </span>
                      <span className="font-semibold text-ink-800 tabular-nums">{progress}%</span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-ink-100">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${progress}%`, backgroundColor: campaign.color }}
                      />
                    </div>
                    <Button
                      size="sm"
                      icon={Plus}
                      className="mt-3"
                      onClick={() =>
                        editor.create({
                          campaignId: campaign.id,
                          date:
                            campaign.startDate && campaign.startDate > today ? campaign.startDate : today,
                        })
                      }
                    >
                      Add content
                    </Button>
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
        title={editing?.id ? 'Edit campaign' : 'New campaign'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)} className="ml-auto">
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              {editing?.id ? 'Save changes' : 'Create campaign'}
            </Button>
          </>
        }
      >
        {editing && (
          <div className="grid grid-cols-2 gap-x-4 gap-y-5">
            <Field label="Campaign name" htmlFor="campaign-name" error={errors.name} className="col-span-2">
              <input
                id="campaign-name"
                data-autofocus
                className="field-control"
                value={editing.draft.name}
                maxLength={LIMITS.campaignName}
                onChange={(e) => {
                  setErrors((er) => ({ ...er, name: undefined }));
                  patch({ name: e.target.value });
                }}
                placeholder="e.g. Spring launch"
                aria-invalid={Boolean(errors.name)}
                autoComplete="off"
              />
            </Field>
            <Field label="Goal" htmlFor="campaign-goal" optional className="col-span-2">
              <input
                id="campaign-goal"
                className="field-control"
                value={editing.draft.goal}
                maxLength={LIMITS.shortText}
                onChange={(e) => patch({ goal: e.target.value })}
                placeholder="e.g. 50 sign-ups for the new programme"
                autoComplete="off"
              />
            </Field>
            <Field label="Start date" htmlFor="campaign-start" optional className="col-span-2 sm:col-span-1">
              <input
                id="campaign-start"
                type="date"
                className="field-control"
                value={editing.draft.startDate}
                onChange={(e) => patch({ startDate: e.target.value })}
              />
            </Field>
            <Field
              label="End date"
              htmlFor="campaign-end"
              optional
              error={errors.endDate}
              className="col-span-2 sm:col-span-1"
            >
              <input
                id="campaign-end"
                type="date"
                className="field-control"
                value={editing.draft.endDate}
                min={editing.draft.startDate || undefined}
                onChange={(e) => {
                  setErrors((er) => ({ ...er, endDate: undefined }));
                  patch({ endDate: e.target.value });
                }}
                aria-invalid={Boolean(errors.endDate)}
              />
            </Field>
            <Field label="Notes" htmlFor="campaign-notes" optional className="col-span-2">
              <textarea
                id="campaign-notes"
                className="field-control min-h-24 resize-y"
                value={editing.draft.notes}
                maxLength={LIMITS.notes}
                onChange={(e) => patch({ notes: e.target.value })}
                placeholder="Key messages, offer details, assets needed…"
              />
            </Field>
            <div className="col-span-2">
              <p className="mb-2 text-[13px] font-semibold text-ink-800">Colour</p>
              <ColorPicker
                label="Campaign colour"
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
        title="Delete this campaign?"
        message={
          <>
            <strong className="text-ink-900">{pendingDelete?.name}</strong> will be removed. Content linked to
            it stays in your calendar, without a campaign.
          </>
        }
        confirmLabel="Delete"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) actions.deleteCampaign(pendingDelete.id);
          setPendingDelete(null);
          toast('Campaign deleted');
        }}
      />
    </>
  );
}
