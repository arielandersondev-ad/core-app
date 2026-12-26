import PDFDocument from 'pdfkit';

type QuotationDocument = {
  number: number;
  title: string;
  issuedAt: Date;
  validUntilDate: Date | null;
  issuerName: string | null;
  issuerContact: string | null;
  issuerTimeZone: string | null;
  patientName: string | null;
  notes: string | null;
  currency: string;
  totalMinor: number;
  status: string;
  items: { serviceName: string; quantity: number; unitPriceMinor: number }[];
};

const ink = '#123249';
const accent = '#00766f';
const muted = '#506b7a';
const left = 44;
const width = 507;
const bottom = 761;

export function quotationNumber(value: number) {
  return 'COT-' + String(value).padStart(6, '0');
}

export function renderQuotation(quote: QuotationDocument) {
  const number = quotationNumber(quote.number);
  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    bufferPages: true,
    autoFirstPage: false,
    info: { Title: number },
  });
  const money = new Intl.NumberFormat('es-BO', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const amount = (minor: number) => money.format(minor / 100);
  const date = (value: Date, zone: string) =>
    new Intl.DateTimeFormat('es-BO', {
      timeZone: zone,
      dateStyle: 'medium',
    }).format(value);
  const clean = (value: string) => value.replace(/\s+/g, ' ').trim();
  const font = (size: number, bold = false, color = ink) =>
    doc
      .font(bold ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(size)
      .fillColor(color);
  let y = 0;

  function page() {
    doc.addPage();
    doc.rect(left, 38, 30, 4).fill(accent);
    font(16, true).text(clean(quote.issuerName || 'Clínica dental'), left, 56, {
      width: 324,
      height: 39,
      ellipsis: true,
    });
    font(10, true, accent).text('COTIZACIÓN', 370, 56, {
      width: 181,
      align: 'right',
    });
    font(16, true).text(number, 370, 72, { width: 181, align: 'right' });
    if (quote.issuerContact)
      font(9, false, muted).text(clean(quote.issuerContact), left, 98, {
        width,
        height: 22,
        ellipsis: true,
      });
    y = 129;
  }
  function columns(values: string[], header = false) {
    const starts = [54, 287, 345, 448];
    const widths = [223, 48, 93, 93];
    values.forEach((value, i) => {
      font(header ? 9 : 10, header || i === 3, header ? 'white' : ink).text(
        value,
        starts[i],
        y + 9,
        { width: widths[i], align: i === 0 ? 'left' : 'right' },
      );
    });
  }
  function tableHeader() {
    doc.rect(left, y, width, 28).fill(ink);
    columns(['Servicio', 'Cant.', 'P. unitario', 'Subtotal'], true);
    y += 28;
  }

  page();
  const issued = date(quote.issuedAt, quote.issuerTimeZone ?? 'America/La_Paz');
  const until = quote.validUntilDate
    ? '     Vigencia hasta ' + date(quote.validUntilDate, 'UTC')
    : '';
  font(10, false, muted).text('Emisión ' + issued + until, left, y);
  y += 24;
  if (quote.status === 'CANCELED' || quote.status === 'REJECTED') {
    font(11, true, '#982f35').text(
      quote.status === 'CANCELED' ? 'ANULADA' : 'RECHAZADA',
      left,
      y,
    );
    y += 22;
  }
  font(19, true).text(clean(quote.title), left, y, { width });
  y = doc.y + 10;
  font(11).text(
    'Paciente: ' + clean(quote.patientName ?? 'Sin asignar'),
    left,
    y,
    { width, height: 58, ellipsis: true },
  );
  y = doc.y + 20;
  tableHeader();
  for (const [index, item] of quote.items.entries()) {
    const name = clean(item.serviceName);
    const height = Math.max(
      31,
      font(10).heightOfString(name, { width: 223 }) + 18,
    );
    const totalSpace = index === quote.items.length - 1 ? 60 : 0;
    if (y + height + totalSpace > bottom) {
      page();
      tableHeader();
    }
    if (index % 2 === 0) doc.rect(left, y, width, height).fill('#f1f6f7');
    columns([
      name,
      String(item.quantity),
      amount(item.unitPriceMinor),
      amount(item.unitPriceMinor * item.quantity),
    ]);
    y += height;
  }
  doc.rect(left, y, width, 44).fill('#dcf4ef');
  font(12, true, accent).text('Total (' + quote.currency + ')', 54, y + 15);
  font(16, true, accent).text(amount(quote.totalMinor), 289, y + 13, {
    align: 'right',
    width: 252,
  });
  y += 68;
  if (quote.notes?.trim()) {
    const notes = clean(quote.notes);
    if (y + font(10).heightOfString(notes, { width, lineGap: 3 }) + 30 > bottom)
      page();
    font(10, true).text('Observaciones', left, y);
    font(10, false, muted).text(notes, left, y + 18, { width, lineGap: 3 });
  }
  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    doc.rect(left, 781, width, 1).fill('#c8d9de');
    font(9, false, muted).text(number, left, 794);
    font(9, false, muted).text('Página ' + (i + 1) + ' de ' + count, 370, 794, {
      width: 181,
      align: 'right',
    });
  }
  doc.end();
  return doc;
}
