import React, { useState } from 'react';
import {
  FolderGit2,
  RotateCw,
  Settings,
  AlertCircle,
  CheckCircle2,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowDownToLine,
  GitBranch,
  Plus,
  Copy,
  Check,
  X,
} from 'lucide-react';
import { useTranslation } from '../../locales';

export type DashboardMetricClickTarget = 'all' | 'dirty' | 'outgoing' | 'services';

interface WorkspaceHeroHeaderProps {
  workspaceName: string;
  rootPath: string;
  totalRepos: number;
  totalUncommitted: number;
  totalIncoming: number;
  totalOutgoing: number;
  runningServicesCount: number;
  batchAction: 'sync' | 'pull' | 'checkout' | null;
  onSyncAll: () => void;
  onBatchPull: () => void;
  onBatchCheckout: (branchName: string) => Promise<void>;
  onAddRepo: () => void;
  onOpenConfig: () => void;
  onMetricClick: (target: DashboardMetricClickTarget) => void;
}

export const WorkspaceHeroHeader: React.FC<WorkspaceHeroHeaderProps> = ({
  workspaceName,
  rootPath,
  totalRepos,
  totalUncommitted,
  totalIncoming,
  totalOutgoing,
  runningServicesCount,
  batchAction,
  onSyncAll,
  onBatchPull,
  onBatchCheckout,
  onAddRepo,
  onOpenConfig,
  onMetricClick,
}) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const [showCheckoutBar, setShowCheckoutBar] = useState(false);
  const [branchInput, setBranchInput] = useState('');

  const isBusy = batchAction !== null;

  const handleCopyPath = async () => {
    if (!rootPath) return;
    try {
      await navigator.clipboard.writeText(rootPath);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  const submitBatchCheckout = async () => {
    const trimmed = branchInput.trim();
    if (!trimmed || isBusy) return;
    await onBatchCheckout(trimmed);
    setBranchInput('');
    setShowCheckoutBar(false);
  };

  return (
    <div className="pb-3 border-b border-theme-border transition-colors">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Left: Compact Workspace Identity + Inline Interactive Metrics */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="p-1.5 rounded-lg bg-theme-hover text-theme-main shrink-0">
              <FolderGit2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="text-sm font-semibold text-theme-main tracking-tight truncate">
                  {workspaceName}
                </h1>
                {rootPath && (
                  <button
                    type="button"
                    onClick={handleCopyPath}
                    className="hidden sm:inline-flex items-center gap-1 text-[11px] text-theme-dim hover:text-theme-main font-mono truncate max-w-[220px] px-1.5 py-0.5 rounded hover:bg-theme-hover transition-colors cursor-pointer"
                    title={`${rootPath}\n${copied ? t.dashboard.defaultHub.copiedPathToast : t.dashboard.defaultHub.copyPathTooltip}`}
                  >
                    <span className="truncate">{rootPath}</span>
                    {copied ? (
                      <Check className="w-3 h-3 text-emerald-500 shrink-0" />
                    ) : (
                      <Copy className="w-2.5 h-2.5 shrink-0 opacity-70" />
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="hidden md:block h-4 w-[1px] bg-theme-border shrink-0" />

          {/* Interactive Compact Metrics Pills */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => onMetricClick('all')}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-theme-subbar hover:bg-theme-hover border border-theme-border text-theme-main font-medium transition-colors cursor-pointer"
            >
              <span>{t.dashboard.defaultHub.reposCount(totalRepos)}</span>
            </button>

            <button
              type="button"
              onClick={() => onMetricClick(totalUncommitted > 0 ? 'dirty' : 'all')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-medium transition-colors cursor-pointer ${
                totalUncommitted > 0
                  ? 'bg-amber-500/12 border-amber-500/30 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20'
                  : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15'
              }`}
            >
              {totalUncommitted > 0 ? (
                <AlertCircle className="w-3 h-3 shrink-0" />
              ) : (
                <CheckCircle2 className="w-3 h-3 shrink-0" />
              )}
              <span>{t.dashboard.defaultHub.uncommittedTotal(totalUncommitted)}</span>
            </button>

            {(totalIncoming > 0 || totalOutgoing > 0) && (
              <button
                type="button"
                onClick={() => onMetricClick('outgoing')}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-theme-subbar hover:bg-theme-hover border border-theme-border font-mono text-[11px] transition-colors cursor-pointer"
              >
                {totalIncoming > 0 && (
                  <span className="inline-flex items-center gap-0.5 text-sky-600 dark:text-sky-400 font-semibold">
                    <ArrowDownLeft className="w-3 h-3" />
                    {totalIncoming}
                  </span>
                )}
                {totalOutgoing > 0 && (
                  <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                    <ArrowUpRight className="w-3 h-3" />
                    {totalOutgoing}
                  </span>
                )}
              </button>
            )}

            {runningServicesCount > 0 && (
              <button
                type="button"
                onClick={() => onMetricClick('services')}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/10 hover:bg-emerald-500/15 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 font-medium transition-colors cursor-pointer"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                <span>{t.dashboard.defaultHub.quickActionServicesSubtitle(runningServicesCount)}</span>
              </button>
            )}
          </div>
        </div>

        {/* Right: Practical Multi-Repo Batch Controls */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {totalRepos > 0 && (
            <>
              <button
                type="button"
                onClick={onBatchPull}
                disabled={isBusy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-theme-cta hover:bg-theme-cta-hover text-theme-cta-text text-xs font-medium transition-colors cursor-pointer disabled:opacity-45"
                title={t.sidebar.batchPullTooltip}
              >
                <ArrowDownToLine className={`w-3.5 h-3.5 ${batchAction === 'pull' ? 'animate-bounce' : ''}`} />
                <span>{batchAction === 'pull' ? t.dashboard.defaultHub.batchPulling : t.dashboard.defaultHub.batchPullBtn}</span>
              </button>

              <button
                type="button"
                onClick={onSyncAll}
                disabled={isBusy}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-theme-hover text-xs text-theme-muted hover:text-theme-main font-medium transition-colors cursor-pointer disabled:opacity-50"
                title={t.sidebar.batchFetchTooltip}
              >
                <RotateCw className={`w-3.5 h-3.5 ${batchAction === 'sync' ? 'animate-spin text-theme-main' : 'text-theme-dim'}`} />
                <span>{batchAction === 'sync' ? t.dashboard.defaultHub.syncing : t.dashboard.defaultHub.syncAll}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowCheckoutBar((v) => !v)}
                disabled={isBusy}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                  showCheckoutBar
                    ? 'bg-theme-active text-theme-active-text'
                    : 'hover:bg-theme-hover text-theme-muted hover:text-theme-main'
                }`}
                title={t.sidebar.batchCheckoutTooltip}
              >
                <GitBranch className="w-3.5 h-3.5 text-theme-dim" />
                <span className="hidden xl:inline">{t.dashboard.defaultHub.batchCheckoutBtn}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onAddRepo}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-theme-hover text-xs text-theme-muted hover:text-theme-main font-medium transition-colors cursor-pointer"
            title={t.dashboard.defaultHub.addRepoBtn}
          >
            <Plus className="w-3.5 h-3.5 text-theme-dim" />
            <span className="hidden sm:inline">{t.dashboard.defaultHub.addRepoBtn}</span>
          </button>

          <button
            type="button"
            onClick={onOpenConfig}
            className="p-1.5 rounded-lg hover:bg-theme-hover text-theme-dim hover:text-theme-main transition-colors cursor-pointer"
            title={t.dashboard.defaultHub.configureDashboard}
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Optional Inline Batch Checkout Strip */}
      {showCheckoutBar && (
        <div className="mt-2.5 pt-2.5 border-t border-theme-border-subtle flex items-center gap-2">
          <GitBranch className="w-3.5 h-3.5 text-theme-muted shrink-0" />
          <input
            type="text"
            value={branchInput}
            onChange={(e) => setBranchInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                submitBatchCheckout();
              } else if (e.key === 'Escape') {
                setShowCheckoutBar(false);
              }
            }}
            placeholder={t.dashboard.defaultHub.batchCheckoutPlaceholder}
            autoFocus
            className="flex-1 min-w-0 px-2.5 py-1 rounded-lg bg-theme-input border border-theme-border-card text-xs font-mono text-theme-main placeholder:text-theme-dim focus:outline-none focus:border-theme-dim"
          />
          <button
            type="button"
            disabled={!branchInput.trim() || isBusy}
            onClick={submitBatchCheckout}
            className="px-3 py-1 rounded-lg bg-theme-cta hover:bg-theme-cta-hover disabled:opacity-40 text-theme-cta-text text-xs font-medium transition-colors cursor-pointer shrink-0"
          >
            {t.dashboard.defaultHub.batchCheckoutApply}
          </button>
          <button
            type="button"
            onClick={() => setShowCheckoutBar(false)}
            className="p-1 rounded-lg text-theme-dim hover:text-theme-main hover:bg-theme-hover transition-colors cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
