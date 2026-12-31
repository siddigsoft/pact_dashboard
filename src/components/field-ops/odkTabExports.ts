import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  CoverageGapAnalysis,
  HubGapRow,
  OdkSubmissionDocument,
  ResolvedPersonnelRecord,
} from './odkFieldTeamUtils';
import {
  exportOdkGapReportExcel,
  exportOdkGapReportPdf,
} from './odkFieldTeamUtils';
import type { OdkBiAnalytics } from './odkAnalyticsEngine';
import { addDemographicsSheet, addDemographicsTable, experienceLabel, genderLabel } from './odkDemographics';
import { formatOdkFieldName } from './odkFormFieldLabels';

const NAVY = 'FF0F2041';
const TEAL = 'FF0F766E';
const HEADER_FONT = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
const TOTAL_FILL = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFE2E8F0' } };

function styleHeaderRow(row: ExcelJS.Row, bg = NAVY) {
  row.eachCell(cell => {
    cell.font = HEADER_FONT;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
  });
  row.height = 22;
}

function styleTotalRow(row: ExcelJS.Row) {
  row.eachCell(cell => {
    cell.font = { bold: true, size: 10, color: { argb: 'FF0F172A' } };
    cell.fill = TOTAL_FILL;
    cell.border = { top: { style: 'thin', color: { argb: 'FF94A3B8' } }, bottom: { style: 'double', color: { argb: 'FF0F2041' } } };
  });
  row.height = 22;
}

