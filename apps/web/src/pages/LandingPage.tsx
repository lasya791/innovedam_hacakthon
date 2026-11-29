import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CalendarDays,
  CheckSquare,
  FolderKanban,
  Inbox,
  Layers,
  PenTool,
  ShieldCheck,
  Users,
  Wind,
} from 'lucide-react';

export function LandingPage() {
  const heroRef = useRef<HTMLElement>(null);
  const [maskPos, setMaskPos] = useState({ x: 680, y: 360 });
  const [btnHoverX, setBtnHoverX] = useState<number | null>(null);
  const [activeGuideStep, setActiveGuideStep] = useState(0);

  function handleHeroMouseMove(e: React.MouseEvent<HTMLElement>) {
    const rect = heroRef.current?.getBoundingClientRect();
    if (!rect) return;
    setMaskPos({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  }

  return (
    <div className="min-h-screen bg-[#090A0C] text-white selection:bg-indigo-500/30 overflow-x-hidden">
      {/* Header — strictly OneStop logo + Sign In + Sign Up */}
      <header className="absolute left-0 right-0 top-0 z-40 h-16 bg-transparent">
        <div className="mx-auto flex h-full max-w-[1280px] items-center px-6 sm:px-10">
          <Link to="/" className="inline-flex items-center gap-2.5 group">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-white via-[#c7d2fe] to-[#818cf8] text-[#090A0C] shadow-[0_0_20px_rgba(129,140,248,0.45)] transition-transform duration-200 group-hover:scale-105">
              <Layers className="h-4 w-4 stroke-[2.4]" />
            </div>
            <span className="text-[17px] font-bold tracking-tight text-white">OneStop</span>
          </Link>

          <div className="ml-auto flex items-center gap-3.5">
            <Link
              to="/auth?mode=login"
              className="border-button-grey inline-flex h-8 items-center justify-center px-4 text-[11px] font-bold uppercase tracking-[0.04em] text-white transition-all duration-200"
            >
              Sign In
            </Link>
            <Link
              to="/auth?mode=signup"
              className="border-button-grey inline-flex h-8 items-center justify-center px-4 text-[11px] font-bold uppercase tracking-[0.04em] text-white transition-all duration-200"
            >
              Sign Up
            </Link>
          </div>
        </div>
      </header>

      {/* First-Screen Hero — Huly.io replica with laser beam, cursor spotlight & orb CTA */}
      <main>
        <section
          ref={heroRef}
          onMouseMove={handleHeroMouseMove}
          className="relative min-h-screen overflow-hidden bg-[#090A0C] pt-[128px] sm:pt-[152px] pb-20"
        >
          {/* Ambient vertical blue-indigo light beam + horizon glow */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            {/* Soft upper atmosphere */}
            <div className="absolute -top-24 left-[52%] -translate-x-1/2 h-[480px] w-[780px] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(88,125,255,0.22)_0%,rgba(56,189,248,0.08)_42%,transparent_72%)] blur-2xl" />

            {/* Crisp cascading vertical beam */}
            <div className="animate-huly-beam absolute top-0 left-[56%] -translate-x-1/2 h-[640px] w-[260px] origin-top">
              <div className="mx-auto h-full w-[160px] bg-[linear-gradient(180deg,rgba(147,197,253,0.04)_0%,rgba(125,211,252,0.32)_45%,rgba(165,180,252,0.75)_88%,rgba(255,255,255,0.95)_100%)] blur-[26px]" />
              <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[18px] bg-[linear-gradient(180deg,rgba(255,255,255,0)_0%,rgba(191,219,254,0.45)_55%,rgba(255,255,255,0.95)_100%)] blur-[6px]" />
              <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[2px] bg-[linear-gradient(180deg,transparent_0%,rgba(224,242,254,0.5)_60%,#ffffff_100%)]" />
            </div>

            {/* Horizon impact flare on top of app frame */}
            <div className="absolute top-[370px] sm:top-[355px] left-[56%] -translate-x-1/2 h-[140px] w-[720px] bg-[radial-gradient(ellipse_at_center,rgba(219,234,254,0.65)_0%,rgba(99,102,241,0.35)_38%,transparent_72%)] blur-[22px]" />

            {/* Cursor-reactive subtle technical grid spotlight */}
            <div
              className="absolute inset-0 opacity-40 transition-opacity duration-300"
              style={{
                backgroundImage:
                  'linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)',
                backgroundSize: '48px 48px',
                maskImage: `radial-gradient(340px circle at ${maskPos.x}px ${maskPos.y}px, black 10%, transparent 75%)`,
                WebkitMaskImage: `radial-gradient(340px circle at ${maskPos.x}px ${maskPos.y}px, black 10%, transparent 75%)`,
              }}
            />
          </div>

          {/* Hero Copy & CTA */}
          <div className="relative z-30 mx-auto max-w-[1280px] px-6 sm:px-10">
            <h1 className="max-w-[660px] bg-gradient-to-br from-white from-30% via-[#d5d8f6] via-80% to-[#fdf7fe] bg-clip-text text-[46px] sm:text-[68px] lg:text-[82px] font-semibold leading-[0.93] tracking-[-0.035em] text-transparent">
              Everything App for your teams
            </h1>

            {/* See in Action button with Huly warm radial orb animation */}
            <div className="mt-9 sm:mt-11">
              <div className="relative inline-flex items-center z-10 group">
                {/* Outer ambient light halo */}
                <div className="pointer-events-none absolute left-1/2 top-1/2 h-[calc(100%+10px)] w-[calc(100%+10px)] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(50%_50%_at_50%_50%,rgba(255,190,140,0.45)_0%,rgba(255,170,129,0)_100%)] blur-[8px] opacity-80 group-hover:opacity-100 transition-opacity duration-300" />

                <Link
                  to="/app"
                  onMouseMove={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    setBtnHoverX(e.clientX - r.left - r.width / 2);
                  }}
                  onMouseLeave={() => setBtnHoverX(null)}
                  className="relative z-10 flex h-10 items-center justify-center space-x-2 overflow-hidden rounded-full border border-white/60 bg-[#d1d1d1] px-12 sm:px-14 text-[12px] font-bold uppercase tracking-[-0.015em] text-[#5A250A] transition-transform duration-200 active:scale-[0.98]"
                >
                  {/* Sweeping / cursor-following warm inner orb */}
                  <div
                    className={`pointer-events-none absolute -z-10 flex w-[210px] items-center justify-center transition-transform duration-150 ${
                      btnHoverX === null ? 'animate-huly-orb' : ''
                    }`}
                    style={
                      btnHoverX !== null
                        ? { transform: `translateX(${btnHoverX}px) translateZ(0)` }
                        : undefined
                    }
                  >
                    <div className="absolute top-1/2 h-[120px] w-[120px] -translate-y-1/2 bg-[radial-gradient(50%_50%_at_50%_50%,#FFFFF5_3.5%,#FFAA81_26.5%,#FFDA9F_37.5%,rgba(255,170,129,0.5)_49%,rgba(210,106,58,0)_92.5%)]" />
                    <div className="absolute top-1/2 h-[104px] w-[204px] -translate-y-1/2 bg-[radial-gradient(43.3%_44.23%_at_50%_49.51%,#FFFFF7_29%,#FFFACD_48.5%,#F4D2BF_60.71%,rgba(214,211,210,0)_100%)] blur-[5px]" />
                  </div>

                  <span className="relative z-10 text-[#5A250A]">See in Action</span>
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    fill="none"
                    viewBox="0 0 17 9"
                    className="relative z-10 h-[9px] w-[17px] text-[#5A250A] transition-transform duration-200 group-hover:translate-x-1"
                  >
                    <path
                      fill="currentColor"
                      fillRule="evenodd"
                      d="m12.495 0 4.495 4.495-4.495 4.495-.99-.99 2.805-2.805H0v-1.4h14.31L11.505.99z"
                      clipRule="evenodd"
                    />
                  </svg>
                </Link>
              </div>
            </div>

            {/* Interactive Huly-style Workspace Window Emerging Under the Light Beam */}
            <div className="relative mx-auto mt-14 sm:mt-16 max-w-[1040px]">
              {/* Top edge luminous border highlight */}
              <div className="pointer-events-none absolute -top-px left-[18%] right-[10%] h-[1.5px] bg-[linear-gradient(90deg,transparent,rgba(191,219,254,0.85),#ffffff,rgba(165,180,252,0.85),transparent)] z-20" />

              <div className="relative rounded-t-[14px] border border-white/15 bg-[#0e1015] shadow-[0_-20px_90px_rgba(79,115,255,0.22)] overflow-hidden">
                <img
                  src="/dashboard-preview-v2.jpg"
                  alt="OneStop Decision Inbox and Unified Team Workspace"
                  className="block w-full h-auto select-none"
                />
              </div>

              {/* Subtle bottom mist fade matching huly.io */}
              <div className="pointer-events-none absolute bottom-0 left-0 right-0 z-20 h-24 bg-gradient-to-b from-transparent via-[#090A0C]/75 to-[#090A0C]" />
            </div>

            {/* Bottom capability ticker matching huly.io */}
            <div className="relative z-30 -mt-12 text-[13px] tracking-[-0.01em]">
              <p className="mb-3 font-light text-white/60">
                Everything you need for productive team work:
              </p>
              <ul className="flex flex-wrap items-center font-semibold text-white">
                {[
                  'Decision Inbox',
                  'Action To-Do',
                  'Projects & Docs',
                  'Google Calendar',
                  'Whiteboard',
                  'Relax Break',
                ].map((label, idx) => (
                  <li key={label} className="inline-flex items-center">
                    {idx > 0 && (
                      <span className="mx-2.5 inline-block h-[3px] w-[3px] rounded-full bg-white/30" />
                    )}
                    <span>{label}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Second Home Section — Huly Dual-Glow Frame (Orange Bottom-Left + Blue Top-Right) + User Manual & 3x2 App Capabilities */}
        <section className="relative bg-[#090A0C] px-6 sm:px-10 pt-16 pb-28">
          <div className="mx-auto max-w-[1040px]">
            {/* Section Lead Text */}
            <div className="mb-12 text-center space-y-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#60a5fa]">
                Everyday User Walkthrough
              </p>
              <h2 className="text-[28px] sm:text-[40px] font-semibold tracking-[-0.03em] text-white">
                How OneStop works for your team
              </h2>
              <p className="mx-auto max-w-[600px] text-[14px] leading-[1.6] text-white/55">
                One calm workspace where plan changes automatically route into personal checklists, project timelines, Google Calendar, and shared whiteboards — without noisy broadcasts or private leaks.
              </p>
            </div>

            {/* Dual-Glow Featured User Manual Window (matching huly.io orange + blue edge halo) */}
            <div className="relative mx-auto max-w-[820px]">
              {/* Bottom-left Warm Orange/Amber Halo */}
              <div className="pointer-events-none absolute -bottom-10 -left-10 h-64 w-72 rounded-full bg-[radial-gradient(circle_at_center,rgba(251,146,60,0.48)_0%,rgba(234,88,12,0.18)_45%,transparent_72%)] blur-2xl" />
              {/* Top-right Electric Blue Halo */}
              <div className="pointer-events-none absolute -top-10 -right-10 h-64 w-72 rounded-full bg-[radial-gradient(circle_at_center,rgba(96,165,250,0.52)_0%,rgba(37,99,235,0.22)_45%,transparent_72%)] blur-2xl" />

              {/* Crisp edge border glow */}
              <div className="relative rounded-[18px] p-[1px] bg-[linear-gradient(225deg,rgba(147,197,253,0.9)_0%,rgba(59,130,246,0.35)_28%,rgba(255,255,255,0.12)_52%,rgba(251,146,60,0.45)_78%,rgba(253,186,116,0.92)_100%)] shadow-[0_24px_80px_rgba(0,0,0,0.85)]">
                <div className="rounded-[17px] bg-[#0B0D12] overflow-hidden">
                  {/* Window Top Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] bg-[#0d1016] px-5 py-3 text-[11.5px]">
                    <div className="flex items-center gap-2.5 text-white/75 font-medium">
                      <span className="h-2 w-2 rounded-full bg-[#60a5fa]" />
                      <span>OneStop Quick-Start Manual</span>
                      <span className="text-white/30">·</span>
                      <span className="text-white/45 font-normal">Click any space to preview the workflow</span>
                    </div>
                    <Link
                      to="/app"
                      className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-white/80 hover:bg-white/[0.08] transition"
                    >
                      Open App <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>

                  {/* Interactive Huly-Styled Branching User Manual Flowchart */}
                  <div className="px-5 py-6 border-b border-white/[0.06] bg-[#0a0c10]/70">
                    {/* Desktop Branching Flow Matching User Diagram + Dual Blue/Orange Theme */}
                    <div className="hidden md:block relative mx-auto max-w-[760px]">
                      <div className="relative h-[232px] w-full">
                        {/* Crisp SVG Orthogonal Connector Paths + Arrowheads */}
                        <svg
                          viewBox="0 0 1000 232"
                          preserveAspectRatio="none"
                          className="pointer-events-none absolute inset-0 h-full w-full"
                        >
                          <defs>
                            <marker
                              id="onestop-arrow"
                              viewBox="0 0 10 10"
                              refX="8"
                              refY="5"
                              markerWidth="6"
                              markerHeight="6"
                              orient="auto-start-reverse"
                            >
                              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="rgba(147,197,253,0.85)" />
                            </marker>
                            <marker
                              id="onestop-arrow-amber"
                              viewBox="0 0 10 10"
                              refX="8"
                              refY="5"
                              markerWidth="6"
                              markerHeight="6"
                              orient="auto-start-reverse"
                            >
                              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="rgba(253,186,116,0.9)" />
                            </marker>
                          </defs>

                          {/* 1 -> 2 */}
                          <path
                            d="M 325 30 L 365 30 L 365 24 L 642 24"
                            fill="none"
                            stroke={
                              activeGuideStep === 0 || activeGuideStep === 1
                                ? 'rgba(96,165,250,0.85)'
                                : 'rgba(255,255,255,0.2)'
                            }
                            strokeWidth="1.6"
                            vectorEffect="non-scaling-stroke"
                            markerEnd="url(#onestop-arrow)"
                          />
                          {/* 1 -> 4 */}
                          <path
                            d="M 325 56 L 560 56 L 560 100 L 642 100"
                            fill="none"
                            stroke={
                              activeGuideStep === 0 || activeGuideStep === 3
                                ? 'rgba(251,146,60,0.85)'
                                : 'rgba(255,255,255,0.2)'
                            }
                            strokeWidth="1.6"
                            vectorEffect="non-scaling-stroke"
                            markerEnd="url(#onestop-arrow-amber)"
                          />
                          {/* 3 -> 4 */}
                          <path
                            d="M 325 142 L 560 142 L 560 120 L 642 120"
                            fill="none"
                            stroke={
                              activeGuideStep === 2 || activeGuideStep === 3
                                ? 'rgba(96,165,250,0.85)'
                                : 'rgba(255,255,255,0.2)'
                            }
                            strokeWidth="1.6"
                            vectorEffect="non-scaling-stroke"
                            markerEnd="url(#onestop-arrow)"
                          />
                          {/* 3 -> 5 */}
                          <path
                            d="M 325 168 L 365 168 L 365 198 L 642 198"
                            fill="none"
                            stroke={
                              activeGuideStep === 2 || activeGuideStep === 4
                                ? 'rgba(251,146,60,0.85)'
                                : 'rgba(255,255,255,0.2)'
                            }
                            strokeWidth="1.6"
                            vectorEffect="non-scaling-stroke"
                            markerEnd="url(#onestop-arrow-amber)"
                          />
                        </svg>

                        {/* Edge Label Pills */}
                        {[
                          { label: 'Alerts only affected teams', top: '12px', left: '49.5%', active: activeGuideStep === 0 || activeGuideStep === 1 },
                          { label: 'Adds due dates', top: '44px', left: '45.5%', active: activeGuideStep === 0 || activeGuideStep === 3 },
                          { label: 'Milestones show up on', top: '130px', left: '45.5%', active: activeGuideStep === 2 || activeGuideStep === 3 },
                          { label: 'Sketch ideas together', top: '186px', left: '49.5%', active: activeGuideStep === 2 || activeGuideStep === 4 },
                        ].map((edge) => (
                          <div
                            key={edge.label}
                            style={{ top: edge.top, left: edge.left }}
                            className={`pointer-events-none absolute -translate-x-1/2 rounded-md border px-2.5 py-0.5 text-[10.5px] font-medium whitespace-nowrap backdrop-blur-sm transition ${
                              edge.active
                                ? 'border-[#60a5fa]/45 bg-[#111827] text-white/95'
                                : 'border-white/[0.12] bg-[#0e1118] text-white/60'
                            }`}
                          >
                            {edge.label}
                          </div>
                        ))}

                        {/* Left Node 1 */}
                        <button
                          type="button"
                          onClick={() => setActiveGuideStep(0)}
                          style={{ top: '18px', left: 0, width: '32.5%' }}
                          className={`absolute flex items-center gap-2 rounded-xl border px-3.5 py-3 text-left text-[12px] font-semibold transition ${
                            activeGuideStep === 0
                              ? 'border-[#fb923c]/70 bg-[#fb923c]/12 text-white shadow-[0_0_24px_rgba(251,146,60,0.22)]'
                              : 'border-white/[0.14] bg-[#141720] text-white/85 hover:border-white/30'
                          }`}
                        >
                          <Inbox className="h-3.5 w-3.5 text-[#fb923c] shrink-0" />
                          <span className="truncate">1. Plan Changes (Decision Inbox)</span>
                        </button>

                        {/* Left Node 3 */}
                        <button
                          type="button"
                          onClick={() => setActiveGuideStep(2)}
                          style={{ top: '130px', left: 0, width: '32.5%' }}
                          className={`absolute flex items-center gap-2 rounded-xl border px-3.5 py-3 text-left text-[12px] font-semibold transition ${
                            activeGuideStep === 2
                              ? 'border-[#60a5fa]/70 bg-[#60a5fa]/12 text-white shadow-[0_0_24px_rgba(96,165,250,0.22)]'
                              : 'border-white/[0.14] bg-[#141720] text-white/85 hover:border-white/30'
                          }`}
                        >
                          <FolderKanban className="h-3.5 w-3.5 text-[#60a5fa] shrink-0" />
                          <span className="truncate">3. Plan Work (Projects and Docs)</span>
                        </button>

                        {/* Right Node 2 */}
                        <button
                          type="button"
                          onClick={() => setActiveGuideStep(1)}
                          style={{ top: '4px', left: '64.5%', width: '35.5%' }}
                          className={`absolute flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-left text-[12px] font-semibold transition ${
                            activeGuideStep === 1
                              ? 'border-[#60a5fa]/70 bg-[#60a5fa]/12 text-white shadow-[0_0_24px_rgba(96,165,250,0.22)]'
                              : 'border-white/[0.14] bg-[#141720] text-white/85 hover:border-white/30'
                          }`}
                        >
                          <CheckSquare className="h-3.5 w-3.5 text-[#60a5fa] shrink-0" />
                          <span className="truncate">2. Your Tasks Appear (To-Do)</span>
                        </button>

                        {/* Right Node 4 */}
                        <button
                          type="button"
                          onClick={() => setActiveGuideStep(3)}
                          style={{ top: '88px', left: '64.5%', width: '35.5%' }}
                          className={`absolute flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-left text-[12px] font-semibold transition ${
                            activeGuideStep === 3
                              ? 'border-[#60a5fa]/70 bg-[#60a5fa]/12 text-white shadow-[0_0_24px_rgba(96,165,250,0.22)]'
                              : 'border-white/[0.14] bg-[#141720] text-white/85 hover:border-white/30'
                          }`}
                        >
                          <CalendarDays className="h-3.5 w-3.5 text-[#60a5fa] shrink-0" />
                          <span className="truncate">4. Your Schedule Updates (Calendar)</span>
                        </button>

                        {/* Right Node 5 */}
                        <button
                          type="button"
                          onClick={() => setActiveGuideStep(4)}
                          style={{ top: '175px', left: '64.5%', width: '35.5%' }}
                          className={`absolute flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-left text-[12px] font-semibold transition ${
                            activeGuideStep === 4
                              ? 'border-[#fb923c]/70 bg-[#fb923c]/12 text-white shadow-[0_0_24px_rgba(251,146,60,0.22)]'
                              : 'border-white/[0.14] bg-[#141720] text-white/85 hover:border-white/30'
                          }`}
                        >
                          <PenTool className="h-3.5 w-3.5 text-[#fb923c] shrink-0" />
                          <span className="truncate">5. Visual Brainstorm (Whiteboard)</span>
                        </button>
                      </div>

                      {/* Centered Bottom Node 6 */}
                      <div className="mt-2 flex justify-center">
                        <button
                          type="button"
                          onClick={() => setActiveGuideStep(5)}
                          className={`flex items-center gap-2 rounded-xl border px-5 py-2.5 text-[12px] font-semibold transition ${
                            activeGuideStep === 5
                              ? 'border-[#60a5fa]/70 bg-[#60a5fa]/12 text-white shadow-[0_0_24px_rgba(96,165,250,0.22)]'
                              : 'border-white/[0.14] bg-[#141720] text-white/85 hover:border-white/30'
                          }`}
                        >
                          <Wind className="h-3.5 w-3.5 text-[#60a5fa] shrink-0" />
                          <span>6. Take a Breather (Relax Break)</span>
                        </button>
                      </div>
                    </div>

                    {/* Compact Mobile Fallback Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 md:hidden text-[11.5px]">
                      {[
                        { idx: 0, label: '1. Plan Changes (Decision Inbox)', icon: Inbox },
                        { idx: 1, label: '2. Your Tasks Appear (To-Do)', icon: CheckSquare },
                        { idx: 2, label: '3. Plan Work (Projects and Docs)', icon: FolderKanban },
                        { idx: 3, label: '4. Your Schedule Updates (Calendar)', icon: CalendarDays },
                        { idx: 4, label: '5. Visual Brainstorm (Whiteboard)', icon: PenTool },
                        { idx: 5, label: '6. Take a Breather (Relax Break)', icon: Wind },
                      ].map((item) => {
                        const Icon = item.icon;
                        return (
                          <button
                            key={item.label}
                            type="button"
                            onClick={() => setActiveGuideStep(item.idx)}
                            className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left font-semibold ${
                              activeGuideStep === item.idx
                                ? 'border-[#60a5fa]/70 bg-[#60a5fa]/12 text-white'
                                : 'border-white/[0.12] bg-[#141720] text-white/80'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5 text-[#60a5fa] shrink-0" />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Manual Card Details List (Interactive Walkthrough Rows matching dark issue list style) */}
                  <div className="divide-y divide-white/[0.06]">
                    {[
                      {
                        tag: 'Decision Inbox',
                        pill: 'Know What Changed',
                        summary: 'Test "what-if" changes safely in Drafts before acting. Once Approved, OneStop traces connected work and notifies only the affected owners—while masking private reasons automatically.',
                        flow: 'Pick a Decision  →  See Direct & Downstream Teams  →  Send Alerts (or Undispatch / Reverse anytime)',
                      },
                      {
                        tag: 'Team To-Do',
                        pill: 'Your Clear Checklist',
                        summary: 'Every dispatched notification turns into a focused To-Do item for the right person. Mark items Done or Flag a Conflict with a note—cancelled plans update themselves.',
                        flow: 'Receive Action Task  →  Mark Complete or Flag Conflict  →  Auto-updates if reversed',
                      },
                      {
                        tag: 'Projects & Docs',
                        pill: 'Teams, Dates & Notes',
                        summary: 'Create team projects, assign Leads & Contributors, set start and target dates, and capture milestones and project documentation in a single living timeline.',
                        flow: 'Create Project + Dates  →  Assign Team Members  →  Add Timeline Docs & Milestones',
                      },
                      {
                        tag: 'Calendar',
                        pill: 'Two-Way Google Sync',
                        summary: 'Add an event or milestone in OneStop and see it in your Google Calendar—or edit in Google Calendar and sync back cleanly, with sensitive details redacted automatically.',
                        flow: 'Add Milestone / Event  →  Syncs to Google Calendar  ↔  Updates pull back into Agenda',
                      },
                      {
                        tag: 'Whiteboard',
                        pill: 'Infinite Canvas',
                        summary: 'Whenever text isn’t enough, switch to an endless drawing board for architecture flowcharts, sticky-note brainstorms, and team diagrams saved per team or project.',
                        flow: 'Pick Team or Project Board  →  Sketch Flowcharts & Sticky Notes  →  Save Canvas',
                      },
                      {
                        tag: 'Relax Break',
                        pill: '2–10 Min Reset',
                        summary: 'Built-in guided breathing timer (Box Focus or Deep Unwind) with gentle completion chimes so teammates can pause and recharge right inside the workspace.',
                        flow: 'Choose 2–10 Min  →  Follow Breathing Orb  →  Return Refreshed',
                      },
                    ].map((row, idx) => {
                      const isSelected = activeGuideStep === idx;
                      return (
                        <button
                          key={row.tag}
                          type="button"
                          onClick={() => setActiveGuideStep(idx)}
                          className={`w-full text-left px-5 py-3.5 transition ${
                            isSelected ? 'bg-white/[0.045]' : 'hover:bg-white/[0.025]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <span className="h-2 w-2 rounded-full bg-[#60a5fa]" />
                              <span className="text-[13px] font-medium text-white">{row.tag}</span>
                              <span className="rounded border border-[#60a5fa]/30 bg-[#60a5fa]/10 px-2 py-0.5 text-[10px] font-medium text-[#93c5fd]">
                                {row.pill}
                              </span>
                            </div>
                            <span className="font-mono text-[10.5px] text-white/35">Step 0{idx + 1}</span>
                          </div>
                          <p className="mt-1.5 text-[12px] leading-[1.55] text-white/55">
                            {row.summary}
                          </p>
                          {isSelected && (
                            <div className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 font-mono text-[10.5px] text-[#93c5fd]">
                              {row.flow}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* 3x2 Minimal Dark Feature Grid (exact Huly second-screen spacing & blue icons) */}
            <div className="mt-20 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-10 gap-y-12 max-w-[820px] mx-auto">
              {[
                {
                  icon: Inbox,
                  title: 'Targeted\nDecision Inbox',
                  desc: 'Alert only the teams with real downstream work impacted, while testing drafts privately first.',
                },
                {
                  icon: ShieldCheck,
                  title: 'Zero-leak\nconfidentiality',
                  desc: 'Private executive updates route safe operational instructions without exposing sensitive details.',
                },
                {
                  icon: CalendarDays,
                  title: 'Two-way\nCalendar sync',
                  desc: 'Milestones and actions added in OneStop mirror straight into your Google Calendar and vice versa.',
                },
                {
                  icon: FolderKanban,
                  title: 'Projects &\ntimeline docs',
                  desc: 'Create projects, pick your working team, set start and target dates, and track milestones.',
                },
                {
                  icon: PenTool,
                  title: 'Infinite canvas\n& focus break',
                  desc: 'Map workflows on endless whiteboards or recharge with a quick guided breathing session.',
                },
                {
                  icon: Users,
                  title: 'Clustered team\nonboarding',
                  desc: 'Admins organize the team tree while Managers and Leads invite and approve joiners cleanly.',
                },
              ].map((feat) => {
                const Icon = feat.icon;
                return (
                  <div key={feat.title} className="space-y-3">
                    <div className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#3b82f6]/15 text-[#60a5fa] ring-1 ring-[#60a5fa]/30 shadow-[0_0_20px_rgba(59,130,246,0.22)]">
                      <Icon className="h-4 w-4" />
                    </div>
                    <h3 className="whitespace-pre-line text-[20px] font-medium leading-[1.2] tracking-[-0.02em] text-white">
                      {feat.title}
                    </h3>
                    <p className="text-[12.5px] leading-[1.6] text-white/45">
                      {feat.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
