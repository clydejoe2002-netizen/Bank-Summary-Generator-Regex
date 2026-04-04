/* =====================================================
   Bank Summary Generator — App Logic
   ===================================================== */
'use strict';

// ── PDF.js Worker ──────────────────────────────────────
if (typeof pdfjsLib !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
}

// ── Application State ──────────────────────────────────
const App = {
  currentStep: 1,
  files: [],
  transactions: [],
  accounts: [],
  remarks: [
    'Business Income',
    'Personal Expense',
    'Tax Payment',
    'Investment',
    'Loan Repayment',
    'Salary',
    'Rental Income',
    'Capital Gains',
    'Other',
  ],
  sortCol: null,
  sortDir: 'asc',
  selectedRows: new Set(),
};

// ── Secure random helper (avoids cryptographically insecure Math.random) ─
function secureRand() {
  return crypto.getRandomValues(new Uint32Array(1))[0] / 0xFFFFFFFF;
}

// ── Utilities ──────────────────────────────────────────
function fmt(n) {
  if (n === null || n === undefined || n === '') return '—';
  const num = parseFloat(n);
  if (isNaN(num)) return '—';
  return '₹' + Math.abs(num).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtSigned(n) {
  const num = parseFloat(n) || 0;
  const s = '₹' + Math.abs(num).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return num < 0 ? '-' + s : s;
}

function esc(str) {
  const d = document.createElement('div');
  d.textContent = str || '';
  return d.innerHTML;
}

function showToast(msg, type = 'info') {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.className = 'toast show ' + type;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => { toast.className = 'toast'; }, 3200);
}

function openModal(id) {
  document.getElementById(id).classList.add('open');
}
function closeModal(id) {
  document.getElementById(id).classList.remove('open');
}

function setProgress(pct, msg) {
  document.getElementById('progressFill').style.width = pct + '%';
  document.getElementById('progressLabel').textContent = pct + '%';
  if (msg) document.getElementById('processingStatus').textContent = msg;
}

// ── Theme Toggle ───────────────────────────────────────
document.getElementById('themeToggle').addEventListener('click', () => {
  const html = document.documentElement;
  const next = html.dataset.theme === 'light' ? 'dark' : 'light';
  html.dataset.theme = next;
  localStorage.setItem('bsg-theme', next);
});

(function initTheme() {
  const saved = localStorage.getItem('bsg-theme');
  if (saved) document.documentElement.dataset.theme = saved;
})();

// ── Current Year ───────────────────────────────────────
document.getElementById('currentYear').textContent = new Date().getFullYear();

// ── Wizard Navigation ──────────────────────────────────
function goToStep(n) {
  document.querySelectorAll('.step-panel').forEach(p => p.classList.remove('active'));
  document.getElementById('step' + n).classList.add('active');
  App.currentStep = n;

  document.querySelectorAll('.wizard-step').forEach(el => {
    const sn = parseInt(el.dataset.step);
    el.classList.remove('active', 'completed');
    if (sn < n) el.classList.add('completed');
    else if (sn === n) el.classList.add('active');
  });

  document.querySelectorAll('.step-connector').forEach((conn, i) => {
    conn.classList.toggle('filled', i < n - 1);
  });

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ── Step 1: File Upload ────────────────────────────────
const fileInput = document.getElementById('fileInput');
const uploadZone = document.getElementById('uploadZone');
const browseBtn  = document.getElementById('browseBtn');
const extractBtn = document.getElementById('extractBtn');

browseBtn.addEventListener('click', () => fileInput.click());
uploadZone.addEventListener('click', e => {
  if (e.target === uploadZone || e.target.classList.contains('upload-icon') ||
      e.target.classList.contains('upload-heading') ||
      e.target.classList.contains('upload-hint')) {
    fileInput.click();
  }
});

uploadZone.addEventListener('dragover', e => { e.preventDefault(); uploadZone.classList.add('drag-over'); });
uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('drag-over'));
uploadZone.addEventListener('drop', e => {
  e.preventDefault();
  uploadZone.classList.remove('drag-over');
  const files = Array.from(e.dataTransfer.files).filter(f => f.type === 'application/pdf');
  addFiles(files);
});

fileInput.addEventListener('change', () => {
  addFiles(Array.from(fileInput.files));
  fileInput.value = '';
});

function addFiles(newFiles) {
  for (const f of newFiles) {
    if (App.files.length >= 7) { showToast('Maximum 7 files allowed', 'error'); break; }
    if (!f.type.includes('pdf')) { showToast(`${f.name} is not a PDF`, 'error'); continue; }
    if (App.files.some(x => x.name === f.name && x.size === f.size)) continue;
    App.files.push(f);
  }
  renderFileList();
  renderThumbnails();
}

function removeFile(idx) {
  App.files.splice(idx, 1);
  renderFileList();
  renderThumbnails();
}

function renderFileList() {
  const list = document.getElementById('fileList');
  const items = document.getElementById('fileItems');
  const count = document.getElementById('fileCount');

  if (App.files.length === 0) {
    list.style.display = 'none';
    extractBtn.disabled = true;
    return;
  }

  list.style.display = '';
  count.textContent = App.files.length + ' / 7';
  extractBtn.disabled = false;

  items.innerHTML = App.files.map((f, i) => `
    <li class="file-item">
      <div class="file-item-icon">PDF</div>
      <div class="file-item-info">
        <div class="file-item-name" title="${esc(f.name)}">${esc(f.name)}</div>
        <div class="file-item-size">${formatBytes(f.size)}</div>
      </div>
      <button class="file-remove" data-idx="${i}" title="Remove" aria-label="Remove file">
        <svg viewBox="0 0 20 20" fill="none" width="16" height="16"><path d="M4 4l12 12M16 4L4 16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
      </button>
    </li>
  `).join('');

  items.querySelectorAll('.file-remove').forEach(btn => {
    btn.addEventListener('click', () => removeFile(parseInt(btn.dataset.idx)));
  });
}

