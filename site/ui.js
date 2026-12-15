/* Shared table helper: pages through every row and shows column sums (across ALL matching rows) in the footer. */
window.pagedTable = function (tbl, rows, cols, o = {}) {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = n => Number(n).toLocaleString("en-SG");
  const st = tbl._st || (tbl._st = { page: 0, size: o.size || 50 });
  if (o.reset) st.page = 0;
  tbl._rows = rows; tbl._cols = cols;
  let pg = tbl._pg;
  if (!pg) {
    pg = tbl._pg = document.createElement("div"); pg.className = "pager";
    (tbl.closest(".table-wrap") || tbl).after(pg);
    pg.onclick = e => { const b = e.target.closest("button"); if (b) { st.page += +b.dataset.d; draw(); } };
    pg.onchange = e => { if (e.target.tagName === "SELECT") { st.size = +e.target.value; st.page = 0; draw(); } };
  }
  const cell = (c, v) => c.dec != null ? Number(v).toFixed(c.dec) + (c.suf || "") : typeof v === "number" ? num(v) : esc(v);
  function draw() {
    const R = tbl._rows, C = tbl._cols, pages = Math.max(1, Math.ceil(R.length / st.size));
    st.page = Math.min(Math.max(st.page, 0), pages - 1);
    const from = st.page * st.size;
    tbl.tBodies[0].innerHTML = R.slice(from, from + st.size).map((r, i) => "<tr>" + C.map(c => `<td${c.num ? ' class="num"' : ""}>${cell(c, c.get(r, from + i))}</td>`).join("") + "</tr>").join("") || `<tr><td colspan="${C.length}">No rows match.</td></tr>`;
    const tf = tbl.tFoot || tbl.createTFoot();
    tf.innerHTML = R.length ? "<tr>" + C.map((c, i) => i === 0 ? `<td>Total (${num(R.length)} rows)</td>` : c.sum ? `<td class="num">${cell(c, R.reduce((s, r) => s + (+c.get(r) || 0), 0))}</td>` : "<td></td>").join("") + "</tr>" : "";
    pg.innerHTML = `<button data-d="-1" ${st.page ? "" : "disabled"}>Previous</button><span>Page ${st.page + 1} of ${pages}</span><button data-d="1" ${st.page < pages - 1 ? "" : "disabled"}>Next</button><label>Rows per page <select>${[25, 50, 100, 250].map(n => `<option${n === st.size ? " selected" : ""}>${n}</option>`).join("")}</select></label>`;
  }
  draw();
};

function installTableCopy(table) {
  if (table.dataset.copyControlInstalled === "true") return;
  const wrap = table.closest(".table-wrap");
  if (!wrap || !table.tHead) return;
  table.dataset.copyControlInstalled = "true";

  const actions = document.createElement("div");
  actions.className = "table-copy-actions";
  const button = document.createElement("button");
  button.className = "btn ghost";
  button.type = "button";
  button.textContent = "Copy for Excel";
  const status = document.createElement("span");
  status.className = "table-copy-status";
  status.setAttribute("aria-live", "polite");
  actions.append(button, status);
  wrap.parentNode.insertBefore(actions, wrap);

  const cellText = (cell) => {
    const clone = cell.cloneNode(true);
    clone.querySelectorAll("button, input, select").forEach((control) => control.remove());
    return (clone.innerText || clone.textContent || "").replace(/[\t\r\n]+/g, " ").trim();
  };
  const tableText = () => {
    const headers = [...(table.tHead.rows[0]?.cells || [])].map(cellText);
    let rows;
    if (Array.isArray(table._rows) && Array.isArray(table._cols)) {
      rows = table._rows.map((row, rowIndex) => table._cols.map((column) => {
        const value = column.get(row, rowIndex);
        if (value == null) return "";
        if (column.dec != null && Number.isFinite(Number(value))) {
          return `${Number(value).toFixed(column.dec)}${column.suf || ""}`;
        }
        return typeof value === "number" && column.num
          ? value.toLocaleString("en-SG")
          : String(value);
      }));
      if (table.tFoot?.rows.length) {
        rows.push([...table.tFoot.rows[0].cells].map(cellText));
      }
    } else {
      rows = [...table.tBodies].flatMap((body) =>
        [...body.rows].map((row) => [...row.cells].map(cellText)),
      );
      if (table.tFoot?.rows.length) {
        rows.push(...[...table.tFoot.rows].map((row) => [...row.cells].map(cellText)));
      }
    }
    return [headers, ...rows].map((row) => row.join("\t")).join("\r\n");
  };

  button.addEventListener("click", async () => {
    try {
      const text = tableText();
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error("Clipboard API unavailable");
      }
      status.textContent = "Copied table data.";
    } catch (error) {
      const textarea = document.createElement("textarea");
      textarea.value = tableText();
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand("copy");
      textarea.remove();
      status.textContent = copied ? "Copied table data." : "Copy failed. Select the table and copy it manually.";
      if (!copied) console.error("Could not copy table data to the clipboard.", error);
    }
    button.textContent = status.textContent.startsWith("Copied")
      ? "Copied!"
      : "Copy for Excel";
    setTimeout(() => {
      button.textContent = "Copy for Excel";
      status.textContent = "";
    }, 2500);
  });
}

document.querySelectorAll(".table-wrap table").forEach(installTableCopy);
new MutationObserver((mutations) => {
  mutations.forEach((mutation) => {
    mutation.addedNodes.forEach((node) => {
      if (!(node instanceof Element)) return;
      if (node.matches(".table-wrap table")) installTableCopy(node);
      node.querySelectorAll?.(".table-wrap table").forEach(installTableCopy);
    });
  });
}).observe(document.body, { childList: true, subtree: true });
