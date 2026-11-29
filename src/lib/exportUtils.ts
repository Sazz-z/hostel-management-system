import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { InvoiceItem } from './types';
import { formatMonthLabel } from './types';

function formatInrPlain(amount: number): string {
  return `INR ${Number(amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function downloadInvoicePdf(invoice: InvoiceItem, mode: 'invoice' | 'receipt' = 'invoice'): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const isReceipt = mode === 'receipt' || invoice.status === 'Paid';
  const title = isReceipt && mode === 'receipt' ? 'PAYMENT RECEIPT' : 'MONTHLY RENT INVOICE';

  // Navy header bar
  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, 595, 96, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text('DormDesk Residences', 40, 44);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('Smart Hostel Management & Student Accommodation', 40, 62);
  doc.text('Hostel Administration Office · Accounts & Billing', 40, 76);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(title, 555, 44, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`No: ${invoice.invoice_number}`, 555, 62, { align: 'right' });
  doc.text(`Status: ${invoice.status.toUpperCase()}`, 555, 76, { align: 'right' });

  // Student & Billing Info
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Billed To', 40, 128);
  doc.text('Billing Details', 340, 128);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(invoice.student_name || 'Resident', 40, 146);
  doc.text(`Student ID: ${invoice.student_code || '-'}`, 40, 162);
  doc.text(`Email: ${invoice.student_email || '-'}`, 40, 178);
  doc.text(`Phone: ${invoice.student_phone || '-'}`, 40, 194);
  doc.text(`Room ${invoice.room_number} · Bed ${invoice.bed_number}`, 40, 210);

  doc.text(`Billing Period: ${formatMonthLabel(invoice.billing_month)}`, 340, 146);
  doc.text(`Invoice Date: ${invoice.invoice_date}`, 340, 162);
  doc.text(`Due Date: ${invoice.due_date}`, 340, 178);
  doc.text(`Payment Date: ${invoice.payment_date || 'Unpaid'}`, 340, 194);
  doc.text(`Transaction ID: ${invoice.transaction_id || 'Pending'}`, 340, 210);

  // Line items table
  const rows: Array<[string, string, string]> = [
    [
      `Monthly Hostel Accommodation Rent (${formatMonthLabel(invoice.billing_month)})`,
      `Room ${invoice.room_number} / Bed ${invoice.bed_number}`,
      formatInrPlain(invoice.rent_amount),
    ],
  ];

  if (invoice.late_fee > 0) {
    rows.push(['Late Payment Charge', 'Overdue fee', formatInrPlain(invoice.late_fee)]);
  }

  autoTable(doc, {
    startY: 238,
    head: [['Description', 'Allocation', 'Amount']],
    body: rows,
    theme: 'grid',
    headStyles: { fillColor: [11, 31, 58], textColor: 255, fontStyle: 'bold', fontSize: 10 },
    bodyStyles: { fontSize: 10, textColor: [15, 23, 42] },
    columnStyles: {
      2: { halign: 'right' },
    },
    margin: { left: 40, right: 40 },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 330;

  doc.setDrawColor(226, 232, 240);
  doc.line(340, finalY + 18, 555, finalY + 18);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('Total Amount:', 340, finalY + 38);
  doc.text(formatInrPlain(invoice.total_amount), 555, finalY + 38, { align: 'right' });

  if (invoice.status === 'Paid') {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(21, 128, 61);
    doc.text(
      `Payment settled via ${invoice.payment_method || 'Verified Gateway'} on ${invoice.payment_date || '-'}`,
      40,
      finalY + 72
    );
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(180, 83, 9);
    doc.text(
      `Please settle the due amount on or before ${invoice.due_date} via the Student Portal or Hostel Office.`,
      40,
      finalY + 72
    );
  }

  doc.setTextColor(100, 116, 139);
  doc.setFontSize(9);
  doc.text(
    'This is a computer-generated document from DormDesk Smart Hostel Management System.',
    40,
    780
  );

  const filePrefix = mode === 'receipt' ? 'Receipt' : 'Invoice';
  doc.save(`${filePrefix}_${invoice.invoice_number}.pdf`);
}

export function exportReportPdf(title: string, rows: Record<string, unknown>[]): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, 842, 68, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(`DormDesk — ${title}`, 36, 36);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Generated on ${new Date().toLocaleString('en-IN')}`, 36, 52);

  if (rows.length === 0) {
    doc.setTextColor(71, 85, 105);
    doc.setFontSize(11);
    doc.text('No records available for this report.', 36, 108);
  } else {
    const columns = Object.keys(rows[0]);
    const body = rows.map((r) => columns.map((c) => String(r[c] ?? '')));
    autoTable(doc, {
      startY: 88,
      head: [columns],
      body,
      theme: 'striped',
      headStyles: { fillColor: [11, 31, 58], textColor: 255, fontSize: 9 },
      bodyStyles: { fontSize: 8.5, textColor: [15, 23, 42] },
      margin: { left: 36, right: 36 },
    });
  }

  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  doc.save(`dormdesk_${slug}.pdf`);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function exportReportExcel(title: string, rows: Record<string, unknown>[]): void {
  const safeRows = rows.length > 0 ? rows : [{ Message: 'No records available' }];
  const columns = Object.keys(safeRows[0]);
  const sheetName = escapeXml(title.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Report');

  const headerCells = columns
    .map((col) => `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(col)}</Data></Cell>`)
    .join('');

  const dataRows = safeRows
    .map((row) => {
      const cells = columns
        .map((col) => {
          const val = row[col];
          if (typeof val === 'number' && Number.isFinite(val)) {
            return `<Cell><Data ss:Type="Number">${val}</Data></Cell>`;
          }
          return `<Cell><Data ss:Type="String">${escapeXml(String(val ?? ''))}</Data></Cell>`;
        })
        .join('');
      return `<Row>${cells}</Row>`;
    })
    .join('');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Header">
      <Font ss:Bold="1" ss:Color="#FFFFFF"/>
      <Interior ss:Color="#0B1F3A" ss:Pattern="Solid"/>
    </Style>
  </Styles>
  <Worksheet ss:Name="${sheetName}">
    <Table>
      <Row>${headerCells}</Row>
      ${dataRows}
    </Table>
  </Worksheet>
</Workbook>`;

  const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  link.href = url;
  link.download = `dormdesk_${slug}.xls`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
