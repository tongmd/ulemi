"""Build self-contained Ulemi documents from published desk packages."""

import base64
import json
import re

SUPPORTED = ("action-minutes", "fridge-keeper", "daily-draw", "study-map", "tabletop-desk")


def _replace(source, start, end, text):
    """Require both known source boundaries so a package change fails visibly."""
    a = source.index(start)
    b = source.index(end, a + len(start))
    return source[:a] + text + source[b:]


def _plain(js):
    js = re.sub(r'^import\s*\{[^}]*\}\s*from\s*"[^"]+";\s*', "", js, flags=re.M)
    return re.sub(r"^export ", "", js, flags=re.M)


# Ulemi stores localStorage values as separate records. Keep small documents in
# one JSON value. Publish changed blocks before their index for larger imports.
_STORAGE = r"""
const storage = window.localStorage;
const uid = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), x => x.toString(16).padStart(8,"0")).join("");
function readJSON(key, fallback) {
  const value = JSON.parse(storage.getItem(key));
  if (!value?.blocks) return value ?? fallback;
  return JSON.parse(value.blocks.map(k => {
    const block = storage.getItem(k);
    if (block === null) throw Error("Incomplete data");
    return block;
  }).join(""));
}
function writeJSON(key, value) {
  let body = JSON.stringify(value);
  const current = storage.getItem(key);
  if (current === body) return;
  const old = JSON.parse(current)?.blocks ?? [], blocks = [];
  if (body.length > 42000) {
    for (let start = 0; start < body.length;) {
      let end = Math.min(start + 42000, body.length);
      if (/[\uD800-\uDBFF]/.test(body[end-1])) end--;
      const chunk = body.slice(start,end), previous = old[blocks.length];
      if (previous && storage.getItem(previous) === chunk) blocks.push(previous);
      else {
        const id = "block:" + uid();
        storage.setItem(id,chunk);
        blocks.push(id);
      }
      start = end;
    }
    body = JSON.stringify({blocks});
  }
  if (body !== current) storage.setItem(key,body);
  for (const k of old) if (!blocks.includes(k)) storage.removeItem(k);
}
function showExport(title, value, close) {
  const dialog = document.createElement("dialog");
  dialog.className = "confirm";
  const label = document.createElement("h2");
  label.textContent = title;
  const input = document.createElement("textarea");
  input.value = value;
  input.readOnly = true;
  input.rows = 12;
  input.setAttribute("aria-label",title);
  input.onfocus = () => input.select();
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = close;
  button.onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  dialog.append(label,input,button);
  document.body.append(dialog);
  dialog.showModal();
  input.select();
}
"""

_DESK = r"""
  function load() {
    if (busy) return;
    try {
      const next = readJSON("data", {revision: 0, state: initial});
      if (!saved || next.revision !== saved.revision) {
        saved = next;
        draw();
      }
      status.replaceChildren();
    } catch {
      status.replaceChildren(messages.network, button(t("Retry", "重试"), load));
    }
  }
  async function send(action, clearForm) {
    if (busy || !saved) return false;
    busy = true;
    try {
      const latest = readJSON("data",{revision:0,state:initial});
      if (saved.revision !== latest.revision) {
        saved = latest;
        draw();
        status.textContent = messages.conflict;
        return false;
      }
      const state = structuredClone(latest.state);
      change(state,action);
      const next = {revision: latest.revision + 1,state};
      writeJSON("data",next);
      saved = next;
      draw(clearForm);
      status.replaceChildren();
      return true;
    } catch (error) {
      status.textContent = messages[error.message] || messages.network;
      return false;
    } finally {
      busy = false;
    }
  }
  window.addEventListener("storage", event => { if (event.key === "data") load(); });
"""


