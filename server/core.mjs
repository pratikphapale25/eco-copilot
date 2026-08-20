export const FACTORS = Object.freeze({
  electricity: { label: 'Grid electricity', unit: 'kWh', kgCO2e: 0.708 },
  diesel: { label: 'Diesel', unit: 'litres', kgCO2e: 2.68 },
  petrol: { label: 'Petrol', unit: 'litres', kgCO2e: 2.31 },
  lpg: { label: 'LPG cylinder (14.2 kg)', unit: 'cylinders', kgCO2e: 42.6 },
  transport: { label: 'Road transport', unit: 'vehicle km', kgCO2e: 0.12 },
  waste: { label: 'Mixed waste', unit: 'kg', kgCO2e: 0.2 },
  water: { label: 'Water', unit: 'kL', kgCO2e: 0 }
});

export const DOCUMENT_TEMPLATES = Object.freeze({
  electricity: { type: 'Electricity bill', vendor: 'Electricity provider', unit: 'kWh', quantity: 1240, source: 'electricity', category: 'Scope 2' },
  diesel: { type: 'Fuel invoice', vendor: 'Fuel supplier', unit: 'litres', quantity: 180, source: 'diesel', category: 'Scope 1' },
  petrol: { type: 'Fuel invoice', vendor: 'Fuel supplier', unit: 'litres', quantity: 120, source: 'petrol', category: 'Scope 1' },
  lpg: { type: 'LPG bill', vendor: 'LPG distributor', unit: 'cylinders', quantity: 8, source: 'lpg', category: 'Scope 1' },
  transport: { type: 'Transport receipt', vendor: 'Logistics partner', unit: 'vehicle km', quantity: 850, source: 'transport', category: 'Scope 3' },
  water: { type: 'Water bill', vendor: 'Water utility', unit: 'kL', quantity: 90, source: 'water', category: 'Environmental' },
  waste: { type: 'Waste manifest', vendor: 'Waste partner', unit: 'kg', quantity: 480, source: 'waste', category: 'Scope 3' },
  purchase: { type: 'Purchase invoice', vendor: 'Supplier', unit: 'invoice', quantity: 1, source: null, category: 'Supply chain' }
});

export function round(value, digits = 2) {
  const power = 10 ** digits;
  return Math.round((Number(value) + Number.EPSILON) * power) / power;
}

export function classifyDocument(filename = '') {
  const normalized = filename.toLowerCase();
  if (/(electric|power|bescom|tata|torrent|kwh|unit)/.test(normalized)) return 'electricity';
  if (/(diesel|hpd|high.speed)/.test(normalized)) return 'diesel';
  if (/(petrol|gasoline)/.test(normalized)) return 'petrol';
  if (/(lpg|indane|bharatgas|cylinder)/.test(normalized)) return 'lpg';
  if (/(transport|freight|logistic|delivery|lr[_ -]?)/.test(normalized)) return 'transport';
  if (/(water|aqua)/.test(normalized)) return 'water';
  if (/(waste|scrap|manifest)/.test(normalized)) return 'waste';
  return 'purchase';
}

export function valueFromText(text = '', fallback) {
  const match = text.replace(/,/g, '').match(/(?:consumption|quantity|units?|kwh|litres?|cylinders?|km)\D{0,20}(\d+(?:\.\d+)?)/i) || text.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(?:kwh|units?|litres?|cylinders?|km)/i);
  return match ? Number(match[1]) : fallback;
}

export function calculateEmissions(source, quantity) {
  const factor = FACTORS[source];
  if (!factor || !Number.isFinite(Number(quantity))) return 0;
  return round((Number(quantity) * factor.kgCO2e) / 1000, 3);
}