async function downloadWorkbook(wb: ExcelJS.Workbook, filename: string) {
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function createBrandedPdf(title: string, subtitle: string): { doc: jsPDF; startY: number } {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setFillColor(15, 32, 65);
  doc.rect(0, 0, 297, 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(title, 14, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`${subtitle} · Generated ${new Date().toLocaleString()}`, 14, 17.5);
  return { doc, startY: 28 };
}

// Several files can belong to one person, who is counted once
const uniquePeople = (docs: OdkSubmissionDocument[]) => [...new Map(docs.map(d => [d.record.id, d.record])).values()];

const todayTag = () => new Date().toISOString().slice(0, 10);

// 1. Overview & Map Tab Export (delegates to full Executive Coverage workbook/PDF)
export async function exportOverviewTabExcel(analysis: CoverageGapAnalysis, title: string) {
  return exportOdkGapReportExcel(analysis, `${title} — Overview & Map`);
}
export function exportOverviewTabPdf(analysis: CoverageGapAnalysis, title: string) {
  return exportOdkGapReportPdf(analysis, `${title} — Overview & Map`);
}

// 2. Deep Analytics Tab Export
export async function exportAnalyticsTabExcel(bi: OdkBiAnalytics, analysis: CoverageGapAnalysis, scopeLabel: string) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PACT ODK BI Dashboard';

  // Sheet 1: Area Office Leaderboard
  const wsAo = wb.addWorksheet('Area Office Performance');
  wsAo.columns = [
    { header: 'Area Office', key: 'hubName', width: 24 },
    { header: 'Active Personnel', key: 'active', width: 16 },
    { header: 'Target', key: 'target', width: 12 },
    { header: 'Shortfall', key: 'shortfall', width: 12 },
    { header: 'Coverage %', key: 'coveragePct', width: 14 },
    { header: 'Ready to Deploy', key: 'readyCount', width: 16 },
    { header: 'Ready %', key: 'readyPct', width: 12 },
    { header: 'Top Priority Gap State', key: 'topGapState', width: 24 },
  ];
  styleHeaderRow(wsAo.getRow(1));
  for (const ao of bi.aoLeaderboard) {
    wsAo.addRow({
      ...ao,
      coveragePct: `${ao.coveragePct}%`,
      readyPct: `${ao.readyPct}%`,
      topGapState: ao.topGapState ? `${ao.topGapState} (${ao.topGapCount})` : '—',
    });
  }
  const aoTotal = wsAo.addRow({
    hubName: 'TOTAL / OVERALL',
    active: analysis.totals.totalPersonnel,
    target: analysis.totals.totalTarget,
    shortfall: analysis.totals.totalShortfall,
    coveragePct: `${analysis.totals.overallCoveragePct}%`,
    readyCount: bi.readiness.readyCount,
    readyPct: `${bi.readiness.readyPct}%`,
    topGapState: scopeLabel,
  });
  styleTotalRow(aoTotal);

  // Sheet 2: Cumulative Burn-Up & Velocity
  const wsBurn = wb.addWorksheet('Burn-Up & Velocity');
  wsBurn.columns = [
    { header: 'Date', key: 'date', width: 16 },
    { header: 'Daily Submissions', key: 'daily', width: 18 },
    { header: 'Cumulative Total', key: 'cumulative', width: 18 },
    { header: 'Target', key: 'target', width: 14 },
  ];
  styleHeaderRow(wsBurn.getRow(1), TEAL);
  for (const pt of bi.burnUpSeries) {
    wsBurn.addRow(pt);
  }

  // Sheet 3: Ranked Priority State Gaps
  const wsStates = wb.addWorksheet('Priority State Gaps');
  wsStates.columns = [
    { header: 'Rank', key: 'rank', width: 8 },
    { header: 'State', key: 'stateName', width: 22 },
    { header: 'Area Office', key: 'hubName', width: 22 },
    { header: 'Active', key: 'active', width: 12 },
    { header: 'Target', key: 'target', width: 12 },
    { header: 'Shortfall', key: 'shortfall', width: 12 },
    { header: 'Coverage %', key: 'coveragePct', width: 14 },
    { header: '0-Staff Localities', key: 'criticalGaps', width: 18 },
  ];
  styleHeaderRow(wsStates.getRow(1));
  bi.rankedStateGaps.forEach((st, idx) => {
    wsStates.addRow({ rank: idx + 1, ...st, coveragePct: `${st.coveragePct}%` });
  });

  // Sheet 4: Certifications & Languages
  const wsSkills = wb.addWorksheet('Certifications & Languages');
  wsSkills.columns = [
    { header: 'Category', key: 'category', width: 24 },
    { header: 'Item', key: 'name', width: 32 },
    { header: 'Personnel Count', key: 'count', width: 16 },
  ];
  styleHeaderRow(wsSkills.getRow(1), TEAL);
  for (const c of bi.trainingCerts) wsSkills.addRow({ category: 'WFP / Technical Certification', name: c.name, count: c.count });
  for (const l of bi.languages) wsSkills.addRow({ category: 'Reporting Language', name: l.name, count: l.count });
  wsSkills.addRow({ category: 'Submission Type', name: 'New Submissions', count: bi.submissionTypes.newCount });
  wsSkills.addRow({ category: 'Submission Type', name: 'Updates', count: bi.submissionTypes.updateCount });

  // Sheet 5: PFT_2025_12_09 Form Insights (Surge, Banking, Reachability & Risk)
  const wsInsights = wb.addWorksheet('Form Insights');
  wsInsights.columns = [
    { header: 'Module', key: 'module', width: 26 },
    { header: 'Metric', key: 'metric', width: 34 },
    { header: 'Value', key: 'value', width: 20 },
  ];
  styleHeaderRow(wsInsights.getRow(1));
  wsInsights.addRow({ module: 'Surge & Access', metric: 'Multi-Locality Personnel', value: bi.formInsights.surgeAndAccess.multiLocalityPersonnel });
  wsInsights.addRow({ module: 'Surge & Access', metric: 'Cross-State Personnel', value: bi.formInsights.surgeAndAccess.crossStatePersonnel });
  wsInsights.addRow({ module: 'Surge & Access', metric: 'Distinct Surge Localities Reachable', value: bi.formInsights.surgeAndAccess.surgeLocalitiesCount });
  wsInsights.addRow({ module: 'Finance & Contracts', metric: 'WFP ID Recorded', value: `${bi.formInsights.financeAndContracts.wfpIdCount} (${bi.formInsights.financeAndContracts.wfpIdPct}%)` });
  wsInsights.addRow({ module: 'Finance & Contracts', metric: 'Active Signed Contract', value: `${bi.formInsights.financeAndContracts.activeContractCount} (${bi.formInsights.financeAndContracts.activeContractPct}%)` });
  wsInsights.addRow({ module: 'Finance & Contracts', metric: 'Proxy Bank Accounts Flagged', value: bi.formInsights.financeAndContracts.proxyAccounts.length });
  wsInsights.addRow({ module: 'Compliance & Risk', metric: 'Conflict of Interest (COI) Disclosed', value: bi.formInsights.riskAndDeclarations.coiFlagged.length });
  wsInsights.addRow({ module: 'Compliance & Risk', metric: 'Vetting History Disclosed', value: bi.formInsights.riskAndDeclarations.vettingFlagged.length });
  wsInsights.addRow({ module: 'Reachability & Audit', metric: 'WhatsApp Reachable', value: `${bi.formInsights.reachabilityAndAudit.whatsappCount} (${bi.formInsights.reachabilityAndAudit.whatsappPct}%)` });
  wsInsights.addRow({ module: 'Reachability & Audit', metric: 'Emergency Contact Recorded', value: `${bi.formInsights.reachabilityAndAudit.emergencyContactCount} (${bi.formInsights.reachabilityAndAudit.emergencyContactPct}%)` });
  wsInsights.addRow({ module: 'Reachability & Audit', metric: 'Avg Form Completion (min)', value: bi.formInsights.reachabilityAndAudit.avgCompletionMinutes ?? '—' });
  wsInsights.addRow({ module: 'Reachability & Audit', metric: 'Rushed Submissions (<2 min)', value: bi.formInsights.reachabilityAndAudit.speederRecords.length });
  wsInsights.addRow({ module: 'Reachability & Audit', metric: 'Shared Device Groups', value: bi.formInsights.reachabilityAndAudit.sharedDeviceGroups.length });

  addDemographicsSheet(wb, analysis.resolvedRecords);
  await downloadWorkbook(wb, `PACT_ODK_Deep_Analytics_${todayTag()}.xlsx`);
}

export function exportAnalyticsTabPdf(bi: OdkBiAnalytics, analysis: CoverageGapAnalysis, scopeLabel: string) {
  const { doc, startY } = createBrandedPdf(
    'PACT ODK — Deep BI Analytics Report',
    `Scope: ${scopeLabel} · Active: ${analysis.totals.totalPersonnel} · Target: ${analysis.totals.totalTarget} · Ready: ${bi.readiness.readyPct}%`,
  );

  autoTable(doc, {
    startY,
    head: [['Area Office', 'Active', 'Target', 'Shortfall', 'Coverage %', 'Ready %', 'Top Gap State']],
    body: [
      ...bi.aoLeaderboard.map(ao => [
        ao.hubName,
        String(ao.active),
        String(ao.target),
        String(ao.shortfall),
        `${ao.coveragePct}%`,
        `${ao.readyPct}%`,
        ao.topGapState ? `${ao.topGapState} (${ao.topGapCount})` : '—',
      ]),
      [
        'TOTAL / OVERALL',
        String(analysis.totals.totalPersonnel),
        String(analysis.totals.totalTarget),
        String(analysis.totals.totalShortfall),
        `${analysis.totals.overallCoveragePct}%`,
        `${bi.readiness.readyPct}%`,
        `${bi.velocity.submittedLast7d} in last 7d`,
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [15, 32, 65], fontSize: 8.5 },
    styles: { fontSize: 8.5 },
  });

  const nextY = ((doc as any).lastAutoTable?.finalY ?? 90) + 8;
  autoTable(doc, {
    startY: nextY,
    head: [['Rank', 'Priority State', 'Area Office', 'Active', 'Target', 'Shortfall', '0-Staff Localities']],
    body: bi.rankedStateGaps.slice(0, 12).map((st, idx) => [
      String(idx + 1),
      st.stateName,
      st.hubName,
      String(st.active),
      String(st.target),
      String(st.shortfall),
      String(st.criticalGaps),
    ]),
    theme: 'striped',
    headStyles: { fillColor: [15, 118, 110], fontSize: 8 },
    styles: { fontSize: 8 },
  });

  addDemographicsTable(doc, analysis.resolvedRecords);
  doc.save(`PACT_ODK_Deep_Analytics_${todayTag()}.pdf`);
}

// 3. Readiness & Quality Tab Export
export async function exportReadinessTabExcel(bi: OdkBiAnalytics, records: ResolvedPersonnelRecord[], scopeLabel: string) {
  const wb = new ExcelJS.Workbook();

  const wsFunnel = wb.addWorksheet('Readiness Funnel');
  wsFunnel.columns = [
    { header: 'Compliance Stage', key: 'stage', width: 32 },
    { header: 'Personnel Count', key: 'count', width: 18 },
    { header: 'Completion %', key: 'pct', width: 16 },
  ];
  styleHeaderRow(wsFunnel.getRow(1));
  for (const s of bi.readiness.funnel) {
    wsFunnel.addRow({ stage: s.stage, count: s.count, pct: `${s.pct}%` });
  }

  const wsIssues = wb.addWorksheet('Data Quality Audit');
  wsIssues.columns = [
    { header: 'Severity', key: 'severity', width: 12 },
    { header: 'Audit Rule', key: 'title', width: 30 },
    { header: 'Person', key: 'person', width: 24 },
    { header: 'Area Office', key: 'hub', width: 20 },
    { header: 'State', key: 'state', width: 18 },
    { header: 'Locality', key: 'locality', width: 18 },
    { header: 'Description', key: 'description', width: 42 },
  ];
  styleHeaderRow(wsIssues.getRow(1), 'FFB91C1C');
  for (const issue of bi.dataQuality.issues) {
    for (const r of issue.records) {
      wsIssues.addRow({
        severity: issue.severity.toUpperCase(),
        title: issue.title,
        person: r.full_name ?? 'Unnamed',
        hub: r.resolvedHubName,
        state: r.resolvedStateName,
        locality: r.resolvedLocalityName,
        description: issue.description,
      });
    }
  }

  const wsScore = wb.addWorksheet('Personnel Compliance');
  wsScore.columns = [
    { header: 'Full Name', key: 'name', width: 24 },
    { header: 'Area Office', key: 'hub', width: 20 },
    { header: 'State', key: 'state', width: 18 },
    { header: 'Readiness %', key: 'score', width: 14 },
    { header: 'Status', key: 'status', width: 16 },
    { header: 'Missing Items', key: 'missing', width: 36 },
    { header: 'Gender', key: 'gender', width: 12 },
    { header: 'PACT Experience', key: 'experience', width: 28 },
  ];
  styleHeaderRow(wsScore.getRow(1), TEAL);
  for (const r of records) {
    const rd = bi.readiness.byRecordId.get(r.id);
    wsScore.addRow({
      name: r.full_name ?? 'Unnamed',
      hub: r.resolvedHubName,
      state: r.resolvedStateName,
      score: rd ? `${rd.scorePct}%` : '—',
      status: rd?.isReady ? 'Ready to Deploy' : 'Pending',
      missing: rd?.missingItems.join(', ') || 'None',
      gender: genderLabel(r),
      experience: experienceLabel(r),
    });
  }
  const totalRow = wsScore.addRow({
    name: `TOTAL (${records.length} Personnel · ${scopeLabel})`,
    hub: '',
    state: '',
    score: `${bi.readiness.avgScorePct}% avg`,
    status: `${bi.readiness.readyCount} Ready (${bi.readiness.readyPct}%)`,
    missing: `${bi.dataQuality.totalFlags} total quality flags`,
  });
  styleTotalRow(totalRow);

  addDemographicsSheet(wb, records);
  await downloadWorkbook(wb, `PACT_ODK_Readiness_Quality_${todayTag()}.xlsx`);
}

export function exportReadinessTabPdf(bi: OdkBiAnalytics, records: ResolvedPersonnelRecord[], scopeLabel: string) {
  const { doc, startY } = createBrandedPdf(
    'PACT ODK — Deployment Readiness & Data Quality Audit',
    `Scope: ${scopeLabel} · Ready to Deploy: ${bi.readiness.readyPct}% · Data Health: ${bi.dataQuality.healthScorePct}%`,
  );

  autoTable(doc, {
    startY,
    head: [['Compliance Funnel Stage', 'Personnel Count', 'Completion %']],
    body: bi.readiness.funnel.map(s => [s.stage, String(s.count), `${s.pct}%`]),
    theme: 'grid',
    headStyles: { fillColor: [15, 32, 65], fontSize: 8.5 },
    styles: { fontSize: 8.5 },
  });

  const nextY = ((doc as any).lastAutoTable?.finalY ?? 90) + 8;
  autoTable(doc, {
    startY: nextY,
    head: [['Severity', 'Data Quality Check', 'Flagged Records', 'Description']],
    body: bi.dataQuality.issues.map(i => [i.severity.toUpperCase(), i.title, String(i.count), i.description]),
    theme: 'striped',
    headStyles: { fillColor: [185, 28, 28], fontSize: 8.5 },
    styles: { fontSize: 8.5 },
  });

  addDemographicsTable(doc, records);
  doc.save(`PACT_ODK_Readiness_Quality_${todayTag()}.pdf`);
}

// 4. Hub & State Matrix Tab Export (exact filtered hubs/states/localities)
export async function exportMatrixTabExcel(filteredHubs: HubGapRow[], records: ResolvedPersonnelRecord[], scopeLabel: string) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Hub & State Gap Matrix');
  ws.columns = [
    { header: 'Area Office', key: 'hub', width: 22 },
    { header: 'State', key: 'state', width: 20 },
    { header: 'Locality', key: 'locality', width: 24 },
    { header: 'Status', key: 'status', width: 16 },
    { header: 'Active Team', key: 'actual', width: 14 },
    { header: 'Target', key: 'target', width: 12 },
    { header: 'Shortfall', key: 'shortfall', width: 12 },
    { header: 'Coverage %', key: 'pct', width: 14 },
    { header: 'Male', key: 'male', width: 10 },
    { header: 'Female', key: 'female', width: 10 },
  ];
  styleHeaderRow(ws.getRow(1));

  let sumActual = 0;
  let sumTarget = 0;
  let sumShortfall = 0;
  let locCount = 0;

  for (const h of filteredHubs) {
    for (const st of h.states) {
      for (const loc of st.localities) {
        sumActual += loc.actualTotal;
        sumTarget += loc.targetTotal;
        sumShortfall += loc.shortfall;
        locCount += 1;
        ws.addRow({
          hub: h.hubName,
          state: st.stateName,
          locality: loc.localityName,
          status: loc.status === 'covered' ? 'Covered' : loc.status === 'understaffed' ? 'Understaffed' : 'Critical Gap (0)',
          actual: loc.actualTotal,
          target: loc.targetTotal,
          shortfall: loc.shortfall,
          pct: `${loc.coveragePct}%`,
          male: loc.maleCount,
          female: loc.femaleCount,
        });
      }
    }
  }

  const totalRow = ws.addRow({
    hub: `TOTAL (${locCount} Localities · ${scopeLabel})`,
    state: '',
    locality: '',
    status: '',
    actual: sumActual,
    target: sumTarget,
    shortfall: sumShortfall,
    pct: sumTarget > 0 ? `${Math.min(100, Math.round((sumActual / sumTarget) * 100))}%` : '—',
  });
  styleTotalRow(totalRow);

  addDemographicsSheet(wb, records);
  await downloadWorkbook(wb, `PACT_ODK_Gap_Matrix_${todayTag()}.xlsx`);
}

export function exportMatrixTabPdf(filteredHubs: HubGapRow[], records: ResolvedPersonnelRecord[], scopeLabel: string) {
  const { doc, startY } = createBrandedPdf('PACT ODK — Hub, State & Locality Gap Matrix', `Scope: ${scopeLabel}`);
  const rows: string[][] = [];
  for (const h of filteredHubs) {
    for (const st of h.states) {
      for (const loc of st.localities) {
        rows.push([
          h.hubName,
          st.stateName,
          loc.localityName,
          loc.status === 'covered' ? 'Covered' : loc.status === 'understaffed' ? 'Understaffed' : 'Critical Gap (0)',
          String(loc.actualTotal),
          String(loc.targetTotal),
          String(loc.shortfall),
          String(loc.maleCount),
          String(loc.femaleCount),
        ]);
      }
    }
  }
  autoTable(doc, {
    startY,
    head: [['Area Office', 'State', 'Locality', 'Status', 'Active', 'Target', 'Shortfall', 'Male', 'Female']],
    body: rows,
    theme: 'grid',
    headStyles: { fillColor: [15, 32, 65], fontSize: 8 },
    styles: { fontSize: 7.5 },
  });
  addDemographicsTable(doc, records);
  doc.save(`PACT_ODK_Gap_Matrix_${todayTag()}.pdf`);
}

// 5 & 6. Personnel / Submissions Directory Export
export async function exportDirectoryTabExcel(
  records: ResolvedPersonnelRecord[],
  bi: OdkBiAnalytics,
  mode: 'roster' | 'submissions',
  publicMode: boolean,
) {
  const wb = new ExcelJS.Workbook();
  const sheetTitle = mode === 'submissions' ? 'ODK Submissions' : 'Personnel Roster';
  const ws = wb.addWorksheet(sheetTitle);
  ws.columns = [
    { header: 'Full Name', key: 'name', width: 24 },
    { header: 'Area Office', key: 'hub', width: 20 },
    { header: 'State', key: 'state', width: 18 },
    { header: 'Locality', key: 'locality', width: 20 },
    { header: 'Role', key: 'role', width: 18 },
    { header: 'Gender', key: 'gender', width: 12 },
    { header: 'PACT Experience', key: 'experience', width: 28 },
    ...(!publicMode
      ? [
          { header: 'Phone', key: 'phone', width: 16 },
          { header: 'Email', key: 'email', width: 24 },
        ]
      : []),
    { header: 'Readiness %', key: 'readiness', width: 14 },
    { header: 'Status', key: 'status', width: 16 },
    { header: mode === 'submissions' ? 'Submitted At' : 'Updated At', key: 'timestamp', width: 20 },
  ];
  styleHeaderRow(ws.getRow(1));

  for (const r of records) {
    const rd = bi.readiness.byRecordId.get(r.id);
    ws.addRow({
      name: r.full_name ?? '—',
      hub: r.resolvedHubName,
      state: r.resolvedStateName,
      locality: r.resolvedLocalityName,
      role: r.role ?? '—',
      gender: genderLabel(r),
      experience: experienceLabel(r),
      phone: r.phone ?? '—',
      email: r.email ?? '—',
      readiness: rd ? `${rd.scorePct}%` : '—',
      status: mode === 'submissions' ? (r.review_state ?? 'Submitted') : (r.employment_status ?? 'Active'),
      timestamp: r.timestamp ? new Date(r.timestamp).toLocaleString() : '—',
    });
  }

  const totalRow = ws.addRow({
    name: `TOTAL (${records.length} Records)`,
    readiness: `${bi.readiness.avgScorePct}% avg`,
  });
  styleTotalRow(totalRow);

  if (!publicMode) addDemographicsSheet(wb, records);
  await downloadWorkbook(wb, `PACT_ODK_${mode === 'submissions' ? 'Submissions' : 'Personnel'}_${todayTag()}.xlsx`);
}

export function exportDirectoryTabPdf(
  records: ResolvedPersonnelRecord[],
  bi: OdkBiAnalytics,
  mode: 'roster' | 'submissions',
  scopeLabel: string,
) {
  const title = mode === 'submissions' ? 'PACT ODK — Live Submissions Log' : 'PACT ODK — Field Personnel Directory';
  const { doc, startY } = createBrandedPdf(title, `Scope: ${scopeLabel} · Records: ${records.length}`);
  autoTable(doc, {
    startY,
    head: [['Full Name', 'Area Office', 'State', 'Locality', 'Role', 'Gender', 'PACT Experience', 'Readiness', 'Date']],
    body: records.map(r => {
      const rd = bi.readiness.byRecordId.get(r.id);
      return [
        r.full_name ?? '—',
        r.resolvedHubName,
        r.resolvedStateName,
        r.resolvedLocalityName,
        r.role ?? '—',
        genderLabel(r),
        experienceLabel(r),
        rd ? `${rd.scorePct}%` : '—',
        r.timestamp ? new Date(r.timestamp).toLocaleDateString() : '—',
      ];
    }),
    theme: 'grid',
    headStyles: { fillColor: [15, 32, 65], fontSize: 8 },
    styles: { fontSize: 8 },
  });
  addDemographicsTable(doc, records);
  doc.save(`PACT_ODK_${mode === 'submissions' ? 'Submissions' : 'Personnel'}_${todayTag()}.pdf`);
}

// 7. Documents Tab Export
export async function exportDocumentsTabExcel(docs: OdkSubmissionDocument[], scopeLabel: string) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Uploaded Documents');
  ws.columns = [
    { header: 'Document Type', key: 'fieldLabel', width: 30 },
    { header: 'Form Section', key: 'sectionLabel', width: 26 },
    { header: 'Person', key: 'person', width: 24 },
    { header: 'Area Office', key: 'hub', width: 20 },
    { header: 'State', key: 'state', width: 18 },
    { header: 'Locality', key: 'locality', width: 18 },
    { header: 'File Type', key: 'kind', width: 12 },
    { header: 'Gender', key: 'gender', width: 12 },
    { header: 'PACT Experience', key: 'experience', width: 28 },
    { header: 'Original File', key: 'filename', width: 26 },
    { header: 'Submitted At', key: 'timestamp', width: 20 },
  ];
  styleHeaderRow(ws.getRow(1));

  for (const d of docs) {
    const f = formatOdkFieldName(d.fieldName);
    ws.addRow({
      fieldLabel: f.fieldLabel,
      sectionLabel: f.sectionLabel,
      person: d.record.full_name ?? 'ODK Submission',
      hub: d.record.resolvedHubName,
      state: d.record.resolvedStateName,
      locality: d.record.resolvedLocalityName,
      kind: d.kind.toUpperCase(),
      gender: genderLabel(d.record),
      experience: experienceLabel(d.record),
      filename: d.filename,
      timestamp: d.record.timestamp ? new Date(d.record.timestamp).toLocaleString() : '—',
    });
  }
  const totalRow = ws.addRow({ fieldLabel: `TOTAL (${docs.length} Uploaded Files · ${scopeLabel})` });
  styleTotalRow(totalRow);

  addDemographicsSheet(wb, uniquePeople(docs));
  await downloadWorkbook(wb, `PACT_ODK_Documents_Manifest_${todayTag()}.xlsx`);
}

