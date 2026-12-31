import { redditSettings } from "../../../../shared/reddit-settings.ts";
import { changesOf, getAt, SECTIONS } from "./fields.js";

// Settings drawn the same in other apps, by the `component` of a field.
const COMPONENTS = { reddit: redditSettings };

/** Calls a command of backend.js; rejects with its error. */
async function invoke(command, args) {
  const reply = await window.backend.invoke(command, args);
  if ("error" in reply) throw new Error(reply.error);
  return reply.value;
}

const h = (tag, props, ...children) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children.filter((c) => c != null && c !== false));
  return el;
};

// ------------------------------------------------------------ ribbon

const tabs = document.querySelectorAll("nav button");
for (const tab of tabs) {
  tab.onclick = () => {
    for (const t of tabs) {
      t.ariaCurrent = t === tab ? "page" : null;
      document.getElementById(t.dataset.page).hidden = t !== tab;
    }
    scrollTo(0, 0);
  };
}

// ------------------------------------------------------------ apps

const cards = new Map();
const newer = (a, b) => a.localeCompare(b, "en", { numeric: true }) > 0;

// `fixed`: this launcher runs from source, so it has nothing to update.
function card({ id, name, about, self, fixed }) {
  const version = h("p", { className: "version" });
  const message = h("p", { role: "status" });
  const progress = h("progress", { max: 1, hidden: true, ariaLabel: `Downloading ${name}` });
  const install = h("button", { hidden: true });
  const open = h("button", { textContent: "Open", hidden: true });
  const c = { id, busy: false, installed: null, latest: undefined, progress };

  const say = (text, error = false) => {
    message.textContent = text;
    message.className = error ? "error" : "hint";
  };
  c.show = () => {
    const { installed, latest } = c;
    const update = installed && latest && (!installed.version || newer(latest, installed.version));
    version.textContent = [
      fixed ? `Running from source: ${installed.version}` : installed ? `Installed: ${installed.version ?? "open it once to see the version"}` : "Not installed",
      latest && `Latest: ${latest}`,
    ].filter(Boolean).join(" · ");
    install.hidden = fixed || !latest || (installed && !update);
    install.textContent = installed ? `Update to ${latest}` : "Install";
    install.className = "primary";
    open.hidden = !installed || self;
    install.disabled = open.disabled = c.busy;
  };
  c.check = async () => {
    if (c.busy) return;
    say("Checking for updates…");
    try {
      c.latest = await invoke("latest", { id });
      say(c.latest ? "" : "No release for this system yet");
    } catch (e) {
      say(`Couldn't check for updates: ${e.message}`, true);
    }
    c.show();
  };
  install.onclick = async () => {
    if (self && Object.keys(collect()).length) return say("Save your changes in Settings first: updating restarts the launcher.", true);
    c.busy = true;
    c.show();
    say("Downloading…");
    progress.removeAttribute("value");
    progress.hidden = false;
    let error;
    // When the launcher updates itself, it closes before this ends.
    await invoke("install", { id }).catch((e) => (error = e));
    progress.hidden = true;
    c.busy = false;
    await refreshApps();
    if (error) say(error.message, true);
    else say(self ? "Restarting…" : "Installed. If the app is open, restart it.");
  };
  open.onclick = () => invoke("open", { id }).then(() => say(""), (e) => say(`Couldn't open it: ${e.message}`, true));

  c.el = h("section", { className: "card" }, h("img", { src: new URL(`./icons/${id}.png`, import.meta.url).href, alt: "" }), h("div", {}, h("h2", { textContent: name }), h("p", { className: "hint", textContent: fixed ? `${about}. Only an installed copy can update itself.` : self ? `${about}. Updating restarts it.` : about }), version, progress, message), h("div", { className: "buttons" }, install, open));
  return c;
}

window.backend.onProgress((id, value) => {
  const { progress } = cards.get(id);
  progress.value = value;
});

async function refreshApps() {
  for (const app of await invoke("apps")) {
    if (!cards.has(app.id)) {
      cards.set(app.id, card(app));
      document.querySelector("#apps").append(cards.get(app.id).el);
    }
    const c = cards.get(app.id);
    c.installed = app.installed;
    c.show();
  }
}

const checkAll = () => Promise.all([...cards.values()].map((c) => c.check()));
document.querySelector("#check").onclick = checkAll;

