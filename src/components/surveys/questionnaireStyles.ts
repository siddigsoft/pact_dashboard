export const questionnaireStyles: string = `
@font-face {
  font-family: "Amiri";
  src: url("/fonts/Amiri-Regular.ttf") format("truetype");
  font-style: normal;
  font-weight: 400;
  font-display: swap;
}

:root {
  --sq-ink: #243534;
  --sq-muted: #61716e;
  --sq-line: #d8e1dc;
  --sq-paper: #fffefa;
  --sq-ground: #edf2ee;
  --sq-teal: #216b63;
  --sq-teal-soft: #e8f2ee;
  --sq-amber: #94652b;
  --sq-amber-soft: #fbf2e4;
  --sq-depth: 0;
}

* { box-sizing: border-box; }
html { background: var(--sq-ground); color: var(--sq-ink); }
body {
  margin: 0;
  padding: 18px 12px 32px;
  color: var(--sq-ink);
  font: 14px/1.55 "Segoe UI", "Noto Sans", "DejaVu Sans", sans-serif;
  -webkit-font-smoothing: antialiased;
  print-color-adjust: exact;
}
.sq-paper {
  width: min(100%, 900px);
  min-height: 0;
  margin: 0 auto;
  background: var(--sq-paper);
  border: 1px solid #dce4de;
  box-shadow: 0 18px 48px rgb(34 62 53 / 10%);
}
.sq-content { padding: 34px 48px 28px; }
.sq-cover {
  position: relative;
  margin: -34px -48px 20px;
  padding: 28px 48px 18px;
  border-bottom: 1px solid var(--sq-line);
  background: linear-gradient(115deg, #f0f6f1 0%, #fffefa 68%);
}
.sq-cover::before {
  position: absolute;
  inset: 0 auto 0 0;
  width: 5px;
  background: var(--sq-teal);
  content: "";
}
.sq-eyebrow {
  margin: 0 0 7px;
  color: var(--sq-teal);
  font-size: 10px;
  font-weight: 750;
  letter-spacing: .16em;
  text-transform: uppercase;
}
.sq-title {
  max-width: 680px;
  margin: 0;
  color: #203b37;
  font-size: clamp(23px, 3vw, 32px);
  font-weight: 650;
  letter-spacing: -.035em;
  line-height: 1.14;
  overflow-wrap: anywhere;
}
.sq-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 5px 16px;
  margin-top: 11px;
  color: var(--sq-muted);
  font-size: 11px;
}
.sq-meta > * { min-width: 0; overflow-wrap: anywhere; }
.sq-intro { max-width: 680px; margin: 12px 0 0; color: #465b56; }
.sq-block {
  position: relative;
  margin: 0 0 10px;
  padding: 8px 10px 9px;
  border: 0;
  border-bottom: 1px solid var(--sq-line);
  border-radius: 0;
  background: transparent;
}
.sq-block.sq-group {
  margin-top: 16px;
  padding-top: 9px;
  border-left: 3px solid var(--sq-teal);
  background: var(--sq-teal-soft);
}
.sq-block.sq-question { border-left: 2px solid #a8c5b8; }
.sq-block.sq-note {
  border-color: #ead8b8;
  background: var(--sq-amber-soft);
}
.sq-heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0 0 5px;
  color: var(--sq-muted);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: .075em;
  text-transform: uppercase;
  break-after: avoid;
  page-break-after: avoid;
}
.sq-heading > * { max-width: 100%; }
.sq-label {
  margin: 0;
  color: var(--sq-ink);
  font-size: 14px;
  font-weight: 630;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.sq-help, .sq-condition {
  margin: 4px 0 0;
  color: var(--sq-muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.sq-condition {
  padding-inline-start: 10px;
  border-inline-start: 2px solid #d4a653;
  color: #805b24;
}
.sq-options { display: grid; gap: 5px; margin-top: 8px; }
.sq-choice {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  min-width: 0;
  line-height: 1.45;
  break-inside: avoid;
}
.sq-choice > div { min-width: 0; overflow-wrap: anywhere; flex: 1; }
.sq-checkbox, .sq-radio {
  display: inline-block;
  flex: 0 0 15px;
  width: 15px;
  height: 15px;
  margin-top: 2px;
  border: 1px solid #82938b;
  background: #fffefa;
}
.sq-checkbox { border-radius: 2px; }
.sq-radio { border-radius: 50%; }
.sq-answer {
  min-height: 25px;
  margin-top: 8px;
  border-bottom: 1px solid #aab8b0;
}
.sq-answer-long { min-height: 56px; border: 1px solid #cbd5ce; border-radius: 3px; }
.sq-signature { min-height: 42px; margin-top: 14px; border-bottom: 1px solid #778780; }
.sq-rule { margin: 9px 0 0; color: var(--sq-muted); font-size: 11px; }
.sq-table-wrap { max-width: 100%; overflow-x: auto; margin-top: 8px; }
.sq-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 12px; }
.sq-table th, .sq-table td {
  min-width: 0;
  padding: 5px 7px;
  border: 1px solid var(--sq-line);
  text-align: start;
  vertical-align: top;
  overflow-wrap: anywhere;
}
.sq-table thead { display: table-header-group; }
.sq-table th { background: #edf4ef; color: #35524a; font-weight: 650; }
.sq-table .sq-label { font-size: 11px; font-weight: 400; }
.sq-table th .sq-label { font-weight: 650; }
.sq-table tr { break-inside: avoid; page-break-inside: avoid; }
.sq-grid-options {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr));
  gap: 5px 12px;
  margin-top: 8px;
}
.sq-footer {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-top: 18px;
  padding-top: 8px;
  border-top: 1px solid var(--sq-line);
  color: var(--sq-muted);
  font-size: 10px;
}
.sq-ar {
  direction: rtl;
  font-family: "Amiri", "Noto Naskh Arabic", "DejaVu Sans", serif;
  font-size: 1.12em;
  line-height: 1.7;
  text-align: right;
  letter-spacing: 0;
}
.sq-ar .sq-heading { letter-spacing: 0; }
.sq-ar .sq-choice { text-align: right; }
.sq-intro, .sq-label, .sq-help, .sq-condition, .sq-rule { white-space: pre-wrap; }
.sq-required { color: #9b3829; }
.sq-answer > span { color: var(--sq-muted); font-size: 11px; }
.sq-answer-line { height: 18px; border-bottom: 1px solid var(--sq-line); }
.sq-block:not(.sq-cover) { margin-inline-start: calc(var(--sq-depth) * 4px); }
.sq-cover.sq-block { padding: 20px 24px; margin: 0 0 16px; }
@media (max-width: 640px) {
  body { padding: 0; background: var(--sq-paper); }
  .sq-paper { width: 100%; min-height: 100dvh; border: 0; box-shadow: none; }
  .sq-content { padding: 20px 14px 24px; }
  .sq-cover.sq-block { margin: 0 0 12px; padding: 18px; }
  .sq-block { padding: 7px 8px 8px; }
  .sq-meta { gap: 5px 12px; }
  .sq-table { font-size: 11px; }
  .sq-table th, .sq-table td { padding: 5px; }
}
@page {
  size: A4;
  margin: 13mm 15mm 16mm;
  @bottom-left {
    color: #61716e;
    content: "PACT  ·  Field Programme";
    font: 8pt "Segoe UI", sans-serif;
  }
  @bottom-right {
    color: #61716e;
    content: "Page " counter(page) " of " counter(pages);
    font: 8pt "Segoe UI", sans-serif;
  }
}
@media print {
  html, body { background: #fffefa; }
  body { padding: 0; font-size: 10pt; }
  .sq-paper { width: auto; min-height: 0; margin: 0; border: 0; box-shadow: none; }
  .sq-content { padding: 0; }
  .sq-cover.sq-block { margin: 0 0 5mm; padding: 0 0 4mm; background: transparent; }
  .sq-cover::before { display: none; }
  .sq-block { margin-bottom: 2mm; padding: 2mm 2.5mm; }
  .sq-block.sq-group { break-inside: avoid; page-break-inside: avoid; break-after: avoid; }
  .sq-block.sq-question { break-inside: auto; page-break-inside: auto; }
  .sq-heading { break-after: avoid; page-break-after: avoid; }
  .sq-label { break-after: avoid; page-break-after: avoid; }
  .sq-choice { break-inside: avoid; page-break-inside: avoid; }
  .sq-table-wrap { overflow: visible; }
  .sq-table { break-inside: auto; }
  .sq-table thead { display: table-header-group; }
  .sq-table tr { break-inside: avoid; }
}
`;
