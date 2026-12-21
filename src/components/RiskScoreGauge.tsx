interface RiskScoreGaugeProps {
  score: number;
  size?: number;
  subtitle?: string;
}

export function getScoreBand(score: number) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  if (clamped >= 71) {
    return {
      score: clamped,
      label: 'High Fraud Risk',
      shortLabel: 'HIGH RISK',
      stroke: '#ef4444',
      textClass: 'text-red-400',
      badgeClass: 'bg-red-500/15 border-red-500/40 text-red-300',
      track: 'rgba(239,68,68,0.16)',
    };
  }
  if (clamped >= 31) {
    return {
      score: clamped,
      label: 'Suspicious / Telemarketer',
      shortLabel: 'SUSPICIOUS',
      stroke: '#f59e0b',
      textClass: 'text-amber-400',
      badgeClass: 'bg-amber-500/15 border-amber-500/40 text-amber-300',
      track: 'rgba(245,158,11,0.16)',
    };
  }
  return {
    score: clamped,
    label: 'Safe / Low Risk',
    shortLabel: 'SAFE',
    stroke: '#10b981',
    textClass: 'text-emerald-400',
    badgeClass: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300',
    track: 'rgba(16,185,129,0.16)',
  };
}

export function RiskScoreGauge({ score, size = 148, subtitle }: RiskScoreGaugeProps) {
  const band = getScoreBand(score);
  const strokeWidth = Math.max(10, Math.round(size * 0.085));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - band.score / 100);

  return (
    <div className="flex flex-col items-center justify-center shrink-0">
      <div className="relative" style={{ width: size, height: size }}>
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
          role="img"
          aria-label={`Spam and risk score ${band.score} out of 100: ${band.label}`}
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={band.track}
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={band.stroke}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            className="transition-all duration-700 ease-out"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className={`font-mono text-3xl font-bold tabular-nums leading-none ${band.textClass}`}>
            {band.score}
          </span>
          <span className="text-[10px] font-mono text-slate-400 mt-1">/ 100</span>
          <span className={`text-[10px] font-semibold tracking-wide mt-1 ${band.textClass}`}>
            {band.shortLabel}
          </span>
        </div>
      </div>
      <p className={`text-xs font-medium mt-2 ${band.textClass}`}>{subtitle || band.label}</p>
    </div>
  );
}
