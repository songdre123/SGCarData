// SG Car Cost Tracker
const $ = (id) => document.getElementById(id);
const fmt = (n) => (n == null ? "—" : n.toLocaleString("en-SG"));
const fmtMoney = (n) => (n == null ? "—" : "$" + n.toLocaleString("en-SG"));

let COSTS = [];
let HISTORY = null;
let costChart = null;
let omvChart = null;
let OMV_MODEL_GROUPS = new Map();
const OMV_SELECTED_MAKES = new Set();
const OMV_SELECTED_MODEL_IDS = new Set();
const OMV_SELECTED_GROUP_KEYS = new Set();

async function load() {
  HISTORY = await (await fetch("data/cost_history.json")).json();
  const month = HISTORY && HISTORY.months ? HISTORY.months[HISTORY.months.length - 1] : "2026-08";
  COSTS = await (await fetch("data/costs/" + month + ".json")).json();
  const lu = $("lastUpdate");
  if (lu) lu.textContent = "Updated " + month;
  initCostChartPeriods();
  initOmvFilters();
  refreshCostChartCarOptions();
  initFilters();
  $("exportCost").addEventListener("click", exportCostWorkbook);
  refreshModels();
  render();
}

function initFilters() {
  const makes = [...new Set(COSTS.map((r) => r.make))].sort();
  const m = $("costMake");
  if (m) { makes.forEach((x) => m.add(new Option(x, x))); m.addEventListener("change", ()=>{ refreshModels(); render(); }); }
  const fuels = [...new Set(COSTS.map((r) => r.fuel))].sort();
  const f = $("costFuel");
  if (f) { fuels.forEach((x) => f.add(new Option(x, x))); f.addEventListener("change", render); }
  const cats = [...new Set(COSTS.map((r) => r.coe_cat).filter(Boolean))].sort();
  const c = $("costCat");
  if (c) { cats.forEach((x) => c.add(new Option("Cat " + x, x))); c.addEventListener("change", render); }
  if ($("costSearch")) $("costSearch").addEventListener("input", render);
  ["costOmvMin", "costOmvMax"].forEach((id) => {
    if ($(id)) $(id).addEventListener("input", render);
  });
  if ($("costReset")) $("costReset").addEventListener("click", () => {
    if ($("costSearch")) $("costSearch").value = "";
    if (m) m.value = "__all__";
    if (f) f.value = "__all__";
    if (c) c.value = "__all__";
    if ($("costOmvMin")) $("costOmvMin").value = "";
    if ($("costOmvMax")) $("costOmvMax").value = "";
    if ($("costModel")) $("costModel").value = "__all__";
    if ($("costChartCars")) {
      [...$("costChartCars").options].forEach((option) => {
        option.selected = option.value === "";
      });
    }
    render();
  });
  const cm = $("costMonth");
  if (cm && HISTORY) {
    HISTORY.months.slice().reverse().forEach(x=>cm.add(new Option(x,x)));
    cm.value = HISTORY.months[HISTORY.months.length-1];
    cm.addEventListener("change", async ()=>{
      try{
        const response = await fetch("data/costs/"+cm.value+".json");
        if (!response.ok) throw new Error(`Could not load costs for ${cm.value}: HTTP ${response.status}`);
        COSTS = await response.json();
        refreshModels();
        refreshCostChartCarOptions();
        render();
      }catch(e){ console.error(e); }
    });
  }

  const cmod = $("costModel");
  if (cmod) {
    const models = [...new Set(COSTS.map((r)=>(r.make+"|"+r.model)))].sort().map(x=>x.split("|")[1]);
    models.forEach(x=>cmod.add(new Option(x,x)));
    cmod.addEventListener("change", render);
  }

  document.querySelectorAll("#costChartFilters input").forEach((x) => x.addEventListener("change", function(){ renderChart(); }));
  const chartCars = $("costChartCars");
  if (chartCars) {
    chartCars.addEventListener("change", () => {
      const selected = [...chartCars.selectedOptions].some((option) => option.value);
      const placeholder = [...chartCars.options].find((option) => option.value === "");
      if (placeholder) placeholder.selected = !selected;
      renderChart();
    });
  }
  $("costChartFrom").addEventListener("change", () => {
    if ($("costChartFrom").value > $("costChartTo").value) {
      $("costChartTo").value = $("costChartFrom").value;
    }
    renderChart();
    renderOmvMovers();
  });
  $("costChartTo").addEventListener("change", () => {
    if ($("costChartTo").value < $("costChartFrom").value) {
      $("costChartFrom").value = $("costChartTo").value;
    }
    renderChart();
    renderOmvMovers();
  });
  $("omvMoverBasis").addEventListener("change", renderOmvMovers);
  $("omvMoverLimit").addEventListener("change", renderOmvMovers);
}

