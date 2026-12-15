const $ = (id) => document.getElementById(id);
let existing = [];
let merged = null;
let previewRows = [];
let currentLoaded = false;

async function loadCurrent() {
  const response = await fetch("data/coe.json");
  if (!response.ok) throw new Error(`Could not load current COE data: HTTP ${response.status}`);
  existing = await response.json();
  if (!Array.isArray(existing)) throw new Error("Current COE data is not a valid record list.");
  currentLoaded = true;
  $("downloadCurrentCsv").disabled = false;
  $("coeAdminStatus").textContent = `Loaded ${existing.length.toLocaleString("en-SG")} existing COE records.`;
}

function parseCsv(text) {
  const records = [];
  let record = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      record.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      record.push(field);
      if (record.some((value) => value.trim())) records.push(record);
      record = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (quoted) throw new Error("CSV has an unclosed quoted field.");
  record.push(field);
  if (record.some((value) => value.trim())) records.push(record);
  return records;
}

function parseExercise(row, line) {
  const dateMatch = row["Announcement Date"].trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const categoryMatch = row.Category.trim().match(/^Cat ([A-E])\b/);
  const exerciseMatch = row["Bidding Exercise"].trim().match(/^([A-Za-z]+) (\d{4}) (First|Second)\b/);
  if (!dateMatch || !categoryMatch || !exerciseMatch) {
    throw new Error(`Line ${line}: invalid announcement date, category, or bidding exercise.`);
  }
  const [, day, month, year] = dateMatch;
  if (row.Year.trim() !== year || exerciseMatch[2] !== year) {
    throw new Error(`Line ${line}: year does not match the announcement date and exercise.`);
  }
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() !== Number(month) - 1 || date.getUTCDate() !== Number(day)) {
    throw new Error(`Line ${line}: announcement date is not a valid date.`);
  }
  const monthDate = new Date(`${exerciseMatch[1]} 1, ${exerciseMatch[2]}`);
  if (Number.isNaN(monthDate.getTime())) throw new Error(`Line ${line}: invalid exercise month.`);
  const number = (name) => {
    const value = row[name].trim().replace(/[$,\s]/g, "");
    if (!/^\d+(?:\.0+)?$/.test(value)) throw new Error(`Line ${line}: ${name} is not a whole number.`);
    return Number(value);
  };
  const record = {
    d: `${year}-${month}-${day}`,
    m: `${exerciseMatch[2]}-${String(monthDate.getMonth() + 1).padStart(2, "0")}`,
    n: exerciseMatch[3] === "First" ? 1 : 2,
    c: categoryMatch[1],
    q: number("Quota"),
    p: number("Quota Premium"),
    b: number("Total Bids Received"),
    s: number("Number of Successful Bids"),
    ex: row["Bidding Exercise"].trim(),
  };
  if (record.p <= 0 || record.p > 400000) throw new Error(`Line ${line}: premium is outside the accepted range.`);
  if (record.q <= 0 || record.b < 0 || record.s > record.b) throw new Error(`Line ${line}: quota or bid counts are invalid.`);
  if (record.d.slice(0, 7) !== record.m) throw new Error(`Line ${line}: announcement date month does not match exercise month.`);
  return record;
}

function validateAndMerge(text) {
  text = text.replace(/^\uFEFF/, "");
  const [headers, ...data] = parseCsv(text);
  const required = [
    "Bidding Exercise", "Announcement Date", "Year", "Category", "Quota",
    "Quota Premium", "Total Bids Received", "Number of Successful Bids",
  ];
  const positions = new Map(headers.map((header, index) => [header.trim(), index]));
  const missing = required.filter((header) => !positions.has(header));
  if (missing.length) throw new Error(`CSV is missing required columns: ${missing.join(", ")}.`);
  const newRows = [];
  const keys = new Set();
  data.forEach((values, index) => {
    const row = Object.fromEntries([...positions].map(([key, position]) => [key, values[position] || ""]));
    const parsed = parseExercise(row, index + 2);
    const key = `${parsed.d}|${parsed.c}`;
    if (keys.has(key)) throw new Error(`Line ${index + 2}: duplicate result for ${parsed.d}, Cat ${parsed.c}.`);
    keys.add(key);
    newRows.push(parsed);
  });
  if (!newRows.length) throw new Error("CSV contains no COE result rows.");
  const oldByKey = new Map(existing.map((row) => [`${row.d}|${row.c}`, row]));
  let added = 0;
  let changed = 0;
  const statuses = new Map();
  for (const row of newRows) {
    const key = `${row.d}|${row.c}`;
    const old = oldByKey.get(key);
    if (!old) {
      statuses.set(key, "New");
      added += 1;
    } else if (JSON.stringify(old) !== JSON.stringify(row)) {
      statuses.set(key, "Updated");
      changed += 1;
    } else {
      statuses.set(key, "Unchanged");
    }
    oldByKey.set(key, row);
  }
  previewRows = newRows.map((row) => ({ ...row, status: statuses.get(`${row.d}|${row.c}`) }));
  merged = [...oldByKey.values()].sort((a, b) => a.d.localeCompare(b.d) || a.c.localeCompare(b.c));
  const exerciseCategories = new Map();
  merged.forEach((row) => {
    const categories = exerciseCategories.get(row.d) || new Set();
    categories.add(row.c);
    exerciseCategories.set(row.d, categories);
  });
  const incomplete = [...new Set(newRows.map((row) => row.d))]
    .filter((date) => (exerciseCategories.get(date)?.size || 0) < 5);
  return { added, changed, unchanged: newRows.length - added - changed, incomplete };
}