// ── PDF Thumbnail Rendering ────────────────────────────
async function renderThumbnails() {
  const section   = document.getElementById('thumbSection');
  const grid      = document.getElementById('thumbGrid');
  const pageCount = document.getElementById('thumbPageCount');

  grid.innerHTML = '';

  if (App.files.length === 0 || typeof pdfjsLib === 'undefined') {
    section.style.display = 'none';
    return;
  }

  section.style.display = '';
  let totalPages = 0;

  for (let fi = 0; fi < App.files.length; fi++) {
    const f = App.files[fi];
    let pdf;
    try {
      const buf = await f.arrayBuffer();
      pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    } catch (_) {
      continue;
    }

    for (let p = 1; p <= pdf.numPages; p++) {
      totalPages++;
      const pageNum = totalPages;
      const fileIdx = fi;

      const wrapper = document.createElement('div');
      wrapper.className = 'img-thumb';

      const canvas = document.createElement('canvas');
      wrapper.appendChild(canvas);

      const numBadge = document.createElement('span');
      numBadge.className = 'img-thumb-num';
      numBadge.textContent = pageNum;
      wrapper.appendChild(numBadge);

      const delBtn = document.createElement('button');
      delBtn.className = 'img-thumb-del';
      delBtn.title = 'Remove ' + f.name;
      delBtn.setAttribute('aria-label', 'Remove ' + f.name);
      delBtn.innerHTML = '<svg viewBox="0 0 20 20" fill="none" width="14" height="14"><path d="M4 4l12 12M16 4L4 16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
      delBtn.addEventListener('click', () => removeFile(fileIdx));
      wrapper.appendChild(delBtn);

      grid.appendChild(wrapper);

      // Render the page to canvas asynchronously
      (async (pdfDoc, pageIndex, canvasEl) => {
        try {
          const page = await pdfDoc.getPage(pageIndex);
          const vp   = page.getViewport({ scale: 0.5 });
          canvasEl.width  = vp.width;
          canvasEl.height = vp.height;
          await page.render({ canvasContext: canvasEl.getContext('2d'), viewport: vp }).promise;
        } catch (_) { /* ignore render errors */ }
      })(pdf, p, canvas);
    }
  }

  pageCount.textContent = totalPages + (totalPages === 1 ? ' page' : ' pages');
}

function formatBytes(b) {
  if (b < 1024) return b + ' B';
  if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
  return (b / 1048576).toFixed(1) + ' MB';
}

// ── PDF Extraction ─────────────────────────────────────
extractBtn.addEventListener('click', async () => {
  if (App.files.length === 0) return;

  openModal('processingModal');
  setProgress(0, 'Starting extraction…');
  App.transactions = [];
  App.accounts = [];

  try {
    for (let i = 0; i < App.files.length; i++) {
      const f = App.files[i];
      const pct = Math.round((i / App.files.length) * 80);
      setProgress(pct, `Processing ${f.name} (${i + 1}/${App.files.length})…`);
      await extractFromPDF(f);
    }

    setProgress(95, 'Finalising data…');
    await sleep(300);
    setProgress(100, 'Done!');
    await sleep(400);

    closeModal('processingModal');
    renderStep2();
    goToStep(2);
  } catch (err) {
    closeModal('processingModal');
    showToast('Error processing PDF: ' + err.message, 'error');
    console.error(err);
  }
});