function filtered() {
  const q = $("costSearch") ? $("costSearch").value.trim().toLowerCase() : "";
  const omvMin = $("costOmvMin")?.value === "" ? null : Number($("costOmvMin")?.value);
  const omvMax = $("costOmvMax")?.value === "" ? null : Number($("costOmvMax")?.value);
  return COSTS.filter((r) => {
    if ($("costMake") && $("costMake").value !== "__all__" && r.make !== $("costMake").value) return false;
    if ($("costFuel") && $("costFuel").value !== "__all__" && r.fuel !== $("costFuel").value) return false;
    if ($("costCat") && $("costCat").value !== "__all__" && r.coe_cat !== $("costCat").value) return false;
    if ($("costModel") && $("costModel").value !== "__all__" && r.model !== $("costModel").value) return false;
    if (omvMin != null && (r.omv == null || r.omv < omvMin)) return false;
    if (omvMax != null && (r.omv == null || r.omv > omvMax)) return false;
    if (q && !((r.make + " " + r.model).toLowerCase().includes(q))) return false;
    return true;
  });
}

function render() {
  const rows = filtered();
  renderKPIs(rows);
  renderTable(rows);
  renderOmvMovers();
  renderChart(rows);
}

function getOmvChanges() {
  const currentMonth = $("costMonth").value;
  const basis = $("omvMoverBasis").value;
  const previousMonth = (HISTORY?.months || []).filter((month) => month < currentMonth).at(-1) || null;
  const selectedWindow = (HISTORY?.months || []).filter((month) => basis === "window-average"
    ? month >= $("costChartFrom").value && month <= $("costChartTo").value && month < currentMonth
    : month === previousMonth,
  );
  const comparisonMonths = basis === "window-average" ? selectedWindow : previousMonth ? [previousMonth] : [];
  const baselineLabel = basis === "window-average"
    ? `selected-window average (${selectedWindow[0] || "—"} to ${selectedWindow.at(-1) || "—"})`
    : `previous month (${previousMonth || "unavailable"})`;
  if (!currentMonth || !comparisonMonths.length) {
    return { currentMonth, previousMonth, basis, baselineLabel, comparisonMonths, changes: [] };
  }
  const omvIndex = HISTORY.fields.indexOf("omv");
  if (omvIndex < 0) throw new Error("OMV is missing from car cost history.");
  const changes = (HISTORY.models || []).flatMap((model) => {
    if (!matchesCostChartFilters(model, new Set(), currentMonth)) return [];
    const baselineValues = comparisonMonths
      .map((month) => model.s[month]?.[omvIndex])
      .filter((value) => value != null);
    const current = model.s[currentMonth]?.[omvIndex];
    if (!baselineValues.length || current == null) return [];
    const baseline = Math.round(baselineValues.reduce((sum, value) => sum + value, 0) / baselineValues.length);
    const change = current - baseline;
    return change ? [{
      make: model.make,
      model: model.model,
      previous: baseline,
      current,
      change,
      percent: baseline ? change / baseline * 100 : null,
    }] : [];
  });
  changes.sort((a, b) => b.change - a.change || a.make.localeCompare(b.make) || a.model.localeCompare(b.model));
  return { currentMonth, previousMonth, basis, baselineLabel, comparisonMonths, changes };
}

