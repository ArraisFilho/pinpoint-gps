import React from "react";

export const FlagBR: React.FC<{ className?: string }> = ({ className = "h-3.5 w-5" }) => (
  <svg viewBox="0 0 20 14" className={`rounded-[2px] ${className}`} aria-hidden="true">
    <rect width="20" height="14" fill="#009B3A" />
    <polygon points="10,1.6 18.2,7 10,12.4 1.8,7" fill="#FEDF00" />
    <circle cx="10" cy="7" r="3.1" fill="#002776" />
    <path
      d="M7.1 6.4 Q10 5.5 12.9 7.3"
      fill="none"
      stroke="#FFFFFF"
      strokeWidth="0.65"
      strokeLinecap="round"
    />
  </svg>
);

export const FlagES: React.FC<{ className?: string }> = ({ className = "h-3.5 w-5" }) => (
  <svg viewBox="0 0 20 14" className={`rounded-[2px] ${className}`} aria-hidden="true">
    <rect width="20" height="14" fill="#AA151B" />
    <rect y="3.5" width="20" height="7" fill="#F1BF00" />
    <rect x="4.2" y="5.2" width="1.8" height="3.6" rx="0.5" fill="#AA151B" opacity="0.85" />
  </svg>
);

export const FlagUS: React.FC<{ className?: string }> = ({ className = "h-3.5 w-5" }) => (
  <svg viewBox="0 0 20 14" className={`rounded-[2px] ${className}`} aria-hidden="true">
    <rect width="20" height="14" fill="#FFFFFF" />
    <g fill="#B22234">
      <rect y="0" width="20" height="1.08" />
      <rect y="2.15" width="20" height="1.08" />
      <rect y="4.31" width="20" height="1.08" />
      <rect y="6.46" width="20" height="1.08" />
      <rect y="8.62" width="20" height="1.08" />
      <rect y="10.77" width="20" height="1.08" />
      <rect y="12.92" width="20" height="1.08" />
    </g>
    <rect width="8.6" height="7.54" fill="#3C3B6E" />
    <g fill="#FFFFFF">
      <circle cx="1.6" cy="1.5" r="0.42" />
      <circle cx="3.4" cy="1.5" r="0.42" />
      <circle cx="5.2" cy="1.5" r="0.42" />
      <circle cx="7.0" cy="1.5" r="0.42" />
      <circle cx="2.5" cy="2.9" r="0.42" />
      <circle cx="4.3" cy="2.9" r="0.42" />
      <circle cx="6.1" cy="2.9" r="0.42" />
      <circle cx="1.6" cy="4.3" r="0.42" />
      <circle cx="3.4" cy="4.3" r="0.42" />
      <circle cx="5.2" cy="4.3" r="0.42" />
      <circle cx="7.0" cy="4.3" r="0.42" />
      <circle cx="2.5" cy="5.8" r="0.42" />
      <circle cx="4.3" cy="5.8" r="0.42" />
      <circle cx="6.1" cy="5.8" r="0.42" />
    </g>
  </svg>
);
