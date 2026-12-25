import React, { useState, useRef, useEffect } from 'react';
import {
  Clock,
  ChevronDown,
  ChevronRight,
  Settings,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import { useTranslation } from '../../../locales';
import type { GitFileItem } from '../../../store/useAppStore';

interface LastCommitDetailsType {
  hash: string;
  subject: string;
  body?: string;
  files?: Array<{ path: string; statusCode?: string }>;
}

interface CommitHookInfoProp {
  stack: 'frontend' | 'java' | 'python' | 'go' | 'rust' | 'generic';
  hasHooks: boolean;
  tools: string[];
}

interface StatusCommitBoxProps {
  commitBoxHeight: number;
  isAmend: boolean;
  setIsAmend: (val: boolean) => void;
  isCommitting?: boolean;
  isBranchOperating?: boolean;
  runGitHooks?: boolean;
  setRunGitHooks?: (run: boolean) => void;
  commitHookInfo?: CommitHookInfoProp | null;
  commitProgressText?: string;
  commitStartedAt?: number | null;
  lastCommitDetails: LastCommitDetailsType | null;
  commitHistory: string[];
  commitMessage: string;
  setCommitMessage: (msg: string) => void;
  addedCount: number;
  modifiedCount: number;
  conflictFiles: GitFileItem[];
  totalChecked: GitFileItem[];
  isMerging: boolean;
  onCommit: (push: boolean) => void;
}

export const StatusCommitBox: React.FC<StatusCommitBoxProps> = ({
  commitBoxHeight,
  isAmend,
  setIsAmend,
  isCommitting = false,
  isBranchOperating = false,
  runGitHooks = false,
  setRunGitHooks,
  commitHookInfo = null,
  commitProgressText = '',
  commitStartedAt = null,
  lastCommitDetails,
  commitHistory,
  commitMessage,
  setCommitMessage,
  addedCount,
  modifiedCount,
  conflictFiles,
  totalChecked,
  isMerging,
  onCommit,
}) => {
  const { t } = useTranslation();
  const isBusy = Boolean(isCommitting || isBranchOperating);
  const canSubmit = Boolean((commitMessage || '').trim()) && (totalChecked.length > 0 || isMerging);
  const isCommitDisabled = !canSubmit || isBusy;
  const stackKey = commitHookInfo?.stack || 'generic';
  const stackLabel = t.statusPanel.commitBox.stackNames[stackKey] || t.statusPanel.commitBox.stackNames.generic;
  const toolsText = commitHookInfo?.tools?.join(' / ') || '';
  const hookTooltip = t.statusPanel.commitBox.runHooksTooltip(
    stackLabel,
    toolsText,
    Boolean(commitHookInfo?.hasHooks)
  );
  const detectedProjectText = t.statusPanel.commitBox.detectedProjectLabel(stackLabel, toolsText);
  const commitTooltip = isCommitting
    ? t.statusPanel.commitBox.committingTooltip
    : isBranchOperating
      ? t.statusPanel.commitBox.branchBusyTooltip
      : isAmend
        ? t.statusPanel.amendCommitTitle
        : t.statusPanel.commitBox.commitBtn;
  const commitAndPushTooltip = isCommitting
    ? t.statusPanel.commitBox.committingTooltip
    : isBranchOperating
      ? t.statusPanel.commitBox.branchBusyTooltip
      : t.statusPanel.commitBox.commitAndPushBtn;
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isAmendDropdownOpen, setIsAmendDropdownOpen] = useState(false);
  const [isOptionsOpen, setIsOptionsOpen] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const historyRef = useRef<HTMLDivElement>(null);
  const amendDropdownRef = useRef<HTMLDivElement>(null);
  const historyPopupRef = useRef<HTMLDivElement>(null);
  const optionsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isCommitting || !commitStartedAt) {
      setElapsedSeconds(0);
      return;
    }
    const updateElapsed = () => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - commitStartedAt) / 1000)));
    };
    updateElapsed();
    const timer = setInterval(updateElapsed, 500);
    return () => clearInterval(timer);
  }, [isCommitting, commitStartedAt]);

  // Close history popup when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        historyRef.current &&
        !historyRef.current.contains(event.target as Node) &&
        historyPopupRef.current &&
        !historyPopupRef.current.contains(event.target as Node)
      ) {
        setIsHistoryOpen(false);
      }
      if (
        amendDropdownRef.current &&
        !amendDropdownRef.current.contains(event.target as Node)
      ) {
        setIsAmendDropdownOpen(false);
      }
      if (
        optionsRef.current &&
        !optionsRef.current.contains(event.target as Node)
      ) {
        setIsOptionsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div
      style={{ height: `${commitBoxHeight}px` }}
      className="border-t border-theme-border bg-theme-panel/70 p-3 flex flex-col gap-2 shrink-0 relative select-none"
    >
      {/* Top Control Line: Amend last commit, Run Git hooks toggle, History clock, and Statistics */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] select-none shrink-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <label className="flex items-center gap-1.5 cursor-pointer text-theme-muted hover:text-theme-main">
            <input
              type="checkbox"
              checked={isAmend}
              onChange={(e) => setIsAmend(e.target.checked)}
              className="rounded border-theme-border-card bg-theme-card text-blue-500 focus:ring-0 cursor-pointer"
            />
            <span>{t.statusPanel.commitBox.amend}</span>
          </label>

          {isAmend ? (
            <div className="relative" ref={amendDropdownRef}>
              <button
                onClick={() => setIsAmendDropdownOpen(!isAmendDropdownOpen)}
                className="flex items-center gap-0.5 text-blue-400 hover:text-blue-300 font-medium cursor-pointer"
                title={t.statusPanel.expandLastCommitTooltip}
              >
                <span>{t.statusPanel.lastCommitLabel}</span>
                <ChevronDown className="w-3 h-3" />
              </button>

              {isAmendDropdownOpen && (
                <div className="absolute left-0 bottom-6 z-50 w-72 max-w-[calc(100vw-48px)] theme-dropdown-panel rounded-lg shadow-2xl py-1 text-xs text-theme-main">
                  <div
                    onClick={() => {
                      if (lastCommitDetails) {
                        const fullMsg = lastCommitDetails.body
                          ? `${lastCommitDetails.subject}\n\n${lastCommitDetails.body}`
                          : lastCommitDetails.subject;
                        setCommitMessage(fullMsg);
                      }
                      setIsAmendDropdownOpen(false);
                    }}
                    className="px-3 py-1.5 hover:bg-blue-500/15 hover:text-blue-400 cursor-pointer flex items-center gap-1.5 text-xs text-theme-main truncate"
                  >
                    <span className="text-blue-400 font-bold">✓</span>
                    <span className="font-semibold text-theme-dim shrink-0">{t.statusPanel.lastCommitLabel}</span>
                    <span className="truncate text-theme-muted" title={lastCommitDetails?.subject}>
                      {lastCommitDetails?.subject || t.statusPanel.lastCommitTitle}
                    </span>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <span className="text-theme-muted">{t.statusPanel.lastCommitLabel}</span>
          )}

          <label
            className={`flex items-center gap-1 cursor-pointer transition ${
              runGitHooks ? 'text-blue-400 font-medium' : 'text-theme-muted hover:text-theme-main'
            }`}
            title={hookTooltip}
          >
            <input
              type="checkbox"
              data-testid="run-hooks-toolbar-checkbox"
              checked={runGitHooks}
              disabled={isBusy}
              onChange={(e) => setRunGitHooks?.(e.target.checked)}
              className="rounded border-theme-border-card bg-theme-card text-blue-500 focus:ring-0 cursor-pointer"
            />
            <span>{t.statusPanel.commitBox.runHooksLabel}</span>
          </label>

          {/* Commit Message History Clock Button */}
          <div className="relative" ref={historyRef}>
            <button
              onClick={() => setIsHistoryOpen(!isHistoryOpen)}
              className={`p-1 rounded transition cursor-pointer ml-0.5 ${
                isHistoryOpen
                  ? 'bg-blue-500/20 text-blue-400'
                  : 'text-theme-dim hover:text-theme-main hover:bg-theme-hover'
              }`}
              title={t.statusPanel.commitHistoryTooltip}
            >
              <Clock className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Statistics summary */}
        <div className="flex items-center gap-1.5 font-mono text-[11px]">
          {addedCount > 0 && (
            <span className="text-emerald-400 font-medium">{t.statusPanel.statsAdded(addedCount)}</span>
          )}
          {modifiedCount > 0 && (
            <span className="text-sky-400 font-medium">{t.statusPanel.statsModified(modifiedCount)}</span>
          )}
        </div>
      </div>

      {/* Floating Commit Message History Popup */}
      {isHistoryOpen && (
        <div
          ref={historyPopupRef}
          className="absolute left-2.5 right-2.5 bottom-[calc(100%-8px)] z-50 theme-dropdown-panel rounded-md shadow-2xl overflow-hidden flex flex-col text-xs text-theme-main max-h-56"
        >
          <div className="flex-1 overflow-y-auto divide-y divide-theme-border/30">
            {commitHistory.length === 0 ? (
              <div className="px-3 py-2 text-theme-dim text-[11px]">{t.statusPanel.noHistoryYet}</div>
            ) : (
              commitHistory.map((msg, idx) => {
                const isSelected = commitMessage.trim() === msg.trim();
                return (
                  <div
                    key={idx}
                    onClick={() => {
                      setCommitMessage(msg);
                      setIsHistoryOpen(false);
                    }}
                    className={`px-3 py-1.5 cursor-pointer truncate text-[11.5px] transition-colors ${
                      isSelected
                        ? 'bg-blue-600 text-white font-medium'
                        : 'hover:bg-blue-500/15 hover:text-blue-500 text-theme-main'
                    }`}
                    title={msg}
                  >
                    {msg}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Unified Codex Composer Floating Container */}
      <div className="flex-1 min-h-0 flex flex-col rounded-2xl bg-theme-input border border-theme-border-card focus-within:border-theme-dim transition-colors overflow-visible">
        {/* Seamless Textarea */}
        <textarea
          value={commitMessage}
          onChange={(e) => setCommitMessage(e.target.value)}
          placeholder={t.statusPanel.commitBox.placeholder}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              if (!isCommitDisabled) {
                onCommit(false);
              }
            }
          }}
          className="w-full flex-1 min-h-[44px] bg-transparent px-3 pt-2.5 pb-1.5 text-xs text-theme-main placeholder-theme-dim focus:outline-none resize-none font-sans"
        />

        {/* Live commit / hook progress strip */}
        {isCommitting && (
          <div
            data-testid="commit-progress-banner"
            className="mx-2.5 mb-1.5 px-2.5 py-1 rounded-lg bg-theme-subbar border border-theme-border flex items-center gap-2 text-[11px] text-theme-main shrink-0 min-w-0"
            title={commitProgressText || t.statusPanel.commitBox.preparingCommit}
          >
            <Loader2 className="w-3 h-3 animate-spin shrink-0 text-theme-muted" />
            <span className="truncate flex-1 font-mono text-[10.5px]">
              {commitProgressText || t.statusPanel.commitBox.preparingCommit}
            </span>
            {elapsedSeconds > 0 && (
              <span className="shrink-0 font-mono text-[10px] text-theme-dim">
                {t.statusPanel.commitBox.elapsedSeconds(elapsedSeconds)}
              </span>
            )}
          </div>
        )}

        {/* Integrated Composer Footer Bar */}
        <div className="flex items-center justify-between gap-1.5 px-2.5 pb-2 pt-1 shrink-0">
          <div className="relative shrink-0" ref={optionsRef}>
            <button
              type="button"
              data-testid="commit-options-btn"
              onClick={() => setIsOptionsOpen((prev) => !prev)}
              className={`relative p-1.5 rounded-lg transition-colors cursor-pointer shrink-0 ${
                isOptionsOpen || runGitHooks
                  ? 'text-theme-active-text bg-theme-active'
                  : 'text-theme-dim hover:text-theme-main hover:bg-theme-hover'
              }`}
              title={t.statusPanel.commitBox.commitOptionsTooltip}
            >
              <Settings className="w-3.5 h-3.5" />
              {runGitHooks && (
                <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-emerald-500" />
              )}
            </button>

            {isOptionsOpen && (
              <div className="absolute left-0 bottom-8 z-50 w-64 max-w-[calc(100vw-48px)] theme-dropdown-panel rounded-xl shadow-2xl p-2.5 text-xs text-theme-main border border-theme-border-card flex flex-col gap-2">
                <div className="px-1 text-[11px] font-medium text-theme-muted truncate" title={detectedProjectText}>
                  {detectedProjectText}
                </div>
                <label
                  className="flex items-start gap-2 cursor-pointer select-none p-1 rounded-lg hover:bg-theme-hover transition"
                  title={hookTooltip}
                >
                  <input
                    type="checkbox"
                    data-testid="run-hooks-popover-checkbox"
                    checked={runGitHooks}
                    disabled={isBusy}
                    onChange={(e) => setRunGitHooks?.(e.target.checked)}
                    className="mt-0.5 rounded border-theme-border-card bg-theme-card text-theme-main focus:ring-0 cursor-pointer"
                  />
                  <div className="flex flex-col gap-0.5">
                    <span className="font-medium text-theme-main">{t.statusPanel.commitBox.runHooksLabel}</span>
                    <span className="text-[10.5px] leading-snug text-theme-dim">
                      {t.statusPanel.commitBox.commitHooksOptionsDesc}
                    </span>
                  </div>
                </label>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            {conflictFiles.length > 0 ? (
              <button
                disabled
                className="px-2.5 py-1 bg-rose-500/15 text-rose-500 dark:text-rose-400 border border-rose-500/30 cursor-not-allowed rounded-lg text-xs font-medium shrink-0 flex items-center gap-1.5"
                title={t.statusPanel.cannotCommitConflicts(conflictFiles.length)}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>{t.statusPanel.groups.conflicts} ({conflictFiles.length})</span>
              </button>
            ) : (
              <>
                {/* Secondary Commit and Push Pill */}
                <button
                  disabled={isCommitDisabled}
                  aria-busy={Boolean(isCommitting)}
                  data-testid="commit-and-push-btn"
                  onClick={() => onCommit(true)}
                  className="px-2.5 py-1 bg-theme-subbar hover:bg-theme-hover active:scale-[0.99] disabled:opacity-40 disabled:cursor-not-allowed text-theme-main border border-theme-border rounded-lg text-[11.5px] font-medium flex items-center justify-center gap-1 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                  title={commitAndPushTooltip}
                >
                  <span className="whitespace-nowrap">
                    {t.statusPanel.commitBox.commitAndPushBtn}
                  </span>
                </button>

                {/* Codex High-Contrast Monochrome Primary Commit Pill */}
                <button
                  disabled={isCommitDisabled}
                  aria-busy={Boolean(isCommitting)}
                  data-testid="commit-submit-btn"
                  onClick={() => onCommit(false)}
                  className="px-3 py-1 bg-theme-cta hover:bg-theme-cta-hover active:scale-[0.99] disabled:opacity-35 disabled:cursor-not-allowed text-theme-cta-text rounded-lg text-[11.5px] font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap flex items-center justify-center gap-1.5"
                  title={commitTooltip}
                >
                  {isCommitting ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                      <span>{t.statusPanel.commitBox.committing}</span>
                    </>
                  ) : (
                    isAmend ? (t.statusPanel.commitBox.amendBtn || t.statusPanel.commitBox.amend) : t.statusPanel.commitBox.commitBtn
                  )}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