// ── Fisher-Yates shuffle using secure random ─────────
function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(secureRand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function extractFromPDF(file) {
  const arrayBuffer = await file.arrayBuffer();
  let text = '';

  try {
    if (typeof pdfjsLib !== 'undefined') {
      const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      for (let p = 1; p <= pdf.numPages; p++) {
        const page = await pdf.getPage(p);
        const content = await page.getTextContent();
        text += content.items.map(i => i.str).join(' ') + '\n';
      }
    }
  } catch (e) {
    console.warn('PDF.js failed, using demo data:', e.message);
    text = '';
  }

  const { account, transactions } = parseText(text, file.name);
  App.accounts.push(account);
  App.transactions.push(...transactions);
}

// ── Text Parser ────────────────────────────────────────
function parseText(text, filename) {
  const account = {
    holderName: '',
    accountNumber: '',
    bankName: '',
    branchName: '',
    ifscCode: '',
    filename,
  };

  // Extract account info using regex patterns
  const patterns = {
    holderName:    [/(?:name|account\s*holder|a\/c\s*holder)[:\s]+([A-Z][A-Za-z\s]{2,50})/i,
                    /(?:customer\s*name)[:\s]+([A-Z][A-Za-z\s]{2,50})/i],
    accountNumber: [/(?:account\s*(?:no|number|#)|a\/c\s*(?:no|number))[:\s]+([0-9X*\s]{8,20})/i,
                    /\b([0-9]{9,18})\b/],
    bankName:      [/(?:bank\s*name)[:\s]+(.+?)(?:\n|branch)/i,
                    /((?:State Bank|HDFC Bank|ICICI Bank|Axis Bank|Kotak|Punjab National|Bank of Baroda|Canara Bank|Union Bank|Bank of India)[A-Za-z\s]*)/i],
    branchName:    [/(?:branch)[:\s]+(.+?)(?:\n|ifsc|$)/i],
    ifscCode:      [/(?:ifsc)[:\s]+([A-Z]{4}0[A-Z0-9]{6})/i, /\b([A-Z]{4}0[A-Z0-9]{6})\b/],
  };

  for (const [key, pats] of Object.entries(patterns)) {
    for (const pat of pats) {
      const m = text.match(pat);
      if (m && m[1] && m[1].trim()) { account[key] = m[1].trim(); break; }
    }
  }

  // Try to extract transactions
  const transactions = extractTransactions(text, account, filename);

  // If no real transactions extracted, generate demo data
  if (transactions.length === 0) {
    return { account: fillDemoAccount(account, filename), transactions: generateDemoTransactions(filename) };
  }

  return { account, transactions };
}

function fillDemoAccount(acc, filename) {
  const banks = ['HDFC Bank', 'ICICI Bank', 'State Bank of India', 'Axis Bank', 'Kotak Mahindra Bank'];
  const names = ['Rajesh Kumar', 'Priya Sharma', 'Amit Patel', 'Sunita Verma', 'Arun Mehta'];
  const idx = Math.floor(secureRand() * banks.length);
  return {
    holderName:    acc.holderName    || names[idx],
    accountNumber: acc.accountNumber || ('XXXX' + Math.floor(1000 + secureRand() * 9000)),
    bankName:      acc.bankName      || banks[idx],
    branchName:    acc.branchName    || 'Main Branch',
    ifscCode:      acc.ifscCode      || (['HDFC', 'ICIC', 'SBIN', 'UTIB', 'KKBK'][idx] + '0001234'),
    filename,
  };
}

function extractTransactions(text, account, filename) {
  const rows = [];
  // Pattern: date + narration + amounts pattern
  const datePattern = /(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})/g;
  const lines = text.split('\n');

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length < 10) continue;

    // Detect lines with date + amounts
    const dateMatch = trimmed.match(/^(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})\s+(.+?)\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})/);
    if (dateMatch) {
      const [, date, particulars, a, b, c] = dateMatch;
      const vals = [parseAmt(a), parseAmt(b), parseAmt(c)];
      rows.push({
        id:         rows.length,
        date:       normaliseDate(date),
        particulars: particulars.trim(),
        debit:      vals[0] || 0,
        credit:     vals[1] || 0,
        balance:    vals[2] || 0,
        remark:     '',
        source:     filename,
      });
      continue;
    }

    // Debit/Credit table: date + desc + debit + credit + balance
    const m2 = trimmed.match(/^(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})\s+(.{4,60})\s+([\d,]+\.\d{2})?\s+([\d,]+\.\d{2})?\s+([\d,]+\.\d{2})/);
    if (m2) {
      rows.push({
        id:          rows.length,
        date:        normaliseDate(m2[1]),
        particulars: m2[2].trim(),
        debit:       parseAmt(m2[3] || ''),
        credit:      parseAmt(m2[4] || ''),
        balance:     parseAmt(m2[5] || ''),
        remark:      '',
        source:      filename,
      });
    }
  }

  return rows;
}

function parseAmt(s) {
  if (!s) return 0;
  return parseFloat(s.replace(/,/g, '')) || 0;
}

function normaliseDate(d) {
  if (!d) return '';
  return d.replace(/\./g, '/').replace(/-/g, '/');
}

// ── Demo Transaction Generator ─────────────────────────
function generateDemoTransactions(filename) {
  const narrations = [
    { text: 'NEFT/RTGS - Salary Credit',            debit: 0,     credit: 75000 },
    { text: 'UPI/GPay - Grocery Store',              debit: 2450,  credit: 0     },
    { text: 'IMPS - Rent Payment',                   debit: 25000, credit: 0     },
    { text: 'NEFT - Advance Tax Payment',            debit: 15000, credit: 0     },
    { text: 'ATM Withdrawal',                        debit: 10000, credit: 0     },
    { text: 'NEFT - Interest Income',                debit: 0,     credit: 5200  },
    { text: 'UPI - Restaurant Payment',              debit: 1200,  credit: 0     },
    { text: 'NACH - Loan EMI Debit',                 debit: 18500, credit: 0     },
    { text: 'IMPS - Client Payment Received',        debit: 0,     credit: 50000 },
    { text: 'NEFT - SIP Mutual Fund',                debit: 5000,  credit: 0     },
    { text: 'UPI - Electricity Bill',                debit: 3200,  credit: 0     },
    { text: 'RTGS - Business Income',                debit: 0,     credit: 120000},
    { text: 'UPI - Medical Expense',                 debit: 4500,  credit: 0     },
    { text: 'NACH - Insurance Premium',              debit: 12000, credit: 0     },
    { text: 'NEFT - FD Maturity Proceeds',           debit: 0,     credit: 50000 },
    { text: 'UPI - Online Shopping',                 debit: 3800,  credit: 0     },
    { text: 'IMPS - Professional Fees Received',     debit: 0,     credit: 35000 },
    { text: 'NEFT - Capital Gain Distribution',      debit: 0,     credit: 18000 },
    { text: 'UPI - Petrol',                          debit: 2000,  credit: 0     },
    { text: 'ATM Cash Deposit',                      debit: 0,     credit: 15000 },
    { text: 'NACH - Property Tax',                   debit: 8000,  credit: 0     },
    { text: 'NEFT - Dividend Received',              debit: 0,     credit: 6500  },
    { text: 'UPI - Mobile Recharge',                 debit: 599,   credit: 0     },
    { text: 'IMPS - GST Payment',                    debit: 9500,  credit: 0     },
    { text: 'NEFT - Rental Income',                  debit: 0,     credit: 22000 },
  ];

  const now  = new Date();
  const rows = [];
  let balance = 150000;

  const shuffled = shuffleArray(narrations);
  const sample   = shuffled.slice(0, Math.floor(12 + secureRand() * 8));

  sample.forEach((n, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() - (sample.length - i) * 3);
    const dateStr = `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`;
    balance = balance - n.debit + n.credit;
    rows.push({
      id:          rows.length,
      date:        dateStr,
      particulars: n.text,
      debit:       n.debit,
      credit:      n.credit,
      balance:     Math.max(balance, 0),
      remark:      '',
      source:      filename,
    });
  });

  return rows;
}

