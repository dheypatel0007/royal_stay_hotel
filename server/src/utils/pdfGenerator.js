const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const { formatISTDateTime } = require('./istTime');

const NAVY = '#0F2447';
const GOLD = '#C59B27';
const SLATE = '#475569';
const LIGHT_BG = '#F8FAFC';

function formatCurrency(val, symbol = 'INR ') {
  const num = Number(val) || 0;
  return `${symbol}${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDateTime(d) {
  return formatISTDateTime(d);
}

function streamInvoicePdf(invoice, res) {
  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${invoice.invoiceNumber}.pdf"`);
  doc.pipe(res);

  const hotel = invoice.hotelSnapshot || {};
  const cust = invoice.customerSnapshot || {};

  // Top Header Banner
  doc.rect(0, 0, doc.page.width, 105).fill(NAVY);
  doc.rect(0, 105, doc.page.width, 4).fill(GOLD);

  let textStartX = 40;
  if (hotel.logoPath) {
    const absLogo = path.join(__dirname, '../../uploads/logos', path.basename(hotel.logoPath));
    if (fs.existsSync(absLogo)) {
      try {
        doc.image(absLogo, 40, 20, { fit: [64, 64] });
        textStartX = 118;
      } catch {
        // Ignore unsupported logo format
      }
    }
  }

  doc
    .fillColor('#FFFFFF')
    .font('Helvetica-Bold')
    .fontSize(20)
    .text(hotel.hotelName || 'ROYAL STAY HOTEL', textStartX, 24);

  doc
    .fillColor('#E2E8F0')
    .font('Helvetica')
    .fontSize(9.5)
    .text(`Address: ${hotel.address || 'DUMMY'}`, textStartX, 50)
    .text(`Contact: ${hotel.contact || 'DUMMY'}  |  Email: ${hotel.email || 'DUMMY'}`, textStartX, 64);

  if (hotel.gstNumber) {
    doc.text(`GSTIN: ${hotel.gstNumber}`, textStartX, 78);
  }

  doc
    .fillColor(GOLD)
    .font('Helvetica-Bold')
    .fontSize(15)
    .text('TAX INVOICE / BILL', 360, 24, { align: 'right', width: 195 });
  doc
    .fillColor('#FFFFFF')
    .font('Helvetica')
    .fontSize(9.5)
    .text(`Invoice No: ${invoice.invoiceNumber}`, 360, 48, { align: 'right', width: 195 })
    .text(`Booking ID: ${invoice.bookingCode}`, 360, 62, { align: 'right', width: 195 })
    .text(`Date (IST): ${formatDateTime(invoice.issuedAt)}`, 360, 76, { align: 'right', width: 195 });

  let y = 128;
  doc.roundedRect(40, y, 250, 96, 6).fillAndStroke(LIGHT_BG, '#CBD5E1');
  doc.roundedRect(305, y, 250, 96, 6).fillAndStroke(LIGHT_BG, '#CBD5E1');

  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(10).text('GUEST DETAILS', 52, y + 10);
  doc
    .fillColor('#1E293B')
    .font('Helvetica-Bold')
    .fontSize(10.5)
    .text(cust.fullName || '-', 52, y + 26)
    .font('Helvetica')
    .fontSize(9)
    .text(`Mobile: ${cust.mobile || '-'}`, 52, y + 42)
    .text(`Address: ${[cust.address, cust.city, cust.state, cust.pinCode].filter(Boolean).join(', ') || '-'}`, 52, y + 56, {
      width: 225,
    })
    .text(`ID Proof: ${cust.idProofType || '-'} (${cust.idProofNumber || '-'})`, 52, y + 80);

  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(10).text('STAY SUMMARY', 317, y + 10);
  doc
    .fillColor('#1E293B')
    .font('Helvetica')
    .fontSize(9)
    .text(`Room: ${invoice.roomNumber} (${invoice.roomType})`, 317, y + 28)
    .text(`Check-In: ${formatDateTime(invoice.checkInAt)}`, 317, y + 43)
    .text(`Check-Out: ${formatDateTime(invoice.checkOutAt)}`, 317, y + 58)
    .text(`Total Nights: ${invoice.nights}  |  Rate/Night: ${formatCurrency(invoice.roomRatePerNight)}`, 317, y + 73);

  y += 116;
  doc.rect(40, y, 515, 24).fill(NAVY);
  doc
    .fillColor('#FFFFFF')
    .font('Helvetica-Bold')
    .fontSize(9.5)
    .text('DESCRIPTION', 50, y + 7)
    .text('QTY / NIGHTS', 310, y + 7, { width: 75, align: 'right' })
    .text('RATE', 395, y + 7, { width: 70, align: 'right' })
    .text('AMOUNT', 475, y + 7, { width: 70, align: 'right' });

  y += 24;
  const rows = [
    {
      desc: `Room Tariff - Room ${invoice.roomNumber} (${invoice.roomType})`,
      qty: `${invoice.nights} Night(s)`,
      rate: formatCurrency(invoice.roomRatePerNight),
      amt: formatCurrency(invoice.roomCharges),
    },
    ...(invoice.services || []).map((s) => ({
      desc: `${s.category}: ${s.description}`,
      qty: String(s.quantity),
      rate: formatCurrency(s.unitPrice),
      amt: formatCurrency(s.total),
    })),
  ];

  rows.forEach((r, idx) => {
    const bg = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
    doc.rect(40, y, 515, 22).fillAndStroke(bg, '#E2E8F0');
    doc
      .fillColor('#1E293B')
      .font('Helvetica')
      .fontSize(9)
      .text(r.desc, 50, y + 6, { width: 255, ellipsis: true })
      .text(r.qty, 310, y + 6, { width: 75, align: 'right' })
      .text(r.rate, 395, y + 6, { width: 70, align: 'right' })
      .text(r.amt, 475, y + 6, { width: 70, align: 'right' });
    y += 22;
  });

  y += 14;
  const summaryX = 325;
  const labelW = 135;
  const valW = 85;

  function drawTotalRow(label, val, bold = false, highlight = false) {
    if (highlight) {
      doc.rect(summaryX - 8, y - 3, 238, 22).fill(NAVY);
      doc.fillColor(GOLD).font('Helvetica-Bold').fontSize(10.5);
    } else {
      doc.fillColor(bold ? NAVY : SLATE).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9.5);
    }
    doc.text(label, summaryX, y, { width: labelW });
    doc.text(val, summaryX + labelW, y, { width: valW, align: 'right' });
    y += 20;
  }

  drawTotalRow('Room Charges:', formatCurrency(invoice.roomCharges));
  drawTotalRow('Additional Services:', formatCurrency(invoice.extraChargesTotal));
  if (Number(invoice.discount) > 0) {
    drawTotalRow('Discount:', `- ${formatCurrency(invoice.discount)}`);
  }
  if (Number(invoice.taxAmount) > 0) {
    drawTotalRow(`Tax (${invoice.taxRatePercent}%):`, formatCurrency(invoice.taxAmount));
  }
  drawTotalRow('Grand Total:', formatCurrency(invoice.grandTotal), true, true);
  y += 4;
  drawTotalRow('Advance Paid:', formatCurrency(invoice.advancePaid));
  drawTotalRow('Total Paid:', formatCurrency(invoice.totalPaid), true);
  drawTotalRow('Remaining Balance:', formatCurrency(invoice.remainingBalance), true);

  const payBoxY = y - 130 > 350 ? y - 130 : y + 10;
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(9.5).text('PAYMENT INFORMATION', 40, payBoxY);
  doc
    .fillColor(SLATE)
    .font('Helvetica')
    .fontSize(8.8)
    .text(`Payment Method(s): ${invoice.paymentMethodSummary || 'N/A'}`, 40, payBoxY + 15, { width: 260 })
    .text(
      `References: ${(invoice.transactionReferences || []).filter(Boolean).join(', ') || 'None'}`,
      40,
      payBoxY + 30,
      { width: 260 }
    )
    .text(`Issued By: ${invoice.issuedByName || 'Front Desk'}`, 40, payBoxY + 54);

  const footerY = Math.max(y + 35, 690);
  doc.moveTo(40, footerY).lineTo(555, footerY).stroke('#CBD5E1');
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(9.5)
    .text(hotel.invoiceHeaderNote || 'Thank you for choosing ROYAL STAY HOTEL', 40, footerY + 10, {
      align: 'center',
      width: 515,
    });
  doc
    .fillColor(SLATE)
    .font('Helvetica')
    .fontSize(8.5)
    .text(hotel.invoiceFooterNote || '', 40, footerY + 25, { align: 'center', width: 515 })
    .text(hotel.invoiceTerms || '', 40, footerY + 39, { align: 'center', width: 515 });

  doc.end();
}