function renderOmvMovers() {
  const gainers = $("omvGainers");
  const decliners = $("omvDecliners");
  if (!gainers || !decliners || !HISTORY) return;
  const { currentMonth, previousMonth, basis, baselineLabel, comparisonMonths, changes } = getOmvChanges();
  const moverLimit = Number($("omvMoverLimit").value);
  const windowNote = $("omvMoverWindowNote");
  windowNote.hidden = basis !== "window-average";
  if (basis === "window-average") {
    windowNote.textContent = `Average uses the Cost Overview range through ${currentMonth}.`;
  }
  $("omvMoverPeriod").textContent = comparisonMonths.length
    ? `${currentMonth} vs ${basis === "window-average" ? "window average" : previousMonth}`
    : "No comparison available";
  gainers.replaceChildren();
  decliners.replaceChildren();
  if (!comparisonMonths.length) {
    $("omvMoverNote").textContent = basis === "window-average"
      ? "No months fall within the selected Cost Overview window up to the current month."
      : "There is no earlier cost snapshot to compare with this month.";
    return;
  }
  $("omvMoverNote").textContent = `Top ${moverLimit} OMV increases and decreases vs ${baselineLabel}. The dollar and percent deltas are ${basis === "window-average" ? "current OMV minus the average OMV in the selected window" : "current OMV minus the previous month's OMV"}. Listed models are matched by model identity; current Cost Tracker filters apply.`;
  const renderSide = (container, movers) => {
    if (!movers.length) {
      const empty = document.createElement("p");
      empty.className = "table-note stock-empty";
      empty.textContent = "No matching OMV changes.";
      container.appendChild(empty);
      return;
    }
    movers.forEach((item) => {
      const card = document.createElement("article");
      card.className = "stock-card stock-mover-card";
      const heading = document.createElement("div");
      heading.className = "stock-card-head";
      const make = document.createElement("strong");
      make.textContent = item.make;
      const model = document.createElement("span");
      model.className = "stock-model";
      model.textContent = item.model;
      heading.append(make, model);
      const quote = document.createElement("div");
      quote.className = "stock-quote";
      const amount = document.createElement("strong");
      amount.className = "stock-quote-value";
      amount.textContent = `${item.change > 0 ? "+" : "−"}$${Math.abs(item.change).toLocaleString("en-SG")}`;
      const percent = document.createElement("span");
      percent.className = `stock-delta ${item.change > 0 ? "positive" : "negative"}`;
      percent.textContent = item.percent == null
        ? "NEW"
        : `${item.change > 0 ? "▲" : "▼"} ${Math.abs(item.percent).toFixed(1)}%`;
      quote.append(amount, percent);
      const caption = document.createElement("span");
      caption.className = "stock-caption";
      caption.textContent = `Δ vs ${basis === "window-average" ? "window average" : "previous month"}`;
      const footer = document.createElement("div");
      footer.className = "stock-card-foot";
      const values = document.createElement("span");
      const baselineName = basis === "window-average" ? "Window avg" : previousMonth;
      values.textContent = `${baselineName} $${item.previous.toLocaleString("en-SG")} → ${currentMonth} $${item.current.toLocaleString("en-SG")}`;
      footer.appendChild(values);
      card.append(heading, quote, caption, footer);
      container.appendChild(card);
    });
  };
  renderSide(gainers, changes.filter((item) => item.change > 0).slice(0, moverLimit));
  renderSide(decliners, changes.filter((item) => item.change < 0).slice(-moverLimit).reverse());
}

function renderKPIs(rows) {
  const el = $("costKPIs");
  if (!el) return;
  const models = rows.length;
  const priced = rows.filter((r) => r.price_with_coe != null);
  const withPrice = priced.length;
  const avgPrice = withPrice ? Math.round(priced.reduce((s, r) => s + r.price_with_coe, 0) / withPrice) : 0;
  const minPrice = withPrice ? Math.min(...priced.map((r) => r.price_with_coe)) : 0;
  const maxPrice = withPrice ? Math.max(...priced.map((r) => r.price_with_coe)) : 0;
  el.innerHTML = '<div class="kpi"><div class="kpi-label">Models</div><div class="kpi-value">' + fmt(models) + '</div></div>' +
    '<div class="kpi"><div class="kpi-label">With listed price</div><div class="kpi-value">' + fmt(withPrice) + '</div></div>' +
    '<div class="kpi"><div class="kpi-label">Avg price (with COE)</div><div class="kpi-value">' + fmtMoney(avgPrice) + '</div></div>' +
    '<div class="kpi"><div class="kpi-label">Price range</div><div class="kpi-value">' + fmtMoney(minPrice) + ' – ' + fmtMoney(maxPrice) + '</div></div>';
}

function renderTable(rows) {
  const tbody = document.getElementById("costBody");
  if (!tbody) return;
  tbody.innerHTML = "";
  const sorted = [...rows].sort((a, b) => (a.make < b.make ? -1 : a.make > b.make ? 1 : (a.model || "").localeCompare(b.model || "")));
  const frag = document.createDocumentFragment();
  sorted.forEach((r) => {
    const tr = document.createElement("tr");
    const diff = r.diff_with_coe;
    const diffCell = diff == null ? "—" : (diff >= 0 ? "+" + fmt(diff) : fmt(diff));
    tr.innerHTML = '<td>' + (r.make||"") + '</td><td>' + (r.model||"") + '</td><td>' + (r.fuel||"") + '</td><td>' + (r.coe_cat || "") + '</td><td>' + fmt(r.cc) + '</td><td>' + fmt(r.kw) + '</td>' +
      '<td>' + fmtMoney(r.omv) + '</td><td>' + fmtMoney(r.arf) + '</td><td>' + fmtMoney(r.gst_excise) + '</td><td>' + fmtMoney(r.ves) + '</td><td>' + fmt(r.eeai) + '</td>' +
      '<td>' + fmtMoney(r.regn_fee) + '</td><td>' + fmtMoney(r.coe) + '</td><td>' + fmtMoney(r.basic_ex_coe) + '</td><td>' + fmtMoney(r.basic_with_coe) + '</td>' +
      '<td>' + fmtMoney(r.price_ex_coe) + '</td><td>' + fmtMoney(r.price_with_coe) + '</td><td>' + diffCell + '</td>';
    frag.appendChild(tr);
  });
  tbody.appendChild(frag);
  if ($("costNote")) $("costNote").textContent = rows.length + " models";
}

