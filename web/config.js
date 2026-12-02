// Where the backend lives. Leave empty when the site and backend run together.
// For GitHub Pages hosting, set it to your backend URL, e.g. "https://api.example.com".
window.API_BASE = '';

// Readers for PDFs and photos, used only when there is no server. They are downloaded the first time a
// student uploads a PDF or picture. To host them yourself, copy these files and point the addresses at them:
//   pdf.js:       pdf.min.mjs and pdf.worker.min.mjs in the folder PDFJS_BASE
//   tesseract.js: the single file TESSERACT_URL (it fetches its own worker and language data)
window.PDFJS_BASE = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build';
window.TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