// ------------------------------------------------------------ settings

const form = document.querySelector("#settings form");
let saved = {};
let inputs = [];
const collect = () => changesOf(saved, SECTIONS.map(({ fields }, i) => ({ fields, values: inputs[i].map((read) => read()) })));

/** A field's row, and what reads its value (undefined while it isn't set). */
function field(f) {
  const value = getAt(saved, f.path) ?? f.initial;
  if (f.component) {
    const { el, value: read } = COMPONENTS[f.component](value ?? "");
    return { row: el, read };
  }
  let input;
  let read;
  if (f.options) {
    const options = { ...f.options };
    // A value not in the list, like a full model id, is kept as its own option.
    if (value !== undefined) options[value] ??= value;
    input = h("select", {}, ...(value === undefined ? [h("option", { textContent: "Not set", value: "-unset" })] : []), ...Object.entries(options).map(([v, textContent]) => h("option", { value: v, textContent })));
    input.value = value ?? "-unset";
    read = () => (input.value === "-unset" ? undefined : input.value);
  } else {
    input = h("input", { type: f.secret ? "password" : "text", value: value ?? "", placeholder: f.placeholder ?? "", spellcheck: false, autocomplete: "off" });
    read = () => input.value.trim();
  }
  const link = f.link && h("a", { href: f.link, target: "_blank", textContent: f.link.replace("https://", "") });
  const row = h("div", { className: "field", hidden: !!f.hidden }, h("label", {}, h("span", { textContent: f.label }), input), f.hint && h("p", { className: "hint", textContent: f.hint }), link && h("p", { className: "hint" }, "Get it at ", link));
  return { row, read };
}

const result = h("p", { role: "status" });
const save = h("button", { className: "primary", textContent: "Save", type: "submit" });
const updateSave = () => (save.disabled = !Object.keys(collect()).length);

// The sidebar: a button for each section, in its group, which can be collapsed.
let current = 0;
const links = SECTIONS.map((s, i) => h("button", { textContent: s.title, onclick: () => showSection(i) }));
document.querySelector("#settings aside").append(
  ...[...new Set(SECTIONS.map((s) => s.group))].map((group) => h("details", { open: true }, h("summary", { textContent: group }), ...links.filter((_, i) => SECTIONS[i].group === group))),
);

/** Shows one section. The others stay in the form, with their unsaved edits. */
function showSection(index) {
  current = index;
  links.forEach((link, i) => (link.ariaCurrent = i === index ? "page" : null));
  form.querySelectorAll("section").forEach((el, i) => (el.hidden = i !== index));
  scrollTo(0, 0);
}

function showSettings() {
  inputs = [];
  const body = SECTIONS.map((s) => {
    const rows = s.fields.map(field);
    inputs.push(rows.map((r) => r.read));
    return h("section", {}, h("h2", { textContent: s.title }), s.hint && h("p", { className: "hint", textContent: s.hint }), ...rows.map((r) => r.row));
  });
  form.replaceChildren(...body, h("footer", {}, result, save));
  showSection(current);
  updateSave();
}

function sayResult(text, error = false) {
  result.textContent = text;
  result.className = error ? "error" : "hint";
}

/** Shows the file's settings, unless there are edits to save. */
async function refreshSettings() {
  if (inputs.length && Object.keys(collect()).length) return;
  const now = await invoke("settings");
  if (inputs.length && JSON.stringify(now) === JSON.stringify(saved)) return;
  saved = now;
  showSettings();
}

form.oninput = () => {
  sayResult("");
  updateSave();
};
form.onsubmit = async (ev) => {
  ev.preventDefault();
  try {
    await invoke("save_settings", { changes: collect() });
    saved = await invoke("settings");
    showSettings();
    sayResult("Saved. Restart open apps to use the changes.");
  } catch (e) {
    sayResult(e.message, true);
  }
};

// ------------------------------------------------------------ start

async function refresh() {
  const appsError = document.querySelector("#apps-error");
  try {
    await refreshApps();
    appsError.textContent = "";
  } catch (e) {
    appsError.textContent = e.message;
  }
  try {
    await refreshSettings();
  } catch (e) {
    if (!inputs.length) form.replaceChildren(result);
    sayResult(e.message, true);
  }
}

// The apps may have changed the settings or updated themselves meanwhile.
window.addEventListener("focus", refresh);
await refresh();
checkAll();
