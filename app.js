const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const appState = {
  documents: [],
  dashboard: null,
  company: null,
  reports: [],
  serverAvailable: location.protocol !== 'file:',
  generating: false
};

const formatNumber = (value, maximumFractionDigits = 2) => new Intl.NumberFormat('en-IN', { maximumFractionDigits }).format(Number(value) || 0);
const formatDate = (value) => new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(value));
const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#039;', '"': '&quot;' })[character]);

function go(view) {
  $$('.view').forEach((section) => section.classList.toggle('active-view', section.id === view));
  $$('.nav-item').forEach((button) => button.classList.toggle('active', button.dataset.view === view));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

$$('[data-view]').forEach((button) => button.addEventListener('click', () => go(button.dataset.view)));

const toast = $('#toast');
let toastTimer;
function showToast(message, type = 'success') {
  toast.textContent = message;
  toast.dataset.type = type;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 4200);
}

function setButtonBusy(button, busy, busyText) {
  if (!button) return;
  if (!button.dataset.defaultText) button.dataset.defaultText = button.textContent;
  button.disabled = busy;
  button.classList.toggle('button-loading', busy);
  button.textContent = busy ? busyText : button.dataset.defaultText;
}

async function request(path, options = {}) {
  if (!appState.serverAvailable) throw new Error('Open the app through http://localhost:4173 after running npm start.');
  const response = await fetch(path, options);
  const contentType = response.headers.get('content-type') || '';
  const body = contentType.includes('application/json') ? await response.json() : null;
  if (!response.ok) throw new Error(body?.error || `Request failed (${response.status}).`);
  return body;
}

function statusLabel(status) {
  const labels = { extracted: 'Extracted', review: 'Needs review', rejected: 'Rejected' };
  return labels[status] || 'Queued';
}

function fileLabel(name) {
  const extension = String(name).split('.').pop().toLowerCase();
  return extension === 'jpeg' ? 'JPG' : (extension || 'FILE').toUpperCase().slice(0, 4);
}

function getShare(value, total) {
  if (!total) return 0;
  return Math.round((Number(value) / total) * 100);
}

function renderDashboard() {
  const dashboard = appState.dashboard;
  if (!dashboard) return;
  const { totals, bySource, documents, readiness, score } = dashboard;
  const total = Number(totals.emissions) || 0;
  $('#total-emissions').textContent = total.toFixed(2);
  $('#chart-total').textContent = `${total.toFixed(2)} tCO2e`;
  $('#donut-total').textContent = total.toFixed(2);
  $('#electricity-use').textContent = formatNumber(totals.electricityKwh, 0);
  $('#readiness').textContent = readiness;
  $('#esg-score').textContent = score;
  $('#score-progress').style.width = `${score}%`;
  $('#score-word').textContent = score >= 75 ? 'Good' : score >= 60 ? 'Building' : 'Getting started';
  $('#score-copy').textContent = `${documents.verified} records verified`;
  $('#score-hint').textContent = documents.review ? `${documents.review} record${documents.review === 1 ? '' : 's'} need review` : 'All records are currently verified';
  $('#verified-count').textContent = `${documents.verified} verified`;
  $('#review-count').textContent = `${documents.review} in review`;
  $('#doc-count').textContent = documents.total;
  $('#docs-progress').textContent = `${documents.verified} verified · ${documents.review} review`;
  $('#docs-progress-bar').style.width = `${readiness}%`;
  $('#missing-title').textContent = documents.review ? `${documents.review} document${documents.review === 1 ? '' : 's'} need review` : 'All documents are verified';
  $('#missing-copy').textContent = documents.review ? 'Review flagged records before submitting a final report.' : 'Your current records are ready for reporting.';
  const sourceLabels = { electricity: 'Electricity', fuel: 'Fuel & heating', transport: 'Transport', waste: 'Waste' };
  const shares = Object.fromEntries(Object.entries(bySource).map(([source, value]) => [source, getShare(value, total)]));
  $('#electricity-share').textContent = `${shares.electricity}%`;
  $('#fuel-share').textContent = `${shares.fuel}%`;
  $('#transport-share').textContent = `${shares.transport}%`;
  $('#waste-share').textContent = `${shares.waste}%`;
  const gradient = `conic-gradient(#276b4e 0 ${shares.electricity}%, #e7a538 ${shares.electricity}% ${shares.electricity + shares.fuel}%, #68a8c9 ${shares.electricity + shares.fuel}% ${shares.electricity + shares.fuel + shares.transport}%, #9c79b8 ${shares.electricity + shares.fuel + shares.transport}% 100%)`;
  $('#emission-donut').style.background = gradient;
  const primaryValue = bySource[dashboard.largestSource] || 0;
  $('#primary-source-value').innerHTML = `${Number(primaryValue).toFixed(2)} <small>tCO2e</small>`;
  $('#primary-source-copy').textContent = `${sourceLabels[dashboard.largestSource] || dashboard.largestSource} is the largest measured source at ${getShare(primaryValue, total)}% of the total.`;
  $('#primary-source-progress').style.width = `${getShare(primaryValue, total)}%`;
  $('#water-use').innerHTML = `${Number(totals.waterKl).toFixed(1)} <small>kL</small>`;
  $('#analytics-readiness').innerHTML = `${readiness}% <small>ready</small>`;
  $('#analytics-readiness-copy').textContent = documents.review ? `Resolve ${documents.review} review item${documents.review === 1 ? '' : 's'} before final filing.` : 'All current records are verified.';
  $('#analytics-readiness-progress').style.width = `${readiness}%`;
  $('#report-document-count').textContent = `${documents.total} source document${documents.total === 1 ? '' : 's'}`;
  $('#report-status').textContent = documents.review ? `${documents.review} review item${documents.review === 1 ? '' : 's'}` : 'Ready to generate';
  $('#brsr-readiness').textContent = `${readiness}% data ready`;
}

