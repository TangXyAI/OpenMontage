import { el, mediaURL } from "/ui/lib.js";

let selected = null;
let query = "";
let graphOpen = false;
const levels = { protagonist: "主角", major: "主要角色", supporting: "配角", minor: "功能角色" };

function text(value) { return typeof value === "string" ? value : ""; }
function items(value) { return Array.isArray(value) ? value : []; }
function mediaPath(projectId, path) {
  if (typeof path !== "string" || !path || path.includes("\\") || path.startsWith("/") || path.split("/").includes("..") || /^[a-z]+:/i.test(path)) return null;
  return mediaURL(projectId, path);
}
function feedbackCopy(value, button) {
  if (!navigator.clipboard?.writeText) { button.textContent = "复制失败，请手动选择文字"; return; }
  navigator.clipboard.writeText(value).then(() => { button.textContent = "已复制"; }, () => { button.textContent = "复制失败，请手动选择文字"; });
}
function copyButton(value, label = "复制") {
  const button = el("button", { type: "button", class: "cw-button" }, label);
  button.addEventListener("click", () => feedbackCopy(value, button));
  return button;
}
function field(label, value) {
  if (!value) return null;
  return el("div", { class: "cw-field" }, el("h4", {}, label), el("p", {}, value));
}
function promptBlock(label, value) {
  if (!text(value)) return null;
  return el("details", { class: "cw-prompt" }, el("summary", {}, label),
    el("div", { class: "cw-prompt-tools" }, copyButton(value)),
    el("pre", { tabindex: "0" }, value));
}
function downloadCast(cast) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(cast, null, 2)], { type: "application/json" }));
  const link = el("a", { href: url, download: "characters.json" });
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
async function copyImage(url, button) {
  try {
    const image = new Image(); image.src = url; await image.decode();
    const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    canvas.getContext("2d").drawImage(image, 0, 0);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob || !window.ClipboardItem) throw new Error("clipboard unavailable");
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); button.textContent = "图片已复制";
  } catch { button.textContent = "复制失败，请打开图片保存"; }
}
function characterDetail(c, projectId, printing = false, imagePaths = {}) {
  const p = c.persona || {}, v = c.voice || {}, image = c.image || {};
  const rels = items(p.relationships).filter((r) => r && (r.name || r.relation));
  const photo = mediaPath(projectId, imagePaths[c.name] || c.sheetImage);
  const photoBox = photo ? el("div", { class: "cw-image" },
    el("a", { href: photo, target: "_blank", rel: "noopener noreferrer" }, el("img", { src: photo, alt: `${c.name} 角色设定图` })),
    (() => { const b = el("button", { type: "button", class: "cw-button" }, "复制图片"); b.addEventListener("click", () => copyImage(photo, b)); return b; })())
    : el("p", { class: "cw-muted" }, "尚未出图");
  const evidence = items(p.evidence).filter(Boolean);
  const sections = [
    field("外貌", text(p.appearance)), field("性情", [items(p.personality).join("、"), text(p.temperament)].filter(Boolean).join(" · ")),
    field("动机", text(p.motivation)), field("人物弧光", text(p.arc)),
    field("身份", [text(p.gender), text(p.ageRange), text(p.identity)].filter(Boolean).join(" · ")),
    rels.length ? el("div", { class: "cw-field" }, el("h4", {}, "关系"), el("ul", {}, ...rels.map((r) => el("li", {}, `${r.name || ""}：${r.relation || ""}`)))) : null,
    evidence.length ? el("div", { class: "cw-field" }, el("h4", {}, "原文依据"), ...evidence.map((e) => el("blockquote", {}, e))) : null,
    field("声音", [["音色", v.timbre], ["音高", v.pitch], ["语速", v.pace], ["口音", v.accent], ["情绪", v.emotion], ["参考", v.referenceHint]].filter(([, x]) => x).map(([k, x]) => `${k}：${x}`).join("\n")),
  ];
  const prompts = [["出图提示词 · 英文", image.prompt], ["出图提示词 · 中文对照", image.promptLocal], ["角色设定图提示词", image.sheet], ["反向提示词", image.negativePrompt], ["音色提示词", v.prompt]];
  return el("section", { class: "cw-detail" },
    el("h3", {}, c.name || "未命名角色"), el("p", { class: "cw-muted" }, [levels[c.importance] || c.importance, items(c.aliases).length ? `又称：${c.aliases.join("、")}` : "", c.oneLiner].filter(Boolean).join(" · ")),
    photoBox, ...sections,
    el("div", { class: "cw-prompts" }, el("h4", {}, "提示词预览"),
      ...prompts.map(([label, value]) => printing && value ? el("div", { class: "cw-print-prompt" }, el("h4", {}, label), el("pre", {}, value)) : promptBlock(label, value))),
    copyButton(JSON.stringify(c, null, 2), "复制角色 JSON"));
}
function relationshipView(characters, selectCharacter) {
  const clean = (name) => String(name || "").trim().toLocaleLowerCase();
  const index = new Map();
  for (const c of characters) for (const name of [c.name, ...items(c.aliases)]) if (name) index.set(clean(name), c);
  const edges = new Map(); let dangling = 0;
  for (const c of characters) for (const r of items(c.persona?.relationships)) {
    if (!r?.name) continue;
    const target = index.get(clean(r.name));
    if (!target || target === c) { dangling++; continue; }
    const pair = [c.name, target.name].sort(); const key = JSON.stringify(pair);
    if (!edges.has(key)) edges.set(key, { a: pair[0], b: pair[1], notes: [] });
    edges.get(key).notes.push({ from: c.name, text: text(r.relation) });
  }
  const relations = [...edges.values()];
  const ns = "http://www.w3.org/2000/svg";
  const svgElement = (tag, attrs = {}) => { const node = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v)); return node; };
  const svg = svgElement("svg", { viewBox: "0 0 600 480", role: "group", "aria-label": "人物关系图，点击或按回车查看人物" });
  const valid = characters.filter((c) => c.name);
  const positions = new Map(valid.map((c, i) => { const angle = -Math.PI / 2 + 2 * Math.PI * i / valid.length; return [c.name, [300 + 190 * Math.cos(angle), 240 + 160 * Math.sin(angle)]]; }));
  const graph = el("section", { class: "cw-graph" });
  const body = el("div", { class: "cw-graph-body" });
  const rows = el("div", { class: "cw-relationship-list" });
  let labelsVisible = relations.length <= 14;
  const labelToggle = el("button", { type: "button", class: "cw-button", "aria-pressed": String(labelsVisible) }, "显示关系文字");
  const visuals = [], nodeElements = [], rowElements = [];
  function highlight(name, edge = null) {
    const matches = (r) => edge ? r === edge : r.a === name || r.b === name;
    const connected = new Set(name ? [name] : []);
    for (const r of relations) if (matches(r)) { connected.add(r.a); connected.add(r.b); }
    for (const item of visuals) { const on = !!(name || edge) && matches(item.edge); item.path.classList.toggle("hot", on); item.path.classList.toggle("dim", !!(name || edge) && !on); item.label?.classList.toggle("hot", on); item.label?.classList.toggle("dim", !!(name || edge) && !on); }
    for (const item of nodeElements) { item.node.classList.toggle("dim", !!(name || edge) && !connected.has(item.name)); item.node.classList.toggle("hot", !!(name || edge) && connected.has(item.name)); }
    for (const item of rowElements) { item.row.classList.toggle("hot", !!(name || edge) && matches(item.edge)); item.row.classList.toggle("dim", !!(name || edge) && !matches(item.edge)); }
  }
  relations.forEach((edge, i) => {
    const p = positions.get(edge.a), q = positions.get(edge.b); if (!p || !q) return;
    const cx = 300 + ((p[0] + q[0]) / 2 - 300) * .35, cy = 240 + ((p[1] + q[1]) / 2 - 240) * .35;
    const path = svgElement("path", { d: `M${p[0]} ${p[1]} Q${cx} ${cy} ${q[0]} ${q[1]}`, class: "cw-graph-line" });
    svg.append(path);
    const notes = edge.notes.filter((n) => n.text.trim()); let label = null;
    if (notes.length) {
      const t = .5 + ((i % 3) - 1) * .14, u = 1 - t;
      label = svgElement("text", { x: u*u*p[0]+2*u*t*cx+t*t*q[0], y: u*u*p[1]+2*u*t*cy+t*t*q[1], "text-anchor": "middle", class: "cw-edge-label" });
      const shortest = notes.reduce((a, b) => [...a.text].length <= [...b.text].length ? a : b).text;
      label.textContent = [...shortest].length > 6 ? `${[...shortest].slice(0,6).join("")}…` : shortest;
      const title = svgElement("title"); title.textContent = notes.map((n) => `${n.from}：${n.text}`).join("\n"); label.append(title); svg.append(label);
    }
    visuals.push({ edge, path, label });
    const row = el("button", { type: "button", class: "cw-relationship-row", onclick: () => selectCharacter(index.get(clean(edge.a))) },
      el("strong", {}, `${edge.a} — ${edge.b}`), ...edge.notes.map((n) => el("span", {}, `${n.from}：${n.text}`)));
    row.addEventListener("mouseenter", () => highlight(null, edge)); row.addEventListener("mouseleave", () => highlight(null));
    row.addEventListener("focus", () => highlight(null, edge)); row.addEventListener("blur", () => highlight(null));
    rows.append(row); rowElements.push({ edge, row });
  });
  const radii = { protagonist: 13, major: 11, supporting: 9, minor: 7 };
  for (const c of valid) {
    const [x,y] = positions.get(c.name); const node = svgElement("g", { class: "cw-graph-svg-node", role: "button", tabindex: "0", "aria-label": `查看${c.name}` });
    const hit = svgElement("circle", { cx:x, cy:y, r:24, class:"cw-graph-hit" });
    const dot = svgElement("circle", { cx:x, cy:y, r:radii[c.importance] || 9, class:`cw-graph-circle${c.importance === "protagonist" ? " lead" : ""}` });
    const label = svgElement("text", { x, y:y-32, "text-anchor":"middle", class:"cw-graph-label" }); label.textContent = c.name;
    node.append(hit,dot,label); svg.append(node); nodeElements.push({ node, name:c.name });
    node.addEventListener("mouseenter", () => highlight(c.name)); node.addEventListener("mouseleave", () => highlight(null));
    node.addEventListener("focus", () => highlight(c.name)); node.addEventListener("blur", () => highlight(null));
    node.addEventListener("click", () => selectCharacter(c)); node.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectCharacter(c); } });
  }
  function setLabels() { graph.classList.toggle("show-labels", labelsVisible); labelToggle.setAttribute("aria-pressed", String(labelsVisible)); }
  labelToggle.addEventListener("click", () => { labelsVisible = !labelsVisible; setLabels(); }); setLabels();
  body.append(el("div", { class:"cw-graph-canvas" }, svg), el("aside", { class:"cw-graph-side" }, el("h4", {}, "全部关系"), relations.length ? rows : el("p", {class:"cw-muted"}, "暂无人物关系。"), dangling ? el("p", {class:"cw-muted"}, `${dangling} 条关系指向未列入的人物或本人，未画在图中。`) : null));
  graph.append(el("div", { class:"cw-graph-header" }, el("h3", {}, "人物关系图"), el("span", {class:"cw-muted"}, `${valid.length} 人 · ${relations.length} 条关系`), labelToggle), el("p", {class:"cw-muted"}, "悬停人物或关系可高亮，点击人物查看详情。"), body);
  return graph;
}
export function renderCharacterWorkbench(cast, projectId, imagePaths = {}) {
  const characters = items(cast.characters).filter((c) => c && typeof c === "object");
  const root = el("section", { class: "cw", "aria-label": "人物工作台" });
  const search = el("input", { type: "search", placeholder: "搜索角色、特质、身份", "aria-label": "搜索角色" }); search.value = query;
  const list = el("div", { class: "cw-roster", "aria-label": "角色列表" });
  const content = el("div", { class: "cw-content" });
  function redraw() {
    const q = query.trim().toLocaleLowerCase();
    const visible = characters.filter((c) => [c.name, ...items(c.aliases), c.oneLiner, c.persona?.identity, ...items(c.persona?.personality)].filter(Boolean).join(" ").toLocaleLowerCase().includes(q));
    if (!visible.some((c) => (c.id || c.name) === selected)) selected = visible[0]?.id || visible[0]?.name || null;
    list.replaceChildren();
    if (!visible.length) list.append(el("p", { class: "cw-muted" }, "没有找到匹配的人物。"));
    for (const c of visible) {
      const key = c.id || c.name;
      list.append(el("button", { type: "button", class: `cw-person${selected === key && !graphOpen ? " active" : ""}`, "aria-pressed": String(selected === key && !graphOpen), onclick: () => { selected = key; graphOpen = false; redraw(); } },
        el("strong", {}, c.name || "未命名角色"), el("span", {}, levels[c.importance] || c.importance || ""), el("small", {}, c.oneLiner || "")));
    }
    content.replaceChildren();
    if (graphOpen) content.append(relationshipView(characters, (c) => { selected = c.id || c.name; query = ""; search.value = ""; graphOpen = false; redraw(); }));
    else { const c = visible.find((x) => (x.id || x.name) === selected); if (c) content.append(characterDetail(c, projectId, false, imagePaths)); else content.append(el("p", { class: "cw-muted" }, "没有可显示的人物。")); }
  }
  search.addEventListener("input", () => { query = search.value; graphOpen = false; redraw(); });
  const exportButton = el("button", { type: "button", class: "cw-button", onclick: () => downloadCast(cast) }, "导出 JSON");
  const graphButton = el("button", { type: "button", class: "cw-button", onclick: () => { graphOpen = !graphOpen; redraw(); } }, "关系图谱 / 人物详情");
  root.append(el("div", { class: "cw-header" }, el("div", {}, el("h2", {}, "人物设定"), el("p", { class: "cw-muted" }, cast.summary || "")), el("div", { class: "cw-actions" }, graphButton, exportButton)),
    el("div", { class: "cw-layout" }, el("aside", { class: "cw-sidebar" }, search, list), content),
    el("div", { class: "cw-print" }, ...characters.map((c) => characterDetail(c, projectId, true, imagePaths))));
  redraw(); return root;
}
