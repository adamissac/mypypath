/* PyPath — sandbox save/export rules. Pure string work, no DOM, no storage. */
(function () {
  'use strict';

  var MAX_BASE_LENGTH = 64;
  var FALLBACK_BASE = 'sketch';

  // Windows refuses these as filenames whatever the extension, and a download
  // that silently fails is worse than one with a slightly odd name.
  var RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

  function sanitizeBase(name) {
    var base = typeof name === 'string' ? name : '';

    base = base.replace(/\.(py|txt|pdf|ipynb)$/i, '');
    base = base.replace(/[\/\\]+/g, ' ');
    base = base.replace(/[\u0000-\u001F\u007F<>:"|?*]+/g, '');
    base = base.replace(/\s+/g, '_');
    base = base.replace(/^[._\-]+/, '').replace(/[._\-]+$/, '');
    base = base.slice(0, MAX_BASE_LENGTH);
    base = base.replace(/[._\-]+$/, '');

    if (!base || RESERVED.test(base)) return FALLBACK_BASE;
    return base;
  }

  function filenameFor(name, extension) {
    var ext = String(extension || '').replace(/^\./, '');
    return sanitizeBase(name) + (ext ? '.' + ext : '');
  }

  function normalizeCode(code) {
    var text = typeof code === 'string' ? code : '';
    return text.replace(/\r\n/g, '\n');
  }

  // A .py file has to stay executable, so nothing but the code goes in it.
  function buildPyContent(code) {
    var text = normalizeCode(code);
    if (text && text.charAt(text.length - 1) !== '\n') text += '\n';
    return text;
  }

  // The .txt is the "show my work" artefact — code plus whatever the last run
  // printed — so a student can hand in one file. The output section is omitted
  // entirely when nothing has been run, rather than left as an empty heading.
  function buildTextContent(options) {
    var opts = options || {};
    var title = sanitizeBase(opts.name);
    var code = normalizeCode(opts.code);
    var output = normalizeCode(opts.output).replace(/\s+$/, '');

    var lines = [title + '.py', '='.repeat(Math.min(title.length + 3, 72)), '', code.replace(/\s+$/, '')];

    if (output) {
      lines.push('', '--- Output ---', '', output);
    }

    return lines.join('\n') + '\n';
  }

  // nbformat stores a cell's source as one string per line, each keeping its
  // own trailing newline except the last. Jupyter will open a single-string
  // source, but every notebook it writes back uses the array form, so diffs
  // against a student's saved copy stay readable.
  function toSourceLines(text) {
    if (!text) return [];
    var lines = text.split('\n');
    if (lines[lines.length - 1] === '') lines.pop();
    return lines.map(function (line, i) {
      return i === lines.length - 1 ? line : line + '\n';
    });
  }

  // A real nbformat 4 notebook, not a .py in disguise: a notebook is what a
  // teacher can open in Jupyter, Colab, or VS Code without converting anything
  // first. The last run's output rides along as a stream cell, so the file that
  // gets handed in shows what the code actually printed.
  function buildIpynbContent(options) {
    var opts = options || {};
    var code = normalizeCode(opts.code).replace(/\s+$/, '');
    var output = normalizeCode(opts.output).replace(/\s+$/, '');

    var cell = {
      cell_type: 'code',
      // null, not 0: nbformat reserves null for "never run", and a count of 0
      // would claim this cell had already executed.
      execution_count: output ? 1 : null,
      metadata: {},
      outputs: output
        ? [{ output_type: 'stream', name: 'stdout', text: toSourceLines(output) }]
        : [],
      source: toSourceLines(code)
    };

    var notebook = {
      cells: [cell],
      metadata: {
        kernelspec: { display_name: 'Python 3', language: 'python', name: 'python3' },
        language_info: { name: 'python', version: '3.11' }
      },
      nbformat: 4,
      nbformat_minor: 5
    };

    return JSON.stringify(notebook, null, 1) + '\n';
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Markup for the print-only view the PDF export renders. Kept as a pure
  // string builder so the escaping and the "no output yet" case are testable.
  function buildPrintHtml(options) {
    var opts = options || {};
    var title = sanitizeBase(opts.name) + '.py';
    var code = normalizeCode(opts.code).replace(/\s+$/, '');
    var output = normalizeCode(opts.output).replace(/\s+$/, '');
    var stamp = typeof opts.date === 'string' ? opts.date : '';

    var html =
      '<h1 class="sandbox-print-title">' + escapeHtml(title) + '</h1>' +
      (stamp ? '<p class="sandbox-print-meta">' + escapeHtml(stamp) + '</p>' : '') +
      '<h2 class="sandbox-print-heading">Code</h2>' +
      '<pre class="sandbox-print-code">' + escapeHtml(code) + '</pre>';

    if (output) {
      html +=
        '<h2 class="sandbox-print-heading">Output</h2>' +
        '<pre class="sandbox-print-output">' + escapeHtml(output) + '</pre>';
    }

    return html;
  }

  window.SandboxExport = {
    FALLBACK_BASE: FALLBACK_BASE,
    MAX_BASE_LENGTH: MAX_BASE_LENGTH,
    sanitizeBase: sanitizeBase,
    filenameFor: filenameFor,
    buildPyContent: buildPyContent,
    buildTextContent: buildTextContent,
    buildIpynbContent: buildIpynbContent,
    buildPrintHtml: buildPrintHtml
  };
})();

(function () {
  'use strict';

  const STORAGE_KEY = 'pypath-sandbox-projects';
  const DEFAULT_CODE = `print("Welcome to the PyPath sandbox!")
print("Write Python here and press Run.")

for i in range(3):
    print("  " * i + "▸" * (i + 1))`;

  // Starters for the "Start from an example" list. Each uses only what the
  // Foundations course teaches early (print, loops, f-strings, lists, dicts),
  // and none reads input(), which has no keyboard to read from in the browser.
  const EXAMPLES = {
    hello: {
      name: 'hello',
      code: `name = "PyPath"
year = 2026

print(f"Hello from {name}!")
print(f"{name} has {len(name)} letters.")
print(f"Next year is {year + 1}.")`,
    },
    'times-table': {
      name: 'times_table',
      code: `# A times table, lined up in columns
size = 6

for row in range(1, size + 1):
    line = ""
    for col in range(1, size + 1):
        line += f"{row * col:4}"
    print(line)`,
    },
    fizzbuzz: {
      name: 'fizzbuzz',
      code: `for n in range(1, 21):
    if n % 15 == 0:
        print("FizzBuzz")
    elif n % 3 == 0:
        print("Fizz")
    elif n % 5 == 0:
        print("Buzz")
    else:
        print(n)`,
    },
    'word-count': {
      name: 'word_count',
      code: `text = "the trail climbs and the trail turns and the view opens"

counts = {}
for word in text.split():
    counts[word] = counts.get(word, 0) + 1

for word, count in sorted(counts.items(), key=lambda item: -item[1]):
    print(f"{word:>8}  {'#' * count}")`,
    },
  };

  const PRINT_ROOT_ID = 'sandbox-print-root';

  let projects = [];
  let currentProjectId = null;
  let editor = null;
  // Plain-text mirror of the last run, kept alongside the HTML the output panel
  // renders so the .txt and PDF exports don't have to scrape markup back out.
  let lastOutput = '';

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  function formatDate(isoString) {
    if (!isoString) return '';
    const date = new Date(isoString);
    const now = new Date();
    const diff = now - date;
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);

    if (minutes < 1) return 'Just now';
    if (minutes < 60) return minutes + 'm ago';
    if (hours < 24) return hours + 'h ago';
    if (days < 7) return days + 'd ago';
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function setFilename(name) {
    const el = $('sandbox-filename');
    if (!el) return;
    const base = (name || 'untitled').replace(/\.py$/i, '');
    el.textContent = base + '.py';
  }

  function updateProjectStatus(status) {
    const statusEl = $('project-status');
    if (!statusEl) return;
    if (status === 'saved') {
      statusEl.textContent = 'Saved';
      statusEl.className = 'project-status saved';
    } else if (status === 'unsaved') {
      statusEl.textContent = 'Unsaved';
      statusEl.className = 'project-status unsaved';
    } else {
      statusEl.textContent = '';
      statusEl.className = 'project-status';
    }
  }

  function loadProjects() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      projects = stored ? JSON.parse(stored) : [];
    } catch (e) {
      console.error('Error loading projects:', e);
      projects = [];
    }
    renderProjects();
  }

  function saveProjects() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
    } catch (e) {
      console.error('Error saving projects:', e);
      alert('Could not save projects. Storage may be full.');
    }
  }

  function renderProjects() {
    const list = $('projects-list');
    if (!list) return;
    list.innerHTML = '';

    if (!projects.length) {
      const empty = document.createElement('p');
      empty.className = 'sandbox-projects-empty';
      empty.textContent = 'No saved projects yet. Write some code and press Save, or open an example below.';
      list.appendChild(empty);
      return;
    }

    projects.forEach((project) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'project-item' + (project.id === currentProjectId ? ' active' : '');
      item.innerHTML =
        '<div class="project-item-content">' +
        '<strong>' + escapeHtml(project.name) + '</strong>' +
        '<span class="project-meta">' + formatDate(project.updated) + '</span>' +
        '</div>';
      item.addEventListener('click', () => loadProject(project.id));
      list.appendChild(item);
    });
  }

  function createNewProject() {
    currentProjectId = null;
    if (editor) {
      editor.setValue(DEFAULT_CODE);
      editor.clearHistory();
      editor.focus();
    }
    setFilename('untitled');
    updateProjectStatus('');
    renderProjects();
  }

  // An example opens as a new, unsaved project, the same way New does; a saved
  // project that was open is saved first, as switching projects does.
  function loadExample(key) {
    const example = EXAMPLES[key];
    if (!example || !editor) return;
    if (currentProjectId) saveCurrentProject(false);
    currentProjectId = null;
    editor.setValue(example.code);
    editor.clearHistory();
    editor.focus();
    setFilename(example.name);
    updateProjectStatus('unsaved');
    renderProjects();
  }

  function loadProject(projectId) {
    if (currentProjectId) saveCurrentProject(false);

    const project = projects.find((p) => p.id === projectId);
    if (!project || !editor) return;

    currentProjectId = projectId;
    editor.setValue(project.code || '');
    editor.clearHistory();
    setFilename(project.name);
    updateProjectStatus('saved');
    renderProjects();
  }

  function saveCurrentProject(showMessage) {
    const code = editor ? editor.getValue() : '';

    if (!currentProjectId) {
      // Suggest the open file's own name (an example's, say) over a generic one.
      const shown = (($('sandbox-filename') || {}).textContent || '').trim().replace(/\.py$/, '');
      const name = prompt('Project name:', shown && shown !== 'untitled' ? shown : 'my_script');
      if (!name || !name.trim()) return;

      const project = {
        id: Date.now().toString(),
        name: name.trim(),
        code,
        created: new Date().toISOString(),
        updated: new Date().toISOString(),
      };

      projects.push(project);
      currentProjectId = project.id;
      saveProjects();
      setFilename(project.name);
      renderProjects();
      updateProjectStatus('saved');
      if (showMessage) notify('Project saved');
      return;
    }

    const project = projects.find((p) => p.id === currentProjectId);
    if (!project) return;

    project.code = code;
    project.updated = new Date().toISOString();
    saveProjects();
    setFilename(project.name);
    renderProjects();
    updateProjectStatus('saved');
    if (showMessage) notify('Project saved');
  }

  function deleteCurrentProject() {
    if (!currentProjectId) {
      if (editor) editor.setValue(DEFAULT_CODE);
      setFilename('untitled');
      updateProjectStatus('');
      clearOutput();
      return;
    }

    const project = projects.find((p) => p.id === currentProjectId);
    if (!project) return;

    if (!confirm('Delete "' + project.name + '"? This cannot be undone.')) return;

    projects = projects.filter((p) => p.id !== currentProjectId);
    currentProjectId = null;
    if (editor) {
      editor.setValue(DEFAULT_CODE);
      editor.clearHistory();
    }
    setFilename('untitled');
    updateProjectStatus('');
    saveProjects();
    renderProjects();
    clearOutput();
    notify('Project deleted');
  }

  function markUnsaved() {
    if (currentProjectId) updateProjectStatus('unsaved');
  }

  function clearOutput() {
    lastOutput = '';
    const output = $('output-content');
    if (!output) return;
    output.classList.remove('is-revealing');
    output.innerHTML = '<p class="output-placeholder muted">Press Run to see output</p>';
  }

  function currentProjectName() {
    const project = projects.find((p) => p.id === currentProjectId);
    return project ? project.name : 'untitled';
  }

  function currentCode() {
    return editor ? editor.getValue() : '';
  }

  function closeExportMenu(refocus) {
    const root = document.querySelector('.sandbox-export-dd');
    if (!root) return;
    if (window.PyDropdowns && window.PyDropdowns.close) window.PyDropdowns.close(root);
    if (!refocus) return;
    const trigger = $('sandbox-export-btn');
    if (trigger) trigger.focus();
  }

  function downloadBlob(filename, text, mimeType) {
    let url = null;
    try {
      const blob = new Blob([text], { type: mimeType });
      url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.rel = 'noopener';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (e) {
      console.error('Sandbox: download failed', e);
      notify('Could not start the download');
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  }

  // "Save a copy": the buffer becomes a brand new project and the editor
  // follows it, so the project it was forked from keeps its last saved state.
  function saveAsNewProject() {
    const name = prompt('Save a copy as:', currentProjectName() + '_copy');
    if (!name || !name.trim()) return;

    const now = new Date().toISOString();
    const project = {
      id: Date.now().toString(),
      name: name.trim(),
      code: currentCode(),
      created: now,
      updated: now,
    };

    projects.push(project);
    currentProjectId = project.id;
    saveProjects();
    setFilename(project.name);
    renderProjects();
    updateProjectStatus('saved');
    notify('Copy saved as "' + project.name + '"');
  }

  function downloadPython() {
    const name = currentProjectName();
    downloadBlob(
      window.SandboxExport.filenameFor(name, 'py'),
      window.SandboxExport.buildPyContent(currentCode()),
      'text/x-python;charset=utf-8'
    );
  }

  function downloadText() {
    const name = currentProjectName();
    downloadBlob(
      window.SandboxExport.filenameFor(name, 'txt'),
      window.SandboxExport.buildTextContent({ name: name, code: currentCode(), output: lastOutput }),
      'text/plain;charset=utf-8'
    );
  }

  function downloadNotebook() {
    const name = currentProjectName();
    downloadBlob(
      window.SandboxExport.filenameFor(name, 'ipynb'),
      window.SandboxExport.buildIpynbContent({ code: currentCode(), output: lastOutput }),
      'application/x-ipynb+json'
    );
  }

  // No PDF library: we render a print-only view and hand the job to the
  // browser's own "Save as PDF" print destination, which every target browser
  // ships. Nothing new is vendored and the output honours the user's paper size.
  function exportPdf() {
    let root = $(PRINT_ROOT_ID);
    if (!root) {
      root = document.createElement('div');
      root.id = PRINT_ROOT_ID;
      root.setAttribute('aria-hidden', 'true');
      document.body.appendChild(root);
    }

    root.innerHTML = window.SandboxExport.buildPrintHtml({
      name: currentProjectName(),
      code: currentCode(),
      output: lastOutput,
      date: new Date().toLocaleString(),
    });

    document.body.classList.add('is-printing');

    // afterprint is the only reliable "the dialog is gone" signal; Chrome
    // returns from print() before the preview is dismissed, so tearing the
    // view down in a finally would blank the page being previewed.
    const cleanup = () => {
      document.body.classList.remove('is-printing');
      const node = $(PRINT_ROOT_ID);
      if (node) node.remove();
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);

    try {
      window.print();
    } catch (e) {
      console.error('Sandbox: print failed', e);
      cleanup();
      notify('Could not open the print dialog');
    }
  }

  function notify(message) {
    if (window.PyUI && window.PyUI.showToast) {
      window.PyUI.showToast(message);
      return;
    }
    const status = $('project-status');
    if (!status) return;
    const original = status.textContent;
    const originalClass = status.className;
    status.textContent = message;
    setTimeout(() => {
      status.textContent = original;
      status.className = originalClass;
    }, 2000);
  }

  async function ensurePyodide() {
    if (!window.Pyodide || typeof window.Pyodide.ensureReady !== 'function') {
      throw new Error('Python runtime unavailable');
    }
    await window.Pyodide.ensureReady();
    return window.pyodide;
  }

  async function runCode() {
    const runBtn = $('run-btn');
    const output = $('output-content');
    if (!editor || !output) return;

    if (runBtn) runBtn.classList.add('is-running');

    const code = editor.getValue();
    if (!code.trim()) {
      output.innerHTML = '<p class="output-placeholder muted">Write some Python code first.</p>';
      if (runBtn) runBtn.classList.remove('is-running');
      return;
    }

    output.classList.remove('is-revealing');

    try {
      // While Pyodide is still booting, the boot console shows honest
      // progress in the panel; "Running…" only once it's truly running.
      if (!window.pyodideReady && window.Pyodide && window.Pyodide.attachBootPanel) {
        window.Pyodide.attachBootPanel(output);
        await ensurePyodide();
      }
      output.innerHTML = '<p class="output-placeholder muted">Running…</p>';
      const result = await window.Pyodide.runCode(code);
      let outputHTML = '';
      let outputText = '';

      if (result.stdout) {
        outputText += result.stdout;
        outputHTML +=
          '<div class="output-line">' +
          '<span class="output-label">Output:</span>' +
          '<pre class="output-text">' + escapeHtml(result.stdout) + '</pre>' +
          '</div>';
      }

      if (result.stderr) {
        outputText += (outputText ? '\n' : '') + result.stderr;
        outputHTML +=
          '<div class="output-line error">' +
          '<span class="output-label">Error:</span>' +
          '<pre class="output-text">' + escapeHtml(result.stderr) + '</pre>' +
          '</div>';
      }

      if (result.error) {
        const msg = result.error && result.error.toString ? result.error.toString() : String(result.error);
        outputText += (outputText ? '\n' : '') + msg;
        outputHTML +=
          '<div class="output-line error">' +
          '<span class="output-label">Error:</span>' +
          '<pre class="output-text">' + escapeHtml(msg) + '</pre>' +
          '</div>';
      }

      if (!result.stdout && !result.stderr && !result.error) {
        outputHTML = '<p class="output-placeholder muted">Code ran successfully (no output).</p>';
      }

      lastOutput = outputText;
      output.innerHTML = outputHTML;
      output.classList.add('is-revealing');
      output.scrollTop = output.scrollHeight;
    } catch (error) {
      const errorMessage = error && error.toString ? error.toString() : String(error);
      lastOutput = errorMessage;
      output.innerHTML =
        '<div class="output-line error">' +
        '<span class="output-label">Error:</span>' +
        '<pre class="output-text">' + escapeHtml(errorMessage) + '</pre>' +
        '</div>';
      output.classList.add('is-revealing');
    } finally {
      if (runBtn) runBtn.classList.remove('is-running');
    }
  }


/* Give CodeMirror's own input field an accessible name.
 *
 * fromTextArea() hides the authored <textarea> and creates its own, which is
 * the element that actually receives typing and focus. That one has no label,
 * no aria-label and no wrapping <label>, because the page never wrote it --
 * CodeMirror did. axe reports it as a critical "Form elements must have
 * labels", and it is right: a screen-reader user tabbing into a code exercise
 * hears "edit text, blank".
 *
 * The name has to come from us because only we know what the editor is FOR.
 * "Code editor" would be true and useless on a page with four of them, so the
 * exercise's own heading is used where there is one.
 */
function nameEditor(cm, label) {
  try {
    var input = cm.getInputField && cm.getInputField();
    if (!input) return;
    input.setAttribute('aria-label', label || 'Code editor');
    // The wrapper is what a screen reader lands on when navigating by region,
    // and an unlabelled group of controls there is the same problem one level
    // up.
    var wrap = cm.getWrapperElement && cm.getWrapperElement();
    if (wrap) {
      wrap.setAttribute('role', 'group');
      wrap.setAttribute('aria-label', label || 'Code editor');
    }
  } catch (e) {
    // An editor without a label is worse than one with; an exception here
    // that stopped the lesson loading would be worse than both.
  }
}

/* ESCAPING A CODE EDITOR WITH THE KEYBOARD.
 *
 * CodeMirror binds Tab to indentation, which is right for writing Python and
 * is a WCAG 2.1.2 keyboard trap as it stands: focus goes in with Tab and
 * cannot come out with Tab. Measured -- a keyboard walk of a lesson page
 * stopped dead at the first editor, leaving every control below it unreachable,
 * and the sandbox reached 7 of its 23 controls.
 *
 * 2.1.2 does not require Tab itself to be the way out; it requires that there
 * IS a way out using only the keyboard, and that the user is told what it is.
 * So: Escape moves focus to the next element, and the editor advertises that
 * on itself so a screen reader announces it on arrival.
 *
 * Escape rather than a chord because it is what every other "get me out of
 * this" affordance on the site already uses, and because a chord nobody is
 * told about is not an escape.
 */
function makeEscapable(cm, label) {
  try {
    var input = cm.getInputField && cm.getInputField();
    var wrap = cm.getWrapperElement && cm.getWrapperElement();
    if (!input) return;

    var hint = 'Press Escape to leave the editor.';
    var described = (label ? label + '. ' : '') + hint;
    input.setAttribute('aria-label', described);
    if (wrap) wrap.setAttribute('aria-label', described);

    cm.setOption('extraKeys', Object.assign({}, cm.getOption('extraKeys') || {}, {
      Esc: function () {
        /* Hand focus to the next thing in the document, rather than merely
           blurring: blurring alone drops the visitor at the top of the page on
           their next Tab, which is a worse place to be than the editor. */
        var all = Array.prototype.slice.call(document.querySelectorAll(
          'a[href], button, input:not([type=hidden]), select, textarea, summary,'
          + ' [tabindex]:not([tabindex="-1"])'
        )).filter(function (el) {
          if (el.disabled) return false;
          var r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        var here = all.indexOf(input);
        var next = here === -1 ? null : all[here + 1];
        input.blur();
        if (next && next.focus) next.focus();
      },
    }));
  } catch (e) {
    // An editor without an escape is bad; a lesson that fails to load is worse.
  }
}

  function initEditor() {
    const textarea = $('code-editor');
    if (!textarea || !document.body.classList.contains('page-sandbox')) return false;
    if (!window.CodeMirror) return false;
    if (editor) return true;

    editor = window.CodeMirror.fromTextArea(textarea, {
      mode: 'python',
      theme: 'pypath',
      lineNumbers: true,
      indentUnit: 4,
      indentWithTabs: false,
      lineWrapping: true,
      autofocus: true,
      extraKeys: {
        Tab: (cm) => {
          if (cm.somethingSelected()) cm.indentSelection('add');
          else cm.replaceSelection('    ', 'end');
        },
        'Ctrl-S': () => {
          saveCurrentProject(true);
          return false;
        },
        'Cmd-S': () => {
          saveCurrentProject(true);
          return false;
        },
        'Ctrl-Enter': () => {
          runCode();
          return false;
        },
        'Cmd-Enter': () => {
          runCode();
          return false;
        },
      },
    });

    /* The sandbox has exactly one editor and it is the whole page, so the name
       says that rather than repeating the page title. */
    nameEditor(editor, 'Python code editor');
    makeEscapable(editor, 'Python code editor');

    editor.setValue(DEFAULT_CODE);
    setFilename('untitled');

    window.addEventListener('themechange', () => {
      if (!editor) return;
      editor.setOption('theme', 'pypath');
      editor.refresh();
    });

    editor.on('change', markUnsaved);

    requestAnimationFrame(() => {
      if (editor) editor.refresh();
    });
    window.addEventListener('resize', () => {
      if (editor) editor.refresh();
    });

    return true;
  }

  function waitForEditor(attemptsLeft) {
    if (initEditor()) return;
    if (attemptsLeft <= 0) {
      console.error('Sandbox: CodeMirror failed to load');
      return;
    }
    setTimeout(() => waitForEditor(attemptsLeft - 1), 50);
  }

  function setupToolbarIcons() {
    if (!window.PyIcons) return;
    const map = {
      'run-btn': 'play',
      'save-btn': 'save',
      'delete-btn': 'trash',
      'new-project-btn': 'plus',
    };
    Object.keys(map).forEach((id) => {
      const btn = $(id);
      if (!btn) return;
      const icon = window.PyIcons.el(map[id], 16);
      const label = btn.textContent.trim().replace(/^[^\w]+/, '').trim() || id;
      btn.textContent = '';
      btn.appendChild(icon);
      btn.appendChild(document.createTextNode(' ' + label));
      if (id === 'run-btn') btn.setAttribute('aria-label', 'Run code');
      if (id === 'save-btn') btn.setAttribute('aria-label', 'Save project');
      if (id === 'delete-btn') btn.setAttribute('aria-label', 'Delete project');
    });

    // Menu items keep their visible text; the icon is decorative and is
    // prepended rather than replacing the label.
    const itemIcons = {
      'export-copy-btn': 'copy',
      'export-py-btn': 'code',
      'export-ipynb-btn': 'sparkles',
      'export-txt-btn': 'book',
      'export-pdf-btn': 'pen',
    };
    Object.keys(itemIcons).forEach((id) => {
      const btn = $(id);
      if (!btn || btn.querySelector('svg')) return;
      const icon = window.PyIcons.el(itemIcons[id], 15);
      icon.setAttribute('aria-hidden', 'true');
      btn.insertBefore(icon, btn.firstChild);
    });
  }


  /* ── Size: full screen, and two drag handles ─────────────────────────────
     Full screen fills the browser window with the editor card (Esc or the
     button again to leave). The handle between code and output sets the
     code's share of the width; the handle along the bottom sets the card's
     height. Both handles are separators a keyboard can move with the arrow
     keys, and both sizes are kept on this device only. */
  const LAYOUT_KEY = 'pypath-sandbox-layout';
  const MIN_HEIGHT = 360;
  const MAX_HEIGHT = 2000;
  const MIN_SPLIT = 25;
  const MAX_SPLIT = 80;

  function readLayout() {
    try {
      const v = JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}');
      return v && typeof v === 'object' ? v : {};
    } catch (e) {
      return {};
    }
  }

  function writeLayout(patch) {
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(Object.assign(readLayout(), patch)));
    } catch (e) { /* private window: sizes just are not remembered */ }
  }

  function refreshEditor() {
    if (editor) requestAnimationFrame(() => editor.refresh());
  }

  function setupLayoutControls() {
    const ide = document.querySelector('.sandbox-ide');
    const workspace = document.querySelector('.sandbox-workspace');
    const split = document.querySelector('.sandbox-split');
    const grow = document.querySelector('.sandbox-grow');
    const fullBtn = $('fullscreen-btn');
    if (!ide || !workspace) return;

    const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

    function setSplit(pct, save) {
      const v = Math.round(clamp(pct, MIN_SPLIT, MAX_SPLIT));
      ide.style.setProperty('--sb-split', v + '%');
      if (split) split.setAttribute('aria-valuenow', String(v));
      if (save) writeLayout({ split: v });
      refreshEditor();
    }

    function setHeight(px, save) {
      const v = Math.round(clamp(px, MIN_HEIGHT, MAX_HEIGHT));
      workspace.style.setProperty('--sb-h', v + 'px');
      if (grow) grow.setAttribute('aria-valuenow', String(v));
      if (save) writeLayout({ height: v });
      refreshEditor();
    }

    const saved = readLayout();
    if (typeof saved.split === 'number') setSplit(saved.split, false);
    if (typeof saved.height === 'number') setHeight(saved.height, false);
    else if (grow) grow.setAttribute('aria-valuenow', String(Math.round(ide.getBoundingClientRect().height)));

    // Drag with a pointer: capture it so a fast drag does not lose the handle.
    function drag(handle, onMove) {
      if (!handle) return;
      handle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        handle.setPointerCapture(e.pointerId);
        document.body.classList.add('sandbox-dragging');
        const start = { x: e.clientX, y: e.clientY, rect: ide.getBoundingClientRect() };
        const move = (ev) => onMove(ev, start);
        const up = (ev) => {
          handle.releasePointerCapture(ev.pointerId);
          handle.removeEventListener('pointermove', move);
          handle.removeEventListener('pointerup', up);
          handle.removeEventListener('pointercancel', up);
          document.body.classList.remove('sandbox-dragging');
          onMove(ev, start, true);
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', up);
        handle.addEventListener('pointercancel', up);
      });
    }

    drag(split, (e, start, done) => {
      const pct = ((e.clientX - start.rect.left) / start.rect.width) * 100;
      setSplit(pct, !!done);
    });
    drag(grow, (e, start, done) => {
      setHeight(start.rect.height + (e.clientY - start.y), !!done);
    });

    if (split) {
      split.addEventListener('keydown', (e) => {
        const now = Number(split.getAttribute('aria-valuenow')) || 58;
        const step = e.shiftKey ? 10 : 2;
        let next = null;
        if (e.key === 'ArrowLeft') next = now - step;
        else if (e.key === 'ArrowRight') next = now + step;
        else if (e.key === 'Home') next = MIN_SPLIT;
        else if (e.key === 'End') next = MAX_SPLIT;
        if (next === null) return;
        e.preventDefault();
        setSplit(next, true);
      });
      split.addEventListener('dblclick', () => {
        ide.style.removeProperty('--sb-split');
        split.setAttribute('aria-valuenow', '58');
        writeLayout({ split: null });
        refreshEditor();
      });
    }
    if (grow) {
      grow.addEventListener('keydown', (e) => {
        const now = Number(grow.getAttribute('aria-valuenow')) || ide.getBoundingClientRect().height;
        const step = e.shiftKey ? 120 : 40;
        let next = null;
        if (e.key === 'ArrowUp') next = now - step;
        else if (e.key === 'ArrowDown') next = now + step;
        if (next === null) return;
        e.preventDefault();
        setHeight(next, true);
      });
      grow.addEventListener('dblclick', () => {
        workspace.style.removeProperty('--sb-h');
        writeLayout({ height: null });
        grow.setAttribute('aria-valuenow', String(Math.round(ide.getBoundingClientRect().height)));
        refreshEditor();
      });
    }

    function setFull(on) {
      ide.classList.toggle('is-full', on);
      document.body.classList.toggle('sandbox-full', on);
      if (fullBtn) {
        fullBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
        fullBtn.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
        fullBtn.title = on ? 'Exit full screen (Esc)' : 'Full screen (Esc to exit)';
      }
      refreshEditor();
    }
    fullBtn?.addEventListener('click', () => setFull(!ide.classList.contains('is-full')));
    // Esc leaves full screen. Inside the editor, Esc already means "leave the
    // editor" (so a keyboard is never trapped there), so that comes first and
    // a second Esc leaves full screen; an open export menu also closes first.
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !ide.classList.contains('is-full')) return;
      if (e.target && e.target.closest && e.target.closest('.CodeMirror')) return;
      const menu = $('sandbox-export-panel');
      if (menu && !menu.hidden) return;
      setFull(false);
      fullBtn?.focus();
    });

    if (window.ResizeObserver) {
      const wrap = $('sandbox-editor-wrap');
      if (wrap) new ResizeObserver(refreshEditor).observe(wrap);
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (!document.body.classList.contains('page-sandbox')) return;

    waitForEditor(40);
    loadProjects();
    setupToolbarIcons();
    setupLayoutControls();

    $('new-project-btn')?.addEventListener('click', createNewProject);
    $('save-btn')?.addEventListener('click', () => saveCurrentProject(true));
    $('delete-btn')?.addEventListener('click', deleteCurrentProject);
    $('run-btn')?.addEventListener('click', runCode);
    $('clear-output-btn')?.addEventListener('click', clearOutput);
    document.querySelectorAll('[data-example]').forEach((btn) => {
      btn.addEventListener('click', () => loadExample(btn.getAttribute('data-example')));
    });

    // Every menu item closes the menu and hands focus back to the trigger
    // before doing its work, so a prompt() or print dialog never steals focus
    // from an item that is about to be hidden.
    const exportActions = {
      'export-copy-btn': saveAsNewProject,
      'export-py-btn': downloadPython,
      'export-ipynb-btn': downloadNotebook,
      'export-txt-btn': downloadText,
      'export-pdf-btn': exportPdf,
    };
    Object.keys(exportActions).forEach((id) => {
      $(id)?.addEventListener('click', () => {
        closeExportMenu(true);
        exportActions[id]();
      });
    });

    if (window.Pyodide && typeof window.Pyodide.scheduleWarmup === 'function') {
      window.Pyodide.scheduleWarmup();
      if (window.Pyodide.attachBootPanel) {
        const output = $('output-content');
        if (output) window.Pyodide.attachBootPanel(output);
      }
    }
  });
})();
