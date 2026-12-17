function escCsv(val) {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function escXml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function triggerBlobDownload(content, filename, mimeType) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function downloadCsvTable(filename, headers, rows) {
  const lines = [
    headers.map(escCsv).join(','),
    ...rows.map((r) => r.map(escCsv).join(',')),
  ];
  triggerBlobDownload('\uFEFF' + lines.join('\r\n'), filename, 'text/csv;charset=utf-8;');
}

export function downloadExcelXml(filename, sheetName, headers, rows) {
  const rowXml = (cells, isHeader = false) =>
    `<Row>${cells
      .map((c) => {
        const isNum = !isHeader && typeof c === 'number' && Number.isFinite(c);
        return `<Cell${isHeader ? ' ss:StyleID="hdr"' : ''}><Data ss:Type="${isNum ? 'Number' : 'String'}">${escXml(c)}</Data></Cell>`;
      })
      .join('')}</Row>`;

  const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="hdr">
      <Font ss:Bold="1" ss:Color="#FFFFFF"/>
      <Interior ss:Color="#13294B" ss:Pattern="Solid"/>
    </Style>
  </Styles>
  <Worksheet ss:Name="${escXml(sheetName.slice(0, 31) || 'Report')}">
    <Table>
      ${rowXml(headers, true)}
      ${rows.map((r) => rowXml(r, false)).join('\n      ')}
    </Table>
  </Worksheet>
</Workbook>`;

  triggerBlobDownload(xml, filename.endsWith('.xls') ? filename : `${filename}.xls`, 'application/vnd.ms-excel');
}

export function openPrintableReportWindow({ title, subtitle = '', hotelName = 'ROYAL STAY HOTEL', columns, rows, summaryRows = [] }) {
  const win = window.open('', '_blank', 'width=1024,height=768');
  if (!win) return false;
  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escXml(title)}</title>
  <style>
    body { font-family: Arial, sans-serif; color: #0f172a; margin: 24px; font-size: 12px; }
    .head { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #13294B; padding-bottom: 10px; margin-bottom: 16px; }
    .brand { font-size: 20px; font-weight: 800; color: #13294B; letter-spacing: 0.04em; }
    .sub { color: #475569; font-size: 11px; margin-top: 2px; }
    .meta { text-align: right; font-size: 11px; color: #475569; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    th { background: #13294B; color: #fff; text-align: left; padding: 7px 8px; font-size: 11px; }
    td { border-bottom: 1px solid #e2e8f0; padding: 6px 8px; font-size: 11px; }
    tr:nth-child(even) td { background: #f8fafc; }
    .summary { margin-top: 14px; display: flex; flex-wrap: wrap; gap: 16px; padding: 10px; background: #f1f5f9; border-radius: 6px; font-weight: 700; }
    @media print { .noprint { display: none; } body { margin: 12px; } }
  </style>
</head>
<body>
  <div class="head">
    <div>
      <div class="brand">${escXml(hotelName)}</div>
      <div class="sub">${escXml(title)}${subtitle ? ' — ' + escXml(subtitle) : ''}</div>
    </div>
    <div class="meta">
      <div>Generated: ${escXml(new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))} IST</div>
      <button class="noprint" onclick="window.print()" style="margin-top:6px;padding:4px 10px;cursor:pointer;">Print / Save PDF</button>
    </div>
  </div>
  <table>
    <thead><tr>${columns.map((c) => `<th>${escXml(c)}</th>`).join('')}</tr></thead>
    <tbody>
      ${rows.length === 0 ? `<tr><td colspan="${columns.length}" style="text-align:center;color:#64748b;padding:18px;">No records found</td></tr>` : rows.map((r) => `<tr>${r.map((cell) => `<td>${escXml(cell)}</td>`).join('')}</tr>`).join('')}
    </tbody>
  </table>
  ${summaryRows.length ? `<div class="summary">${summaryRows.map(([k, v]) => `<span>${escXml(k)}: ${escXml(v)}</span>`).join('')}</div>` : ''}
  <script>setTimeout(() => window.print(), 300);</script>
</body>
</html>`;
  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}