export function normalizeDocument(input) {
  const source = input.source || classifyDocument(input.originalName || input.name || '');
  const template = DOCUMENT_TEMPLATES[source] || DOCUMENT_TEMPLATES.purchase;
  const quantity = Number.isFinite(Number(input.quantity)) ? Number(input.quantity) : template.quantity;
  const factor = FACTORS[template.source];
  return {
    ...input,
    source: template.source,
    type: input.type || template.type,
    vendor: input.vendor || template.vendor,
    unit: template.unit,
    quantity,
    category: template.category,
    factor: factor ? factor.kgCO2e : 0,
    emissions: calculateEmissions(template.source, quantity)
  };
}

export function buildDashboard(documents = []) {
  const included = documents.filter(document => document.status !== 'rejected');
  const bySource = { electricity: 0, fuel: 0, transport: 0, waste: 0 };
  const totals = { electricityKwh: 0, fuelLitres: 0, waterKl: 0, wasteKg: 0 };
  let total = 0;
  included.forEach(document => {
    const emissions = Number(document.emissions) || 0;
    total += emissions;
    if (document.source === 'electricity') { bySource.electricity += emissions; totals.electricityKwh += Number(document.quantity) || 0; }
    if (['diesel', 'petrol', 'lpg'].includes(document.source)) { bySource.fuel += emissions; totals.fuelLitres += Number(document.quantity) || 0; }
    if (document.source === 'transport') bySource.transport += emissions;
    if (document.source === 'waste') { bySource.waste += emissions; totals.wasteKg += Number(document.quantity) || 0; }
    if (document.source === 'water') totals.waterKl += Number(document.quantity) || 0;
  });
  const verified = included.filter(document => document.status === 'extracted').length;
  const review = included.filter(document => document.status === 'review').length;
  const readiness = Math.min(100, Math.round((verified / Math.max(verified + review + 1, 11)) * 100));
  const sortedSources = Object.entries(bySource).sort((a, b) => b[1] - a[1]);
  const [largestSource, largestValue] = sortedSources[0] || ['electricity', 0];
  return {
    totals: { emissions: round(total), ...totals },
    bySource: Object.fromEntries(Object.entries(bySource).map(([key, value]) => [key, round(value)])),
    documents: { total: included.length, verified, review, rejected: documents.length - included.length },
    readiness,
    score: Math.min(100, Math.round(46 + readiness * 0.34 + Math.max(0, 17 - total) * 0.2)),
    largestSource,
    largestValue: round(largestValue),
    generatedAt: new Date().toISOString()
  };
}

export function answerCopilot(question, dashboard, company) {
  const q = String(question || '').toLowerCase();
  const total = dashboard.totals.emissions.toFixed(2);
  const electricity = dashboard.bySource.electricity.toFixed(2);
  const sourceName = dashboard.largestSource === 'fuel' ? 'fuel and heating' : dashboard.largestSource;
  if (/(biggest|largest|source)/.test(q)) return `${sourceName[0].toUpperCase() + sourceName.slice(1)} is the largest measured source at ${dashboard.largestValue.toFixed(2)} tCO2e. Electricity contributes ${electricity} tCO2e from ${dashboard.totals.electricityKwh.toLocaleString('en-IN')} kWh.`;
  if (/(electric|solar|energy|reduce)/.test(q)) return `Focus on electricity first: ${dashboard.totals.electricityKwh.toLocaleString('en-IN')} kWh is currently recorded. A motor-efficiency audit and rooftop solar feasibility study are the highest-priority actions. Add bills monthly to measure the savings.`;
  if (/(readiness|compliance|brsr|report)/.test(q)) return `${company.name} is ${dashboard.readiness}% ready for the current reporting cycle. ${dashboard.documents.verified} documents are verified and ${dashboard.documents.review} need review. Generate the ESG report after resolving any review items.`;
  if (/(water)/.test(q)) return `Recorded water use is ${dashboard.totals.waterKl.toFixed(1)} kL. Upload the latest water bill to keep this data current and enable a month-on-month intensity trend.`;
  return `${company.name} currently has ${total} tCO2e of measured emissions from ${dashboard.documents.total} uploaded records. Ask about electricity, the biggest source, ESG readiness, or reduction opportunities.`;
}
