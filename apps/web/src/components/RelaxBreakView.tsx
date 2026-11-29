import { useEffect, useState } from 'react';
import { Pause, Play, RotateCcw, Volume2, VolumeX, Wind } from 'lucide-react';

type PatternKey = 'box' | 'calm478';

const PATTERNS: Record<
  PatternKey,
  { name: string; phases: Array<{ label: string; seconds: number; scale: number }> }
> = {
  box: {
    name: 'Box Focus (4 · 4 · 4 · 4)',
    phases: [
      { label: 'Inhale gently', seconds: 4, scale: 1.24 },
      { label: 'Hold softly', seconds: 4, scale: 1.24 },
      { label: 'Exhale slow', seconds: 4, scale: 0.86 },
      { label: 'Rest open', seconds: 4, scale: 0.86 },
    ],
  },
  calm478: {
    name: 'Deep Unwind (4 · 7 · 8)',
    phases: [
      { label: 'Inhale deeply', seconds: 4, scale: 1.26 },
      { label: 'Hold steady', seconds: 7, scale: 1.26 },
      { label: 'Release breath', seconds: 8, scale: 0.84 },
    ],
  },
};

function playSoftChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(432, ctx.currentTime);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.4);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 1.45);
  } catch {
    // Audio optional
  }
}

export function RelaxBreakView() {
  const [minutes, setMinutes] = useState(3);
  const [patternKey, setPatternKey] = useState<PatternKey>('box');
  const [running, setRunning] = useState(false);
  const [remainingSec, setRemainingSec] = useState(180);
  const [elapsedCycleSec, setElapsedCycleSec] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const pattern = PATTERNS[patternKey];
  const cycleLength = pattern.phases.reduce((acc, p) => acc + p.seconds, 0);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          setRunning(false);
          if (soundEnabled) playSoftChime();
          return 0;
        }
        return prev - 1;
      });
      setElapsedCycleSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running, soundEnabled]);

  const cyclePos = elapsedCycleSec % cycleLength;
  let accum = 0;
  let currentPhase = pattern.phases[0];
  let phaseRemaining = currentPhase.seconds;
  for (const p of pattern.phases) {
    if (cyclePos < accum + p.seconds) {
      currentPhase = p;
      phaseRemaining = accum + p.seconds - cyclePos;
      break;
    }
    accum += p.seconds;
  }

  function selectDuration(mins: number) {
    setRunning(false);
    setMinutes(mins);
    setRemainingSec(mins * 60);
    setElapsedCycleSec(0);
  }

  function resetSession() {
    setRunning(false);
    setRemainingSec(minutes * 60);
    setElapsedCycleSec(0);
  }

  const mm = String(Math.floor(remainingSec / 60)).padStart(2, '0');
  const ss = String(remainingSec % 60).padStart(2, '0');

  return (
    <div className="flex flex-1 items-center justify-center p-6 overflow-y-auto">
      <section
        style={{ backgroundImage: 'var(--top-sheen)', boxShadow: 'var(--card-shadow)' }}
        className="w-full max-w-xl rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-8 text-center space-y-6"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 text-left">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-icon-tile)]">
              <Wind className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-[17px] font-semibold tracking-tight">Relax &amp; Reset</h2>
              <p className="text-[12px] text-[var(--text-muted)]">
                Take a quiet guided breathing break between decisions.
              </p>
            </div>
          </div>

          <button
            onClick={() => setSoundEnabled((v) => !v)}
            title="Toggle completion chime"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subcard)] text-[var(--text-secondary)]"
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
        </div>

        {/* Controls row */}
        <div className="flex flex-wrap items-center justify-center gap-2 text-[12px]">
          {[2, 3, 5, 10].map((m) => (
            <button
              key={m}
              onClick={() => selectDuration(m)}
              className={`rounded-xl border px-3 py-1.5 font-medium transition ${
                minutes === m
                  ? 'border-[var(--border-strong)] bg-[var(--bg-card-selected)] text-[var(--text-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-subcard)] text-[var(--text-secondary)]'
              }`}
            >
              {m} min
            </button>
          ))}
          <select
            value={patternKey}
            onChange={(e) => {
              setPatternKey(e.target.value as PatternKey);
              setElapsedCycleSec(0);
            }}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-3 py-1.5"
          >
            <option value="box">{PATTERNS.box.name}</option>
            <option value="calm478">{PATTERNS.calm478.name}</option>
          </select>
        </div>

        {/* Animated Breathing Orb */}
        <div className="flex flex-col items-center justify-center py-6">
          <div className="relative flex h-48 w-48 items-center justify-center">
            <div
              className="absolute inset-0 rounded-full border border-[var(--border-strong)] transition-transform duration-1000 ease-in-out"
              style={{
                backgroundColor: 'var(--pill-ice-bg)',
                transform: `scale(${running ? currentPhase.scale : 1})`,
              }}
            />
            <div className="relative z-10 space-y-1">
              <div className="text-[28px] font-semibold font-mono tracking-tight">
                {mm}:{ss}
              </div>
              <div className="text-[13px] font-medium text-[var(--text-secondary)]">
                {running
                  ? `${currentPhase.label} · ${phaseRemaining}s`
                  : remainingSec === 0
                    ? 'Session complete'
                    : 'Ready when you are'}
              </div>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center justify-center gap-3">
          <button
            onClick={() => {
              if (!running && remainingSec === 0) setRemainingSec(minutes * 60);
              if (!running && soundEnabled) playSoftChime();
              setRunning((v) => !v);
            }}
            style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-fg)' }}
            className="inline-flex items-center gap-2 rounded-xl px-6 py-2 text-[13px] font-semibold"
          >
            {running ? (
              <>
                <Pause className="h-4 w-4" /> Pause
              </>
            ) : (
              <>
                <Play className="h-4 w-4" /> Begin Session
              </>
            )}
          </button>

          <button
            onClick={resetSession}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subcard)] px-4 py-2 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </button>
        </div>
      </section>
    </div>
  );
}
