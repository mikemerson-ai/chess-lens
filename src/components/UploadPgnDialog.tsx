import React, { useEffect, useId, useRef, useState } from 'react';
import { BookOpen, FileUp, Trophy, Upload, X } from 'lucide-react';
import type { ChessGameRecord, GameCollection } from '../types/chess';
import { parsePgnDocuments } from '../engine/pgnParser';

interface UploadPgnDialogProps {
  open: boolean;
  defaultCollection: GameCollection;
  usernames: string[];
  onClose: () => void;
  onImport: (games: ChessGameRecord[]) => void;
}

export const UploadPgnDialog: React.FC<UploadPgnDialogProps> = ({
  open,
  defaultCollection,
  usernames,
  onClose,
  onImport,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [collection, setCollection] = useState<GameCollection>(defaultCollection);
  const [pgnText, setPgnText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    setCollection(defaultCollection);
  }, [defaultCollection, open]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      dlg.showModal();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  // Fallback click-outside dismiss for browsers without native closedby="any"
  const handlePointerUp = (e: React.PointerEvent<HTMLDialogElement>) => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    const rect = dlg.getBoundingClientRect();
    const outside =
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom;
    if (outside) {
      onClose();
    }
  };

  const handleFileRead = async (file: File) => {
    try {
      const text = await file.text();
      setPgnText(text);
      setError(null);
    } catch {
      setError('Could not read the selected file.');
    }
  };

  const handleImportSubmit = () => {
    setError(null);
    if (!pgnText.trim()) {
      setError('Please upload a .pgn file or paste PGN moves first.');
      return;
    }
    try {
      const parsed = parsePgnDocuments(pgnText, collection, usernames);
      if (parsed.length === 0) {
        setError('No valid chess games were found in that PGN. Check the notation and try again.');
        return;
      }
      onImport(parsed);
      setPgnText('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to parse PGN.');
    }
  };

  const previewCount = pgnText.trim()
    ? (() => {
        try {
          return parsePgnDocuments(pgnText, collection, usernames).length;
        } catch {
          return 0;
        }
      })()
    : 0;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as any)}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerUp={handlePointerUp}
    >
      <div className="flex flex-col max-h-[90dvh] min-h-0">
        {/* Header */}
        <div className="flex items-center justify-between px-5 min-[900px]:px-6 py-3.5 min-[900px]:py-5 border-b border-[var(--border-subtle)] shrink-0">
          <div className="flex items-center gap-2.5">
            <Upload size={19} className="text-[#81b64c]" />
            <h1 id={titleId} className="text-base min-[900px]:text-lg font-extrabold m-0">
              Upload or Paste PGN
            </h1>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-md hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)] cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 min-[900px]:p-6 flex flex-col gap-4 min-[900px]:gap-5 flex-1 min-h-0 overflow-y-auto overscroll-contain">
          {/* Collection Toggle */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setCollection('my-games')}
              className={`flex items-start gap-2.5 p-3 min-[900px]:p-3.5 rounded-lg min-[900px]:rounded-xl border text-left transition cursor-pointer ${
                collection === 'my-games'
                  ? 'border-[#81b64c] bg-[#81b64c]/12'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
              }`}
            >
              <Trophy
                size={19}
                className={collection === 'my-games' ? 'text-[#81b64c] shrink-0 mt-0.5' : 'text-[var(--text-muted)] shrink-0 mt-0.5'}
              />
              <div>
                <div className="text-xs min-[900px]:text-sm font-bold">My Games</div>
                <div className="text-[11px] min-[900px]:text-xs text-[var(--text-muted)] mt-0.5">
                  Games you played — tracked in My Improvement
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setCollection('study-pgns')}
              className={`flex items-start gap-2.5 p-3 min-[900px]:p-3.5 rounded-lg min-[900px]:rounded-xl border text-left transition cursor-pointer ${
                collection === 'study-pgns'
                  ? 'border-[#5c8bb0] bg-[#5c8bb0]/15'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
              }`}
            >
              <BookOpen
                size={19}
                className={collection === 'study-pgns' ? 'text-[#7fb2db] shrink-0 mt-0.5' : 'text-[var(--text-muted)] shrink-0 mt-0.5'}
              />
              <div>
                <div className="text-xs min-[900px]:text-sm font-bold">Study PGNs</div>
                <div className="text-[11px] min-[900px]:text-xs text-[var(--text-muted)] mt-0.5">
                  Master games &amp; openings — separate from your stats
                </div>
              </div>
            </button>
          </div>

          {/* File Dropzone */}
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) handleFileRead(f);
            }}
            className={`flex flex-col items-center justify-center gap-1.5 rounded-lg min-[900px]:rounded-xl border-2 border-dashed py-5 min-[900px]:py-6 px-4 cursor-pointer transition ${
              isDragging
                ? 'border-[#81b64c] bg-[#81b64c]/10'
                : 'border-[var(--border-strong)] bg-[var(--bg-surface)] hover:border-[#81b64c]/60'
            }`}
          >
            <FileUp size={24} className="text-[#81b64c]" />
            <span className="text-xs min-[900px]:text-sm font-semibold">
              Drop a <code className="font-mono-chess">.pgn</code> file here or click to browse
            </span>
            <span className="text-[11px] min-[900px]:text-xs text-[var(--text-muted)]">
              Supports single games, multi-game archives, clock tags, and variations
            </span>
            <input
              type="file"
              accept=".pgn,.txt"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileRead(f);
              }}
            />
          </label>

          {/* Paste PGN Textarea */}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="pgn-paste-area"
              className="text-xs min-[900px]:text-sm font-semibold text-[var(--text-secondary)]"
            >
              Or paste PGN text directly
            </label>
            <textarea
              id="pgn-paste-area"
              rows={6}
              value={pgnText}
              onChange={(e) => {
                setPgnText(e.target.value);
                setError(null);
              }}
              placeholder={`[White "You"]\n[Black "Opponent"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 ...`}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 text-xs min-[900px]:text-sm font-mono-chess text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#81b64c]"
            />
          </div>

          {error && (
            <div className="rounded-md bg-[#ca3431]/15 border border-[#ca3431]/40 px-3.5 py-2.5 text-xs min-[900px]:text-sm text-[#ff7769]">
              {error}
            </div>
          )}
        </div>

        {/* Footer Buttons */}
        <div className="flex items-center justify-between gap-2 px-5 min-[900px]:px-6 py-3.5 min-[900px]:py-4 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] shrink-0 safe-bottom">
          <span className="text-xs min-[900px]:text-sm text-[var(--text-muted)]">
            {previewCount > 0
              ? `${previewCount} valid game${previewCount > 1 ? 's' : ''} detected`
              : 'Ready for PGN input'}
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 min-[900px]:py-2.5 rounded-lg text-xs min-[900px]:text-sm font-semibold border border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleImportSubmit}
              disabled={!pgnText.trim()}
              className="btn-review-green px-5 py-2 min-[900px]:py-2.5 rounded-lg text-xs min-[900px]:text-sm cursor-pointer"
            >
              Load {previewCount > 1 ? `${previewCount} Games` : 'Game'}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
};