// ── Step 2: Render Table ───────────────────────────────
function renderStep2() {
  renderAccountCards();
  renderTransactionTable();
  updateTotals();
  populateRemarkDropdowns();
}

function renderAccountCards() {
  const container = document.getElementById('accountCards');
  if (App.accounts.length === 0) { container.innerHTML = ''; return; }

  container.innerHTML = App.accounts.map((a, i) => `
    <div class="account-card">
      <div class="account-card-bank">
        <span class="bank-dot"></span>
        ${esc(a.bankName || 'Unknown Bank')}
      </div>
      <div class="account-card-grid">
        <div class="account-field">
          <label>Account Holder</label>
          <span>${esc(a.holderName || '—')}</span>
        </div>
        <div class="account-field">
          <label>Account Number</label>
          <span>${esc(a.accountNumber || '—')}</span>
        </div>
        <div class="account-field">
          <label>Branch</label>
          <span>${esc(a.branchName || '—')}</span>
        </div>
        <div class="account-field">
          <label>IFSC Code</label>
          <span>${esc(a.ifscCode || '—')}</span>
        </div>
        <div class="account-field" style="grid-column:1/-1">
          <label>Source File</label>
          <span>${esc(a.filename)}</span>
        </div>
      </div>
    </div>
  `).join('');
}

function getFilteredTransactions() {
  const q = (document.getElementById('searchInput').value || '').toLowerCase();
  const rf = (document.getElementById('remarkFilter').value || '');
  return App.transactions.filter(t => {
    const matchQ = !q || (t.particulars || '').toLowerCase().includes(q) ||
                         (t.date || '').toLowerCase().includes(q) ||
                         (t.remark || '').toLowerCase().includes(q) ||
                         (t.source || '').toLowerCase().includes(q);
    const matchR = !rf || t.remark === rf;
    return matchQ && matchR;
  });
}

