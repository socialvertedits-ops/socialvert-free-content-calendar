import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { newId } from '../lib/ids';
import {
  STORAGE_KEY,
  clearWorkspace,
  createWorkspace,
  loadWorkspace,
  saveWorkspace,
} from '../lib/storage';
import type {
  CampaignDraft,
  ContentEntry,
  EntryDraft,
  IdeaDraft,
  PillarDraft,
  Preferences,
  Profile,
  Workspace,
} from '../types';

/** A problem with browser storage that the visitor should know about. */
export type StorageNotice = 'reset-after-corruption' | 'repaired' | 'unavailable' | 'quota' | null;

interface Actions {
  startWorkspace(profile: Profile): void;
  resetWorkspace(): void;
  updateProfile(patch: Partial<Profile>): void;
  updatePreferences(patch: Partial<Preferences>): void;

  addEntry(draft: EntryDraft): string;
  updateEntry(id: string, patch: Partial<EntryDraft>): void;
  deleteEntry(id: string): void;
  duplicateEntry(id: string): string;
  moveEntry(id: string, date: string): void;

  addIdea(draft: IdeaDraft): void;
  updateIdea(id: string, patch: Partial<IdeaDraft>): void;
  deleteIdea(id: string): void;

  addPillar(draft: PillarDraft): void;
  updatePillar(id: string, patch: Partial<PillarDraft>): void;
  deletePillar(id: string): void;

  addCampaign(draft: CampaignDraft): void;
  updateCampaign(id: string, patch: Partial<CampaignDraft>): void;
  deleteCampaign(id: string): void;
}

interface StoreValue {
  workspace: Workspace | null;
  notice: StorageNotice;
  dismissNotice(): void;
  actions: Actions;
}

const StoreContext = createContext<StoreValue | null>(null);

function initialState(): { workspace: Workspace | null; notice: StorageNotice } {
  const result = loadWorkspace();
  switch (result.status) {
    case 'ok':
      return { workspace: result.workspace, notice: result.repaired ? 'repaired' : null };
    case 'corrupt':
      return { workspace: null, notice: 'reset-after-corruption' };
    case 'unavailable':
      return { workspace: null, notice: 'unavailable' };
    default:
      return { workspace: null, notice: null };
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [initial] = useState(initialState);
  const [workspace, setWorkspace] = useState<Workspace | null>(initial.workspace);
  const [notice, setNotice] = useState<StorageNotice>(initial.notice);

  // Auto-save: every change is written straight to localStorage.
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      // Persist immediately when loading had to repair the document.
      if (!(workspace && initial.notice === 'repaired')) return;
    }
    if (!workspace) return;
    const result = saveWorkspace(workspace);
    if (!result.ok) setNotice(result.reason);
  }, [workspace, initial.notice]);

  // Keep several tabs of the same browser in step with each other.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      const result = loadWorkspace();
      if (result.status === 'ok') setWorkspace(result.workspace);
      else if (result.status === 'empty') setWorkspace(null);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const update = useCallback((fn: (ws: Workspace) => Workspace) => {
    setWorkspace((current) => (current ? fn(current) : current));
  }, []);

  const actions = useMemo<Actions>(() => {
    const now = () => new Date().toISOString();
    return {
      startWorkspace(profile) {
        setWorkspace(createWorkspace(profile));
      },
      resetWorkspace() {
        clearWorkspace();
        setWorkspace(null);
        setNotice(null);
      },
      updateProfile(patch) {
        update((ws) => ({ ...ws, profile: { ...ws.profile, ...patch } }));
      },
      updatePreferences(patch) {
        update((ws) => ({ ...ws, preferences: { ...ws.preferences, ...patch } }));
      },

      addEntry(draft) {
        const id = newId();
        const entry: ContentEntry = { ...draft, id, createdAt: now(), updatedAt: now() };
        update((ws) => ({ ...ws, entries: [...ws.entries, entry] }));
        return id;
      },
      updateEntry(id, patch) {
        update((ws) => ({
          ...ws,
          entries: ws.entries.map((e) => (e.id === id ? { ...e, ...patch, updatedAt: now() } : e)),
        }));
      },
      deleteEntry(id) {
        update((ws) => ({ ...ws, entries: ws.entries.filter((e) => e.id !== id) }));
      },
      duplicateEntry(id) {
        const copyId = newId();
        const stamp = now();
        update((ws) => {
          const source = ws.entries.find((e) => e.id === id);
          if (!source) return ws;
          const copy: ContentEntry = {
            ...source,
            links: [...source.links],
            id: copyId,
            title: `${source.title} (copy)`.slice(0, 140),
            // A copy of something already published is a new piece of work.
            status: source.status === 'published' ? 'idea' : source.status,
            createdAt: stamp,
            updatedAt: stamp,
          };
          return { ...ws, entries: [...ws.entries, copy] };
        });
        return copyId;
      },
      moveEntry(id, date) {
        update((ws) => ({
          ...ws,
          entries: ws.entries.map((e) =>
            e.id === id && e.date !== date ? { ...e, date, updatedAt: now() } : e,
          ),
        }));
      },

      addIdea(draft) {
        update((ws) => ({ ...ws, ideas: [{ ...draft, id: newId(), createdAt: now() }, ...ws.ideas] }));
      },
      updateIdea(id, patch) {
        update((ws) => ({ ...ws, ideas: ws.ideas.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));
      },
      deleteIdea(id) {
        update((ws) => ({ ...ws, ideas: ws.ideas.filter((i) => i.id !== id) }));
      },

      addPillar(draft) {
        update((ws) => ({ ...ws, pillars: [...ws.pillars, { ...draft, id: newId(), createdAt: now() }] }));
      },
      updatePillar(id, patch) {
        update((ws) => ({
          ...ws,
          pillars: ws.pillars.map((p) => (p.id === id ? { ...p, ...patch } : p)),
        }));
      },
      deletePillar(id) {
        update((ws) => ({
          ...ws,
          pillars: ws.pillars.filter((p) => p.id !== id),
          entries: ws.entries.map((e) => (e.pillarId === id ? { ...e, pillarId: null } : e)),
          ideas: ws.ideas.map((i) => (i.pillarId === id ? { ...i, pillarId: null } : i)),
        }));
      },

      addCampaign(draft) {
        update((ws) => ({
          ...ws,
          campaigns: [...ws.campaigns, { ...draft, id: newId(), createdAt: now() }],
        }));
      },
      updateCampaign(id, patch) {
        update((ws) => ({
          ...ws,
          campaigns: ws.campaigns.map((c) => (c.id === id ? { ...c, ...patch } : c)),
        }));
      },
      deleteCampaign(id) {
        update((ws) => ({
          ...ws,
          campaigns: ws.campaigns.filter((c) => c.id !== id),
          entries: ws.entries.map((e) => (e.campaignId === id ? { ...e, campaignId: null } : e)),
        }));
      },
    };
  }, [update]);

  const dismissNotice = useCallback(() => setNotice(null), []);

  const value = useMemo<StoreValue>(
    () => ({ workspace, notice, dismissNotice, actions }),
    [workspace, notice, dismissNotice, actions],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const value = useContext(StoreContext);
  if (!value) throw new Error('useStore must be used inside <StoreProvider>');
  return value;
}

/** For screens that only render once a workspace exists. */
export function useWorkspace(): Workspace {
  const { workspace } = useStore();
  if (!workspace) throw new Error('No workspace loaded');
  return workspace;
}
