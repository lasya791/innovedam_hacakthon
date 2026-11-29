import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Excalidraw } from '@excalidraw/excalidraw';
import { PenTool, Plus, Save } from 'lucide-react';
import { apiFetch } from '../lib/api';

interface InfiniteWhiteboardViewProps {
  theme: 'dark' | 'light';
  effectiveClearance: 'Internal' | 'Confidential';
  initialBoard?: { boardKey: string; title: string; team: string } | null;
  appRole: string;
  userTeam?: string | null;
  onToast: (text: string, tone: 'ok' | 'err') => void;
}

export function InfiniteWhiteboardView({
  theme,
  effectiveClearance,
  initialBoard,
  appRole,
  userTeam,
  onToast,
}: InfiniteWhiteboardViewProps) {
  const qc = useQueryClient();
  const isPrivileged = appRole === 'ADMIN' || appRole === 'MANAGER';

  const [boardKey, setBoardKey] = useState(
    initialBoard?.boardKey || `team:${userTeam || 'Engineering'}`
  );
  const [boardTitle, setBoardTitle] = useState(
    initialBoard?.title || `${userTeam || 'Engineering'} Flow Whiteboard`
  );
  const [boardTeam, setBoardTeam] = useState(initialBoard?.team || userTeam || 'Engineering');
  const [boardVis, setBoardVis] = useState<'Internal' | 'Confidential'>('Internal');
  const [seedElements, setSeedElements] = useState<any[]>([]);
  const [loadedKeyRev, setLoadedKeyRev] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [savedLabel, setSavedLabel] = useState<string | null>(null);
  const [newBoardName, setNewBoardName] = useState('');

  // Store live Excalidraw elements in a ref to avoid calling setState inside onChange (prevents update loops)
  const elementsRef = useRef<any[]>([]);

  useEffect(() => {
    if (initialBoard) {
      setBoardKey(initialBoard.boardKey);
      setBoardTitle(initialBoard.title);
      setBoardTeam(initialBoard.team);
    }
  }, [initialBoard]);

  const { data: listData } = useQuery({
    queryKey: ['teamspace-whiteboards', effectiveClearance],
    queryFn: () =>
      apiFetch<any>(`/api/teamspace/whiteboards?clearance=${effectiveClearance}`),
  });

  const { data: activeBoardData, isFetching: loadingBoard } = useQuery({
    queryKey: ['teamspace-whiteboard', boardKey, effectiveClearance],
    queryFn: () =>
      apiFetch<any>(
        `/api/teamspace/whiteboards/${encodeURIComponent(boardKey)}?clearance=${effectiveClearance}`
      ),
  });

  useEffect(() => {
    if (activeBoardData === undefined) return;
    const b = activeBoardData?.board;
    if (b) {
      const els = Array.isArray(b.elements) ? b.elements : [];
      elementsRef.current = els;
      setSeedElements(els);
      setBoardTitle(b.title);
      setBoardTeam(b.team);
      setBoardVis(b.visibility === 'Confidential' ? 'Confidential' : 'Internal');
      setLoadedKeyRev(`${boardKey}::${b.updatedAt}`);
    } else {
      elementsRef.current = [];
      setSeedElements([]);
      setLoadedKeyRev(`${boardKey}::empty`);
    }
  }, [activeBoardData, boardKey]);

  const initialSceneData = useMemo(
    () => ({ elements: seedElements }),
    [seedElements]
  );

  const boards: any[] = listData?.boards || [];

  async function handleSave() {
    setSaving(true);
    try {
      const payloadElements = elementsRef.current.filter((el) => !el?.isDeleted);
      await apiFetch(`/api/teamspace/whiteboards/${encodeURIComponent(boardKey)}`, {
        method: 'PUT',
        body: JSON.stringify({
          title: boardTitle,
          team: boardTeam,
          visibility: isPrivileged ? boardVis : 'Internal',
          elements: payloadElements,
        }),
      });
      setSavedLabel(`Saved ${new Date().toLocaleTimeString()}`);
      await qc.invalidateQueries({ queryKey: ['teamspace-whiteboards'] });
      onToast(`Saved "${boardTitle}"`, 'ok');
    } catch (err: any) {
      onToast(err.message || 'Could not save whiteboard', 'err');
    } finally {
      setSaving(false);
    }
  }

  function createCustomBoard(e: React.FormEvent) {
    e.preventDefault();
    if (!newBoardName.trim()) return;
    const key = `custom:${newBoardName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    setBoardKey(key);
    setBoardTitle(newBoardName.trim());
    setNewBoardName('');
  }

  return (
    <div className="flex flex-1 flex-col min-h-0 p-5 gap-4">
      <section
        style={{ backgroundImage: 'var(--top-sheen)', boxShadow: 'var(--card-shadow)' }}
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)]">
            <PenTool className="h-4 w-4" />
          </span>
          <div>
            <div className="text-[15px] font-semibold tracking-tight">{boardTitle}</div>
            <div className="text-[11.5px] text-[var(--text-muted)]">
              Infinite canvas for flowcharts, architecture notes &amp; team brainstorming ({boardKey})
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <select
            value={boardKey}
            onChange={(e) => {
              const nextKey = e.target.value;
              const found = boards.find((b) => b.boardKey === nextKey);
              setBoardKey(nextKey);
              if (found) setBoardTitle(found.title);
            }}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-3 py-1.5"
          >
            {!boards.some((b) => b.boardKey === boardKey) && (
              <option value={boardKey}>{boardTitle}</option>
            )}
            {boards.map((b) => (
              <option key={b.boardKey} value={b.boardKey}>
                {b.title} ({b.team})
              </option>
            ))}
          </select>

          <form onSubmit={createCustomBoard} className="flex items-center gap-1">
            <input
              value={newBoardName}
              onChange={(e) => setNewBoardName(e.target.value)}
              placeholder="New canvas name..."
              className="w-36 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2.5 py-1.5 text-[11.5px] focus:outline-none"
            />
            <button
              type="submit"
              title="Create new board"
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] hover:border-[var(--border-strong)]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </form>

          {isPrivileged && (
            <select
              value={boardVis}
              onChange={(e) => setBoardVis(e.target.value as any)}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-2.5 py-1.5 text-[11.5px]"
            >
              <option value="Internal">Internal</option>
              <option value="Confidential">Confidential (R4)</option>
            </select>
          )}

          <button
            disabled={saving}
            onClick={handleSave}
            style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl px-4 font-semibold"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : savedLabel || 'Save Canvas'}
          </button>
        </div>
      </section>

      <div
        style={{ height: 'calc(100vh - 176px)' }}
        className="w-full rounded-2xl border border-[var(--border-subtle)] overflow-hidden bg-[var(--bg-card)] shadow-sm"
      >
        {loadingBoard || !loadedKeyRev ? (
          <div className="flex h-full items-center justify-center text-[13px] text-[var(--text-muted)]">
            Loading infinite canvas...
          </div>
        ) : (
          <Excalidraw
            key={loadedKeyRev}
            theme={theme}
            initialData={initialSceneData}
            onChange={(els) => {
              elementsRef.current = els as any[];
            }}
          />
        )}
      </div>
    </div>
  );
}
