// Default categories and boxes.
// label  = what the box shows
// output = what goes into the output text.
//          Put {value} in the output to get a small text field on that box
//          (e.g. "${value} Copay" -> "$25 Copay").
// choices = optional list; turns the {value} field into a dropdown.
const WCC_BOX = { label: "WCC", output: "WCC {value}", choices: ["12", "18", "24"] };
const DEFAULT_CATEGORIES = [
  { name: "Demographics", boxes: ["Photo", "SSN", "Address", "Email", "Religion", "Race/Ethnicity", "Contacts"] },
  { name: "Guarantor", boxes: ["Insurance", "SelfpayForm", "Employment"] },
  { name: "Documentation", boxes: ["Insurance Card", "NSA", "Patient Rights & Privacy", "Verbal", "ID/DL"] },
  { name: "Additional", boxes: [{ label: "Copay", output: "${value} Copay" }, "MSPQ", "TextMsgConsent", WCC_BOX] },
];
const CUSTOM = "Custom";
const STORE_KEY = "categories_v2";

const listEl = document.getElementById("list");
const noteEl = document.getElementById("note");
const initialsEl = document.getElementById("initials");
const previewEl = document.getElementById("preview");
const statusEl = document.getElementById("status");
const newLabelEl = document.getElementById("new-label");
const newOutputEl = document.getElementById("new-output");
const hiddenBtn = document.getElementById("hidden-btn");
const hiddenMenu = document.getElementById("hidden-menu");

// ---------- storage ----------
function load(key, fallback) {
  let raw = null;
  try { raw = localStorage.getItem(key); } catch { return fallback; }
  if (raw === null) return fallback;
  try { return JSON.parse(raw); } catch { return raw; } // older plain-text values
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

let nextId = 1;
function makeBox(b) {
  const box = typeof b === "string" ? { label: b, output: b } : { ...b };
  box.id = nextId++;
  return box;
}
function defaults() {
  return DEFAULT_CATEGORIES.map((c) => ({ name: c.name, boxes: c.boxes.map(makeBox) }));
}

let categories = load(STORE_KEY, null);
if (!Array.isArray(categories)) categories = defaults();
categories.forEach((c) => c.boxes.forEach((b) => (nextId = Math.max(nextId, b.id + 1))));

// One-time upgrades for saved lists, so new default boxes show up
// without wiping the user's own edits.
const DEFAULTS_VERSION = 3;
if (load("defaults_version", 1) < 3) {
  const cat = (name) => categories.find((c) => c.name === name);
  const take = (c, label) => {
    const i = c ? c.boxes.findIndex((b) => b.label === label) : -1;
    return i === -1 ? null : c.boxes.splice(i, 1)[0];
  };
  const demo = cat("Demographics");
  const extra = cat("Additional");
  // Photo goes at the top of Demographics
  if (demo) demo.boxes.unshift(take(demo, "Photo") || makeBox("Photo"));
  // WCC lives at the end of Additional (moved out of Demographics if it was there)
  const wcc = take(demo, "WCC") || take(extra, "WCC") || makeBox(WCC_BOX);
  if (extra) extra.boxes.push(wcc);
  save(STORE_KEY, categories);
}
save("defaults_version", DEFAULTS_VERSION);
try { localStorage.removeItem("boxes"); } catch {} // old flat list from v1

const saveAll = () => save(STORE_KEY, categories);

let checked = new Set();   // ids of checked boxes
let values = {};           // id -> typed value for {value} boxes
let editing = -1;          // id of box being edited

initialsEl.value = load("initials", "");
let initialsSide = load("initials_side", "back"); // "front" or "back"
const sideFrontEl = document.getElementById("side-front");
const sideBackEl = document.getElementById("side-back");

// ---------- helpers ----------
const hasValue = (box) => box.output.includes("{value}");

function boxOutput(box) {
  if (!hasValue(box)) return box.output;
  const v = (values[box.id] || "").trim();
  return v
    ? box.output.replaceAll("{value}", v)
    : box.output.replace(/\$?\{value\}/g, "").replace(/\s+/g, " ").trim();
}

function icon(name, alt) {
  return `<img class="icon" src="assets/${name}.png" alt="${alt}">`;
}

function findBox(id) {
  for (const c of categories) {
    const i = c.boxes.findIndex((b) => b.id === id);
    if (i !== -1) return { cat: c, i, box: c.boxes[i] };
  }
  return null;
}

// ---------- render ----------
function render() {
  listEl.innerHTML = "";
  categories.forEach((cat) => {
    const shown = cat.boxes.filter((b) => !b.hidden);
    if (shown.length === 0) return; // hide empty categories (e.g. Custom)
    const preset = cat.name !== CUSTOM;
    const section = document.createElement("section");
    section.className = cat.name === CUSTOM ? "category custom" : "category";
    section.innerHTML = `<h2></h2><ul></ul>`;
    section.querySelector("h2").textContent = cat.name;
    const ul = section.querySelector("ul");
    shown.forEach((box) => ul.appendChild(renderBox(box, preset)));
    listEl.appendChild(section);
  });
  renderHidden();
  update();
}

// "⋯" menu (top right) listing hidden preset boxes; clicking one unhides it
function renderHidden() {
  const hidden = [];
  categories.forEach((c) => c.boxes.forEach((b) => { if (b.hidden) hidden.push({ c, b }); }));
  hiddenBtn.classList.toggle("has-hidden", hidden.length > 0);
  hiddenBtn.title = hidden.length ? `Hidden items (${hidden.length})` : "No hidden items";
  hiddenMenu.innerHTML = `<div class="menu-title">Hidden (${hidden.length})</div>`;
  if (hidden.length === 0) {
    hiddenMenu.insertAdjacentHTML("beforeend", `<div class="menu-empty">Nothing hidden</div>`);
  }
  hidden.forEach(({ c, b }) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "menu-item";
    item.title = "Unhide";
    item.textContent = `${b.label} (${c.name})`;
    item.onclick = () => setHidden(b.id, false);
    hiddenMenu.appendChild(item);
  });
}