function renderChart() {
  if (typeof Chart === "undefined") return;
  const ctx = $("costChart");
  if (!ctx) return;
  const monthKeys = (HISTORY?.months || []).filter(
    (month) => month >= $("costChartFrom").value && month <= $("costChartTo").value,
  );
  const endMonth = $("costChartTo").value;
  const checked = [...document.querySelectorAll("#costChartFilters input")].find(x=>x.checked);
  const rankField = checked ? checked.value : "price_with_coe";
  const active = [...document.querySelectorAll("#costChartFilters input")]
    .map((checkbox) => ({ field: checkbox.value, label: checkbox.parentElement.textContent.trim(), on: checkbox.checked }))
    .filter((metric) => metric.on);
  const selectedCars = new Set(
    [...($("costChartCars")?.selectedOptions || [])]
      .map((option) => option.value)
      .filter(Boolean),
  );
  const historyModels = (HISTORY?.models || []).filter((model) =>
    matchesCostChartFilters(model, selectedCars, endMonth),
  );
  let chartType = "bar";
  let labels = [];
  let datasets = [];
  const palette = ["#4ea1ff", "#7c5cff", "#2ecc71", "#f1c40f", "#ff6b5e", "#4fd1e8"];
  if (selectedCars.size) {
    chartType = "line";
    labels = monthKeys;
    for (const [modelIndex, model] of historyModels.entries()) {
      for (const [metricIndex, metric] of active.entries()) {
        const fieldIndex = HISTORY.fields.indexOf(metric.field);
        const values = monthKeys.map((month) => model.s[month]?.[fieldIndex] ?? null);
        if (values.every((value) => value == null)) continue;
        const color = palette[metricIndex % palette.length];
        datasets.push({
          label: `${model.make} ${model.model} — ${metric.label}`,
          data: values,
          borderColor: color,
          backgroundColor: color,
          borderWidth: 2,
          borderDash: modelIndex % 2 ? [6, 3] : [],
          pointRadius: 2,
          spanGaps: true,
        });
      }
    }
  } else {
    const fieldIndex = HISTORY.fields.indexOf(rankField);
    let rows = historyModels
      .filter((model) => model.s[endMonth]?.[fieldIndex] != null)
      .sort((a, b) => (b.s[endMonth][fieldIndex] || 0) - (a.s[endMonth][fieldIndex] || 0))
      .slice(0, 40);
    labels = rows.map((model) => `${model.make} ${model.model}`);
    datasets = active.map((metric, index) => {
      const metricIndex = HISTORY.fields.indexOf(metric.field);
      const color = palette[index % palette.length];
      return {
        label: metric.label,
        data: rows.map((model) => model.s[endMonth]?.[metricIndex] ?? 0),
        backgroundColor: color + "22",
        borderColor: color,
        borderWidth: 1,
      };
    });
  }
  if (costChart) costChart.destroy();
  costChart = null;
  if (!labels.length || !datasets.length) {
    costChart = null;
    $("costChartNote").textContent = selectedCars.size
      ? "No selected cars have data in this month range and filter combination."
      : `No matching models have cost data for ${endMonth}. Select one or more cars to compare their history across the chosen month range.`;
    return;
  }
  $("costChartNote").textContent = selectedCars.size
    ? `Monthly cost history from ${monthKeys[0]} to ${monthKeys.at(-1)}.`
    : `Top 40 matching models in ${endMonth}. Select one or more cars to compare monthly history across the chosen range.`;
  costChart = new Chart(ctx, {
    type: chartType,
    data: { labels, datasets },
    options: {
      ...chartOpts(),
      indexAxis: chartType === "bar" ? "y" : "x",
      scales: chartType === "bar"
        ? {
            x: {
              ticks: { color: "#9aa3bd", callback: (value) => "$" + (value / 1000) + "k" },
              grid: { color: "#2c3557" },
            },
            y: {
              ticks: { color: "#9aa3bd", font: { size: 10 } },
              grid: { display: false },
            },
          }
        : chartOpts().scales,
    },
  });
}

function costChartCarKey(row) {
  return row.id || [row.make, row.model, row.fuel, row.cc || "", row.kw, row.coe_cat || row.cat || ""].join("|");
}