function streamReceptionRegisterPdf(records, dateLabel, hotelSettings, res) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 30 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="reception-register-${dateLabel}.pdf"`);
  doc.pipe(res);

  doc.rect(0, 0, doc.page.width, 62).fill(NAVY);
  doc.rect(0, 62, doc.page.width, 3).fill(GOLD);
  doc
    .fillColor('#FFFFFF')
    .font('Helvetica-Bold')
    .fontSize(16)
    .text(`${(hotelSettings && hotelSettings.hotelName) || 'ROYAL STAY HOTEL'} — RECEPTION REGISTER`, 30, 18);
  doc
    .fillColor('#E2E8F0')
    .font('Helvetica')
    .fontSize(9.5)
    .text(`Period: ${dateLabel}   |   Total Entries: ${records.length}   |   Generated (IST): ${formatDateTime(new Date())}`, 30, 40);

  let y = 80;
  const cols = [
    { label: 'S.No', x: 30, w: 26 },
    { label: 'Booking ID', x: 58, w: 78 },
    { label: 'Guest Name', x: 138, w: 96 },
    { label: 'Mobile', x: 236, w: 66 },
    { label: 'ID Type', x: 304, w: 62 },
    { label: 'Room', x: 368, w: 34 },
    { label: 'Check-In (IST)', x: 404, w: 86 },
    { label: 'Actual Check-Out', x: 492, w: 86 },
    { label: 'Guests', x: 580, w: 38 },
    { label: 'Total', x: 620, w: 46 },
    { label: 'Paid', x: 668, w: 46 },
    { label: 'Bal', x: 716, w: 42 },
    { label: 'Status', x: 760, w: 52 },
  ];

  function drawHeader() {
    doc.rect(30, y, 782, 20).fill(NAVY);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.5);
    cols.forEach((c) => doc.text(c.label, c.x + 2, y + 6, { width: c.w - 4 }));
    y += 20;
  }

  drawHeader();

  records.forEach((r, idx) => {
    if (y > 540) {
      doc.addPage();
      y = 30;
      drawHeader();
    }
    const bg = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
    doc.rect(30, y, 782, 19).fillAndStroke(bg, '#E2E8F0');
    doc.fillColor('#1E293B').font('Helvetica').fontSize(7.2);
    const values = [
      String(r.serialNumber),
      r.bookingCode,
      r.customerName,
      r.mobile,
      r.idProofType || '-',
      r.roomNumber,
      `${r.checkInDateStr} ${r.checkInTimeStr}`,
      r.actualCheckOutStr || '-',
      r.guestsSummary || '-',
      String(r.bookingAmount),
      String(r.paidAmount ?? r.advancePaid),
      String(r.remainingAmount ?? 0),
      r.bookingStatus || r.paymentStatus,
    ];
    cols.forEach((c, i) => {
      doc.text(values[i] || '-', c.x + 2, y + 5, { width: c.w - 4, ellipsis: true });
    });
    y += 19;
  });

  doc.end();
}

module.exports = {
  streamInvoicePdf,
  streamReceptionRegisterPdf,
};
