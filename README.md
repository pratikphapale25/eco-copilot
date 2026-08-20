# EcoCopilot AI — Hackathon Demo

A responsive, zero-dependency front-end prototype for an AI-assisted ESG and carbon-compliance copilot for Indian MSMEs.

## Run locally

Open `index.html` in a browser, or serve the folder with any static web server:

```powershell
npx serve .
```

## Included demo flows

- Sustainability dashboard with sample Indian MSME data
- Drag-and-drop document intake with extraction queue feedback
- Emissions and reduction analytics
- ESG / BRSR reporting hub with CSV export and print-to-PDF flow
- Context-aware demo copilot, grounded in the included company data
- Responsive mobile layout

## Production integration points

The UI is intentionally self-contained for judging. Connect the upload handler to OCR (Vision or Tesseract), persist extracted values in PostgreSQL, call an LLM with a schema-enforced extraction prompt, and replace the demo answer map in `app.js` with a RAG-backed API. Use current government-approved emission factors and retain factor source/version for auditability.