function refreshCostChartCarOptions() {
  const select = $("costChartCars");
  if (!select) return;
  const selected = new Set(
    [...select.selectedOptions].map((option) => option.value).filter(Boolean),
  );
  select.innerHTML = '<option value="" disabled>Select cars (optional)</option>';
  const cars = [...new Map((HISTORY?.models || []).map((row) => [costChartCarKey(row), row])).values()]
    .sort((a, b) => a.make.localeCompare(b.make) || a.model.localeCompare(b.model));
  for (const row of cars) {
    const details = [row.fuel, row.cat ? `Cat ${row.cat}` : ""].filter(Boolean).join(", ");
    const label = `${row.make} ${row.model}${details ? ` (${details})` : ""}`;
    const option = new Option(label, costChartCarKey(row));
    option.selected = selected.has(option.value);
    select.add(option);
  }
  if (![...select.options].some((option) => option.selected && option.value)) {
    select.options[0].selected = true;
  }
}

function initCostChartPeriods() {
  const months = HISTORY?.months || [];
  for (const id of ["costChartFrom", "costChartTo"]) {
    const select = $(id);
    select.innerHTML = "";
    months.forEach((month) => select.add(new Option(month, month)));
  }
  $("costChartFrom").value = months[0] || "";
  $("costChartTo").value = months.at(-1) || "";
}

function matchesCostChartFilters(model, selectedCars, month) {
  if (selectedCars.size && !selectedCars.has(costChartCarKey(model))) return false;
  if ($("costMake").value !== "__all__" && model.make !== $("costMake").value) return false;
  if ($("costModel").value !== "__all__" && model.model !== $("costModel").value) return false;
  if ($("costFuel").value !== "__all__" && model.fuel !== $("costFuel").value) return false;
  if ($("costCat").value !== "__all__" && model.cat !== $("costCat").value) return false;
  const query = $("costSearch").value.trim().toLowerCase();
  if (query && !`${model.make} ${model.model}`.toLowerCase().includes(query)) return false;
  const min = $("costOmvMin").value === "" ? null : Number($("costOmvMin").value);
  const max = $("costOmvMax").value === "" ? null : Number($("costOmvMax").value);
  if (min != null || max != null) {
    const omvIndex = HISTORY.fields.indexOf("omv");
    const months = selectedCars.size
      ? HISTORY.months.filter((historyMonth) =>
          historyMonth >= $("costChartFrom").value && historyMonth <= $("costChartTo").value)
      : [month];
    const matchesOmv = months.some((historyMonth) => {
      const omv = model.s[historyMonth]?.[omvIndex];
      return omv != null && (min == null || omv >= min) && (max == null || omv <= max);
    });
    if (!matchesOmv) return false;
  }
  return true;
}

function initOmvFilters() {
  $("omvMakeSearch").addEventListener("input", refreshOmvMakes);
  $("omvModelSearch").addEventListener("input", refreshOmvModels);
  $("omvSuggestedGroupsSearch").addEventListener("input", refreshOmvSuggestedGroups);
  $("omvMake").addEventListener("toggle", () => {
    if ($("omvMake").open) $("omvMakeSearch").focus();
  });
  $("omvModel").addEventListener("toggle", () => {
    if ($("omvModel").open) $("omvModelSearch").focus();
  });
  $("omvSuggestedGroups").addEventListener("toggle", () => {
    if ($("omvSuggestedGroups").open) $("omvSuggestedGroupsSearch").focus();
  });
  $("omvChartPanel").addEventListener("toggle", () => {
    if ($("omvChartPanel").open && omvChart) {
      requestAnimationFrame(() => omvChart.resize());
    }
  });
  refreshOmvMakes();
  $("clearOmvCars").addEventListener("click", () => {
    OMV_SELECTED_MODEL_IDS.clear();
    OMV_SELECTED_GROUP_KEYS.clear();
    OMV_MODEL_GROUPS.clear();
    refreshOmvModels();
    refreshOmvSuggestedGroups();
    renderOmvChart();
  });
  $("addOmvGroup").addEventListener("click", addSelectedOmvGroups);
  refreshOmvModels();
  refreshOmvSuggestedGroups();
}

function getOmvPickerQuery(id) {
  return $(`${id}Search`).value.trim().toLowerCase();
}

function updateOmvPickerSummary(id, count, singleLabel, emptyLabel, pluralLabel) {
  const summary = $(`${id}Summary`);
  if (!count) {
    summary.textContent = emptyLabel;
    return;
  }
  summary.textContent = count === 1 ? singleLabel : `${count} ${pluralLabel} selected`;
}

