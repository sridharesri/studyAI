import { jsPDF } from 'jspdf';
import { Flashcard, StudyDocument, Subject } from '../types/study';

function addWrappedText(doc: jsPDF, text: string, x: number, y: number, maxWidth: number, lineHeight: number): number {
  const lines = doc.splitTextToSize(text, maxWidth) as string[];
  let cursorY = y;
  for (const line of lines) {
    if (cursorY > 275) {
      doc.addPage();
      cursorY = 20;
    }
    doc.text(line, x, cursorY);
    cursorY += lineHeight;
  }
  return cursorY;
}

export function exportSummaryPdf(studyDoc: StudyDocument, subject?: Subject): void {
  const pdf = new jsPDF();
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(18);
  pdf.text('StudyAI — Course Summary', 16, 20);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(11);
  pdf.setTextColor(71, 85, 105);
  const subtitle = `${subject ? `${subject.code} (${subject.title}) · ` : ''}${studyDoc.title} · ${studyDoc.pageCount} pages`;
  pdf.text(subtitle, 16, 28);

  pdf.setDrawColor(226, 232, 240);
  pdf.line(16, 33, 194, 33);

  pdf.setTextColor(10, 10, 10);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.text('Summary', 16, 43);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(11);
  const bodyText = studyDoc.summary?.trim()
    ? studyDoc.summary
    : 'No AI summary generated yet. Use Summarize in Documents & RAG or export after generating.';
  let y = addWrappedText(pdf, bodyText, 16, 51, 178, 6);

  if (studyDoc.summaryProvider) {
    y += 6;
    pdf.setFontSize(9);
    pdf.setTextColor(100, 116, 139);
    pdf.text(`Generated via: ${studyDoc.summaryProvider} · Exported locally via jsPDF`, 16, Math.min(282, y));
  }

  const safeName = studyDoc.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48);
  pdf.save(`studyai-summary-${safeName || 'notes'}.pdf`);
}

export function exportFlashcardsPdf(flashcards: Flashcard[], subject?: Subject): void {
  const pdf = new jsPDF();
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(18);
  pdf.text('StudyAI — Flashcard Deck', 16, 20);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(11);
  pdf.setTextColor(71, 85, 105);
  pdf.text(
    `${subject ? `${subject.code}: ${subject.title} · ` : 'Study Deck · '}${flashcards.length} cards`,
    16,
    28,
  );

  let y = 40;
  flashcards.forEach((card, index) => {
    if (y > 250) {
      pdf.addPage();
      y = 20;
    }
    pdf.setTextColor(5, 96, 253);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.text(`Card ${index + 1} (Interval: ${Math.round(card.intervalDays)}d · Ease: ${card.easeFactor})`, 16, y);
    y += 6;

    pdf.setTextColor(10, 10, 10);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11);
    y = addWrappedText(pdf, `Q: ${card.front}`, 16, y, 178, 5.5);
    y += 2;

    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(51, 65, 85);
    y = addWrappedText(pdf, `A: ${card.back}`, 16, y, 178, 5.5);
    y += 5;

    pdf.setDrawColor(226, 232, 240);
    pdf.line(16, y, 194, y);
    y += 7;
  });

  const code = subject?.code?.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'all';
  pdf.save(`studyai-flashcards-${code}.pdf`);
}