def _desk(name, src):
    # These releases place the entire reducer after the type declarations.
    index = src("index.ts")
    if name == "tabletop-desk":
        # This package declares its initial state separately.
        initial, change = index.split("const empty: Table = ", 1)[1].split(
            ";\n\nexport default workbench(empty,", 1)
        reducer = initial + "," + change.replace("a.id as number", "a.id")
    else:
        reducer = index.split("export default workbench<", 1)[1].split(">(", 1)[1]
    args = reducer.rstrip().removesuffix(");").replace("]!", "]")
    validators = src("desk-kit.ts").split("export function workbench", 1)[0]
    validators = "function requireValue(" + validators.split("export function requireValue(", 1)[1]
    validators = re.sub(r": (?:unknown|number|string|asserts condition)\b", "", validators)
    kit = _plain(src("ui/desk-kit.js"))
    kit = _replace(kit, "  async function load()", "  void load();", _DESK)
    # The host permits scripts but blocks native form submission. Invoke the
    # package's handler after checking the same browser input constraints.
    kit = kit.replace('type: "submit"', 'type: "button"')
    kit = kit.replace("  form.onsubmit = (e) => {", """
  const submit = form.lastElementChild;
  form.onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing && e.target.tagName === "INPUT") {
      e.preventDefault();
      submit.click();
    }
  };
  submit.onclick = (e) => {
    if (!form.reportValidity()) return;""")
    kit = kit.replace("  let loading = false;", "")
    kit = kit.replace("Couldn’t reach the workbench. Try again.", "Could not load or save this record.")
    kit = kit.replace("未能连接工作台，请重试。", "无法读取或保存这条记录。")
    kit = kit.replace("dateLabel.textContent = displayDay(today());", """
    dateLabel.textContent = displayDay(today());
    window.ulemi?.setContext?.({title,revision:saved.revision,visible:screen.innerText.slice(0,2400)});
    """)
    app = _plain(src("ui/app.js"))
    extra = ""
    if name == "daily-draw":
        extra = _plain(src("prompts.ts")).replace("] as const;", "];")
    elif name == "action-minutes":
        extra = _plain(src("ui/follow-up.js"))
        app = _replace(app, "  const exportText =", "  const controls =", """
  const exportText = () => showExport(t("Copy minutes", "复制纪要"), summary(), t("Close", "关闭"));
""")
    return "\n".join((_plain(validators), extra, "const [initial, change] = [" + args + "];", kit, app))


_STUDIES = r"""
function sourceLink() { return null; }
function library() {
  const key = id => "study:" + id;
  return {
    all() {
      const rows = [];
      for (let i=0; i<storage.length; i++) {
        const k = storage.key(i);
        if (k?.startsWith("study:")) rows.push(readJSON(k));
      }
      return rows;
    },
    save(s) { writeJSON(key(s.id),s); },
    drop(id) {
      const k = key(id);
      const blocks = JSON.parse(storage.getItem(k))?.blocks ?? [];
      storage.removeItem(k);
      for (const block of blocks) storage.removeItem(block);
    }
  };
}
const working = new WeakSet();
function context(s,id) {
  const n = graph.nodes.find(n => n.id === id);
  window.ulemi?.setContext?.({title:s.title, mode:s.mode || "outline",
    selected:n ? [n.label.slice(0,300)] : [],path:n?.path,line:n?.start});
}
function boundedSamples(files) {
  const samples = excerpts(files);
  const utf8 = new TextEncoder();
  while (samples.length && utf8.encode(JSON.stringify(samples)).length > 15000) {
    let longest = samples[0];
    for (const s of samples) if (s.lines.length > longest.lines.length) longest = s;
    longest.lines.pop();
    if (!longest.lines.length) samples.splice(samples.indexOf(longest),1);
  }
  return samples;
}
async function startAgent(samples) {
  const s = study;
  closeDialog();
  if (working.has(s)) return;
  working.add(s);
  $("ai").disabled = true;
  status(w.working);
  try {
    if (!samples.length) throw Error("invalidMap");
    const answer = await window.ulemi.ai(message(lang), {samples});
    const next = readAgentGraph(answer, samples);
    if (!studies.includes(s) && study !== s) return;
    s.ai = next;
    s.aiLang = lang;
    s.mode = "ai";
    if (study === s) show(s);
    if (await keep(s) && study === s) status(w.done);
  } catch (error) {
    if (study === s) status(error.message === "invalidMap" || error instanceof SyntaxError ? w.invalidMap : w.error);
  } finally {
    working.delete(s);
    if (study === s) $("ai").disabled = false;
  }
}
"""


def _words(src):
    words = _plain(src("ui/words.js"))
    words = re.sub(
        r'^    (?:repo|github|fetch|network|original|unsupported|openTab|limitedTree|repoHelp):\s*"[^"]*",\n',
        "", words, flags=re.M,
    )
    changes = {
        "Choose a folder, text files or a public GitHub repository.":
            "Choose files or a folder. Included source text is saved in your Ulemi workspace.",
        "选择本地文件夹、文本文件，或导入公开 GitHub 仓库。": "选择本地文件或文件夹。导入的原文会保存在你的 Ulemi 工作区。",
        "Explain with your Agent": "Explain with Ulemi",
        "this Agent’s configured model": "the configured model",
        "the Agent’s chat model": "the configured model",
        "让 Agent 讲解材料": "使用 Ulemi 讲解材料",
        "此 Agent 配置的模型": "已配置的模型",
        "Agent 的对话模型": "模型设置",
        "This browser could not save": "Ulemi could not save",
        "浏览器未能保存": "Ulemi 未能保存",
        "this browser": "this workspace",
        "此浏览器": "此工作区",
        "Download HTML": "Copy HTML",
        "下载 HTML": "复制 HTML",
        "下载后可离线查看": "复制并另存为 .html 文件后可离线查看",
    }
    for old, new in changes.items():
        words = words.replace(old, new)
    return words