export function exportDocumentsTabPdf(docs: OdkSubmissionDocument[], scopeLabel: string) {
  const { doc, startY } = createBrandedPdf(
    'PACT ODK — Uploaded Form Documents Manifest',
    `Scope: ${scopeLabel} · Files: ${docs.length}`,
  );
  autoTable(doc, {
    startY,
    head: [['Document Type', 'Form Section', 'Person', 'Area Office', 'State', 'Gender', 'PACT Experience', 'Type', 'Date']],
    body: docs.map(d => {
      const f = formatOdkFieldName(d.fieldName);
      return [
        f.fieldLabel,
        f.sectionLabel,
        d.record.full_name ?? 'ODK Submission',
        d.record.resolvedHubName,
        d.record.resolvedStateName,
        genderLabel(d.record),
        experienceLabel(d.record),
        d.kind.toUpperCase(),
        d.record.timestamp ? new Date(d.record.timestamp).toLocaleDateString() : '—',
      ];
    }),
    theme: 'grid',
    headStyles: { fillColor: [15, 32, 65], fontSize: 8 },
    styles: { fontSize: 8 },
  });
  addDemographicsTable(doc, uniquePeople(docs));
  doc.save(`PACT_ODK_Documents_Manifest_${todayTag()}.pdf`);
}
