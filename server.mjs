import express from 'express';
import multer from 'multer';
import PDFDocument from 'pdfkit';
import fs from 'node:fs';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { answerCopilot, buildDashboard, classifyDocument, normalizeDocument, valueFromText } from './server/core.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(root, 'data');
const storageDir = path.join(root, 'storage');
const uploadDir = path.join(storageDir, 'uploads');
const reportDir = path.join(storageDir, 'reports');
const dbPath = path.join(dataDir, 'ecocopilot.json');
const PORT = Number(process.env.PORT || 4173);

const company = {
  id: 'aranya-studios', name: 'Aranya Studios', industry: 'Textile & apparel',
  gstin: '24AAQCA8623G1ZP', state: 'Gujarat', employees: 86, reportingPeriod: 'FY 2025–26'
};

const seedDocuments = [
  { id: 'doc-electricity-jun', originalName: 'Tata_Power_Electricity_June_2026.pdf', storedName: 'demo-electricity.pdf', source: 'electricity', type: 'Electricity bill', vendor: 'Tata Power', unit: 'kWh', quantity: 38420, date: '2026-06-30', amount: 412870, status: 'extracted', confidence: 0.98, uploadedAt: '2026-06-30T10:00:00.000Z' },
  { id: 'doc-diesel-jun', originalName: 'Indian_Oil_Diesel_June_2026.jpg', storedName: 'demo-diesel.jpg', source: 'diesel', type: 'Fuel invoice', vendor: 'Indian Oil', unit: 'litres', quantity: 1040, date: '2026-06-28', amount: 94500, status: 'extracted', confidence: 0.95, uploadedAt: '2026-06-28T10:00:00.000Z' },
  { id: 'doc-lpg-jun', originalName: 'Indane_LPG_June_2026.pdf', storedName: 'demo-lpg.pdf', source: 'lpg', type: 'LPG bill', vendor: 'Indane', unit: 'cylinders', quantity: 25, date: '2026-06-25', amount: 23650, status: 'extracted', confidence: 0.94, uploadedAt: '2026-06-25T10:00:00.000Z' },
  { id: 'doc-freight-jun', originalName: 'Ahmedabad_Freight_June_2026.pdf', storedName: 'demo-freight.pdf', source: 'transport', type: 'Transport receipt', vendor: 'Saffron Logistics', unit: 'vehicle km', quantity: 45000, date: '2026-06-24', amount: 68500, status: 'extracted', confidence: 0.91, uploadedAt: '2026-06-24T10:00:00.000Z' },
  { id: 'doc-waste-jun', originalName: 'Waste_Manifest_June_2026.pdf', storedName: 'demo-waste.pdf', source: 'waste', type: 'Waste manifest', vendor: 'EcoCycle Services', unit: 'kg', quantity: 4500, date: '2026-06-22', amount: 15200, status: 'extracted', confidence: 0.88, uploadedAt: '2026-06-22T10:00:00.000Z' },
  { id: 'doc-water-jun', originalName: 'AquaPure_Water_June_2026.pdf', storedName: 'demo-water.pdf', source: 'water', type: 'Water bill', vendor: 'AquaPure', unit: 'kL', quantity: 118, date: '2026-06-20', amount: 9620, status: 'review', confidence: 0.72, uploadedAt: '2026-06-20T10:00:00.000Z' }
].map(normalizeDocument);

async function ensureStorage() {
  await Promise.all([dataDir, uploadDir, reportDir].map(directory => fsp.mkdir(directory, { recursive: true })));
  try { await fsp.access(dbPath); } catch { await writeDb({ company, documents: seedDocuments, reports: [] }); }
}
async function readDb() {
  await ensureStorage();
  return JSON.parse(await fsp.readFile(dbPath, 'utf8'));
}
async function writeDb(db) { await fsp.writeFile(dbPath, JSON.stringify(db, null, 2), 'utf8'); }
function publicDocument(document) {
  const { storedName, ...safe } = document;
  return safe;
}
function safeName(name = 'upload') { return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-100); }
function dateLabel(iso) { return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(iso)); }