function csvCell(value) {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function currentDataCsv() {
  const headers = [
    "Bidding Exercise", "Announcement Date", "Year", "Category", "Quota",
    "Quota Premium", "Total Bids Received", "Number of Successful Bids",
  ];
  const rows = [...existing]
    .sort((a, b) => a.d.localeCompare(b.d) || a.c.localeCompare(b.c))
    .map((row) => [
      row.ex,
      `${row.d.slice(8, 10)}/${row.d.slice(5, 7)}/${row.d.slice(0, 4)}`,
      row.d.slice(0, 4),
      `Cat ${row.c}`,
      row.q,
      row.p,
      row.b,
      row.s,
    ]);
  return [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
}

function downloadFile(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function showPreview() {
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
  $("coePreview").tBodies[0].innerHTML = previewRows.map((row) =>
    `<tr><td>${escapeHtml(row.d)}</td><td>${escapeHtml(row.ex)}</td><td>Cat ${escapeHtml(row.c)}</td><td>${row.q.toLocaleString("en-SG")}</td><td>$${row.p.toLocaleString("en-SG")}</td><td>${row.b.toLocaleString("en-SG")}</td><td>${row.s.toLocaleString("en-SG")}</td><td>${escapeHtml(row.status)}</td></tr>`
  ).join("");
}

$("validateCsv").addEventListener("click", async () => {
  const file = $("coeCsv").files[0];
  if (!file) {
    $("coeAdminStatus").textContent = "Choose a CSV file first.";
    return;
  }
  $("downloadCoe").disabled = true;
  try {
    if (!existing.length) await loadCurrent();
    const result = validateAndMerge(await file.text());
    showPreview();
    $("downloadCoe").disabled = false;
    const incompleteNote = result.incomplete.length
      ? ` Warning: ${result.incomplete.length} exercise date(s) have fewer than five categories.`
      : "";
    $("coeAdminStatus").textContent =
      `Validated ${previewRows.length} rows: ${result.added} new, ${result.changed} updated, ${result.unchanged} unchanged.${incompleteNote}`;
  } catch (error) {
    merged = null;
    previewRows = [];
    $("coePreview").tBodies[0].innerHTML = "";
    $("coeAdminStatus").textContent = error.message || String(error);
  }
});

$("coeCsv").addEventListener("change", () => {
  merged = null;
  previewRows = [];
  $("downloadCoe").disabled = true;
  $("coePreview").tBodies[0].innerHTML = "";
  $("coeAdminStatus").textContent = "CSV changed. Validate and preview the newly selected file before downloading.";
});

$("downloadCurrentCsv").addEventListener("click", () => {
  if (!currentLoaded) {
    $("coeAdminStatus").textContent = "Current COE data has not finished loading yet.";
    return;
  }
  downloadFile("coe-current.csv", currentDataCsv(), "text/csv;charset=utf-8");
  $("coeAdminStatus").textContent = "Downloaded current COE data as coe-current.csv. Edit it, then upload it above.";
});

$("downloadCoe").addEventListener("click", () => {
  if (!merged) {
    $("coeAdminStatus").textContent = "Validate a CSV before downloading updated data.";
    return;
  }
  downloadFile("coe.json", JSON.stringify(merged), "application/json");
});

loadCurrent().catch((error) => {
  $("coeAdminStatus").textContent = error.message || String(error);
});
