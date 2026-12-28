import React, { useId } from 'react';
import { APP_VERSION_LABEL } from '../../constants/version';

interface OmniGitLogoProps {
  size?: number;
  showText?: boolean;
  className?: string;
}

export function OmniGitLogo({ size = 24, showText = true, className = '' }: OmniGitLogoProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `og-bg-${uid}`;
  const sheenId = `og-sheen-${uid}`;
  const rimId = `og-rim-${uid}`;
  const ringOId = `og-ring-o-${uid}`;
  const ringGId = `og-ring-g-${uid}`;
  const nexusBgId = `og-nexus-bg-${uid}`;

  return (
    <div className={`flex items-center gap-2 select-none ${className}`}>
      {/* Refined v0.7.0 Precision Vector Interlocking OG + Git Nexus Emblem */}
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0 transition-transform duration-200 hover:scale-[1.03]"
      >
        <defs>
          <linearGradient id={bgId} x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#202736" />
            <stop offset="52%" stopColor="#141923" />
            <stop offset="100%" stopColor="#0d1118" />
          </linearGradient>

          <radialGradient id={sheenId} cx="50%" cy="14%" r="65%">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
          </radialGradient>

          <linearGradient id={rimId} x1="32" y1="3" x2="32" y2="61" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.24" />
            <stop offset="45%" stopColor="#94a3b8" stopOpacity="0.09" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0.34" />
          </linearGradient>

          <linearGradient id={ringOId} x1="12" y1="18" x2="35" y2="46" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#7dd3fc" />
            <stop offset="50%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#2563eb" />
          </linearGradient>

          <linearGradient id={ringGId} x1="29" y1="18" x2="53" y2="46" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#60a5fa" />
            <stop offset="55%" stopColor="#3b82f6" />
            <stop offset="100%" stopColor="#6366f1" />
          </linearGradient>

          <linearGradient id={nexusBgId} x1="26" y1="26" x2="38" y2="38" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1e293b" />
            <stop offset="100%" stopColor="#0f172a" />
          </linearGradient>
        </defs>

        {/* 1. Satin Charcoal-Obsidian Squircle Base & Hairline Specular Rim */}
        <rect x="3" y="3" width="58" height="58" rx="14.5" fill={`url(#${bgId})`} />
        <rect x="3" y="3" width="58" height="58" rx="14.5" fill={`url(#${sheenId})`} />
        <rect x="3.5" y="3.5" width="57" height="57" rx="14" stroke={`url(#${rimId})`} strokeWidth="1.2" />

        {/* 2. Left O-Ring (Precision Sapphire-Cyan, optically centered) */}
        <circle cx="24.1" cy="32" r="10.4" stroke={`url(#${ringOId})`} strokeWidth="4.5" fill="none" />

        {/* 3. Right G-Ring (Precision Cobalt-Indigo, optically centered) */}
        <path
          d="M 47.0 24.4 A 10.4 10.4 0 1 0 50.1 34.2 L 41.2 34.2"
          stroke={`url(#${ringGId})`}
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />

        {/* 4. Center Git Commit Nexus Token (centered at intersection x=32) */}
        <circle cx="32" cy="32" r="6.1" fill={`url(#${nexusBgId})`} stroke="#60a5fa" strokeOpacity="0.6" strokeWidth="1.1" />
        <path
          d="M 30.5 35.1 V 28.9 M 30.5 32.8 C 32.1 32.8 33.7 31.8 33.7 30.3"
          stroke="#bae6fd"
          strokeWidth="1.35"
          strokeLinecap="round"
          fill="none"
        />
        <circle cx="30.5" cy="28.7" r="1.25" fill="#e0f2fe" stroke="#38bdf8" strokeWidth="0.5" />
        <circle cx="33.7" cy="30.3" r="1.25" fill="#e0f2fe" stroke="#38bdf8" strokeWidth="0.5" />
        <circle cx="30.5" cy="35.1" r="1.25" fill="#e0f2fe" stroke="#38bdf8" strokeWidth="0.5" />
      </svg>

      {showText && (
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-[13px] tracking-tight text-theme-main font-sans">
            Omni<span className="text-theme-accent">Git</span>
          </span>
          <span className="px-1.5 py-0.2 rounded-md text-[10px] font-mono font-semibold bg-theme-card text-theme-main border border-theme-border-card">
            {APP_VERSION_LABEL}
          </span>
        </div>
      )}
    </div>
  );
}