function renderDocuments(filter = '') {
  const container = $('#document-rows');
  const query = filter.trim().toLowerCase();
  const documents = appState.documents.filter((document) => [document.originalName, document.type, document.vendor, document.source].join(' ').toLowerCase().includes(query));
  if (!documents.length) {
    container.innerHTML = '<div class="empty-table">No matching documents found.</div>';
    return;
  }
  container.innerHTML = documents.map((document) => {
    const status = document.status || 'review';
    const className = status === 'extracted' ? 'complete' : status === 'rejected' ? 'rejected' : 'review';
    return `<div class="table-row"><div class="doc-name"><b class="file-icon ${fileLabel(document.originalName).toLowerCase()}">${fileLabel(document.originalName)}</b><div><strong>${escapeHtml(document.originalName)}</strong><small>${escapeHtml(document.vendor || 'Unknown vendor')} · ${Number(document.confidence || 0).toFixed(0)}% extraction confidence</small></div></div><span>${escapeHtml(document.type)}</span><span>${formatDate(document.date || document.uploadedAt)}</span><span>${formatNumber(document.quantity)} ${escapeHtml(document.unit || '')} · ${Number(document.emissions || 0).toFixed(2)} tCO2e</span><span class="status ${className}">${statusLabel(status)}</span></div>`;
  }).join('');
}

function downloadFile(url) {
  const link = document.createElement('a');
  link.href = url;
  link.download = '';
  link.style.display = 'none';
  document.body.append(link);
  link.click();
  link.remove();
}

function renderReports() {
  const container = $('#report-history-list');
  if (!appState.reports.length) {
    container.innerHTML = '<p class="empty-state">No reports generated yet.</p>';
    return;
  }
  container.innerHTML = appState.reports.map((report) => `<div class="report-history-row"><div><strong>${escapeHtml(report.name)}</strong><small>Generated ${formatDate(report.createdAt)} · ${report.documentCount} source records</small></div><button class="secondary report-history-download" data-report-id="${escapeHtml(report.id)}">Download PDF</button></div>`).join('');
  $$('.report-history-download').forEach((button) => button.addEventListener('click', () => downloadFile(`/api/reports/${button.dataset.reportId}/download`)));
}

async function refreshData() {
  const [dashboardData, documentData, reportData] = await Promise.all([
    request('/api/dashboard'),
    request('/api/documents'),
    request('/api/reports')
  ]);
  appState.dashboard = dashboardData.dashboard;
  appState.company = dashboardData.company;
  appState.documents = documentData.documents;
  appState.reports = reportData.reports;
  renderDashboard();
  renderDocuments($('#document-search')?.value || '');
  renderReports();
}

async function uploadFiles(files) {
  if (!files?.length) return;
  const submitButtons = [$('#upload-trigger'), $('#browse-button')];
  submitButtons.forEach((button) => setButtonBusy(button, true, 'Uploading...'));
  try {
    const payload = new FormData();
    [...files].forEach((file) => payload.append('documents', file));
    const result = await request('/api/documents', { method: 'POST', body: payload });
    appState.dashboard = result.dashboard;
    await refreshData();
    showToast(`${result.documents.length} document${result.documents.length === 1 ? '' : 's'} stored and calculated.`);
    go('documents');
  } catch (error) {
    showToast(error.message, 'error');
  } finally {
    submitButtons.forEach((button) => setButtonBusy(button, false));
    $('#file-input').value = '';
  }
}

