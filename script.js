const $ = id => document.getElementById(id);
const MAX_BYTES = 5 * 1024 * 1024;
const PDF_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

/* ---------- read files ---------- */
async function readPdf(file) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
  const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
  let text = '';
  for (let n = 1; n <= pdf.numPages; n++) {
    const content = await (await pdf.getPage(n)).getTextContent();
    let lastY = null;
    for (const item of content.items) {
      const y = item.transform[5];
      if (lastY !== null && Math.abs(y - lastY) > 3) text += '\n';
      else if (text && !text.endsWith(' ')) text += ' ';
      text += item.str;
      lastY = y;
    }
    text += '\n';
  }
  return text;
}

async function readDocx(file) {
  const { value } = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
  const doc = new DOMParser().parseFromString(value, 'text/html');
  return [...doc.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6,td')]
    .filter(el => !el.querySelector('p,li'))
    .map(el => (el.tagName === 'LI' ? '• ' : '') + el.textContent)
    .join('\n');
}

/* ---------- scoring ---------- */
const VERBS = ['achieved','analyzed','automated','built','collaborated','created','delivered','designed','developed','implemented','improved','increased','launched','led','managed','optimized','organized','planned','reduced','resolved','tested','trained','coordinated','conducted','maintained','prepared','handled','deployed','integrated','mentored','presented','researched','supported'];

function analyse(raw) {
  const text = raw.replace(/\r/g, '');
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const words = text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
  const good = [], fix = [], groups = {};

  function check(group, max, points, goodMsg, fixMsg) {
    groups[group] ??= { got: 0, max: 0 };
    groups[group].got += points;
    groups[group].max += max;
    if (points === max) good.push(goodMsg);
    else fix.push(fixMsg);
  }
  const yes = (ok, pts) => ok ? pts : 0;
  const heading = re => lines.some(l => l.length < 45 && re.test(l));
  const phone = (text.match(/\+?\d[\d ().-]{8,}\d/g) || []).some(m => {
    const d = m.replace(/\D/g, '').length;
    return d >= 10 && d <= 13;
  });

  check('Contact details', 6, yes(/[\w.+-]+@[\w-]+\.\w{2,}/.test(text), 6), 'Email address found.', 'Add a professional email address as plain text.');
  check('Contact details', 5, yes(phone, 5), 'Phone number found.', 'Add your phone number.');
  check('Contact details', 4, yes(/linkedin|github|portfolio/i.test(text), 4), 'Profile or portfolio link found.', 'Write your LinkedIn, GitHub or portfolio address.');

  check('Sections', 3, yes(heading(/summary|objective|profile|about me/i), 3), 'Summary section found.', 'Add a short Summary with 2 or 3 lines.');
  check('Sections', 7, yes(heading(/skills|competenc/i), 7), 'Skills section found.', 'Add a section headed "Skills".');
  check('Sections', 8, yes(heading(/experience|employment|work history|internship|projects?\b/i), 8), 'Experience or Projects section found.', 'Add "Experience" or "Projects" (freshers can list internships and projects).');
  check('Sections', 7, yes(heading(/education|academic|qualification/i), 7), 'Education section found.', 'Add a section headed "Education".');

  const verbs = VERBS.filter(v => new RegExp(`\\b${v}\\b`, 'i').test(text)).length;
  check('Content', 12, Math.min(12, verbs * 2), `Good use of action verbs (${verbs} found).`, `Start more bullets with action verbs such as Built, Led or Improved (${verbs} found, aim for 6).`);
  const numbers = lines.filter(l => /\d+(\.\d+)?\s?%|[₹$€£]\s?\d|\b\d+\+|\b\d[\d,]*\s*(users|customers|clients|students|members|projects|hours|days|people)\b/i.test(l)).length;
  check('Content', 12, Math.min(12, numbers * 3), 'Results are backed by numbers.', `Add measurable results, for example "reduced load time by 30%" (${numbers} found, aim for 4).`);
  const bullets = lines.filter(l => /^([•●▪◦‣∙·*\u2013\uf0b7-]|\d+\.)\s/.test(l)).length;
  check('Content', 6, Math.min(6, bullets), 'Bullet points make it easy to scan.', 'Use simple bullet points under each role or project.');

  const len = words >= 300 && words <= 900 ? 10 : words >= 200 && words <= 1200 ? 6 : 2;
  check('Readability', 10, len, `Good length (${words} words).`, words < 300 ? `Your resume is short (${words} words). Aim for 300 to 900.` : `Your resume is long (${words} words). Aim for 300 to 900.`);
  const odd = (text.match(/\uFFFD/g) || []).length;
  check('Readability', 8, yes(odd < 3, 8), 'Text reads cleanly.', 'Some characters could not be read. Use a standard font and export again.');
  check('Readability', 6, yes((text.match(/\b(19|20)\d{2}\b/g) || []).length >= 2, 6), 'Dates are included.', 'Add years for your education and experience.');
  const pronouns = (text.match(/\b(I|me|my)\b/g) || []).length;
  check('Readability', 6, yes(pronouns <= 3, 6), 'Writing avoids "I", "me" and "my".', 'Remove "I", "me" and "my" from your bullets.');

  let score = Object.values(groups).reduce((s, g) => s + g.got, 0);
  if (words < 150 && score > 55) {
    score = 55;
    fix.unshift('Score is limited to 55% because the resume has fewer than 150 words.');
  }
  return { score, groups, good, fix, words, verbs, numbers };
}

/* ---------- show result ---------- */
function fillList(id, items, empty) {
  $(id).replaceChildren(...(items.length ? items : [empty]).map(t => {
    const li = document.createElement('li');
    li.textContent = t;
    return li;
  }));
}

function show(r, name) {
  $('fileName').textContent = name;
  const [title, note] = r.score >= 80 ? ['Strong', 'Your resume is in good shape. Fix the small items below.']
    : r.score >= 60 ? ['Good, can be better', 'A few changes can raise your score.']
    : ['Needs work', 'Start with the items under "What to fix".'];
  $('verdict').textContent = title;
  $('verdictText').textContent = note;
  $('stats').innerHTML = [['Words', r.words], ['Action verbs', r.verbs], ['Measured results', r.numbers]]
    .map(([k, v]) => `<div class="col-4"><div class="stat"><b>${v}</b><small>${k}</small></div></div>`).join('');
  $('bars').innerHTML = Object.entries(r.groups).map(([k, g]) =>
    `<div class="d-flex justify-content-between"><span>${k}</span><b>${g.got}/${g.max}</b></div>
     <div class="bar"><div data-w="${g.got / g.max * 100}"></div></div>`).join('');
  fillList('good', r.good, 'Fix the items listed to build your strengths.');
  fillList('fix', r.fix, 'No major issues found.');

  $('homeView').hidden = true;
  $('resultView').hidden = false;
  history.pushState({ result: true }, '', '#result');
  window.scrollTo(0, 0);
  $('resultTitle').focus({ preventScroll: true });

  const start = performance.now();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  (function step(now) {
    const p = still ? 1 : Math.min(1, Math.max(0, (now - start) / 1200));
    const v = Math.round(r.score * (1 - (1 - p) ** 3));
    $('arc').style.strokeDasharray = `${v} 200`;
    $('arc').style.opacity = v ? 1 : 0;
    $('scoreNum').textContent = v + '%';
    if (p < 1) requestAnimationFrame(step);
  })(start);
  setTimeout(() => document.querySelectorAll('.bar div').forEach(b => b.style.width = b.dataset.w + '%'), 50);
}

function home() {
  $('resultView').hidden = true;
  $('homeView').hidden = false;
  $('file').value = '';
}

function fail(msg) {
  $('error').textContent = msg;
  $('error').hidden = false;
}

function checkText(text, name) {
  if (text.split(/\s+/).filter(Boolean).length < 50)
    return fail('Very little text was found. If this is a scanned or image resume, export a text-based PDF or DOCX, or paste your text.');
  show(analyse(text), name);
}

async function handleFile(file) {
  if (!file) return;
  $('error').hidden = true;
  const ext = file.name.split('.').pop().toLowerCase();
  if (!['pdf', 'docx', 'txt'].includes(ext)) return fail('Please choose a PDF, DOCX or TXT file.');
  if (file.size > MAX_BYTES) return fail('The file is larger than 5 MB.');
  $('busy').hidden = false;
  try {
    const text = ext === 'pdf' ? await readPdf(file) : ext === 'docx' ? await readDocx(file) : await file.text();
    checkText(text, file.name);
  } catch (e) {
    console.error(e);
    fail('Could not read this file. It may be locked or damaged. Try another file or paste your text.');
  } finally {
    $('busy').hidden = true;
    $('file').value = '';
  }
}

$('file').addEventListener('change', e => handleFile(e.target.files[0]));
['dragenter', 'dragover'].forEach(t => $('drop').addEventListener(t, e => { e.preventDefault(); $('drop').classList.add('over'); }));
['dragleave', 'drop'].forEach(t => $('drop').addEventListener(t, e => { e.preventDefault(); $('drop').classList.remove('over'); }));
$('drop').addEventListener('drop', e => handleFile(e.dataTransfer.files[0]));
$('pasteBtn').addEventListener('click', () => { $('error').hidden = true; checkText($('pasteBox').value, 'Pasted text'); });
$('againBtn').addEventListener('click', () => history.back());
window.addEventListener('popstate', home);
if (location.hash === '#result') history.replaceState(null, '', location.pathname);