function renderBox(box, preset) {
  const li = document.createElement("li");

  if (box.id === editing) {
    li.className = "editing";
    li.innerHTML = `
      <input class="edit-label" type="text" placeholder="Box label">
      <input class="edit-output" type="text" placeholder="Output text">
      <div class="row-actions">
        <button class="small icon-btn" data-act="save" title="Save">${icon("diskette", "Save")}</button>
        <button class="small secondary" data-act="cancel">Cancel</button>
      </div>`;
    li.querySelector(".edit-label").value = box.label;
    li.querySelector(".edit-output").value = box.output;
    const cancel = () => { editing = -1; render(); };
    li.querySelectorAll("input").forEach((inp) =>
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") saveEdit(box, li);
        if (e.key === "Escape") cancel();
      })
    );
    li.querySelector('[data-act="save"]').onclick = () => saveEdit(box, li);
    li.querySelector('[data-act="cancel"]').onclick = cancel;
    return li;
  }

  const shownOut = box.output.replaceAll("{value}", "…");
  li.innerHTML = `
    <label><input type="checkbox"><span class="label"></span>
      <span class="out"></span></label>
    <div class="row-actions">
      <button class="small secondary icon-btn" data-act="edit" title="Edit">${icon("pencil", "Edit")}</button>
      ${preset
        ? `<button class="small danger icon-btn" data-act="hide" title="Hide">${icon("eye", "Hide")}</button>`
        : `<button class="small danger icon-btn" data-act="remove" title="Remove">${icon("trash", "Remove")}</button>`}
    </div>
    <button type="button" class="dot-btn" title="Options" aria-label="Options">&bull;</button>`;
  li.querySelector(".label").textContent = box.label;
  li.querySelector(".out").textContent =
    !hasValue(box) && box.output !== box.label ? `→ ${shownOut}` : "";

  const cb = li.querySelector("input");
  cb.checked = checked.has(box.id);
  cb.onchange = () => { cb.checked ? checked.add(box.id) : checked.delete(box.id); update(); };

  if (hasValue(box)) {
    // small inline field for the value (e.g. copay amount, WCC months);
    // filling it in checks the box
    let v;
    if (Array.isArray(box.choices) && box.choices.length) {
      v = document.createElement("select");
      v.className = "value-input";
      v.innerHTML = `<option value="">—</option>`;
      box.choices.forEach((c) => v.add(new Option(c, c)));
    } else {
      v = document.createElement("input");
      v.type = "text";
      v.className = "value-input";
      v.placeholder = "Amount";
    }
    v.value = values[box.id] || "";
    v.oninput = () => {
      values[box.id] = v.value;
      if (v.value.trim()) { checked.add(box.id); cb.checked = true; }
      update();
    };
    li.querySelector(".label").after(v);
  }

  // the small dot reveals this row's Edit / Hide (or Remove) buttons
  li.querySelector(".dot-btn").onclick = (e) => {
    e.stopPropagation();
    const open = !li.classList.contains("show-actions");
    closeRowActions();
    li.classList.toggle("show-actions", open);
  };

  li.querySelector('[data-act="edit"]').onclick = () => {
    editing = box.id; render();
    listEl.querySelector(".edit-output")?.focus();
  };
  if (preset) li.querySelector('[data-act="hide"]').onclick = () => setHidden(box.id, true);
  else li.querySelector('[data-act="remove"]').onclick = () => removeBox(box.id);
  return li;
}

function closeRowActions() {
  listEl.querySelectorAll("li.show-actions").forEach((el) => el.classList.remove("show-actions"));
}

