import { jsPDF } from 'jspdf';
import { getRiskLabel } from './domain.ts';

export interface PdfScanPayload {
  id: number;
  scanType: string;
  targetLabel: string;
  targetHash: string;
  riskScore: number;
  riskLevel: string;
  createdAt: string;
  verdictTitle: string;
  summary: string;
  redFlags: string[];
  recommendations: string[];
  evidenceSignals: Array<{ name: string; status: string; detail: string }>;
  sourcesChecked: Array<{ provider: string; status: string; note: string }>;
  disclaimer: string;
}

export function downloadScanPdfReport(data: PdfScanPayload) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 48;
  const pageWidth = doc.internal.pageSize.getWidth();
  const maxWidth = pageWidth - margin * 2;
  let y = 52;

  const ensureSpace = (needed: number) => {
    if (y + needed > doc.internal.pageSize.getHeight() - 56) {
      doc.addPage();
      y = 52;
    }
  };

  // Header band
  doc.setFillColor(5, 9, 20);
  doc.rect(0, 0, pageWidth, 88, 'F');

  doc.setTextColor(34, 211, 238);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('ZENTRIX DIGITAL SOLUTIONS', margin, 34);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(20);
  doc.text('Zentrix Cyber Shield AI — Security Report', margin, 58);

  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `Report Ref #${data.id}  |  Generated ${new Date().toUTCString()}  |  Scan Type: ${data.scanType.toUpperCase()}`,
    margin,
    76,
  );

  y = 118;

  // Risk summary block
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y, maxWidth, 74, 6, 6, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  const titleLines = doc.splitTextToSize(data.verdictTitle, maxWidth - 130);
  doc.text(titleLines, margin + 16, y + 26);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`Target: ${data.targetLabel.slice(0, 68)}`, margin + 16, y + 48);
  doc.text(`SHA-256: ${data.targetHash.slice(0, 32)}…`, margin + 16, y + 62);

  // Score right
  const scoreColor =
    data.riskScore >= 80
      ? [220, 38, 38]
      : data.riskScore >= 60
        ? [234, 88, 12]
        : data.riskScore >= 35
          ? [217, 119, 6]
          : [5, 150, 105];
  doc.setTextColor(scoreColor[0], scoreColor[1], scoreColor[2]);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text(`${data.riskScore}/100`, pageWidth - margin - 16, y + 34, { align: 'right' });
  doc.setFontSize(9);
  doc.text(getRiskLabel(data.riskLevel), pageWidth - margin - 16, y + 50, { align: 'right' });

  y += 100;

  // Assessment Summary
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Assessment Summary', margin, y);
  y += 16;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(51, 65, 85);
  const summaryLines = doc.splitTextToSize(data.summary, maxWidth);
  doc.text(summaryLines, margin, y);
  y += summaryLines.length * 14 + 16;

  // Red Flags
  if (data.redFlags.length > 0) {
    ensureSpace(40);
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Observed Warning Signs', margin, y);
    y += 16;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(153, 27, 27);
    for (const flag of data.redFlags) {
      const lines = doc.splitTextToSize(`• ${flag}`, maxWidth - 10);
      ensureSpace(lines.length * 13 + 6);
      doc.text(lines, margin + 6, y);
      y += lines.length * 13 + 4;
    }
    y += 12;
  }

  // Recommendations
  if (data.recommendations.length > 0) {
    ensureSpace(40);
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Recommended Actions', margin, y);
    y += 16;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(51, 65, 85);
    for (const rec of data.recommendations) {
      const lines = doc.splitTextToSize(`• ${rec}`, maxWidth - 10);
      ensureSpace(lines.length * 13 + 6);
      doc.text(lines, margin + 6, y);
      y += lines.length * 13 + 4;
    }
    y += 12;
  }

  // Evidence Signals
  if (data.evidenceSignals.length > 0) {
    ensureSpace(40);
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Technical Evidence Signals', margin, y);
    y += 16;

    doc.setFontSize(9);
    for (const sig of data.evidenceSignals) {
      const lineText = `${sig.name} [${sig.status.toUpperCase()}]: ${sig.detail}`;
      const lines = doc.splitTextToSize(lineText, maxWidth - 8);
      ensureSpace(lines.length * 12 + 8);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      doc.text(lines, margin + 4, y);
      y += lines.length * 12 + 5;
    }
    y += 10;
  }

  // External Sources Checked
  if (data.sourcesChecked.length > 0) {
    ensureSpace(40);
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Verification Sources Checked', margin, y);
    y += 16;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    for (const src of data.sourcesChecked) {
      const lineText = `${src.provider} (${src.status.replace(/_/g, ' ')}): ${src.note}`;
      const lines = doc.splitTextToSize(lineText, maxWidth - 8);
      ensureSpace(lines.length * 12 + 6);
      doc.text(lines, margin + 4, y);
      y += lines.length * 12 + 4;
    }
    y += 12;
  }

  // Disclaimer
  ensureSpace(50);
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, pageWidth - margin, y);
  y += 14;
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  const disclaimerLines = doc.splitTextToSize(
    `Disclaimer: ${data.disclaimer} Think Before You Click. Stay Protected with AI.`,
    maxWidth,
  );
  doc.text(disclaimerLines, margin, y);

  doc.save(`zentrix-cybershield-report-${data.id}.pdf`);
}