function appendOmvPickerOptions(id, items, selectedValues, onChange, grouped = false) {
  const container = $(`${id}Options`);
  const query = getOmvPickerQuery(id);
  container.replaceChildren();
  let currentGroup = "";
  let shown = 0;
  for (const item of items) {
    if (query && !item.label.toLowerCase().includes(query)) continue;
    if (grouped && item.group !== currentGroup) {
      currentGroup = item.group;
      const heading = document.createElement("span");
      heading.className = "multi-picker-group";
      heading.textContent = currentGroup;
      container.appendChild(heading);
    }
    const label = document.createElement("label");
    label.className = "multi-picker-option";
    if (item.title) label.title = item.title;
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = item.value;
    checkbox.checked = selectedValues.has(item.value);
    checkbox.addEventListener("change", () => onChange(item, checkbox.checked));
    const text = document.createElement("span");
    text.textContent = item.label;
    label.append(checkbox, text);
    container.appendChild(label);
    shown++;
  }
  if (!shown) {
    const empty = document.createElement("span");
    empty.className = "multi-picker-empty";
    empty.textContent = query ? "No matches" : "No options available";
    container.appendChild(empty);
  }
}

function refreshOmvMakes() {
  const makes = [...new Set((HISTORY?.models || []).map((model) => model.make))].sort();
  appendOmvPickerOptions(
    "omvMake",
    makes.map((make) => ({ value: make, label: make })),
    OMV_SELECTED_MAKES,
    (item, checked) => {
      if (checked) OMV_SELECTED_MAKES.add(item.value);
      else OMV_SELECTED_MAKES.delete(item.value);
      updateOmvPickerSummary("omvMake", OMV_SELECTED_MAKES.size, [...OMV_SELECTED_MAKES][0], "All makes", "makes");
      refreshOmvModels();
      refreshOmvSuggestedGroups();
      renderOmvChart();
    },
  );
  updateOmvPickerSummary("omvMake", OMV_SELECTED_MAKES.size, [...OMV_SELECTED_MAKES][0], "All makes", "makes");
}

function refreshOmvModels() {
  const selectedMakes = OMV_SELECTED_MAKES;
  const models = (HISTORY?.models || [])
    .filter((model) => Object.values(model.s || {}).some((values) => values[0] != null))
    .filter((model) => !selectedMakes.size || selectedMakes.has(model.make))
    .sort((a, b) => a.make.localeCompare(b.make) || a.model.localeCompare(b.model) || a.id.localeCompare(b.id));
  const availableIds = new Set(models.map((model) => model.id));
  for (const id of OMV_SELECTED_MODEL_IDS) {
    if (!availableIds.has(id)) OMV_SELECTED_MODEL_IDS.delete(id);
  }
  const items = models.map((model) => {
    const details = [model.fuel, model.cat ? `Cat ${model.cat}` : ""].filter(Boolean).join(", ");
    const label = `${model.model}${details ? ` (${details})` : ""}`;
    return { value: model.id, label, group: model.make };
  });
  appendOmvPickerOptions("omvModel", items, OMV_SELECTED_MODEL_IDS, (item, checked) => {
    if (checked) OMV_SELECTED_MODEL_IDS.add(item.value);
    else OMV_SELECTED_MODEL_IDS.delete(item.value);
    updateOmvPickerSummary(
      "omvModel",
      OMV_SELECTED_MODEL_IDS.size,
      models.find((model) => model.id === item.value)?.model || "1 car selected",
      "Choose cars",
      "cars",
    );
    renderOmvChart();
  }, true);
  updateOmvPickerSummary("omvModel", OMV_SELECTED_MODEL_IDS.size, "1 car selected", "Choose cars", "cars");
  if (!models.length) $("omvNote").textContent = "No models with OMV history are available for the selected makes.";
}

