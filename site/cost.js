// SG Car Cost Tracker
const $ = (id) => document.getElementById(id);
const fmt = (n) => (n == null ? "—" : n.toLocaleString("en-SG"));
const fmtMoney = (n) => (n == null ? "—" : "$" + n.toLocaleString("en-SG"));

let COSTS = [];
let HISTORY = null;
let costChart = null;
let omvChart = null;
let OMV_MODEL_GROUPS = new Map();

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
  });
  $("costChartTo").addEventListener("change", () => {
    if ($("costChartTo").value < $("costChartFrom").value) {
      $("costChartFrom").value = $("costChartTo").value;
    }
    renderChart();
  });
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
  renderChart(rows);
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
  const makes = [...new Set((HISTORY?.models || []).map((model) => model.make))].sort();
  makes.forEach((make) => $("omvMake").add(new Option(make, make)));
  $("omvMake").addEventListener("change", () => {
    const hasSelection = [...$("omvMake").selectedOptions].some((option) => option.value);
    const placeholder = [...$("omvMake").options].find((option) => !option.value);
    if (placeholder) placeholder.selected = !hasSelection;
    refreshOmvModels();
    refreshOmvSuggestedGroups();
    renderOmvChart();
  });
  $("omvModel").addEventListener("change", () => {
    const hasSelection = [...$("omvModel").selectedOptions].some((option) => option.value);
    const placeholder = [...$("omvModel").options].find((option) => !option.value);
    if (placeholder) placeholder.selected = !hasSelection;
    renderOmvChart();
  });
  $("clearOmvCars").addEventListener("click", () => {
    OMV_MODEL_GROUPS.clear();
    [...$("omvModel").options].forEach((option) => {
      option.selected = !option.value;
    });
    [...$("omvSuggestedGroups").options].forEach((option) => {
      option.selected = false;
    });
    renderOmvChart();
  });
  $("addOmvGroup").addEventListener("click", addSelectedOmvGroups);
  refreshOmvModels();
  refreshOmvSuggestedGroups();
}

function refreshOmvModels() {
  const select = $("omvModel");
  const selectedIds = new Set([...select.selectedOptions].map((option) => option.value).filter(Boolean));
  const selectedMakes = new Set([...$("omvMake").selectedOptions].map((option) => option.value).filter(Boolean));
  const models = (HISTORY?.models || [])
    .filter((model) => Object.values(model.s || {}).some((values) => values[0] != null))
    .filter((model) => !selectedMakes.size || selectedMakes.has(model.make))
    .sort((a, b) => a.make.localeCompare(b.make) || a.model.localeCompare(b.model) || a.id.localeCompare(b.id));
  select.innerHTML = '<option value="" disabled>Select cars</option>';
  let currentMake = "";
  let group = null;
  for (const model of models) {
    if (model.make !== currentMake) {
      currentMake = model.make;
      group = document.createElement("optgroup");
      group.label = currentMake;
      select.appendChild(group);
    }
    const details = [model.fuel, model.cat ? `Cat ${model.cat}` : ""].filter(Boolean).join(", ");
    const label = `${model.model}${details ? ` (${details})` : ""}`;
    const option = new Option(label, model.id);
    option.selected = selectedIds.has(model.id);
    group.appendChild(option);
  }
  if (!selectedIds.size) select.options[0].selected = true;
  select.disabled = !models.length;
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
  const selectedMakes = new Set([...$("omvMake").selectedOptions].map((option) => option.value).filter(Boolean));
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
  const select = $("omvSuggestedGroups");
  select.innerHTML = '<option value="">Suggested model groups (same make)</option>';
  for (const group of getOmvSuggestedGroups()) {
    const names = group.models.map((model) => model.model);
    const summary = names.length > 3 ? `${names.slice(0, 3).join(" / ")} +${names.length - 3} more` : names.join(" / ");
    const option = new Option(`${group.models[0].make}: ${summary}`, group.key);
    option.title = `Review candidates: ${names.join("; ")}`;
    select.add(option);
  }
}

function addSelectedOmvGroups() {
  const groups = getOmvSuggestedGroups();
  const selectedGroups = new Set([...$("omvSuggestedGroups").selectedOptions].map((option) => option.value).filter(Boolean));
  if (!selectedGroups.size) {
    $("omvNote").textContent = "Choose one or more suggested groups first; candidate model names are available in each option's details.";
    return;
  }
  const chosenGroups = groups.filter((group) => selectedGroups.has(group.key));
  const ids = new Set(chosenGroups.flatMap((group) => group.models.map((model) => model.id)));
  chosenGroups.forEach((group) => {
    OMV_MODEL_GROUPS.set(group.key, {
      label: `${group.models[0].make} ${group.models[0].model.replace(/\s+/g, " ").trim()} family`,
      ids: group.models.map((model) => model.id),
    });
  });
  [...$("omvModel").options].forEach((option) => {
    if (ids.has(option.value)) option.selected = true;
  });
  const placeholder = [...$("omvModel").options].find((option) => !option.value);
  if (placeholder) placeholder.selected = false;
  [...$("omvSuggestedGroups").options].forEach((option) => { option.selected = false; });
  renderOmvChart();
}

function renderOmvChart() {
  const canvas = $("omvChart");
  if (!canvas || typeof Chart === "undefined" || !HISTORY) return;
  if (omvChart) {
    omvChart.destroy();
    omvChart = null;
  }
  const selectedIds = new Set([...$("omvModel").selectedOptions].map((option) => option.value).filter(Boolean));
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
