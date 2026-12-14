const $ = (id) => document.getElementById(id);
const STORAGE_KEY = "sgcardata-policy-landmarks-v1";
const COLORS = { coe: "#f2b84b", registrations: "#3ddbb0", cost: "#5aa9ff" };
const BODY_NAMES = { CPE: "Coupe", HB: "Hatchback", MPV: "MPV", SDN: "Sedan", STW: "Station Wagon", SUV: "SUV" };

let registrations = [];
let coeRows = [];
let history = null;
let chart = null;
let landmarks = [];
let exportState = null;

function selected(id) {
  return new Set([...$(id).selectedOptions].map((option) => option.value).filter(Boolean));
}

function addOptions(id, values, labels = (value) => value) {
  const select = $(id);
  select.innerHTML = "";
  values.forEach((value) => select.add(new Option(labels(value), value)));
}

function monthText(month) {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(year, monthNumber - 1, 1).toLocaleDateString("en-SG", { month: "short", year: "numeric" });
}

function loadLandmarks() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    landmarks = saved ? JSON.parse(saved) : [];
    if (!Array.isArray(landmarks) || landmarks.some((item) =>
      !item || typeof item.id !== "string" || typeof item.date !== "string" ||
      typeof item.title !== "string" || typeof item.details !== "string"
    )) throw new Error("Saved landmarks have an invalid format.");
  } catch (error) {
    $("landmarkStatus").textContent = `Could not load saved landmarks: ${error.message}`;
    landmarks = [];
  }
}

async function loadData() {
  try {
    const [registrationResponse, coeResponse, historyResponse] = await Promise.all([
      fetch("data/registrations.json"),
      fetch("data/coe.json"),
      fetch("data/cost_history.json"),
    ]);
    for (const [response, label] of [
      [registrationResponse, "registrations"],
      [coeResponse, "COE"],
      [historyResponse, "car cost history"],
    ]) {
      if (!response.ok) throw new Error(`Could not load ${label}: HTTP ${response.status}`);
    }
    [registrations, coeRows, history] = await Promise.all([
      registrationResponse.json(), coeResponse.json(), historyResponse.json(),
    ]);
    initializeControls();
    loadLandmarks();
    renderLandmarks();
    render();
  } catch (error) {
    $("filterNote").textContent = `Unable to load correlation data: ${error.message}`;
    console.error(error);
  }
}

function initializeControls() {
  const months = [...new Set([
    ...registrations.map((row) => row.m),
    ...coeRows.map((row) => row.d.slice(0, 7)),
    ...(history.months || []),
  ])].sort();
  addOptions("fromMonth", months);
  addOptions("toMonth", months);
  $("fromMonth").value = registrations.length ? registrations.reduce((min, row) => row.m < min ? row.m : min, registrations[0].m) : months[0];
  $("toMonth").value = registrations.length ? registrations.reduce((max, row) => row.m > max ? row.m : max, registrations[0].m) : months.at(-1);
  addOptions("makes", [...new Set(registrations.map((row) => row.make).filter(Boolean))].sort());
  addOptions("importers", [...new Set(registrations.map((row) => row.importer).filter(Boolean))].sort());
  addOptions("fuels", [...new Set(registrations.map((row) => row.fuel).filter(Boolean))].sort());
  addOptions("bodies", [...new Set(registrations.map((row) => row.body).filter(Boolean))].sort(), (body) => BODY_NAMES[body] || body);
  ["fromMonth", "toMonth", "scale", "coeCategory", "costMetric", "showCoe", "showRegistrations", "showCost",
    "makes", "importers", "fuels", "bodies"].forEach((id) => $(id).addEventListener("change", render));
  $("fromMonth").addEventListener("change", () => {
    if ($("fromMonth").value > $("toMonth").value) $("toMonth").value = $("fromMonth").value;
    render();
  });
  $("toMonth").addEventListener("change", () => {
    if ($("toMonth").value < $("fromMonth").value) $("fromMonth").value = $("toMonth").value;
    render();
  });
  $("clearFilters").addEventListener("click", () => {
    ["makes", "importers", "fuels", "bodies"].forEach((id) => {
      [...$(id).options].forEach((option) => { option.selected = false; });
    });
    render();
  });
  $("exportCorrelations").addEventListener("click", exportWorkbook);
  $("landmarkForm").addEventListener("submit", saveLandmark);
  $("landmarkDate").value = `${$("toMonth").value}-01`;
  const menu = document.querySelector(".header-nav");
  const toggleMenu = (open) => {
    document.body.classList.toggle("menu-open", open);
    menu.style.display = open ? "flex" : "none";
    document.querySelector(".hamburger").setAttribute("aria-expanded", String(open));
  };
  document.querySelector(".hamburger").addEventListener("click", () => toggleMenu(true));
  document.querySelector(".menu-close").addEventListener("click", () => toggleMenu(false));
  menu.querySelectorAll("a").forEach((link) => link.addEventListener("click", () => toggleMenu(false)));
  const updateMenu = () => {
    if (window.innerWidth > 900) {
      menu.style.display = "flex";
      document.body.classList.remove("menu-open");
      document.querySelector(".hamburger").setAttribute("aria-expanded", "false");
    } else if (!document.body.classList.contains("menu-open")) {
      menu.style.display = "none";
    }
  };
  window.addEventListener("resize", updateMenu);
  updateMenu();
}

