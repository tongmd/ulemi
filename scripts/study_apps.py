"""Build standalone Ulemi study apps from verified workbench packages."""
import base64
import json
import re


def _section(source, start, end, replacement):
    """Fail the build if a package changes a ported section."""
    left = source.index(start)
    return source[:left] + replacement + source[source.index(end, left + len(start)):]


# Ulemi records are strings. Keep small documents directly readable and split
# large ones on Unicode boundaries, accounting for JSON escapes on the wire.
_STORAGE = r'''
const records = {
  count(key) {
    const value = localStorage.getItem(key);
    return /^parts:\d{1,4}$/.test(value) ? Number(value.slice(6)) : 0;
  },
  getItem(key) {
    const n = this.count(key);
    if (!n) return localStorage.getItem(key);
    let text = "";
    for (let i = 0; i < n; i++) {
      const part = localStorage.getItem(key + "/" + i);
      if (part === null) throw Error("Incomplete record");
      text += part;
    }
    return text;
  },
  setItem(key, text) {
    const old = this.count(key);
    let n = 0;
    if (new TextEncoder().encode(JSON.stringify(text)).length > 119000) {
      for (let i = 0; i < text.length;) {
        let end = i + 19000;
        if (/[\uD800-\uDBFF]/.test(text.charAt(end-1))) --end;
        const part = text.slice(i, end), id = key + "/" + n++;
        if (localStorage.getItem(id) !== part) localStorage.setItem(id, part);
        i = end;
      }
      text = "parts:" + n;
    }
    if (localStorage.getItem(key) !== text) localStorage.setItem(key, text);
    for (let i = n; i < old; i++) localStorage.removeItem(key + "/" + i);
  }
};
'''

# The sandbox disallows downloads and popups. Keep exports available as
# selectable text or an image the user can copy from the browser.
_PREVIEW = '''
async function previewFile(value, name) {
  const dlg = document.createElement("dialog");
  const close = document.createElement("button");
  close.textContent = "×";
  close.onclick = () => dlg.close();
  dlg.append(close, " ", name, document.createElement("br"));
  const image = value instanceof Blob && value.type.startsWith("image/");
  const item = document.createElement(image ? "img" : "textarea");
  if (image) {
    item.src = URL.createObjectURL(value);
    item.alt = name;
  } else {
    item.readOnly = true;
    item.rows = 14;
    item.cols = 58;
    item.value = typeof value === "string" ? value : await value.text();
  }
  dlg.onclose = () => {
    if (image) URL.revokeObjectURL(item.src);
    dlg.remove();
  };
  dlg.append(item);
  document.body.append(dlg);
  dlg.showModal();
  if (!image) item.select();
}
'''


def _flashcards(read):
    js = read('app.js').replace('localStorage.', 'records.')
    bank = {path: json.loads(read(path)) for path in ('data/decks.json', 'data/docs.json')}
    js = _section(js, '  function fetchJSON(', '  /* decks.json',
                  '  async function fetchJSON(path) { return '
                  + json.dumps(bank, ensure_ascii=False, separators=(',', ':')) + '[path]; }\n')
    js = _section(js, '    var blob = new Blob([JSON.stringify(data)]', '    toast(lazyT("toast.exported"))',
                  '    previewFile(JSON.stringify(data), "kaoyan-backup-" + todayStr() + ".json");\n')
    return js.replace('var inAppFrame = window.parent !== window;', 'var inAppFrame = false;')


def _perler_exports(js):
    js = _section(js, '  function download(blob, name)', '  /* ---------------- PNG',
                  '''  const download = previewFile;
  async function deliver(blob, name) {
    await previewFile(blob, name);
    return {mode: "download", name};
  }
''')
    return _section(js, '  async function exportPrint(', '  PS.exporters =',
                    '''  async function exportPrint(pattern) {
    await previewFile(buildPrintHtml(pattern), slug(pattern) + "-print.html");
    return "download";
  }
''')


def _reading(read):
    library = '''
const rowKey = (store, id) => store + ":" + id;
async function get(store, id) {
  const row = JSON.parse(records.getItem(rowKey(store, id)));
  if (row?.cover) row.cover.bytes = Uint8Array.from(atob(row.cover.bytes), ch => ch.charCodeAt(0));
  return row;
}
async function all(store) {
  const prefix = store + ":";
  return Promise.all(Object.keys(localStorage)
    .filter(k => k.startsWith(prefix) && !k.includes("/"))
    .map(k => get(store, k.slice(prefix.length))));
}
async function save(store, row) {
  if (row.cover) {
    const bytes = row.cover.bytes;
    let data = "";
    for (let i = 0; i < bytes.length; i += 16384)
      data += String.fromCharCode(...bytes.subarray(i, i + 16384));
    row = {...row, cover: {type:row.cover.type, bytes:btoa(data)}};
  }
  records.setItem(rowKey(store, row.id), JSON.stringify(row));
}
async function remove(store, id) {
  const key = rowKey(store, id);
  for (let n = records.count(key); n; --n) localStorage.removeItem(key + "/" + (n-1));
  localStorage.removeItem(key);
}
'''
    js = library + '\n'.join(read(path) for path in ('strings.js', 'import.js', 'bookshelf.js', 'app.js'))
    js = re.sub(r'^import .*?;$|^export ', '', js, flags=re.M)
    # Focus on an explicit book open only. Automatic focus on resume is
    # blocked in a sandbox without user activation.
    js = js.replace('$("page").focus(', 'if (navigator.userActivation?.isActive) $("page").focus(')
    return _section(js, '  const url = URL.createObjectURL(\n    new Blob([text.join', '};\nasync function start()',
                    r'''  previewFile(text.join("\n\n"), book.title + " - " + S.notes + ".md");
''')