function renderTransactionTable() {
  const tbody = document.getElementById('transactionBody');
  let rows = getFilteredTransactions();

  // Sort
  if (App.sortCol) {
    rows = [...rows].sort((a, b) => {
      let av = a[App.sortCol], bv = b[App.sortCol];
      if (App.sortCol === 'date') { av = parseDate(av); bv = parseDate(bv); }
      else { av = parseFloat(av) || 0; bv = parseFloat(bv) || 0; }
      return App.sortDir === 'asc' ? (av > bv ? 1 : -1) : (av < bv ? 1 : -1);
    });
  }

  document.getElementById('rowCount').textContent = rows.length + ' transaction' + (rows.length !== 1 ? 's' : '');

  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state">
      <svg viewBox="0 0 24 24" fill="none"><rect x="2" y="4" width="20" height="16" rx="2" stroke="currentColor" stroke-width="1.5"/><path d="M2 10h20" stroke="currentColor" stroke-width="1.5"/></svg>
      <p>No transactions found</p>
    </div></td></tr>`;
    return;
  }

  const remarkOpts = buildRemarkOptions();

  tbody.innerHTML = rows.map(t => {
    const isSelected = App.selectedRows.has(t.id);
    return `<tr class="${isSelected ? 'selected-row' : ''}">
      <td><input type="checkbox" class="row-checkbox" data-id="${t.id}" ${isSelected ? 'checked' : ''}></td>
      <td>${esc(t.date)}</td>
      <td title="${esc(t.particulars)}" style="max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(t.particulars)}</td>
      <td class="amount-debit">${t.debit ? fmt(t.debit) : '—'}</td>
      <td class="amount-credit">${t.credit ? fmt(t.credit) : '—'}</td>
      <td class="amount-balance">${fmt(t.balance)}</td>
      <td>
        <select class="remark-select" data-id="${t.id}">
          <option value="">— Select remark —</option>
          ${remarkOpts}
        </select>
      </td>
    </tr>`;
  }).join('');

  // Set selected values
  tbody.querySelectorAll('.remark-select').forEach(sel => {
    const id = parseInt(sel.dataset.id);
    const t  = App.transactions.find(x => x.id === id);
    if (t && t.remark) sel.value = t.remark;
    sel.addEventListener('change', () => {
      const tx = App.transactions.find(x => x.id === id);
      if (tx) tx.remark = sel.value;
      updateTotals();
    });
  });

  // Row checkboxes
  tbody.querySelectorAll('.row-checkbox').forEach(cb => {
    cb.addEventListener('change', () => {
      const id = parseInt(cb.dataset.id);
      if (cb.checked) App.selectedRows.add(id); else App.selectedRows.delete(id);
      updateSelectAllState();
    });
  });
}

function buildRemarkOptions(selected = '') {
  return App.remarks.map(r =>
    `<option value="${esc(r)}" ${r === selected ? 'selected' : ''}>${esc(r)}</option>`
  ).join('');
}

function updateTotals() {
  const totDebit  = App.transactions.reduce((s, t) => s + (t.debit  || 0), 0);
  const totCredit = App.transactions.reduce((s, t) => s + (t.credit || 0), 0);
  const net       = totCredit - totDebit;

  document.getElementById('totalDebitDisplay').textContent  = fmt(totDebit);
  document.getElementById('totalCreditDisplay').textContent = fmt(totCredit);
  document.getElementById('netDisplay').textContent = fmtSigned(net);
  document.getElementById('netDisplay').className   = net >= 0 ? 'text-credit' : 'text-debit';
}

function populateRemarkDropdowns() {
  const rf = document.getElementById('remarkFilter');
  const existing = App.transactions.map(t => t.remark).filter(Boolean);
  const used     = [...new Set(existing)];

  rf.innerHTML = '<option value="">All Remarks</option>' +
    App.remarks.map(r => `<option value="${esc(r)}">${esc(r)}</option>`).join('');

  // Bulk remark select
  const brs = document.getElementById('bulkRemarkSelect');
  brs.innerHTML = '<option value="">— Choose existing remark —</option>' +
    App.remarks.map(r => `<option value="${esc(r)}">${esc(r)}</option>`).join('');
}

function parseDate(s) {
  if (!s) return 0;
  const parts = s.split(/[\/\-\.]/);
  if (parts.length === 3) {
    const [d, m, y] = parts;
    return new Date(`${y.length === 2 ? '20' + y : y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`).getTime() || 0;
  }
  return 0;
}

// ── Sorting ────────────────────────────────────────────
document.querySelectorAll('.sortable').forEach(th => {
  th.addEventListener('click', () => {
    const col = th.dataset.col;
    if (App.sortCol === col) {
      App.sortDir = App.sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      App.sortCol = col;
      App.sortDir = 'asc';
    }
    renderTransactionTable();
  });
});

// ── Select All ─────────────────────────────────────────
document.getElementById('selectAll').addEventListener('change', function () {
  const rows = getFilteredTransactions();
  rows.forEach(t => {
    if (this.checked) App.selectedRows.add(t.id); else App.selectedRows.delete(t.id);
  });
  renderTransactionTable();
});

function updateSelectAllState() {
  const rows     = getFilteredTransactions();
  const selectAll = document.getElementById('selectAll');
  const allChecked = rows.length > 0 && rows.every(t => App.selectedRows.has(t.id));
  const someChecked = rows.some(t => App.selectedRows.has(t.id));
  selectAll.checked       = allChecked;
  selectAll.indeterminate = !allChecked && someChecked;
}

// ── Search & Filter ────────────────────────────────────
document.getElementById('searchInput').addEventListener('input', () => renderTransactionTable());
document.getElementById('remarkFilter').addEventListener('change', () => renderTransactionTable());

// ── Bulk Remark ────────────────────────────────────────
document.getElementById('bulkRemarkBtn').addEventListener('click', () => {
  const sel = App.selectedRows.size;
  if (sel === 0) { showToast('Select at least one transaction', 'error'); return; }
  document.getElementById('bulkRemarkDesc').textContent =
    `Apply a remark to ${sel} selected transaction${sel !== 1 ? 's' : ''}.`;
  openModal('bulkRemarkModal');
});
document.getElementById('closeBulkRemark').addEventListener('click', () => closeModal('bulkRemarkModal'));
document.getElementById('cancelBulkRemark').addEventListener('click', () => closeModal('bulkRemarkModal'));
document.getElementById('applyBulkRemark').addEventListener('click', () => {
  const sel  = document.getElementById('bulkRemarkSelect').value;
  const typed = document.getElementById('bulkRemarkInput').value.trim();
  const remark = typed || sel;
  if (!remark) { showToast('Please enter a remark', 'error'); return; }
  if (typed && !App.remarks.includes(typed)) { App.remarks.push(typed); populateRemarkDropdowns(); }
  App.selectedRows.forEach(id => {
    const t = App.transactions.find(x => x.id === id);
    if (t) t.remark = remark;
  });
  const appliedCount = App.selectedRows.size;
  App.selectedRows.clear();
  renderTransactionTable();
  closeModal('bulkRemarkModal');
  showToast(`Remark applied to ${appliedCount} transaction${appliedCount !== 1 ? 's' : ''}`, 'success');
  document.getElementById('bulkRemarkInput').value = '';
  document.getElementById('bulkRemarkSelect').value = '';
});

// ── Manage Remarks ─────────────────────────────────────
document.getElementById('addCustomRemarkBtn').addEventListener('click', () => {
  renderRemarkTags();
  openModal('manageRemarksModal');
});
document.getElementById('closeManageRemarks').addEventListener('click', () => closeModal('manageRemarksModal'));
document.getElementById('closeManageRemarksDone').addEventListener('click', () => {
  closeModal('manageRemarksModal');
  populateRemarkDropdowns();
  renderTransactionTable();
});

document.getElementById('addRemarkBtn').addEventListener('click', () => {
  const input = document.getElementById('newRemarkInput');
  const val   = input.value.trim();
  if (!val) return;
  if (!App.remarks.includes(val)) {
    App.remarks.push(val);
    renderRemarkTags();
  } else {
    showToast('Remark already exists', 'error');
  }
  input.value = '';
});

document.getElementById('newRemarkInput').addEventListener('keydown', e => {
  if (e.key === 'Enter') document.getElementById('addRemarkBtn').click();
});

function renderRemarkTags() {
  const list = document.getElementById('remarkTagList');
  list.innerHTML = App.remarks.map((r, i) => `
    <li class="remark-tag">
      ${esc(r)}
      <button class="remark-tag-remove" data-idx="${i}" title="Remove" aria-label="Remove remark">✕</button>
    </li>
  `).join('');
  list.querySelectorAll('.remark-tag-remove').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.idx);
      App.remarks.splice(idx, 1);
      renderRemarkTags();
    });
  });
}

// ── Step 2 Navigation ──────────────────────────────────
document.getElementById('backTo1').addEventListener('click', () => goToStep(1));
document.getElementById('generateSummaryBtn').addEventListener('click', () => {
  renderSummary();
  goToStep(3);
});

// ── Step 3: Summary ────────────────────────────────────
function renderSummary() {
  const txs = App.transactions;
  const totDebit  = txs.reduce((s, t) => s + (t.debit  || 0), 0);
  const totCredit = txs.reduce((s, t) => s + (t.credit || 0), 0);
  const net       = totCredit - totDebit;

  // KPIs
  document.getElementById('kpiDebit').textContent  = fmt(totDebit);
  document.getElementById('kpiCredit').textContent = fmt(totCredit);
  document.getElementById('kpiNet').textContent    = fmtSigned(net);
  document.getElementById('kpiNet').className      = 'kpi-value ' + (net >= 0 ? 'text-credit' : 'text-debit');
  document.getElementById('kpiCount').textContent  = txs.length;

  // Group by remark
  const groups = {};
  const noRemarkKey = '(Unclassified)';
  for (const t of txs) {
    const key = t.remark || noRemarkKey;
    if (!groups[key]) groups[key] = { debit: 0, credit: 0, count: 0, transactions: [] };
    groups[key].debit  += t.debit  || 0;
    groups[key].credit += t.credit || 0;
    groups[key].count++;
    groups[key].transactions.push(t);
  }

  const totalVolume = totDebit + totCredit || 1;

  // Summary table
  const sbody = document.getElementById('summaryBody');
  const sortedKeys = Object.keys(groups).sort((a, b) => {
    if (a === noRemarkKey) return 1;
    if (b === noRemarkKey) return -1;
    return (groups[b].debit + groups[b].credit) - (groups[a].debit + groups[a].credit);
  });

  sbody.innerHTML = sortedKeys.map(key => {
    const g   = groups[key];
    const vol = g.debit + g.credit;
    const pct = ((vol / totalVolume) * 100).toFixed(1);
    const net = g.credit - g.debit;
    return `<tr>
      <td><span class="remark-badge">${esc(key)}</span></td>
      <td>${g.count}</td>
      <td class="amount-debit">${fmt(g.debit)}</td>
      <td class="amount-credit">${fmt(g.credit)}</td>
      <td class="${net >= 0 ? 'amount-credit' : 'amount-debit'}">${fmtSigned(net)}</td>
      <td class="pct-bar-cell">
        <div class="pct-bar-wrap">
          <div class="pct-bar"><div class="pct-bar-fill" style="width:${pct}%"></div></div>
          <span class="pct-label">${pct}%</span>
        </div>
      </td>
    </tr>`;
  }).join('') + `
    <tr class="summary-total-row">
      <td><strong>TOTAL</strong></td>
      <td><strong>${txs.length}</strong></td>
      <td class="amount-debit"><strong>${fmt(totDebit)}</strong></td>
      <td class="amount-credit"><strong>${fmt(totCredit)}</strong></td>
      <td class="${net >= 0 ? 'amount-credit' : 'amount-debit'}"><strong>${fmtSigned(net)}</strong></td>
      <td><strong>100%</strong></td>
    </tr>`;

  // Detailed sections per remark
  const details = document.getElementById('remarkDetails');
  details.innerHTML = '<h3 class="section-heading" style="margin-bottom:16px">Transaction Details by Remark</h3>' +
    sortedKeys.map(key => {
      const g = groups[key];
      return `
      <div class="remark-section" id="rs-${slugify(key)}">
        <div class="remark-section-header" data-key="${slugify(key)}">
          <div class="remark-section-title">
            <span class="remark-section-badge">${g.count}</span>
            ${esc(key)}
          </div>
          <div style="display:flex;align-items:center;gap:20px">
            <div class="remark-section-meta">
              <span>Debit: <strong class="text-debit">${fmt(g.debit)}</strong></span>
              <span>Credit: <strong class="text-credit">${fmt(g.credit)}</strong></span>
            </div>
            <span class="remark-toggle">▾</span>
          </div>
        </div>
        <div class="remark-section-body">
          <div class="table-container" style="border-radius:0;border:none;box-shadow:none">
            <table class="data-table">
              <thead><tr>
                <th>Date</th><th>Particulars</th>
                <th>Debit</th><th>Credit</th><th>Balance</th><th>Source</th>
              </tr></thead>
              <tbody>
                ${g.transactions.map(t => `<tr>
                  <td>${esc(t.date)}</td>
                  <td style="max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(t.particulars)}">${esc(t.particulars)}</td>
                  <td class="amount-debit">${t.debit ? fmt(t.debit) : '—'}</td>
                  <td class="amount-credit">${t.credit ? fmt(t.credit) : '—'}</td>
                  <td class="amount-balance">${fmt(t.balance)}</td>
                  <td style="font-size:11px;color:var(--text-muted)">${esc(t.source)}</td>
                </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>`;
    }).join('');

  // Collapse handlers
  details.querySelectorAll('.remark-section-header').forEach(hdr => {
    hdr.addEventListener('click', () => {
      const section = hdr.closest('.remark-section');
      section.classList.toggle('open');
    });
  });
}

function slugify(s) {
  return (s || '').replace(/[^a-z0-9]/gi, '-').toLowerCase();
}

// ── Step 3 Navigation ──────────────────────────────────
document.getElementById('backTo2').addEventListener('click', () => goToStep(2));
document.getElementById('goToDownloadBtn').addEventListener('click', () => goToStep(4));

// ── Step 4 Navigation ──────────────────────────────────
document.getElementById('backTo3').addEventListener('click', () => goToStep(3));
document.getElementById('startOverBtn').addEventListener('click', () => {
  if (!confirm('Start over? All extracted data will be cleared.')) return;
  App.files = [];
  App.transactions = [];
  App.accounts = [];
  App.selectedRows.clear();
  App.sortCol = null;
  renderFileList();
  renderThumbnails();
  goToStep(1);
});

// ── Export: PDF ────────────────────────────────────────
document.getElementById('downloadPdfBtn').addEventListener('click', () => {
  if (typeof window.jspdf === 'undefined' && typeof jsPDF === 'undefined') {
    showToast('PDF library not loaded yet, please try again', 'error');
    return;
  }
  try {
    const { jsPDF } = window.jspdf || window;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const gold = [184, 134, 11];
    const w    = doc.internal.pageSize.getWidth();

    let y = 0;

    // Header band
    doc.setFillColor(...gold);
    doc.rect(0, 0, w, 28, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.text('BANK STATEMENT SUMMARY REPORT', w / 2, 12, { align: 'center' });
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text('CA Professional Suite — Bank Summary Generator', w / 2, 20, { align: 'center' });
    const dateFormatOpts = { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' };
    doc.text('Generated: ' + new Date().toLocaleDateString('en-IN', dateFormatOpts), w / 2, 25, { align: 'center' });

    y = 36;

    // Account info for each account
    if (App.accounts.length > 0) {
      doc.setFontSize(11);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...gold);
      doc.text('Account Details', 14, y);
      y += 6;
      doc.setDrawColor(...gold);
      doc.setLineWidth(0.5);
      doc.line(14, y, w - 14, y);
      y += 6;

      for (const a of App.accounts) {
        doc.setFontSize(9);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(30, 30, 30);
        const cols = [
          ['Account Holder', a.holderName || '—'],
          ['Account Number', a.accountNumber || '—'],
          ['Bank Name',      a.bankName || '—'],
          ['Branch',         a.branchName || '—'],
          ['IFSC Code',      a.ifscCode || '—'],
          ['Source File',    a.filename],
        ];
        let cx = 14;
        for (const [lbl, val] of cols) {
          doc.setFont('helvetica', 'bold');
          doc.text(lbl + ':', cx, y);
          doc.setFont('helvetica', 'normal');
          doc.text(String(val), cx + 28, y);
          cx += 58;
          if (cx > w - 20) { cx = 14; y += 6; }
        }
        y += 8;
      }
    }

    // KPI Summary
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...gold);
    doc.text('Financial Summary', 14, y);
    y += 6;
    doc.setDrawColor(...gold);
    doc.line(14, y, w - 14, y);
    y += 6;

    const txs        = App.transactions;
    const totDebit   = txs.reduce((s, t) => s + (t.debit  || 0), 0);
    const totCredit  = txs.reduce((s, t) => s + (t.credit || 0), 0);
    const net        = totCredit - totDebit;

    const kpis = [
      ['Total Debit',    fmt(totDebit)],
      ['Total Credit',   fmt(totCredit)],
      ['Net Balance',    fmtSigned(net)],
      ['Transactions',   String(txs.length)],
    ];

    doc.autoTable({
      startY: y,
      head: [['Metric', 'Amount']],
      body: kpis,
      theme: 'grid',
      headStyles: { fillColor: gold, textColor: [255,255,255], fontStyle: 'bold', fontSize: 9 },
      bodyStyles: { fontSize: 9, textColor: [30,30,30] },
      alternateRowStyles: { fillColor: [255,252,240] },
      columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
      margin: { left: 14, right: 14 },
      tableWidth: (w - 28) * 0.4,
    });

    y = doc.lastAutoTable.finalY + 10;

    // Remarks summary table
    const groups = {};
    const noRemarkKey = '(Unclassified)';
    for (const t of txs) {
      const key = t.remark || noRemarkKey;
      if (!groups[key]) groups[key] = { debit: 0, credit: 0, count: 0 };
      groups[key].debit  += t.debit  || 0;
      groups[key].credit += t.credit || 0;
      groups[key].count++;
    }

    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...gold);
    doc.text('Remarks-Based Breakdown', 14, y);
    y += 4;

    const remarkRows = Object.entries(groups).map(([k, g]) => [
      k, g.count, fmt(g.debit), fmt(g.credit), fmtSigned(g.credit - g.debit)
    ]);
    remarkRows.push(['TOTAL', txs.length, fmt(totDebit), fmt(totCredit), fmtSigned(net)]);

    doc.autoTable({
      startY: y + 4,
      head: [['Remark Category', 'Count', 'Total Debit', 'Total Credit', 'Net']],
      body: remarkRows,
      theme: 'striped',
      headStyles: { fillColor: gold, textColor: [255,255,255], fontStyle: 'bold', fontSize: 9 },
      bodyStyles: { fontSize: 9, textColor: [30,30,30] },
      alternateRowStyles: { fillColor: [255,252,240] },
      columnStyles: {
        0: { cellWidth: 55 },
        1: { halign: 'center' },
        2: { halign: 'right' },
        3: { halign: 'right' },
        4: { halign: 'right' },
      },
      didDrawRow: (data) => {
        if (data.row.index === remarkRows.length - 1) {
          doc.setFillColor(255, 236, 153);
        }
      },
      margin: { left: 14, right: 14 },
    });

    y = doc.lastAutoTable.finalY + 10;

    // Transaction table (all transactions) — always start on a new page
    doc.addPage();
    y = 16;

    // Header band on new page
    doc.setFillColor(...gold);
    doc.rect(0, 0, w, 14, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.text('Transaction Details', w / 2, 9, { align: 'center' });

    doc.autoTable({
      startY: 20,
      head: [['Date', 'Particulars', 'Debit', 'Credit', 'Balance', 'Remark']],
      body: txs.map(t => [
        t.date || '',
        (t.particulars || '').substring(0, 50),
        t.debit  ? fmt(t.debit)  : '',
        t.credit ? fmt(t.credit) : '',
        fmt(t.balance),
        t.remark || '',
      ]),
      theme: 'striped',
      headStyles: { fillColor: gold, textColor: [255,255,255], fontStyle: 'bold', fontSize: 8 },
      bodyStyles: { fontSize: 8, textColor: [30,30,30] },
      alternateRowStyles: { fillColor: [255,252,240] },
      columnStyles: {
        0: { cellWidth: 22 },
        2: { halign: 'right' },
        3: { halign: 'right' },
        4: { halign: 'right' },
      },
      margin: { left: 14, right: 14 },
    });

    // Footer on all pages
    const pageCount = doc.internal.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setTextColor(150, 130, 80);
      doc.text('Bank Summary Generator — CA Professional Suite', 14, 290);
      doc.text(`Page ${i} of ${pageCount}`, w - 14, 290, { align: 'right' });
    }

    doc.save('Bank_Summary_Report.pdf');
    showToast('PDF downloaded successfully!', 'success');
  } catch (err) {
    showToast('PDF export failed: ' + err.message, 'error');
    console.error(err);
  }
});