// ---------- box actions ----------
function saveEdit(box, li) {
  const label = li.querySelector(".edit-label").value.trim();
  const output = li.querySelector(".edit-output").value.trim();
  if (!label && !output) return;
  box.label = label || output;
  box.output = output || label;
  saveAll();
  editing = -1;
  render();
}

function setHidden(id, hide) {
  const found = findBox(id);
  if (!found) return;
  if (hide) { found.box.hidden = true; checked.delete(id); delete values[id]; }
  else delete found.box.hidden;
  saveAll();
  render();
}

function removeBox(id) {
  const found = findBox(id);
  if (!found || !confirm(`Remove "${found.box.label}"?`)) return;
  found.cat.boxes.splice(found.i, 1);
  checked.delete(id);
  delete values[id];
  saveAll();
  render();
}

function addBox() {
  const label = newLabelEl.value.trim();
  const output = newOutputEl.value.trim();
  if (!label && !output) { newLabelEl.focus(); return; }
  let custom = categories.find((c) => c.name === CUSTOM);
  if (!custom) { custom = { name: CUSTOM, boxes: [] }; categories.push(custom); }
  custom.boxes.push(makeBox({ label: label || output, output: output || label }));
  saveAll();
  newLabelEl.value = "";
  newOutputEl.value = "";
  newLabelEl.focus();
  render();
}

// ---------- output ----------
function buildOutput() {
  const parts = [];
  categories.forEach((c) =>
    c.boxes.forEach((b) => { if (checked.has(b.id) && !b.hidden) parts.push(boxOutput(b)); })
  );
  const note = noteEl.value.trim();
  if (note) parts.push(note);
  if (parts.length === 0) return "";
  const initials = initialsEl.value.trim();
  const body = parts.join(", ");
  if (!initials) return body;
  return initialsSide === "front" ? `${initials} ${body}` : `${body} ${initials}`;
}

function setSide(side) {
  initialsSide = side === "front" ? "front" : "back";
  save("initials_side", initialsSide);
  sideFrontEl.classList.toggle("active", initialsSide === "front");
  sideBackEl.classList.toggle("active", initialsSide === "back");
  sideFrontEl.setAttribute("aria-pressed", initialsSide === "front");
  sideBackEl.setAttribute("aria-pressed", initialsSide === "back");
  update();
}

function update() {
  const text = buildOutput();
  previewEl.textContent = text || "Check items to build the message...";
  previewEl.classList.toggle("empty", !text);
  statusEl.textContent = "";
}

async function copy() {
  const text = buildOutput();
  if (!text) { statusEl.textContent = "Nothing to copy yet."; return false; }
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Fallback for browsers that block the clipboard API on local files
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  return true;
}

function clearAll() {
  checked.clear();
  values = {};
  noteEl.value = "";
  render();
}

// ---------- events ----------
noteEl.addEventListener("input", update);
initialsEl.addEventListener("input", () => {
  save("initials", initialsEl.value.trim());
  update();
});

hiddenBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  hiddenMenu.hidden = !hiddenMenu.hidden;
});
hiddenMenu.addEventListener("click", (e) => e.stopPropagation());
document.addEventListener("click", (e) => {
  hiddenMenu.hidden = true;
  if (!e.target.closest?.("li.show-actions")) closeRowActions();
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") hiddenMenu.hidden = true; });

sideFrontEl.addEventListener("click", () => setSide("front"));
sideBackEl.addEventListener("click", () => setSide("back"));

document.getElementById("copy").addEventListener("click", async () => {
  if (await copy()) statusEl.textContent = "Copied to clipboard ✓";
});

document.getElementById("copy-clear").addEventListener("click", async () => {
  if (await copy()) {
    clearAll();
    statusEl.textContent = "Copied to clipboard ✓ — cleared";
  }
});

document.getElementById("reset").addEventListener("click", clearAll);

document.getElementById("add").addEventListener("click", addBox);
[newLabelEl, newOutputEl].forEach((el) =>
  el.addEventListener("keydown", (e) => { if (e.key === "Enter") addBox(); })
);

// ---------- tabs ----------
const tabs = document.querySelectorAll(".tab");
function showTab(name) {
  if (!document.getElementById(`tab-${name}`)) name = "checklist";
  tabs.forEach((t) => {
    const on = t.dataset.tab === name;
    t.classList.toggle("active", on);
    t.setAttribute("aria-selected", on);
    document.getElementById(`tab-${t.dataset.tab}`).hidden = !on;
  });
  // the ⋯ hidden-items menu only belongs to the checklist
  document.querySelector(".toolbar").style.visibility = name === "checklist" ? "" : "hidden";
  hiddenMenu.hidden = true;
  save("tab", name);
}
tabs.forEach((t) => t.addEventListener("click", () => showTab(t.dataset.tab)));
showTab(load("tab", "checklist"));

setSide(initialsSide);
render();