function filteredRegistrationRows({ excludeMakes = false, beforeWindow = false } = {}) {
  const makes = selected("makes");
  const importers = selected("importers");
  const fuels = selected("fuels");
  const bodies = selected("bodies");
  return registrations.filter((row) =>
    (beforeWindow ? row.m <= $("toMonth").value : row.m >= $("fromMonth").value && row.m <= $("toMonth").value) &&
    (excludeMakes || !makes.size || makes.has(row.make)) &&
    (!importers.size || importers.has(row.importer)) &&
    (!fuels.size || fuels.has(row.fuel)) &&
    (!bodies.size || bodies.has(row.body))
  );
}

function coeByMonth() {
  const category = $("coeCategory").value;
  const grouped = new Map();
  for (const row of coeRows) {
    const month = row.d.slice(0, 7);
    if (month < $("fromMonth").value || month > $("toMonth").value) continue;
    if (category !== "both" && row.c !== category) continue;
    if (!grouped.has(month)) grouped.set(month, []);
    grouped.get(month).push(row.p);
  }
  return new Map([...grouped].map(([month, values]) => [month, values.reduce((sum, value) => sum + value, 0) / values.length]));
}

function registrationByMonth(rows) {
  const totals = new Map();
  rows.forEach((row) => totals.set(row.m, (totals.get(row.m) || 0) + row.u));
  return totals;
}

