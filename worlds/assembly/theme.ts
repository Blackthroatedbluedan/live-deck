/** Text panels, chart HUD and labels for the factory: graphite, off-white and safety yellow. */
export const ASSEMBLY_CSS = `
:root {
  --bg: #d9d7d2;
  --text: #f3f0e8;
  --muted: #c3c0b8;
  --accent: #ffc20e;
  --accent2: #ff6a1a;
  --border: rgba(255, 255, 255, 0.14);
  --panel: rgba(30, 34, 41, 0.9);
  --cat: 19px;
  --val: 21px;
  --chip: 2px 8px;
  --img: 300px;
}
#canvas-host::after {
  content: ""; position: absolute; inset: 0; pointer-events: none; z-index: 1;
  background: radial-gradient(ellipse at 50% 45%, transparent 62%, rgba(40, 34, 26, 0.22) 100%);
}

.holo-panel-outer, .holo-panel-outer.holo-compact-landscape {
  padding: 0; border: 0; border-radius: 10px; background: var(--panel);
  box-shadow: 0 18px 50px rgba(20, 18, 14, 0.35);
  backdrop-filter: none; transition: none; overflow: hidden;
}
.holo-panel-outer::before {
  content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 7px;
  background: repeating-linear-gradient(-45deg, #ffc20e 0 10px, #23262c 10px 20px);
}
.holo-panel-outer .holo-panel-inner {
  display: flex; flex-direction: column; justify-content: center;
  padding: 30px 34px 30px 40px; border: 0; border-radius: 0; background: none; box-shadow: none;
}
.holo-panel-outer .holo-panel-inner > .slide { flex: none; }
.holo-panel-outer .slide h1 { font-size: 44px; font-weight: 800; letter-spacing: -0.02em; color: #f6f3ec; background: none; }
.holo-panel-outer .slide h2 { font-size: 30px; font-weight: 750; color: #f6f3ec; }
.holo-panel-outer .slide-section h2 { color: var(--accent); }
.holo-panel-outer .subtitle { font-size: 19px; color: var(--muted); }
.holo-panel-outer .badge {
  border: 0; border-radius: 3px; background: var(--accent); color: #1d2026;
  font-size: 13px; font-weight: 800; padding: 0.3em 0.7em; margin-bottom: 0.9em;
}
.holo-panel-outer .slide-bullets ul { font-size: 20px; line-height: 1.4; padding-left: 1.1em; }
.holo-panel-outer .slide-bullets li { margin: 0.5em 0; }
.holo-panel-outer .slide-bullets li::marker { color: var(--accent); }
.holo-panel-outer .slide-two-col .cols { font-size: 18px; gap: 1.2rem; }
.holo-panel-outer .slide-quote blockquote { font-size: 22px; }
.holo-panel-outer .slide-kpi .kpi-value { color: var(--accent); text-shadow: none; }
.holo-panel-outer .kpi-delta { color: #ff9a52; }
/* A fixed box, because the panel is measured before a lazy image has loaded. */
.holo-panel-outer .slide-image figure { margin: 12px 0 0; }
.holo-panel-outer .slide-image img { display: block; width: 100%; height: var(--img); max-height: none; object-fit: contain; border: 0; }
.holo-panel-outer .slide-image figcaption { font-size: 15px; color: var(--muted); margin-top: 8px; }
.holo-panel-outer .btn { background: var(--accent); color: #1d2026; font-size: 15px; border-radius: 5px; }

#progress { height: 4px; background: var(--accent); }
#hud, #notes-toggle {
  background: rgba(30, 34, 41, 0.82); color: #f3f0e8; border: 0; border-radius: 5px;
  font: 600 12px/16px var(--font); padding: 5px 10px;
}
#controls-help {
  color: #f3f0e8; opacity: 1; background: rgba(30, 34, 41, 0.7); padding: 3px 10px; border-radius: 5px;
  font-size: 11px; line-height: 14px;
}
#presenter-panel { background: #1f242c; }

.chart-hud { padding: 0; }
.chart-hud .chart-hero, .chart-hud .chart-side-panel, .chart-hud .chart-race-ui {
  background: var(--panel); border: 0; border-radius: 8px; text-shadow: none; backdrop-filter: none;
  box-shadow: inset 5px 0 0 var(--accent), 0 8px 24px rgba(20, 18, 14, 0.25);
}
.chart-hud .chart-hero { top: 50px; left: 28px; max-width: 40%; padding: 12px 20px 12px 22px; }
.chart-hud .chart-hero-value { font-size: 44px; color: var(--accent); text-shadow: none; letter-spacing: -0.02em; }
.chart-hud .chart-hero-title { font-size: 24px; font-weight: 750; color: #f6f3ec; text-shadow: none; margin: 0; line-height: 1.2; }
.chart-hud .chart-hero-value + .chart-hero-title { margin-top: 4px; }
.chart-hud .chart-hero-sub { font-size: 16px; color: var(--muted); text-shadow: none; margin-top: 4px; }
.chart-hud .chart-side-panel {
  top: 50px; right: 28px; width: 230px; max-height: none; overflow: visible; padding: 10px 14px 10px 18px; font-size: 15px;
}
.chart-hud .chart-side-table th { color: var(--muted); font-weight: 600; }
.chart-hud .chart-side-table th, .chart-hud .chart-side-table td { border-bottom: 1px solid rgba(255, 255, 255, 0.1); padding: 4px 4px; }
.chart-hud .chart-side-table tr:last-child td { border-bottom: 0; }
.chart-hud .chart-side-table td:last-child, .chart-hud .chart-side-table th:last-child { text-align: right; font-variant-numeric: tabular-nums; }
.chart-hud .chart-side-table td:first-child::before {
  content: ""; display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 8px;
  background: var(--swatch, transparent);
}
:root[data-chart="table"] .chart-hud .chart-side-panel { width: auto; min-width: 230px; max-width: 34%; }
.chart-hud .chart-race-ui { top: 50px; right: 28px; width: 230px; padding: 10px 14px 12px 20px; text-align: left; }
.chart-hud .chart-race-ui + .chart-side-panel { top: 132px; }
.chart-hud .chart-race-period { font-size: 28px; line-height: 34px; color: #f6f3ec; text-shadow: none; }
.chart-hud .chart-race-progress { margin-top: 8px; height: 6px; background: rgba(255, 255, 255, 0.15); }
.chart-hud .chart-race-progress span { background: var(--accent); }
.chart-hud .chart-race-replay { display: none; }

.chart-2d-layer .chart-3d-label {
  color: #f6f3ec; font-weight: 700; line-height: 1.15; text-shadow: none;
  background: rgba(26, 30, 37, 0.86); padding: var(--chip); border-radius: 4px; box-sizing: content-box;
  display: block; overflow: visible; -webkit-line-clamp: unset; max-width: 9em; width: max-content;
}
.chart-2d-layer .chart-3d-label-category { font-size: var(--cat); }
.chart-2d-layer .chart-3d-label-value { font-size: var(--val); font-weight: 800; max-width: none; }
.chart-2d-layer .chart-3d-label-axis { font-size: var(--cat); color: #d6d2c8; max-width: none; white-space: nowrap; }
.chart-2d-layer .chart-pie-label { font-size: var(--cat); max-width: none; white-space: nowrap; }
.chart-2d-layer .chart-pie-stacked { white-space: pre-line; }
.chart-2d-layer .chart-legend::before { content: ""; display: inline-block; width: 0.7em; height: 0.7em; margin-right: 0.4em; background: var(--swatch); }
:root[data-chart="pie"] .chart-hud .chart-hero { max-width: 22%; }
.chart-2d-layer .chart-funnel-label { max-width: none; white-space: nowrap; }
.chart-2d-layer .chart-waterfall-category { white-space: pre-line; max-width: 6em; }
.chart-2d-layer .chart-timeline-event { max-width: 9em; }
.chart-2d-layer .chart-timeline-year { color: var(--accent); }
.chart-2d-layer .chart-gauge-value { font-size: calc(var(--val) * 1.8); background: none; text-shadow: 0 1px 6px #000; }
.chart-2d-layer .race-label { max-width: none; white-space: nowrap; background: none; padding: 0; color: #fff; text-shadow: 0 0 2px #111, 0 1px 3px #111, 0 0 6px rgba(0,0,0,.7); }
.chart-2d-layer .race-label.on-light { color: #1d2026; text-shadow: none; }
.chart-2d-layer .race-label.race-out { background: rgba(26, 30, 37, 0.86); padding: var(--chip); text-shadow: none; }

@media (max-aspect-ratio: 17/20) {
  :root { --cat: 14px; --val: 14px; --chip: 1px 4px; --img: 160px; }
  .holo-panel-outer .holo-panel-inner { padding: 20px 20px 20px 26px; }
  .holo-panel-outer .slide h1 { font-size: 30px; }
  .holo-panel-outer .slide h2 { font-size: 23px; }
  .holo-panel-outer .subtitle { font-size: 16px; }
  .holo-panel-outer .badge { font-size: 12px; }
  .holo-panel-outer .slide-bullets ul { font-size: 17px; }
  .holo-panel-outer .slide-two-col .cols { font-size: 16px; }
  .chart-hud .chart-hero, :root[data-chart="pie"] .chart-hud .chart-hero { top: 46px; left: 14px; max-width: calc(100% - 28px); padding: 9px 14px 9px 17px; }
  .chart-hud .chart-hero-value { font-size: 32px; }
  .chart-hud .chart-hero-title { font-size: 19px; }
  .chart-hud .chart-hero-sub { font-size: 14px; }
  .chart-hud .chart-side-panel, .chart-hud .chart-race-ui + .chart-side-panel {
    top: auto; bottom: 18px; left: 14px; right: 14px; width: auto; font-size: 14px; padding: 6px 12px 6px 16px;
  }
  .chart-hud .chart-side-table th, .chart-hud .chart-side-table td { padding: 3px 4px; }
  :root[data-chart="table"] .chart-hud .chart-side-panel { max-width: none; min-width: 0; }
  .chart-hud .chart-race-ui { top: var(--race-top, 190px); left: 14px; right: 14px; width: auto; padding: 8px 14px 10px 17px; }
  .chart-hud .chart-race-period { font-size: 22px; line-height: 26px; }
  .chart-2d-layer .chart-waterfall-category { max-width: 4em; }
  .chart-2d-layer .chart-funnel-label.chart-3d-label-category { white-space: normal; max-width: 9em; }
  .chart-2d-layer .chart-3d-label-wrap { max-width: 5.4em; }
  .chart-2d-layer .chart-timeline-event { max-width: 9em; text-align: left; }
}

@media (max-height: 459px) and (min-aspect-ratio: 21/20) {
  :root { --cat: 16px; --val: 16px; --chip: 1px 5px; --img: 140px; }
  .holo-panel-outer .slide-image figcaption { font-size: 13px; }
  .holo-panel-outer .holo-panel-inner { padding: 16px 20px 16px 26px; }
  .holo-panel-outer .slide h1 { font-size: 26px; }
  .holo-panel-outer .slide h2 { font-size: 21px; }
  .holo-panel-outer .subtitle { font-size: 15px; }
  .holo-panel-outer .badge { font-size: 11px; margin-bottom: 0.6em; }
  .holo-panel-outer .slide-bullets ul { font-size: 15px; line-height: 1.3; }
  .holo-panel-outer .slide-bullets li { margin: 0.35em 0; }
  .holo-panel-outer .slide-two-col .cols { font-size: 15px; }
  #controls-help { display: none; }
  .chart-hud .chart-hero, :root[data-chart="pie"] .chart-hud .chart-hero { top: 44px; left: 12px; width: 196px; max-width: none; padding: 8px 10px 8px 15px; }
  .chart-hud .chart-hero-value { font-size: 28px; }
  .chart-hud .chart-hero-title { font-size: 17px; }
  .chart-hud .chart-hero-sub { font-size: 13px; }
  .chart-hud .chart-side-panel, .chart-hud .chart-race-ui + .chart-side-panel {
    top: auto; bottom: 12px; left: 12px; right: auto; width: 196px; font-size: 13px; padding: 4px 10px 4px 14px;
  }
  .chart-hud .chart-side-table th, .chart-hud .chart-side-table td { padding: 2px 3px; }
  :root[data-chart="table"] .chart-hud .chart-side-panel { width: auto; min-width: 196px; max-width: 36%; font-size: 12px; }
  .chart-hud .chart-race-ui { top: var(--race-top, 170px); left: 12px; right: auto; width: 196px; padding: 6px 10px 8px 15px; }
  .chart-hud .chart-race-period { font-size: 20px; line-height: 24px; }
  .chart-hud .chart-race-progress { margin-top: 5px; }
  .chart-2d-layer .chart-timeline-event { max-width: 8em; }
  :root[data-chart="bar-race"] .chart-hud-inner > * { left: auto; right: 12px; }
}
`;