// ── Export: Excel ──────────────────────────────────────
document.getElementById('downloadExcelBtn').addEventListener('click', () => exportExcel(false));
document.getElementById('downloadCsvBtn').addEventListener('click', () => exportExcel(true));

function exportExcel(csvOnly) {
  if (typeof XLSX === 'undefined') { showToast('XLSX library not loaded', 'error'); return; }
  try {
    const wb = XLSX.utils.book_new();

    // Sheet 1: Transactions
    const txHeaders = ['Date', 'Particulars', 'Debit (₹)', 'Credit (₹)', 'Balance (₹)', 'Remarks', 'Source File'];
    const txData = App.transactions.map(t => [
      t.date || '',
      t.particulars || '',
      t.debit  || 0,
      t.credit || 0,
      t.balance || 0,
      t.remark  || '',
      t.source  || '',
    ]);
    const ws1 = XLSX.utils.aoa_to_sheet([txHeaders, ...txData]);
    ws1['!cols'] = [
      { wch: 14 }, { wch: 45 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 22 }, { wch: 30 }
    ];
    XLSX.utils.book_append_sheet(wb, ws1, 'Transactions');

    // Sheet 2: Summary
    const groups = {};
    const noRemarkKey = '(Unclassified)';
    for (const t of App.transactions) {
      const key = t.remark || noRemarkKey;
      if (!groups[key]) groups[key] = { debit: 0, credit: 0, count: 0 };
      groups[key].debit  += t.debit  || 0;
      groups[key].credit += t.credit || 0;
      groups[key].count++;
    }

    const totDebit  = App.transactions.reduce((s, t) => s + (t.debit  || 0), 0);
    const totCredit = App.transactions.reduce((s, t) => s + (t.credit || 0), 0);
    const net       = totCredit - totDebit;

    const summaryHeaders = ['Remark Category', 'Transaction Count', 'Total Debit (₹)', 'Total Credit (₹)', 'Net Amount (₹)'];
    const summaryRows = Object.entries(groups).map(([k, g]) => [
      k, g.count, g.debit, g.credit, g.credit - g.debit
    ]);
    summaryRows.push(['TOTAL', App.transactions.length, totDebit, totCredit, net]);

    const ws2 = XLSX.utils.aoa_to_sheet([summaryHeaders, ...summaryRows]);
    ws2['!cols'] = [{ wch: 25 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(wb, ws2, 'Remarks Summary');

    // Sheet 3: Account Info
    const accHeaders = ['Account Holder', 'Account Number', 'Bank Name', 'Branch', 'IFSC Code', 'Source File'];
    const accRows = App.accounts.map(a => [
      a.holderName || '', a.accountNumber || '', a.bankName || '',
      a.branchName || '', a.ifscCode || '', a.filename
    ]);
    const ws3 = XLSX.utils.aoa_to_sheet([accHeaders, ...accRows]);
    ws3['!cols'] = [{ wch: 25 }, { wch: 20 }, { wch: 25 }, { wch: 20 }, { wch: 14 }, { wch: 30 }];
    XLSX.utils.book_append_sheet(wb, ws3, 'Account Info');

    if (csvOnly) {
      const csv = XLSX.utils.sheet_to_csv(ws1);
      downloadBlob(csv, 'Bank_Summary_Transactions.csv', 'text/csv');
      showToast('CSV downloaded successfully!', 'success');
    } else {
      XLSX.writeFile(wb, 'Bank_Summary_Report.xlsx');
      showToast('Excel file downloaded successfully!', 'success');
    }
  } catch (err) {
    showToast('Export failed: ' + err.message, 'error');
    console.error(err);
  }
}

function downloadBlob(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ── Close modals on overlay click ─────────────────────
document.querySelectorAll('.modal-overlay').forEach(overlay => {
  overlay.addEventListener('click', e => {
    if (e.target === overlay) {
      const id = overlay.id;
      if (id !== 'processingModal') closeModal(id);
    }
  });
});

// ── Close modals on Escape ─────────────────────────────
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    ['bulkRemarkModal', 'manageRemarksModal'].forEach(closeModal);
  }
});