function costAveragesByMake(rows, { includeAllMonths = false } = {}) {
  const makes = selected("makes");
  const fuels = selected("fuels");
  const importers = selected("importers");
  const bodies = selected("bodies");
  const restrictedRegistrationFilters = importers.size > 0 || bodies.size > 0;
  const eligibleByMonth = new Map();
  rows.forEach((row) => {
    if (!eligibleByMonth.has(row.m)) eligibleByMonth.set(row.m, new Set());
    eligibleByMonth.get(row.m).add(`${row.make}|${row.fuel}`);
  });
  const category = $("coeCategory").value;
  const fieldIndex = history.fields.indexOf($("costMetric").value);
  const sums = new Map();
  const counts = new Map();
  for (const model of history.models || []) {
    if (makes.size && !makes.has(model.make)) continue;
    if (fuels.size && !fuels.has(model.fuel)) continue;
    if (category !== "both" && model.cat !== category) continue;
    for (const month of history.months || []) {
      if ((!includeAllMonths && month < $("fromMonth").value) || month > $("toMonth").value) continue;
      if (restrictedRegistrationFilters && !eligibleByMonth.get(month)?.has(`${model.make}|${model.fuel}`)) continue;
      const value = model.s[month]?.[fieldIndex];
      if (value == null) continue;
      const key = `${month}|${model.make}`;
      sums.set(key, (sums.get(key) || 0) + value);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  return new Map([...sums].map(([key, sum]) => [key, sum / counts.get(key)]));
}

function costSeriesByMonth(costByMake) {
  const sums = new Map();
  const counts = new Map();
  for (const [key, value] of costByMake) {
    const month = key.slice(0, 7);
    if (month < $("fromMonth").value || month > $("toMonth").value) continue;
    sums.set(month, (sums.get(month) || 0) + value);
    counts.set(month, (counts.get(month) || 0) + 1);
  }
  return new Map([...sums].map(([month, sum]) => [month, sum / counts.get(month)]));
}

function monthlyTotals(rows) {
  const totals = new Map();
  rows.forEach((row) => {
    const key = `${row.m}|${row.make}`;
    totals.set(key, (totals.get(key) || 0) + row.u);
  });
  return totals;
}

function changeStats(start, end) {
  if (start == null || end == null) return { change: null, percent: null };
  const change = end - start;
  return { change, percent: start === 0 ? null : change / Math.abs(start) * 100 };
}

function latestMonthAtOrBefore(months, target) {
  return months.filter((month) => month <= target).sort().at(-1) || null;
}

function makeOverview(rows, allFilteredRows, costByMake) {
  const periodReg = monthlyTotals(rows);
  const allTimeReg = monthlyTotals(filteredRegistrationRows({ beforeWindow: true }));
  const allPeriodReg = monthlyTotals(allFilteredRows);
  const availableMonths = [...new Set(rows.map((row) => row.m))].sort();
  const latestRegMonth = latestMonthAtOrBefore(availableMonths, $("toMonth").value);
  const allRegMonths = [...new Set(registrations.filter((row) => row.m <= $("toMonth").value).map((row) => row.m))].sort();
  const previousRegMonth = latestRegMonth ? latestMonthAtOrBefore(allRegMonths, previousMonth(latestRegMonth)) : null;
  const costMonths = [...new Set([...costByMake.keys()].map((key) => key.slice(0, 7)))].sort();
  const latestCostMonth = latestMonthAtOrBefore(costMonths, $("toMonth").value);
  const previousCostMonth = latestCostMonth ? latestMonthAtOrBefore(costMonths, previousMonth(latestCostMonth)) : null;
  const totalReg = [...allPeriodReg.values()].reduce((sum, value) => sum + value, 0);
  const makeTotals = new Map();
  periodReg.forEach((value, key) => {
    const make = key.slice(key.indexOf("|") + 1);
    makeTotals.set(make, (makeTotals.get(make) || 0) + value);
  });
  const makes = selected("makes").size
    ? [...selected("makes")]
    : [...makeTotals].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([make]) => make);
  const cards = [];
  for (const make of makes) {
    const windowRegistrations = makeTotals.get(make) || 0;
    const latestRegistrations = latestRegMonth ? periodReg.get(`${latestRegMonth}|${make}`) || 0 : null;
    const previousRegistrations = previousRegMonth ? allTimeReg.get(`${previousRegMonth}|${make}`) || 0 : null;
    const regChange = changeStats(previousRegistrations, latestRegistrations);
    const currentCost = latestCostMonth ? costByMake.get(`${latestCostMonth}|${make}`) : null;
    const previousCost = previousCostMonth ? costByMake.get(`${previousCostMonth}|${make}`) : null;
    const costChange = changeStats(previousCost, currentCost);
    cards.push({
      make, windowRegistrations, share: totalReg ? windowRegistrations / totalReg * 100 : null,
      latestRegistrations, previousRegistrations, regChange,
      currentCost, previousCost, costChange, latestRegMonth, previousRegMonth, latestCostMonth, previousCostMonth,
    });
  }
  return { cards, totalReg, latestRegMonth, previousRegMonth, latestCostMonth, previousCostMonth };
}

function previousMonth(month) {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(year, monthNumber - 2, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function rankingRows(rows, costByMake) {
  const registrationMonths = [...new Set(rows.map((row) => row.m))].sort();
  const startMonth = registrationMonths[0];
  const endMonth = registrationMonths.at(-1);
  const costMonths = [...new Set([...costByMake.keys()]
    .map((key) => key.slice(0, 7))
    .filter((month) => month >= $("fromMonth").value && month <= $("toMonth").value))].sort();
  const makeNames = new Set([
    ...rows.map((row) => row.make),
    ...[...costByMake.keys()]
      .filter((key) => key.slice(0, 7) >= $("fromMonth").value && key.slice(0, 7) <= $("toMonth").value)
      .map((key) => key.slice(key.indexOf("|") + 1)),
  ]);
  const regTotals = monthlyTotals(rows);
  const result = [];
  for (const make of makeNames) {
    const regStart = regTotals.get(`${startMonth}|${make}`) ?? 0;
    const regEnd = regTotals.get(`${endMonth}|${make}`) ?? 0;
    const regChange = changeStats(regStart, regEnd);
    const costsForMake = costMonths
      .map((month) => [`${month}|${make}`, costByMake.get(`${month}|${make}`)])
      .filter(([, value]) => value != null);
    const costStart = costsForMake[0]?.[1] ?? null;
    const costEnd = costsForMake.at(-1)?.[1] ?? null;
    const costChange = changeStats(costStart, costEnd);
    result.push({ make, regStart, regEnd, regChange, costStart, costEnd, costChange });
  }
  const measure = $("rankingMeasure")?.value || "registrations-units";
  const cost = measure.startsWith("cost-");
  const percentage = measure.endsWith("percent");
  const property = cost ? "costChange" : "regChange";
  const getScore = (row) => percentage ? row[property].percent : row[property].change;
  const score = (row) => {
    const value = getScore(row);
    if (value != null) return value;
    const change = row[property].change;
    if (percentage && change > 0) return Number.POSITIVE_INFINITY;
    return null;
  };
  return result.filter((row) => score(row) != null).sort((a, b) => {
    const difference = score(b) - score(a);
    return Number.isNaN(difference) ? (b[property].change || 0) - (a[property].change || 0) : difference;
  });
}

function indexed(values) {
  const base = values.find((value) => value != null && Number.isFinite(value) && value !== 0);
  return values.map((value) => value == null || base == null ? null : value / base * 100);
}

const landmarkPlugin = {
  id: "policyLandmarks",
  afterDatasetsDraw(chartInstance) {
    const { ctx, chartArea, scales } = chartInstance;
    if (!chartArea || !scales.x) return;
    ctx.save();
    ctx.font = "11px sans-serif";
    for (const landmark of landmarks) {
      const month = landmark.date.slice(0, 7);
      const index = chartInstance.data.labels.indexOf(month);
      if (index < 0) continue;
      const x = scales.x.getPixelForValue(index);
      ctx.strokeStyle = "#ff6b5e";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x, chartArea.top);
      ctx.lineTo(x, chartArea.bottom);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#ff9b91";
      ctx.fillText(landmark.title.slice(0, 20), Math.min(x + 4, chartArea.right - 90), chartArea.top + 13);
    }
    ctx.restore();
  },
};

function render() {
  if (typeof Chart === "undefined" || !history) return;
  const rows = filteredRegistrationRows();
  const allFilteredRows = filteredRegistrationRows({ excludeMakes: true });
  const costByMake = costAveragesByMake(filteredRegistrationRows({ beforeWindow: true }), { includeAllMonths: true });
  const overview = makeOverview(rows, allFilteredRows, costByMake);
  const regSeries = registrationByMonth(rows);
  const costSeries = costSeriesByMonth(costByMake);
  const coeSeries = coeByMonth();
  const months = [...new Set([
    ...regSeries.keys(), ...costSeries.keys(), ...coeSeries.keys(),
  ])].filter((month) => month >= $("fromMonth").value && month <= $("toMonth").value).sort();
  const indexedMode = $("scale").value === "index";
  const datasets = [];
  const addDataset = (label, values, color, axis, dollar) => {
    const data = months.map((month) => values.get(month) ?? null);
    datasets.push({
      label,
      data: indexedMode ? indexed(data) : data,
      borderColor: color,
      backgroundColor: color,
      pointRadius: months.length > 40 ? 0 : 2,
      borderWidth: 2,
      spanGaps: true,
      yAxisID: indexedMode ? "y" : axis,
      dollar,
    });
  };
  if ($("showCoe").checked) addDataset(`COE premium (${ $("coeCategory").value === "both" ? "A+B average" : `Cat ${$("coeCategory").value}` })`, coeSeries, COLORS.coe, "y", true);
  if ($("showRegistrations").checked) addDataset("Registrations", regSeries, COLORS.registrations, "registrations", false);
  if ($("showCost").checked) addDataset(`Average ${$("costMetric").selectedOptions[0].textContent}`, costSeries, COLORS.cost, "y", true);
  chart?.destroy();
  const ctx = $("correlationChart");
  if (!months.length || !datasets.length) {
    $("filterNote").textContent = "No data is available for this date range and filter combination.";
    chart = null;
    exportState = { months, regSeries, costSeries, coeSeries, costByMake, overview, rows };
    return;
  }
  const scaleDefinition = {
    x: { ticks: { maxTicksLimit: 12, callback: (value) => monthText(months[value]) } },
    y: {
      type: "linear", position: "left",
      title: { display: true, text: indexedMode ? "Index (first value = 100)" : "S$" },
      ticks: { callback: (value) => indexedMode ? value : `$${Number(value).toLocaleString("en-SG")}` },
    },
  };
  if (!indexedMode) scaleDefinition.registrations = {
    type: "linear", position: "right", grid: { drawOnChartArea: false },
    title: { display: true, text: "Registrations" },
    ticks: { callback: (value) => Number(value).toLocaleString("en-SG") },
  };
  chart = new Chart(ctx, {
    type: "line",
    data: { labels: months, datasets },
    plugins: [landmarkPlugin],
    options: {
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { position: "bottom" },
        tooltip: { callbacks: {
          title: (items) => items.length ? monthText(items[0].label) : "",
          label: (item) => indexedMode
            ? `${item.dataset.label}: ${item.raw == null ? "no data" : item.raw.toFixed(1)}`
            : `${item.dataset.label}: ${item.raw == null ? "no data" : item.dataset.dollar ? `$${Number(item.raw).toLocaleString("en-SG", { maximumFractionDigits: 0 })}` : Number(item.raw).toLocaleString("en-SG")}`,
        } },
      },
      scales: scaleDefinition,
    },
  });
  exportState = { months, regSeries, costSeries, coeSeries, costByMake, overview, rows };
  const importerBodyNote = selected("importers").size || selected("bodies").size
    ? "Importer/body filters use registrations to determine eligible makes and fuel types; cost snapshots do not contain importer or body fields."
    : "";
  $("filterNote").textContent = `${rows.length.toLocaleString("en-SG")} registration records match. Registrations and cost history have shorter coverage than COE.${importerBodyNote ? ` ${importerBodyNote}` : ""}`;
}

function exportWorkbook() {
  if (!window.XLSX) {
    alert("Excel export is unavailable because the workbook library could not be loaded.");
    return;
  }
  if (!exportState) {
    alert("Correlation data is not ready to export.");
    return;
  }
  const { months, regSeries, costSeries, coeSeries, costByMake, overview, rows } = exportState;
  const chartData = [["Month", "COE premium (S$)", "Registrations", `Average ${$("costMetric").selectedOptions[0].textContent} (S$)`,
    "COE index", "Registrations index", "Cost index"]];
  const coeIndexed = indexed(months.map((month) => coeSeries.get(month) ?? null));
  const regIndexed = indexed(months.map((month) => regSeries.get(month) ?? null));
  const costIndexed = indexed(months.map((month) => costSeries.get(month) ?? null));
  months.forEach((month, index) => chartData.push([
    month, coeSeries.get(month) ?? null, regSeries.get(month) ?? null, costSeries.get(month) ?? null,
    coeIndexed[index], regIndexed[index], costIndexed[index],
  ]));
  const regByMake = [["Month", "Make", "Registrations"]];
  const regTotals = monthlyTotals(rows);
  [...regTotals].sort(([a], [b]) => a.localeCompare(b)).forEach(([key, value]) => {
    const separator = key.indexOf("|");
    regByMake.push([key.slice(0, separator), key.slice(separator + 1), value]);
  });
  const costByMakeRows = [["Month", "Make", `Average ${$("costMetric").selectedOptions[0].textContent} (S$)`]];
  [...costByMake].sort(([a], [b]) => a.localeCompare(b)).forEach(([key, value]) => {
    const separator = key.indexOf("|");
    costByMakeRows.push([key.slice(0, separator), key.slice(separator + 1), value]);
  });
  const overviewRows = [["Make", "Window registrations", "Window market share (%)", "Latest registration month",
    "Latest month registrations", "Previous month", "Registration change", "Registration change (%)",
    "Latest cost month", "Average cost (S$)", "Previous cost month", "Cost change (S$)", "Cost change (%)"]];
  overview.cards.forEach((item) => overviewRows.push([
    item.make, item.windowRegistrations, item.share, item.latestRegMonth, item.latestRegistrations,
    item.previousRegMonth, item.regChange.change, item.regChange.percent, item.latestCostMonth,
    item.currentCost, item.previousCostMonth, item.costChange.change, item.costChange.percent,
  ]));
  const moverRows = [["Dataset", "Make", "Start month", "Start value", "End month", "End value", "Change", "Change (%)"]];
  rankingRows(rows, costByMake).forEach((item) => {
    moverRows.push(["Registrations", item.make, $("fromMonth").value, item.regStart, $("toMonth").value, item.regEnd,
      item.regChange.change, item.regChange.percent]);
    if (item.costStart != null || item.costEnd != null) {
      moverRows.push([`Average ${$("costMetric").selectedOptions[0].textContent}`, item.make, $("fromMonth").value,
        item.costStart, $("toMonth").value, item.costEnd, item.costChange.change, item.costChange.percent]);
    }
  });
  const filterRows = [
    ["Filter", "Selection"],
    ["From", $("fromMonth").value], ["To", $("toMonth").value],
    ["Makes", [...selected("makes")].join(", ") || "All"],
    ["AMD / PI", [...selected("importers")].join(", ") || "All"],
    ["Fuel types", [...selected("fuels")].join(", ") || "All"],
    ["Body types", [...selected("bodies")].join(", ") || "All"],
    ["COE category", $("coeCategory").selectedOptions[0].textContent],
    ["Cost metric", $("costMetric").selectedOptions[0].textContent],
    ["Chart scale", $("scale").selectedOptions[0].textContent],
  ];
  const landmarkRows = [["Date", "Landmark", "Details"], ...landmarks.map((item) => [item.date, item.title, item.details])];
  const workbook = XLSX.utils.book_new();
  [
    ["Chart data", chartData], ["Registration by make", regByMake], ["Cost by make", costByMakeRows],
    ["Overview", overviewRows], ["Movers", moverRows], ["Landmarks", landmarkRows], ["Filters", filterRows],
  ].forEach(([name, data]) => XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(data), name));
  XLSX.writeFile(workbook, "SGCarData-correlations.xlsx");
}