async function generateReport() {
  if (appState.generating) return;
  appState.generating = true;
  const triggers = [$('#generate-report'), $('#download-esg')];
  triggers.forEach((button) => setButtonBusy(button, true, 'Generating PDF...'));
  try {
    const data = await request('/api/reports', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'ESG Performance Report' }) });
    const report = data.report;
    appState.reports.unshift(report);
    renderReports();
    $('#modal-title').textContent = 'Your ESG report is ready';
    $('#modal-copy').textContent = `EcoCopilot generated a four-page PDF using ${report.documentCount} records in this workspace.`;
    const download = $('#report-download');
    download.href = report.downloadUrl;
    download.download = '';
    $('#report-modal').classList.add('show');
    $('#report-modal').setAttribute('aria-hidden', 'false');
    downloadFile(report.downloadUrl);
    showToast('Report generated. Your PDF download has started.');
  } catch (error) {
    showToast(error.message, 'error');
  } finally {
    appState.generating = false;
    triggers.forEach((button) => setButtonBusy(button, false));
  }
}

function addMessage(text, kind) {
  const message = document.createElement('div');
  message.className = `message ${kind}`;
  message.innerHTML = kind === 'bot' ? `<span class="copilot-avatar">*</span><div><p>${escapeHtml(text)}</p></div>` : `<div><p>${escapeHtml(text)}</p></div>`;
  $('#chat-messages').append(message);
  $('#chat-messages').scrollTop = $('#chat-messages').scrollHeight;
}

async function askCopilot(question) {
  const text = question.trim();
  if (!text) return;
  addMessage(text, 'user');
  $('#chat-input').value = '';
  try {
    const data = await request('/api/copilot', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: text }) });
    addMessage(data.answer, 'bot');
  } catch (error) {
    addMessage(error.message, 'bot');
  }
}

function setupInteractions() {
  const fileInput = $('#file-input');
  $('#upload-trigger').addEventListener('click', () => fileInput.click());
  $('#browse-button').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (event) => uploadFiles(event.target.files));
  const dropzone = $('#dropzone');
  ['dragenter', 'dragover'].forEach((name) => dropzone.addEventListener(name, (event) => { event.preventDefault(); dropzone.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach((name) => dropzone.addEventListener(name, (event) => { event.preventDefault(); dropzone.classList.remove('drag'); }));
  dropzone.addEventListener('drop', (event) => uploadFiles(event.dataTransfer.files));
  $('#document-search').addEventListener('input', (event) => renderDocuments(event.target.value));
  $('#csv-button').addEventListener('click', () => { if (!appState.serverAvailable) return showToast('Open the app through localhost to download live data.', 'error'); downloadFile('/api/export/ghg.csv'); });
  $('#download-ghg').addEventListener('click', () => { if (!appState.serverAvailable) return showToast('Open the app through localhost to download live data.', 'error'); downloadFile('/api/export/ghg.csv'); });
  $('#generate-report').addEventListener('click', generateReport);
  $('#download-esg').addEventListener('click', generateReport);
  $('.close-modal').addEventListener('click', () => { $('#report-modal').classList.remove('show'); $('#report-modal').setAttribute('aria-hidden', 'true'); });
  $('#report-modal').addEventListener('click', (event) => { if (event.target === $('#report-modal')) { $('#report-modal').classList.remove('show'); $('#report-modal').setAttribute('aria-hidden', 'true'); } });
  $('#chat-form').addEventListener('submit', (event) => { event.preventDefault(); askCopilot($('#chat-input').value); });
  $$('.prompt-chips button').forEach((button) => button.addEventListener('click', () => askCopilot(button.textContent)));
}

async function initialise() {
  setupInteractions();
  if (location.protocol === 'file:') {
    appState.serverAvailable = false;
    $('#server-banner').hidden = false;
    showToast('Open http://localhost:4173 after running npm start.', 'error');
    return;
  }
  try {
    await refreshData();
  } catch (error) {
    appState.serverAvailable = false;
    $('#server-banner').hidden = false;
    showToast('Could not reach the EcoCopilot server. Run npm start and refresh.', 'error');
  }
}

initialise();
