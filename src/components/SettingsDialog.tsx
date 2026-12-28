import React, { useEffect, useId, useRef, useState } from 'react';
import {
  Download,
  Monitor,
  Moon,
  Settings,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import type { AnalysisDepthPreset, UserProfile } from '../types/chess';
import { BOARD_THEMES } from '../utils/classificationMeta';
import { exportBackupJson, importBackupJson } from '../storage/db';

type ColorSchemePref = 'dark' | 'light' | 'light dark';

interface SettingsDialogProps {
  open: boolean;
  profile: UserProfile;
  onClose: () => void;
  onSaveProfile: (profile: UserProfile) => void;
  onBackupImported: () => void;
}

function readSchemePref(): ColorSchemePref {
  try {
    const v = localStorage.getItem('color-scheme');
    if (v === 'light' || v === 'dark' || v === 'light dark') return v;
  } catch {
    // ignore storage access issues
  }
  return 'dark';
}

function applySchemePref(pref: ColorSchemePref) {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) meta.content = pref;
  try {
    if (pref === 'light dark') {
      localStorage.removeItem('color-scheme');
    } else {
      localStorage.setItem('color-scheme', pref);
    }
  } catch {
    // ignore storage access issues
  }
}

export const SettingsDialog: React.FC<SettingsDialogProps> = ({
  open,
  profile,
  onClose,
  onSaveProfile,
  onBackupImported,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const [usernamesText, setUsernamesText] = useState(profile.usernames.join(', '));
  const [defaultDepth, setDefaultDepth] = useState<AnalysisDepthPreset>(profile.defaultDepth);
  const [boardTheme, setBoardTheme] = useState<UserProfile['boardTheme']>(profile.boardTheme);
  const [enableLichessExplorer, setEnableLichessExplorer] = useState(profile.enableLichessExplorer);
  const [soundEnabled, setSoundEnabled] = useState(profile.soundEnabled);
  const [showStartupGreeting, setShowStartupGreeting] = useState(
    profile.showStartupGreeting !== false,
  );
  const [schemePref, setSchemePref] = useState<ColorSchemePref>(readSchemePref);
  const [backupStatus, setBackupStatus] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setUsernamesText(profile.usernames.join(', '));
      setDefaultDepth(profile.defaultDepth);
      setBoardTheme(profile.boardTheme);
      setEnableLichessExplorer(profile.enableLichessExplorer);
      setSoundEnabled(profile.soundEnabled);
      setShowStartupGreeting(profile.showStartupGreeting !== false);
      setSchemePref(readSchemePref());
      setBackupStatus(null);
    }
  }, [open, profile]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
  }, [open]);

  const handlePointerUp = (e: React.PointerEvent<HTMLDialogElement>) => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    const rect = dlg.getBoundingClientRect();
    if (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    ) {
      onClose();
    }
  };

  const handleSave = () => {
    const names = usernamesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    onSaveProfile({
      ...profile,
      usernames: names,
      defaultDepth,
      boardTheme,
      enableLichessExplorer,
      soundEnabled,
      showStartupGreeting,
    });
    onClose();
  };

  const handleSchemeChange = (pref: ColorSchemePref) => {
    setSchemePref(pref);
    applySchemePref(pref);
  };

  const handleExport = async () => {
    try {
      const json = await exportBackupJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `chess-lens-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setBackupStatus('Backup exported successfully.');
    } catch {
      setBackupStatus('Failed to export backup.');
    }
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const res = await importBackupJson(text);
      setBackupStatus(`Restored ${res.importedGames} games from backup.`);
      onBackupImported();
    } catch (err: any) {
      setBackupStatus(err?.message || 'Could not restore backup file.');
    }
  };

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
        <div className="flex items-center justify-between px-5 min-[900px]:px-6 py-3.5 min-[900px]:py-5 border-b border-[var(--border-subtle)] shrink-0">
          <div className="flex items-center gap-2.5">
            <Settings size={19} className="text-[#81b64c]" />
            <h1 id={titleId} className="text-base min-[900px]:text-lg font-extrabold m-0">
              Settings &amp; Profile
            </h1>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1.5 rounded-md hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)] cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-4 sm:p-5 min-[900px]:p-6 flex flex-col gap-4 min-[900px]:gap-5 flex-1 min-h-0 overflow-y-auto overscroll-contain">
          {/* Player Usernames */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="profile-usernames" className="text-xs min-[900px]:text-sm font-bold">
              Your Chess Username(s)
            </label>
            <input
              id="profile-usernames"
              type="text"
              value={usernamesText}
              onChange={(e) => setUsernamesText(e.target.value)}
              placeholder="e.g. mikemerson, YourLichessName"
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 min-[900px]:py-2.5 text-xs min-[900px]:text-sm text-[var(--text-primary)] focus:outline-none focus:border-[#81b64c]"
            />
            <span className="text-[11px] min-[900px]:text-xs text-[var(--text-muted)]">
              Comma-separated. Used to auto-detect whether you played White or Black in uploaded PGNs.
            </span>
          </div>

          {/* Color Scheme */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs min-[900px]:text-sm font-bold">Appearance</span>
            <div className="grid grid-cols-3 gap-2.5">
              {(
                [
                  { id: 'dark', label: 'Dark', icon: Moon },
                  { id: 'light', label: 'Light', icon: Sun },
                  { id: 'light dark', label: 'System', icon: Monitor },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSchemeChange(id)}
                  className={`flex items-center justify-center gap-2 py-2 min-[900px]:py-2.5 rounded-lg border text-xs min-[900px]:text-sm font-semibold transition cursor-pointer ${
                    schemePref === id
                      ? 'border-[#81b64c] bg-[#81b64c]/15 text-[#81b64c]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <Icon size={15} />
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Board Theme */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs min-[900px]:text-sm font-bold">Board Colors</span>
            <div className="grid grid-cols-2 gap-2.5">
              {(Object.keys(BOARD_THEMES) as (keyof typeof BOARD_THEMES)[]).map((key) => {
                const t = BOARD_THEMES[key];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setBoardTheme(key)}
                    className={`flex items-center gap-2.5 px-3 py-2 min-[900px]:py-2.5 rounded-lg border text-xs min-[900px]:text-sm font-semibold transition cursor-pointer ${
                      boardTheme === key
                        ? 'border-[#81b64c] bg-[#81b64c]/15'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    <span className="grid grid-cols-2 w-4 h-4 rounded-xs overflow-hidden shrink-0">
                      <span style={{ background: t.light }} />
                      <span style={{ background: t.dark }} />
                      <span style={{ background: t.dark }} />
                      <span style={{ background: t.light }} />
                    </span>
                    <span className="truncate">{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Stockfish Analysis Depth */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs min-[900px]:text-sm font-bold">Stockfish Game Review Depth</span>
            <div className="grid grid-cols-3 gap-2.5">
              {(
                [
                  { id: 'fast', label: 'Fast', desc: 'Depth 11→14' },
                  { id: 'balanced', label: 'Balanced', desc: 'Depth 13→16' },
                  { id: 'deep', label: 'Deep', desc: 'Depth 15→18' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDefaultDepth(opt.id)}
                  className={`flex flex-col items-center py-2.5 px-2.5 rounded-lg border transition cursor-pointer ${
                    defaultDepth === opt.id
                      ? 'border-[#81b64c] bg-[#81b64c]/15'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <span className="text-xs min-[900px]:text-sm font-bold">{opt.label}</span>
                  <span className="text-[10px] min-[900px]:text-xs text-[var(--text-muted)]">
                    {opt.desc}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Toggles */}
          <div className="flex flex-col gap-3 pt-1">
            <label className="flex items-center justify-between gap-3 text-xs min-[900px]:text-sm cursor-pointer">
              <div>
                <div className="font-semibold">Live Lichess Opening Explorer</div>
                <div className="text-[11px] min-[900px]:text-xs text-[var(--text-muted)]">
                  Fetch master win/draw/loss book stats (cached locally; offline ECO always works)
                </div>
              </div>
              <input
                type="checkbox"
                checked={enableLichessExplorer}
                onChange={(e) => setEnableLichessExplorer(e.target.checked)}
                className="w-4 h-4 accent-[#81b64c] shrink-0"
              />
            </label>

            <label className="flex items-center justify-between gap-3 text-xs min-[900px]:text-sm cursor-pointer">
              <div>
                <div className="font-semibold">Move Sound Effects</div>
                <div className="text-[11px] min-[900px]:text-xs text-[var(--text-muted)]">
                  Play subtle audio cues on moves, captures, and checks
                </div>
              </div>
              <input
                type="checkbox"
                checked={soundEnabled}
                onChange={(e) => setSoundEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#81b64c] shrink-0"
              />
            </label>

            <label className="flex items-center justify-between gap-3 text-xs min-[900px]:text-sm cursor-pointer">
              <div>
                <div className="font-semibold">Startup Blunder Warmup</div>
                <div className="text-[11px] min-[900px]:text-xs text-[var(--text-muted)]">
                  Greet you on startup with your most costly due mistake to redo
                </div>
              </div>
              <input
                type="checkbox"
                checked={showStartupGreeting}
                onChange={(e) => setShowStartupGreeting(e.target.checked)}
                className="w-4 h-4 accent-[#81b64c] shrink-0"
              />
            </label>
          </div>

          {/* Local Data Backup */}
          <div className="rounded-lg min-[900px]:rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 min-[900px]:p-4 flex flex-col gap-2.5">
            <div className="text-xs min-[900px]:text-sm font-bold">Local Library Backup</div>
            <div className="text-[11px] min-[900px]:text-xs text-[var(--text-muted)]">
              Your games and reviews are stored locally in your browser. Export a JSON backup anytime.
            </div>
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleExport}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs min-[900px]:text-sm font-semibold border border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                <Download size={14} />
                Export Backup
              </button>
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs min-[900px]:text-sm font-semibold border border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:bg-[var(--bg-surface-hover)] cursor-pointer">
                <Upload size={14} />
                Restore Backup
                <input
                  type="file"
                  accept=".json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImportFile(f);
                  }}
                />
              </label>
            </div>
            {backupStatus && (
              <div className="text-[11px] min-[900px]:text-xs text-[#81b64c] font-medium">
                {backupStatus}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-2.5 px-5 min-[900px]:px-6 py-3.5 min-[900px]:py-4 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] shrink-0 safe-bottom">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 min-[900px]:py-2.5 rounded-lg text-xs min-[900px]:text-sm font-semibold border border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="btn-review-green px-5 py-2 min-[900px]:py-2.5 rounded-lg text-xs min-[900px]:text-sm cursor-pointer"
          >
            Save Settings
          </button>
        </div>
      </div>
    </dialog>
  );
};