function persistLandmarks() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(landmarks));
    $("landmarkStatus").textContent = `${landmarks.length} landmark${landmarks.length === 1 ? "" : "s"} saved in this browser.`;
    return true;
  } catch (error) {
    $("landmarkStatus").textContent = `Could not save landmarks: ${error.message}`;
    return false;
  }
}

function saveLandmark(event) {
  event.preventDefault();
  const date = $("landmarkDate").value;
  const title = $("landmarkTitle").value.trim();
  if (!date || !title) return;
  landmarks.push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    date,
    title,
    details: $("landmarkDetails").value.trim(),
  });
  landmarks.sort((a, b) => a.date.localeCompare(b.date));
  persistLandmarks();
  renderLandmarks();
  chart?.update();
  $("landmarkTitle").value = "";
  $("landmarkDetails").value = "";
}

function renderLandmarks() {
  const tbody = $("landmarkTable").tBodies[0];
  tbody.replaceChildren();
  landmarks.forEach((landmark) => {
    const row = tbody.insertRow();
    const dateCell = row.insertCell();
    dateCell.textContent = landmark.date;
    const titleCell = row.insertCell();
    titleCell.textContent = landmark.title;
    const detailsCell = row.insertCell();
    detailsCell.textContent = landmark.details || "—";
    const actionCell = row.insertCell();
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn ghost";
    button.textContent = "Remove";
    button.addEventListener("click", () => {
      landmarks = landmarks.filter((item) => item.id !== landmark.id);
      if (persistLandmarks()) {
        renderLandmarks();
        chart?.update();
      } else {
        landmarks.push(landmark);
      }
    });
    actionCell.appendChild(button);
  });
}

loadData();