const storage = multer.diskStorage({
  destination: (_request, _file, done) => done(null, uploadDir),
  filename: (_request, file, done) => done(null, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safeName(file.originalname)}`)
});
const allowed = new Set(['application/pdf', 'image/png', 'image/jpeg', 'text/plain']);
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024, files: 10 },
  fileFilter: (_request, file, done) => done(null, allowed.has(file.mimetype))
});

function sourceFromContent(file) {
  let text = file.originalname;
  if (file.mimetype === 'text/plain') {
    try { text += ` ${fs.readFileSync(file.path, 'utf8').slice(0, 5000)}`; } catch { /* keep filename fallback */ }
  }
  return { source: classifyDocument(text), text };
}
function documentFromUpload(file) {
  const { source, text } = sourceFromContent(file);
  const template = normalizeDocument({ source, originalName: file.originalname });
  return normalizeDocument({
    id: `doc-${crypto.randomUUID()}`,
    originalName: file.originalname,
    storedName: file.filename,
    source,
    type: template.type,
    vendor: template.vendor,
    quantity: valueFromText(text, template.quantity),
    date: new Date().toISOString().slice(0, 10),
    amount: 0,
    status: source === 'purchase' ? 'review' : 'extracted',
    confidence: source === 'purchase' ? 0.62 : 0.8,
    uploadedAt: new Date().toISOString()
  });
}

function writeReportPdf(report, db) {
  const dashboard = buildDashboard(db.documents);
  return new Promise((resolve, reject) => {
    const filename = `${report.id}.pdf`;
    const output = path.join(reportDir, filename);
    const pdf = new PDFDocument({ size: 'A4', margin: 46, info: { Title: report.name, Author: 'EcoCopilot AI' } });
    const stream = fs.createWriteStream(output);
    stream.on('finish', () => resolve(filename));
    stream.on('error', reject);
    pdf.pipe(stream);
    const brand = '#226547'; const pale = '#e9f3eb'; const ink = '#193328'; const muted = '#6d7b73';
    const header = (title, subtitle) => { pdf.fillColor(brand).rect(0, 0, 595, 76).fill(); pdf.fillColor('#ffffff').fontSize(21).font('Helvetica-Bold').text(title, 46, 24); pdf.font('Helvetica').fontSize(9).text(subtitle, 46, 51); };
    const label = (text, x, y) => pdf.fillColor(muted).font('Helvetica-Bold').fontSize(8).text(text.toUpperCase(), x, y, { characterSpacing: .8 });
    const metric = (title, value, suffix, x, y, width = 150) => { pdf.roundedRect(x, y, width, 72, 8).fillAndStroke('#f8faf8', '#dfe9e2'); label(title, x + 12, y + 12); pdf.fillColor(ink).font('Helvetica-Bold').fontSize(23).text(value, x + 12, y + 29); if (suffix) pdf.fillColor(muted).font('Helvetica').fontSize(9).text(suffix, x + 12, y + 55); };
    const footer = (page) => { pdf.fillColor('#94a19a').fontSize(8).text(`EcoCopilot AI • ${db.company.name} • ${report.period} • Page ${page}`, 46, 792, { align: 'center', width: 503 }); };
    header('ESG Performance Report', `${db.company.name} • ${report.period} • Generated ${dateLabel(report.createdAt)}`);
    pdf.fillColor(ink).font('Helvetica-Bold').fontSize(29).text('Sustainability at a glance', 46, 119);
    pdf.fillColor(muted).font('Helvetica').fontSize(11).text('An audit-ready summary based on the documents currently stored in EcoCopilot.', 46, 160, { width: 450, lineGap: 4 });
    metric('Measured carbon footprint', `${dashboard.totals.emissions.toFixed(2)}`, 'tCO2e', 46, 220, 158);
    metric('ESG performance score', `${dashboard.score}`, 'out of 100', 219, 220, 158);
    metric('Reporting readiness', `${dashboard.readiness}%`, `${dashboard.documents.verified} verified documents`, 392, 220, 158);
    pdf.roundedRect(46, 331, 503, 145, 10).fill(pale); pdf.fillColor(brand).font('Helvetica-Bold').fontSize(12).text('Executive summary', 64, 352);
    pdf.fillColor(ink).font('Helvetica').fontSize(11).text(`${db.company.name} has ${dashboard.documents.total} documents in its ESG data room. The largest measured source is ${dashboard.largestSource}, at ${dashboard.largestValue.toFixed(2)} tCO2e. The next reporting step is to resolve the ${dashboard.documents.review} record(s) currently marked for review.`, 64, 379, { width: 460, lineGap: 5 });
    pdf.fillColor('#9aa59e').fontSize(8).text('Prepared for internal review, customer requests and sustainability planning. Emission factors are configured for this local demonstration and must be approved before statutory filing.', 46, 710, { width: 503, lineGap: 3 }); footer(1);
    pdf.addPage(); header('Environmental performance', 'Energy, fuel, transport and waste');
    pdf.fillColor(ink).font('Helvetica-Bold').fontSize(19).text('Measured emission inventory', 46, 109);
    const sources = [['Electricity', dashboard.bySource.electricity, '#276b4e'], ['Fuel & heating', dashboard.bySource.fuel, '#e7a538'], ['Transport', dashboard.bySource.transport, '#68a8c9'], ['Waste', dashboard.bySource.waste, '#9c79b8']];
    let y = 152; const max = Math.max(...sources.map(([, value]) => value), 1);
    sources.forEach(([name, value, color]) => { pdf.fillColor(ink).font('Helvetica-Bold').fontSize(11).text(name, 46, y); pdf.fillColor(muted).font('Helvetica').fontSize(10).text(`${value.toFixed(2)} tCO2e`, 410, y, { width: 90, align: 'right' }); pdf.roundedRect(46, y + 21, 455, 11, 5).fill('#eef2ef'); pdf.roundedRect(46, y + 21, Math.max(5, (value / max) * 455), 11, 5).fill(color); y += 65; });
    pdf.roundedRect(46, 442, 503, 107, 10).fillAndStroke('#fafcfb', '#e1eae4'); label('Resource data', 64, 461); pdf.fillColor(ink).font('Helvetica-Bold').fontSize(16).text(`${dashboard.totals.electricityKwh.toLocaleString('en-IN')} kWh`, 64, 482); pdf.fillColor(muted).font('Helvetica').fontSize(9).text('Recorded electricity use', 64, 505); pdf.fillColor(ink).font('Helvetica-Bold').fontSize(16).text(`${dashboard.totals.waterKl.toFixed(1)} kL`, 245, 482); pdf.fillColor(muted).font('Helvetica').fontSize(9).text('Recorded water use', 245, 505); pdf.fillColor(ink).font('Helvetica-Bold').fontSize(16).text(`${dashboard.totals.wasteKg.toLocaleString('en-IN')} kg`, 400, 482); pdf.fillColor(muted).font('Helvetica').fontSize(9).text('Recorded waste', 400, 505); footer(2);
    pdf.addPage(); header('Compliance & roadmap', 'Actionable next steps');
    pdf.fillColor(ink).font('Helvetica-Bold').fontSize(19).text('ESG readiness', 46, 109); pdf.fillColor(muted).font('Helvetica').fontSize(11).text(`Current readiness: ${dashboard.readiness}%`, 46, 140);
    const actions = [
      ['Resolve data review items', `${dashboard.documents.review} document(s) need confirmation before the next report cycle.`, 'This month'],
      ['Assess rooftop solar', 'Reduce Scope 2 emissions and improve customer-facing sustainability credentials.', 'High impact'],
      ['Audit dyeing-unit motors', 'Measure motor load and identify variable-frequency drive opportunities.', 'High impact'],
      ['Consolidate logistics records', 'Capture vehicle type, distance and load for more accurate Scope 3 reporting.', 'Next quarter']
    ];
    y = 180; actions.forEach(([title, detail, priority], index) => { pdf.circle(59, y + 12, 13).fill(index < 2 ? '#dceeb3' : '#e7f1e9'); pdf.fillColor(brand).font('Helvetica-Bold').fontSize(10).text(String(index + 1), 56, y + 7); pdf.fillColor(ink).font('Helvetica-Bold').fontSize(12).text(title, 85, y); pdf.fillColor(muted).font('Helvetica').fontSize(10).text(detail, 85, y + 18, { width: 360 }); pdf.fillColor('#4d775d').font('Helvetica-Bold').fontSize(9).text(priority, 460, y + 4, { width: 80, align: 'right' }); y += 76; });
    pdf.roundedRect(46, 510, 503, 83, 10).fill('#f7f9f7'); pdf.fillColor(ink).font('Helvetica-Bold').fontSize(12).text('Governance note', 64, 529); pdf.fillColor(muted).font('Helvetica').fontSize(10).text('Retain original invoices, extracted data, calculation factor versions and approver sign-off alongside this report. EcoCopilot keeps document-level calculation records for audit review.', 64, 550, { width: 460, lineGap: 4 }); footer(3);
    pdf.addPage(); header('Document register', 'Records included in this report');
    pdf.fillColor(ink).font('Helvetica-Bold').fontSize(15).text(`${db.documents.length} source documents`, 46, 109);
    y = 145; pdf.fillColor('#f4f7f4').rect(46, y, 503, 25).fill(); ['Document', 'Type', 'Quantity', 'tCO2e', 'Status'].forEach((title, index) => { const x = [56, 246, 358, 438, 497][index]; label(title, x, y + 8); }); y += 34;
    db.documents.slice(0, 14).forEach(document => { if (y > 735) return; pdf.fillColor('#dfe7e1').moveTo(46, y + 29).lineTo(549, y + 29).stroke(); pdf.fillColor(ink).font('Helvetica').fontSize(8).text(document.originalName.slice(0, 30), 56, y, { width: 175 }); pdf.fillColor(muted).text(document.type, 246, y, { width: 98 }); pdf.fillColor(muted).text(`${Number(document.quantity).toLocaleString('en-IN')} ${document.unit}`, 358, y, { width: 70 }); pdf.fillColor(ink).font('Helvetica-Bold').text(Number(document.emissions).toFixed(2), 438, y); pdf.fillColor(document.status === 'extracted' ? '#3a8958' : '#bb7c1d').font('Helvetica-Bold').text(document.status, 497, y); y += 38; }); footer(4);
    pdf.end();
  });
}

await ensureStorage();
const app = express();
app.use(express.json({ limit: '1mb' }));
app.disable('x-powered-by');

app.get('/api/health', (_request, response) => response.json({ ok: true, service: 'EcoCopilot AI', timestamp: new Date().toISOString() }));
app.get('/api/dashboard', async (_request, response, next) => { try { const db = await readDb(); response.json({ company: db.company, dashboard: buildDashboard(db.documents) }); } catch (error) { next(error); } });
app.get('/api/documents', async (_request, response, next) => { try { const db = await readDb(); response.json({ documents: [...db.documents].sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt)).map(publicDocument) }); } catch (error) { next(error); } });
app.post('/api/documents', upload.array('documents', 10), async (request, response, next) => { try { const files = request.files || []; if (!files.length) return response.status(400).json({ error: 'Choose at least one PDF, PNG, JPG or TXT file.' }); const db = await readDb(); const documents = files.map(documentFromUpload); db.documents.push(...documents); await writeDb(db); response.status(201).json({ documents: documents.map(publicDocument), dashboard: buildDashboard(db.documents) }); } catch (error) { next(error); } });
app.get('/api/reports', async (_request, response, next) => { try { const db = await readDb(); response.json({ reports: db.reports }); } catch (error) { next(error); } });
app.post('/api/reports', async (request, response, next) => { try { const db = await readDb(); const report = { id: `report-${crypto.randomUUID()}`, name: request.body?.name || 'ESG Performance Report', period: db.company.reportingPeriod, createdAt: new Date().toISOString(), documentCount: db.documents.length, status: 'ready' }; const filename = await writeReportPdf(report, db); report.filename = filename; db.reports.unshift(report); await writeDb(db); response.status(201).json({ report: { ...report, downloadUrl: `/api/reports/${report.id}/download` } }); } catch (error) { next(error); } });
app.get('/api/reports/:id/download', async (request, response, next) => { try { const db = await readDb(); const report = db.reports.find(item => item.id === request.params.id); if (!report) return response.status(404).json({ error: 'Report not found.' }); const reportPath = path.join(reportDir, report.filename); await fsp.access(reportPath); response.download(reportPath, `${safeName(db.company.name)}-${safeName(report.period)}-ESG-Report.pdf`); } catch (error) { next(error); } });
app.get('/api/export/ghg.csv', async (_request, response, next) => { try { const db = await readDb(); const rows = ['Document,Date,Source,Quantity,Unit,Emission factor,Emissions tCO2e,Status']; db.documents.forEach(document => rows.push([document.originalName, document.date, document.source || 'n/a', document.quantity, document.unit, document.factor, document.emissions, document.status].map(value => `"${String(value ?? '').replaceAll('"', '""')}"`).join(','))); response.setHeader('Content-Type', 'text/csv; charset=utf-8'); response.attachment('ecocopilot-ghg-inventory.csv'); response.send(rows.join('\n')); } catch (error) { next(error); } });
app.post('/api/copilot', async (request, response, next) => { try { const message = String(request.body?.message || '').trim(); if (!message) return response.status(400).json({ error: 'Enter a question for EcoCopilot.' }); const db = await readDb(); response.json({ answer: answerCopilot(message, buildDashboard(db.documents), db.company), groundedIn: `${db.documents.length} uploaded records` }); } catch (error) { next(error); } });

app.use(express.static(root, { index: 'index.html', extensions: ['html'] }));
app.use((error, _request, response, _next) => { console.error(error); const status = error instanceof multer.MulterError ? 400 : 500; response.status(status).json({ error: status === 400 ? error.message : 'EcoCopilot could not complete that request. Please try again.' }); });

app.listen(PORT, () => console.log(`EcoCopilot AI is running at http://localhost:${PORT}`));
