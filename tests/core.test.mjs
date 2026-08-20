import test from 'node:test';
import assert from 'node:assert/strict';
import { answerCopilot, buildDashboard, calculateEmissions, classifyDocument, normalizeDocument } from '../server/core.mjs';

test('classifies common MSME bill names', () => {
  assert.equal(classifyDocument('Tata_Power_June.pdf'), 'electricity');
  assert.equal(classifyDocument('Indian_Oil_Diesel.jpg'), 'diesel');
  assert.equal(classifyDocument('Saffron_freight_LR.pdf'), 'transport');
});

test('calculates emissions using configured factors', () => {
  assert.equal(calculateEmissions('electricity', 1000), 0.708);
  assert.equal(calculateEmissions('diesel', 100), 0.268);
  assert.equal(calculateEmissions('water', 100), 0);
});

test('summarises document data into a dashboard', () => {
  const electricity = normalizeDocument({ source: 'electricity', quantity: 1000, status: 'extracted' });
  const diesel = normalizeDocument({ source: 'diesel', quantity: 100, status: 'review' });
  const dashboard = buildDashboard([electricity, diesel]);
  assert.equal(dashboard.totals.emissions, 0.98);
  assert.equal(dashboard.bySource.electricity, 0.71);
  assert.equal(dashboard.documents.total, 2);
});

test('copilot uses dashboard context in its answer', () => {
  const dashboard = buildDashboard([normalizeDocument({ source: 'electricity', quantity: 1000, status: 'extracted' })]);
  const answer = answerCopilot('What is my biggest emission source?', dashboard, { name: 'Test Factory' });
  assert.match(answer, /Electricity/);
  assert.match(answer, /0.71 tCO2e/);
});
