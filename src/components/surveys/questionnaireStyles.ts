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
  padding: 30px 18px 54px;
  color: var(--sq-ink);
  font: 14px/1.55 "Segoe UI", "Noto Sans", "DejaVu Sans", sans-serif;
  -webkit-font-smoothing: antialiased;
  print-color-adjust: exact;
}
.sq-paper {
  width: min(100%, 900px);
  min-height: 1120px;
  margin: 0 auto;
  background: var(--sq-paper);
  border: 1px solid #dce4de;
  box-shadow: 0 18px 48px rgb(34 62 53 / 10%);
}
.sq-content { padding: 58px 72px 42px; }
.sq-cover {
  position: relative;
  margin: -58px -72px 38px;
  padding: 58px 72px 34px;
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
  margin: 0 0 13px;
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
  font-size: clamp(27px, 4vw, 39px);
  font-weight: 650;
  letter-spacing: -.035em;
  line-height: 1.14;
  overflow-wrap: anywhere;
}
.sq-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 22px;
  margin-top: 20px;
  color: var(--sq-muted);
  font-size: 11px;
}
.sq-meta > * { min-width: 0; overflow-wrap: anywhere; }
.sq-intro { max-width: 680px; margin: 21px 0 0; color: #465b56; }
.sq-block {
  position: relative;
  margin: 0 0 18px;
  padding: 18px 20px 19px;
  border: 1px solid var(--sq-line);
  border-radius: 5px;
  background: hsl(calc(150 + var(--sq-depth) * 4) 30% calc(99% - var(--sq-depth) * .7%));
  break-inside: avoid;
  page-break-inside: avoid;
}
.sq-block.sq-group {
  margin-top: 27px;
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
  margin: 0 0 9px;
  color: var(--sq-muted);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: .075em;
  text-transform: uppercase;
}
.sq-heading > * { max-width: 100%; }
.sq-label {
  margin: 0;
  color: var(--sq-ink);
  font-size: 15px;
  font-weight: 630;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.sq-help, .sq-condition {
  margin: 7px 0 0;
  color: var(--sq-muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.sq-condition {
  padding-inline-start: 10px;
  border-inline-start: 2px solid #d4a653;
  color: #805b24;
}
.sq-options { display: grid; gap: 9px; margin-top: 15px; }
.sq-choice {
  display: flex;
  align-items: flex-start;
  gap: 10px;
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
  min-height: 37px;
  margin-top: 14px;
  border-bottom: 1px solid #aab8b0;
}
.sq-answer-long { min-height: 112px; border: 1px solid #cbd5ce; border-radius: 3px; }
.sq-signature { min-height: 68px; margin-top: 28px; border-bottom: 1px solid #778780; }
.sq-rule { margin: 17px 0 0; color: var(--sq-muted); font-size: 11px; }
.sq-table-wrap { max-width: 100%; overflow-x: auto; margin-top: 15px; }
.sq-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 12px; }
.sq-table th, .sq-table td {
  min-width: 0;
  padding: 9px 10px;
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
  gap: 9px 16px;
  margin-top: 13px;
}
.sq-footer {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-top: 32px;
  padding-top: 12px;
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
.sq-answer-line { height: 25px; border-bottom: 1px solid var(--sq-line); }
.sq-block:not(.sq-cover) { margin-inline-start: calc(var(--sq-depth) * 8px); }
.sq-cover.sq-block { padding: 35px 24px; margin: 0 0 28px; }
@media (max-width: 640px) {
  body { padding: 0; background: var(--sq-paper); }
  .sq-paper { width: 100%; min-height: 100dvh; border: 0; box-shadow: none; }
  .sq-content { padding: 30px 18px 32px; }
  .sq-cover { margin: -30px -18px 25px; padding: 35px 22px 26px; }
  .sq-block { padding: 15px 14px 16px; }
  .sq-meta { gap: 7px 14px; }
  .sq-table { font-size: 11px; }
  .sq-table th, .sq-table td { padding: 7px; }
}
@page {
  size: A4;
  margin: 17mm 18mm 19mm;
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
  .sq-cover.sq-block { margin: 0 0 9mm; padding: 0 0 7mm; background: #fffefa; }
  .sq-cover::before { display: none; }
  .sq-block { margin-bottom: 4mm; }
  .sq-block.sq-group { break-after: avoid; }
  .sq-table-wrap { overflow: visible; }
  .sq-table { break-inside: auto; }
  .sq-table thead { display: table-header-group; }
  .sq-table tr { break-inside: avoid; }
}
`;