function getOmvModelFamily(model) {
  const family = model.model
    .toUpperCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b\d+(?:\.\d+)?\s*(?:CC|KW|TFSI|TSI|TDI|MHEV|PHEV|BEV)\b/g, " ")
    .replace(/\b\d+(?:\.\d+)?T\b/g, " ")
    .replace(/\b(?:KW|CC|TFSI|TSI|TDI|D|T|I|E|EV|HYBRID|MHEV|PHEV|BEV|SDN|SUV)\b/g, " ")
    .replace(/[^A-Z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
  return family || model.model.toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
}

function getOmvSuggestedGroups() {
  const selectedMakes = OMV_SELECTED_MAKES;
  const groups = new Map();
  for (const model of HISTORY.models) {
    if (!Object.values(model.s || {}).some((values) => values[0] != null)) continue;
    if (selectedMakes.size && !selectedMakes.has(model.make)) continue;
    const family = getOmvModelFamily(model);
    const key = `${model.make}|${family}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(model);
  }
  return [...groups.entries()]
    .filter(([, models]) => models.length > 1)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, models]) => ({ key, models }));
}

function refreshOmvSuggestedGroups() {
  const groups = getOmvSuggestedGroups();
  const availableKeys = new Set(groups.map((group) => group.key));
  for (const key of OMV_SELECTED_GROUP_KEYS) {
    if (!availableKeys.has(key)) OMV_SELECTED_GROUP_KEYS.delete(key);
  }
  const items = groups.map((group) => {
    const names = group.models.map((model) => model.model);
    const summary = names.length > 3 ? `${names.slice(0, 3).join(" / ")} +${names.length - 3} more` : names.join(" / ");
    return {
      value: group.key,
      label: `${group.models[0].make}: ${summary}`,
      title: `Review candidates: ${names.join("; ")}`,
    };
  });
  appendOmvPickerOptions("omvSuggestedGroups", items, OMV_SELECTED_GROUP_KEYS, (item, checked) => {
    if (checked) OMV_SELECTED_GROUP_KEYS.add(item.value);
    else OMV_SELECTED_GROUP_KEYS.delete(item.value);
    updateOmvPickerSummary(
      "omvSuggestedGroups",
      OMV_SELECTED_GROUP_KEYS.size,
      "1 group selected",
      "Choose groups to review",
      "groups",
    );
  });
  updateOmvPickerSummary(
    "omvSuggestedGroups",
    OMV_SELECTED_GROUP_KEYS.size,
    "1 group selected",
    "Choose groups to review",
    "groups",
  );
}

function addSelectedOmvGroups() {
  const groups = getOmvSuggestedGroups();
  if (!OMV_SELECTED_GROUP_KEYS.size) {
    $("omvNote").textContent = "Choose one or more suggested groups first; hover over a group to review its candidate models.";
    return;
  }
  const chosenGroups = groups.filter((group) => OMV_SELECTED_GROUP_KEYS.has(group.key));
  const ids = new Set(chosenGroups.flatMap((group) => group.models.map((model) => model.id)));
  chosenGroups.forEach((group) => {
    OMV_MODEL_GROUPS.set(group.key, {
      label: `${group.models[0].make} ${group.models[0].model.replace(/\s+/g, " ").trim()} family`,
      ids: group.models.map((model) => model.id),
    });
  });
  ids.forEach((id) => OMV_SELECTED_MODEL_IDS.add(id));
  OMV_SELECTED_GROUP_KEYS.clear();
  refreshOmvModels();
  refreshOmvSuggestedGroups();
  renderOmvChart();
}

function renderOmvChart() {
  const canvas = $("omvChart");
  if (!canvas || typeof Chart === "undefined" || !HISTORY) return;
  if (omvChart) {
    omvChart.destroy();
    omvChart = null;
  }
  const selectedIds = OMV_SELECTED_MODEL_IDS;
  const selectedModels = HISTORY.models.filter((model) => selectedIds.has(model.id));
  if (!selectedModels.length) {
    $("omvChartWrap").hidden = true;
    $("omvNote").textContent = "Choose one or more cars to display monthly OMV history.";
    return;
  }
  const monthKeys = HISTORY.months || [];
  $("omvChartWrap").hidden = false;
  const colors = ["#3ddbb0", "#f2b84b", "#5aa9ff", "#ff6b5e", "#b28cff", "#7ee081", "#ff9f5a", "#4fd1e8"];
  const modelColors = new Map(HISTORY.models.map((model, index) => [model.id, colors[index % colors.length]]));
  const groupedIds = new Set();
  const datasets = [];
  for (const [key, group] of OMV_MODEL_GROUPS) {
    if (!group.ids.every((id) => selectedIds.has(id))) continue;
    const models = group.ids
      .map((id) => HISTORY.models.find((model) => model.id === id))
      .filter(Boolean);
    if (models.length < 2) continue;
    models.forEach((model) => groupedIds.add(model.id));
    const sourceByMonth = monthKeys.map((month) =>
      models.find((model) => model.s[month]?.[0] != null) || null,
    );
    datasets.push({
      label: group.label || key,
      data: sourceByMonth.map((model, index) => model?.s[monthKeys[index]]?.[0] ?? null),
      borderColor: colors[0],
      backgroundColor: colors[0],
      borderWidth: 2,
      pointRadius: 3,
      pointBackgroundColor: sourceByMonth.map((model) => model ? modelColors.get(model.id) : colors[0]),
      pointBorderColor: sourceByMonth.map((model) => model ? modelColors.get(model.id) : colors[0]),
      segment: {
        borderColor: (context) => {
          const source = sourceByMonth[context.p1DataIndex] || sourceByMonth[context.p0DataIndex];
          return source ? modelColors.get(source.id) : colors[0];
        },
      },
      spanGaps: true,
      omvSourceLabels: sourceByMonth.map((model) => model ? `${model.make} ${model.model}` : null),
    });
  }
  const individualModels = selectedModels.filter((model) => !groupedIds.has(model.id));
  individualModels.forEach((model) => {
    const color = modelColors.get(model.id);
    datasets.push({
      label: `${model.make} ${model.model}`,
      data: monthKeys.map((month) => model.s[month]?.[0] ?? null),
      borderColor: color,
      backgroundColor: color,
      borderWidth: 2,
      pointRadius: 2,
      spanGaps: true,
    });
  });
  $("omvNote").textContent = `${datasets.length} line series shown; grouped-model line segments change color to identify the variant supplying each point.`;
  omvChart = new Chart(canvas, {
    type: "line",
    data: {
      labels: monthKeys,
      datasets,
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "nearest", intersect: false },
      plugins: {
        legend: { display: true, position: "bottom", labels: { color: "#9aa3bd" } },
        tooltip: {
          callbacks: {
            afterLabel(context) {
              return context.dataset.omvSourceLabels?.[context.dataIndex]
                ? `Model: ${context.dataset.omvSourceLabels[context.dataIndex]}`
                : "";
            },
          },
        },
      },
      scales: {
        x: { ticks: { color: "#9aa3bd", maxRotation: 45 } },
        y: {
          ticks: { color: "#9aa3bd", callback: (value) => fmtMoney(value) },
          grid: { color: "#2c3557" },
        },
      },
    },
  });
}

function refreshModels() {
  const make = $("costMake") ? $("costMake").value : "__all__";
  const mod = $("costModel");
  if (!mod) return;
  mod.innerHTML = '<option value="__all__">All models</option>';
  let list = COSTS;
  if (make !== "__all__") list = list.filter(r=>r.make===make);
  [...new Set(list.map(r=>r.model))].sort().forEach(x=>mod.add(new Option(x,x)));
}

function chartOpts() {
  return {
    responsive: true,
    maintainAspectRatio: false,
    resizeDelay: 0,
    interaction: { mode: "index", intersect: false },
    plugins: { legend: { labels: { color: "#e8ecf5" } }, tooltip: { mode: "index", intersect: false } },
    scales: {
      x: { ticks: { color: "#9aa3bd", maxRotation: 45, font: { size: 10 } }, grid: { display: false } },
      y: { ticks: { color: "#9aa3bd", callback: (v) => "$" + (v / 1000) + "k" }, grid: { color: "#2c3557" } },
    },
  };
}

function exportCostWorkbook() {
  if (!window.XLSX) {
    alert("Excel export is unavailable because the spreadsheet library did not load. Check your internet connection and reload.");
    return;
  }
  const workbook = XLSX.utils.book_new();
  const addSheet = (name, rows) => {
    if (rows.length) XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), name);
  };
  const costRows = filtered();
  const omvMovers = getOmvChanges();
  const fields = [
    ["Make", "make"], ["Model", "model"], ["Fuel", "fuel"], ["COE category", "coe_cat"],
    ["CC", "cc"], ["KW", "kw"], ["OMV", "omv"], ["ARF", "arf"],
    ["GST / Excise", "gst_excise"], ["VES", "ves"], ["EEAI", "eeai"],
    ["Registration fee", "regn_fee"], ["COE", "coe"], ["Basic ex COE", "basic_ex_coe"],
    ["Basic with COE", "basic_with_coe"], ["Price ex COE", "price_ex_coe"],
    ["Price with COE", "price_with_coe"], ["Diff with COE", "diff_with_coe"],
  ];
  addSheet("Cost Breakdown", [
    fields.map(([label]) => label),
    ...costRows.map((row) => fields.map(([, field]) => row[field] ?? "")),
  ]);
  addSheet("OMV Changes", [
    ["Make", "Model", "Comparison basis", "Baseline OMV", "Current month", "Current OMV", "Change", "Change (%)"],
    ...omvMovers.changes.map((item) => [
      item.make, item.model, omvMovers.baselineLabel, item.previous, omvMovers.currentMonth,
      item.current, item.change, item.percent,
    ]),
  ]);
  const addChart = (chartId, sheetName) => {
    const chart = Chart.getChart(chartId);
    if (!chart) return;
    const rows = [["Series", ...(chart.data.labels || [])]];
    chart.data.datasets.forEach((dataset, index) => {
      rows.push([dataset.label || `Series ${index + 1}`, ...(dataset.data || [])]);
    });
    addSheet(sheetName, rows);
  };
  addChart("costChart", "Cost Overview");
  addChart("omvChart", "OMV Over Time");
  XLSX.writeFile(workbook, "SGCarData-costs.xlsx");
}

load();