def _study(src):
    words = _words(src)
    inputs = _replace(
        _plain(src("ui/inputs.js")), "async function githubFiles(", "function sample(", "",
    ).replace("crypto.randomUUID()", "uid()")
    # Preserve the package's source citation instructions and graph validator.
    prompt = src("index.ts").split("function message(", 1)[1].split("export default", 1)[0]
    prompt = "function message(lang)" + prompt[prompt.index(" {"):]
    prompt = prompt.replace("JSON.stringify(data)", '"The numbered source excerpts are in context.samples."')
    app = _plain(src("ui/app.js"))
    app = app.replace('function closeDialog() {', """
$("dismiss").type = "button";
$("dismiss").onclick = closeDialog;
function closeDialog() {""")
    app = _replace(app, "  const label = node(\"label\", w.github)", "  if (!study.id.startsWith", "")
    app = _replace(app, "async function request(", "async function exportStudy()", "")
    app = _replace(app, "  $(\"ai\").disabled = !!s.job;", "\n}", """
  context(s,view.selected());
  $("ai").hidden = typeof window.ulemi?.ai !== "function";
  $("ai").disabled = working.has(s);""")
    app = app.replace("s.selection = {", "context(s,id);\n      s.selection = {")
    app = app.replace("await shelf.save(s);", "await shelf.save(s);\n    return true;")
    app = app.replace("excerpts(study.files)", "boundedSamples(study.files)")
    app = app.replace("  const e = ++epoch;", "  ++epoch;")
    app = app.replace('node("small", w.types), node("hr", null, "divider")', 'node("small", w.types)')
    app = app.replace("if (s.files.length < s.total || s.truncated)", "if (s.files.length < s.total)")
    app = app.replace('(s.truncated ? w.limitedTree + " " : "") + w.limited', "w.limited")
    # Reuse the original offline export document and its data escaping. The
    # sandbox has no downloads permission, so expose the HTML for copying.
    app = _replace(app, '          const css = await', '          const safe =', r"""
          const css = document.querySelector("style[data-study]").textContent,
            viewer = overviewLayout.toString() + "\n" + mountReader.toString(),
            strings = """ + json.dumps(words, ensure_ascii=False) + ";\n")
    app = _replace(app, "          const url = URL.createObjectURL(", "        } catch {", """
          closeDialog();
          showExport(w.save,html,w.close);
""")
    return "\n".join((words, _plain(src("ui/model.js")), inputs, _plain(src("ui/viewer.js")),
                      prompt, _STUDIES, app))


def convert(name, files) -> str:
    """Convert a trusted release in memory. Paths are relative to its package/ directory."""
    if name not in SUPPORTED:
        raise ValueError(f"Unsupported desk app: {name}")
    root = f"workbenches/{name}/"

    def src(path):
        return files[root + path].decode("utf-8")

    def style(match):
        path = match.group(1).removeprefix("./")
        css = (files["workbench-ui.css"].decode("utf-8")
               if path == "/workbench-ui.css" else src("ui/" + path))
        tag = "<style data-study>" if name == "study-map" else "<style>"
        return tag + css + "</style>"

    html = re.sub(r'<link rel="stylesheet" href="([^"]+)" />', style, src("ui/index.html"))
    html = re.sub(r'<script type="module" src="(?:\./)?app.js"></script>', "", html)
    code = _study(src) if name == "study-map" else _desk(name, src)
    for icon in ("icon.svg", "slip-mark.svg"):
        path = root + "ui/" + icon
        if path in files:
            uri = "data:image/svg+xml;base64," + base64.b64encode(files[path]).decode("ascii")
            html = html.replace('"' + icon + '"', '"' + uri + '"')
            code = code.replace('"./' + icon + '"', '"' + uri + '"')
    if re.search(r'\bfetch\s*\(|^import\s|^export\s|indexedDB|PenguinHarness', code, re.M):
        raise ValueError(f"Unresolved dependency for {name}")
    code = re.sub(r"</script", r"<\\/script", code, flags=re.I)
    script = '<script>\n(async () => {\n"use strict";\n' + _STORAGE + code + '\n})();\n</script>'
    return html.replace("</body>", script + "\n</body>", 1)