def _english(js):
    js = js.replace('  var API = { base: "../api" };', '')
    js = _section(js, '  function api(path, opts)', '  /** A handler refusal', r'''
  async function api(path, opts) {
    if (path === "/settings") return {online:false, hosts:[]};
    if (path === "/press/import-text") {
      const {text, title, url, source} = opts.body;
      const paragraphs = text.split(/\r?\n\s*\r?\n/).map(p => p.replace(/\s+/g," ").trim()).filter(Boolean);
      const ts = Date.now();
      return {item:{id:String(ts), paragraphs, title, url, source, ts, date:new Date(ts).toISOString()}};
    }
    if (path !== "/data") throw Error("Unknown operation");
    const key = "english-workbench:data";
    if (!opts) return JSON.parse(records.getItem(key)) || {};
    const savedAt = Date.now();
    records.setItem(key, JSON.stringify({data:opts.body.data, savedAt}));
    return {savedAt};
  }
''')
    js = _section(js, '    var cNet = ', '    var c6 = ', '')
    js = _section(js, '  /** The daily-press switch', '  /** The import card', '')
    js = _section(js, '  VIEWS.press = ', '    /* ---- imported:', '  VIEWS.press = function (host) {\n')
    js = _section(js, '    /* ---- the feed list', '  VIEWS.pressitem = ',
                  '    host.appendChild(importCard());\n  };\n')
    js = _section(js, '  function download(name, text, type)', '  /* ---------------------------------------------------------------- boot',
                  '  function download(name, text) { previewFile(text, name); }\n')
    js = _section(js, '      // Voices the browser runs', '      var pref = pool.filter',
                  '      pool = pool.filter(v => v.localService);\n')
    js = js.replace('if (v) u.voice = v;', 'if (!v) return toast(tx("tts.unsupported")); u.voice = v;')
    js = js.replace('window.open(u, "_blank", "noopener,noreferrer")', 'previewFile(u, "URL")')
    return '''document.addEventListener("click", e => {
  const link = e.target.closest('a[href]');
  if (link && /^https?:/i.test(link.getAttribute("href"))) {
    e.preventDefault();
    previewFile(link.href, "URL");
  }
}, true);
''' + js


def convert(name, files):
    folder = {'kaoyan-flashcards': 'kaoyan-flashcards', 'perler-studio': 'perler-studio',
              'reading-desk': 'reading', 'english-workbench': 'english'}[name]
    root = 'workbenches/' + folder + '/ui/'

    def read(path):
        key = path[1:] if path.startswith('/') else root + path
        return files[key].decode('utf-8')

    scripts = [_STORAGE, _PREVIEW]

    def script(m):
        path = m[1].split('?')[0]
        if path in ('storage-bridge.js', 'assets/js/host.js'):
            return ''
        if name == 'reading-desk':
            js = _reading(read)
        elif name == 'kaoyan-flashcards' and path == 'app.js':
            js = _flashcards(read)
        elif name == 'english-workbench' and path == 'app.js':
            js = _english(read(path))
        elif path == 'assets/js/exporters.js':
            js = _perler_exports(read(path))
        else:
            js = read(path)
            if path == 'assets/js/app.js':
                js = js.replace('localStorage.', 'records.')
        scripts.append(js)
        return ''

    html = re.sub(r'<script [^>]*src="([^"]+)"[^>]*></script>', script, read('index.html'))
    html = re.sub(r'<link rel="stylesheet" href="([^"?]+)[^"]*"\s*/>',
                  lambda m: '<style>' + read(m[1]) + '</style>', html)
    html = html.replace('"icon.svg"', '"data:image/svg+xml;base64,' +
                        base64.b64encode(files[root + 'icon.svg']).decode() + '"')
    code = '\n;\n'.join(scripts).replace('</script', r'<\/script')
    html = html.replace('</body>', '<script>\n' + code + '\n</script></body>')
    if len(html.encode()) > 400_000 or re.search(r'<script [^>]*src=|<link rel="stylesheet"|\bfetch\(', html):
        raise ValueError('Unexpected size or dependency in ' + name)
    return html
