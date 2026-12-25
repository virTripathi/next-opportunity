import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { TailoredCoverLetterResponse, TailoredResumeResponse } from '@runglane/shared-types';

/**
 * Sanitizes characters outside WinAnsi so standard PDFKit built-in fonts render cleanly without glyphs.
 */
function sanitizePdfText(input: string): string {
  return input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '-')
    .replace(/[^\x09\x0A\x0D\x20-\xFF]/g, '');
}

export function buildSafePdfFilename(prefix: string, company: string, title: string): string {
  const slug = `${company}-${title}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${prefix}-${slug || 'role'}.pdf`;
}

/**
 * Renders ATS-friendly single-column PDF documents via PDFKit.
 */
@Injectable()
export class JobPdfExportService {
  async renderCoverLetterPdf(
    coverLetter: TailoredCoverLetterResponse,
    candidateHeader: { name: string; contactLine: string | null },
    job: { title: string; company: string },
  ): Promise<Buffer> {
    return this.buildPdfBuffer((doc) => {
      const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

      doc
        .font('Helvetica-Bold')
        .fontSize(16)
        .fillColor('#111827')
        .text(sanitizePdfText(candidateHeader.name));
      if (candidateHeader.contactLine) {
        doc
          .moveDown(0.25)
          .font('Helvetica')
          .fontSize(9.5)
          .fillColor('#4B5563')
          .text(sanitizePdfText(candidateHeader.contactLine), { width: pageWidth });
      }

      doc
        .moveDown(0.75)
        .moveTo(doc.page.margins.left, doc.y)
        .lineTo(doc.page.width - doc.page.margins.right, doc.y)
        .strokeColor('#E5E7EB')
        .stroke();

      doc.moveDown(1);

      if (coverLetter.subjectLine) {
        doc
          .font('Helvetica-Bold')
          .fontSize(10.5)
          .fillColor('#111827')
          .text(sanitizePdfText(`Re: ${coverLetter.subjectLine} - ${job.title} (${job.company})`), {
            width: pageWidth,
          });
        doc.moveDown(0.8);
      }

      const rawLines = coverLetter.contentMarkdown.split(/\r?\n/);
      // Skip duplicate top name/contact lines if already rendered in the header
      let startIdx = 0;
      if (rawLines[0]?.trim() === candidateHeader.name.trim()) {
        startIdx = 1;
        if (
          candidateHeader.contactLine &&
          rawLines[1]?.trim() === candidateHeader.contactLine.trim()
        ) {
          startIdx = 2;
        }
        while (startIdx < rawLines.length && rawLines[startIdx].trim() === '') {
          startIdx++;
        }
      }

      const bodyBlocks = rawLines
        .slice(startIdx)
        .join('\n')
        .split(/\n{2,}/);
      doc.font('Helvetica').fontSize(10.5).fillColor('#1F2937');
      for (const block of bodyBlocks) {
        const clean = sanitizePdfText(block.trim());
        if (!clean) continue;
        doc.text(clean, { width: pageWidth, lineGap: 3 });
        doc.moveDown(0.75);
      }
    });
  }

  async renderTailoredResumePdf(resume: TailoredResumeResponse): Promise<Buffer> {
    return this.buildPdfBuffer((doc) => {
      const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

      const drawSectionHeading = (label: string) => {
        doc.moveDown(0.6);
        doc
          .font('Helvetica-Bold')
          .fontSize(10.5)
          .fillColor('#111827')
          .text(label.toUpperCase(), { width: pageWidth });
        doc
          .moveDown(0.15)
          .moveTo(doc.page.margins.left, doc.y)
          .lineTo(doc.page.width - doc.page.margins.right, doc.y)
          .strokeColor('#D1D5DB')
          .stroke();
        doc.moveDown(0.35);
      };

      // Candidate Header
      doc
        .font('Helvetica-Bold')
        .fontSize(18)
        .fillColor('#111827')
        .text(sanitizePdfText(resume.candidateName));
      if (resume.targetTitle) {
        doc
          .font('Helvetica-Bold')
          .fontSize(10.5)
          .fillColor('#374151')
          .text(sanitizePdfText(resume.targetTitle));
      }
      if (resume.contactLine) {
        doc
          .moveDown(0.2)
          .font('Helvetica')
          .fontSize(9)
          .fillColor('#4B5563')
          .text(sanitizePdfText(resume.contactLine), { width: pageWidth });
      }

      // Summary
      if (resume.professionalSummary) {
        drawSectionHeading('Summary');
        doc
          .font('Helvetica')
          .fontSize(10)
          .fillColor('#1F2937')
          .text(sanitizePdfText(resume.professionalSummary), { width: pageWidth, lineGap: 2 });
      }

      // Skills
      if (resume.highlightedSkills.length > 0) {
        drawSectionHeading('Core Skills');
        doc
          .font('Helvetica')
          .fontSize(9.5)
          .fillColor('#1F2937')
          .text(sanitizePdfText(resume.highlightedSkills.join('  |  ')), {
            width: pageWidth,
            lineGap: 2,
          });
      }

      // Experience
      if (resume.tailoredExperiences.length > 0) {
        drawSectionHeading('Experience');
        for (const exp of resume.tailoredExperiences) {
          const titleLine = [exp.title, exp.company].filter(Boolean).join(' - ');
          const metaLine = [exp.period, exp.location].filter(Boolean).join('  |  ');

          doc
            .font('Helvetica-Bold')
            .fontSize(10.5)
            .fillColor('#111827')
            .text(sanitizePdfText(titleLine));
          if (metaLine) {
            doc.font('Helvetica').fontSize(9).fillColor('#6B7280').text(sanitizePdfText(metaLine));
          }
          doc.moveDown(0.2);

          doc.font('Helvetica').fontSize(9.5).fillColor('#1F2937');
          for (const bullet of exp.bullets) {
            doc.text(sanitizePdfText(`-  ${bullet}`), {
              width: pageWidth,
              indent: 8,
              lineGap: 1.5,
            });
            doc.moveDown(0.15);
          }
          doc.moveDown(0.35);
        }
      }

      // Education
      if (resume.education.length > 0) {
        drawSectionHeading('Education');
        doc.font('Helvetica').fontSize(9.5).fillColor('#1F2937');
        for (const edu of resume.education) {
          doc.text(sanitizePdfText(`-  ${edu}`), { width: pageWidth, indent: 8 });
          doc.moveDown(0.15);
        }
      }

      // Certifications
      if (resume.certifications.length > 0) {
        drawSectionHeading('Certifications');
        doc.font('Helvetica').fontSize(9.5).fillColor('#1F2937');
        for (const cert of resume.certifications) {
          doc.text(sanitizePdfText(`-  ${cert}`), { width: pageWidth, indent: 8 });
          doc.moveDown(0.15);
        }
      }
    });
  }

  private buildPdfBuffer(render: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({
        size: 'LETTER',
        margins: { top: 48, bottom: 48, left: 50, right: 50 },
      });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      render(doc);
      doc.end();
    });
  }
}
