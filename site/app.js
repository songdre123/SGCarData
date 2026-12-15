// SG Car Data Dashboard
const $ = (id) => document.getElementById(id);
const fmt = (n) => (n == null ? "—" : n.toLocaleString("en-SG"));

let ALL = [];
let MONTHS = [];
let LATEST = "";
let SCOPE = { year: "__all__", month: "__all__" };
let OVERVIEW_SORT = { key: "u", direction: "desc" };
const TABLE_PERIOD_DEFAULTS = new Map();
let BMW_SIME_SHARE = 60;
let monthlyChart = null;
let fuelChart = null;
let bodyChart = null;
let makeChart = null;
let registrationTrendChart = null;
let marketShareChart = null;
let windowYtdChart = null;
let windowYtdShareChart = null;

async function load() {
  const meta = await (await fetch("data/meta.json")).json();
  MONTHS = meta.months;
  LATEST = meta.latest;
  ALL = await (await fetch("data/registrations.json")).json();
  initScope();
  initTableTimeframes();
  initFilters();
  initRegistrationTrendFilters();
  initRegistrationPivot();
  initRegistrationWindow();
  $("exportRegistrations").addEventListener("click", exportRegistrationsWorkbook);
  render();
}
function getCurrentYear() {
  const now = new Date();
  return now.getFullYear().toString();
}

function selectedFilterValues(id) {
  const select = $(id);
  return select
    ? new Set([...select.selectedOptions].map((option) => option.value).filter(Boolean))
    : new Set();
}

function resetMultiFilter(id) {
  const select = $(id);
  if (!select) return;
  [...select.options].forEach((option) => {
    option.selected = option.value === "";
  });
}

function addMultiFilterListener(id, onChange) {
  const select = $(id);
  if (!select) return;
  select.addEventListener("change", () => {
    const hasSelection = [...select.selectedOptions].some((option) => option.value);
    const placeholder = [...select.options].find((option) => option.value === "");
    if (placeholder) placeholder.selected = !hasSelection;
    onChange();
  });
}

function initPanelToggles() {
  const animations = new WeakMap();
  document.querySelectorAll("details.panel").forEach((panel, index) => {
    const summary = panel.querySelector(":scope > summary");
    const content = panel.querySelector(":scope > .panel-content");
    const button = summary?.querySelector(".panel-toggle");
    if (!summary || !content || !button) return;

    content.id = `panel-content-${index + 1}`;
    button.setAttribute("aria-controls", content.id);
    button.setAttribute("aria-expanded", String(panel.open));
    const panelName = button.getAttribute("aria-label").replace(/^(Collapse|Expand)\s+/, "");
    button.setAttribute("aria-label", `${panel.open ? "Collapse" : "Expand"} ${panelName}`);
    summary.addEventListener("click", (event) => {
      event.preventDefault();
      if (event.target.closest(".panel-toggle") !== button) return;

      const opening = button.getAttribute("aria-expanded") !== "true";
      const previous = animations.get(panel);
      const computed = getComputedStyle(content);
      const fromHeight = previous ? content.getBoundingClientRect().height : opening ? 0 : content.scrollHeight;
      const fromOpacity = previous ? Number(computed.opacity) : opening ? 0 : 1;
      previous?.cancel();
      animations.delete(panel);

      panel.open = true;
      button.setAttribute("aria-expanded", String(opening));
      button.setAttribute("aria-label", `${opening ? "Collapse" : "Expand"} ${panelName}`);
      content.style.overflow = "hidden";
      const toHeight = opening ? content.scrollHeight : 0;
      const animation = content.animate(
        [
          { height: `${fromHeight}px`, opacity: fromOpacity },
          { height: `${toHeight}px`, opacity: opening ? 1 : 0 },
        ],
        {
          duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 220,
          easing: "ease",
        },
      );
      animations.set(panel, animation);
      animation.onfinish = () => {
        if (animations.get(panel) !== animation) return;
        animations.delete(panel);
        if (!opening) panel.open = false;
        content.style.removeProperty("overflow");
      };
    });
  });
}

function initScope() {
  const years = [...new Set(MONTHS.map((m) => m.slice(0, 4)))].sort();
  const y = $("scopeYear");
  y.innerHTML = '<option value="__all__">All years</option>';
  years.forEach((x) => y.add(new Option(x, x)));
  y.value = years.includes(getCurrentYear()) ? getCurrentYear() : "__all__";
  SCOPE.year = y.value;

  const m = $("scopeMonth");
  m.innerHTML = '<option value="__all__">All months (YTD)</option>';

  y.addEventListener("change", () => {
    SCOPE.year = y.value;
    refreshMonthOptions();
    render();
  });
  refreshMonthOptions();
  $("scopeMonth").addEventListener("change", () => { SCOPE.month = $("scopeMonth").value; render(); });
}

function getDefaultTablePeriod() {
  const year = $("scopeYear").value;
  const month = $("scopeMonth").value;
  if (month !== "__all__") return { from: month, to: month };
  const scopedMonths = MONTHS.filter((value) =>
    year === "__all__" || value.startsWith(`${year}-`),
  );
  return { from: scopedMonths[0] || MONTHS[0], to: scopedMonths.at(-1) || LATEST };
}

function initTableTimeframes() {
  const defaults = getDefaultTablePeriod();
  [
    ["overviewFrom", "overviewTo", renderOverview],
    ["distributorFrom", "distributorTo", renderDistributorTable],
    ["tableFrom", "tableTo", renderTable],
  ].forEach(([fromId, toId, renderTableForPeriod]) => {
    const from = $(fromId);
    const to = $(toId);
    MONTHS.forEach((month) => {
      from.add(new Option(month, month));
      to.add(new Option(month, month));
    });
    from.value = defaults.from;
    to.value = defaults.to;
    TABLE_PERIOD_DEFAULTS.set(fromId, defaults.from);
    TABLE_PERIOD_DEFAULTS.set(toId, defaults.to);
    from.addEventListener("change", () => {
      if (from.value > to.value) to.value = from.value;
      renderTableForPeriod();
    });
    to.addEventListener("change", () => {
      if (to.value < from.value) from.value = to.value;
      renderTableForPeriod();
    });
  });
}

function tablePeriodRows(fromId, toId) {
  const from = $(fromId).value;
  const to = $(toId).value;
  return ALL.filter((row) => row.m >= from && row.m <= to);
}

function refreshMonthOptions() {
  const year = $("scopeYear").value;
  const m = $("scopeMonth");
  const keep = m.value;
  m.innerHTML = '<option value="__all__">All months (YTD)</option>';
  MONTHS.filter((x) => year === "__all__" || x.slice(0, 4) === year).forEach((x) =>
    m.add(new Option(x, x))
  );
  m.value = keep && [...m.options].some((o) => o.value === keep) ? keep : "__all__";
}

function scopeRows() {
  const y = $("scopeYear").value;
  const mo = $("scopeMonth").value;
  return ALL.filter((r) => {
    if (y !== "__all__" && r.m.slice(0, 4) !== y) return false;
    if (mo !== "__all__" && r.m !== mo) return false;
    return true;
  });
}

function initFilters() {
  // Table make filter
  const tmk = $("tableMake");
  if (tmk) {
    const makes = [...new Set(ALL.map((r) => r.make))].sort();
    makes.forEach((x) => tmk.add(new Option(x, x)));
  }
  addMultiFilterListener("tableMake", renderTable);
  // Table importer
  if ($("tableImporter")) $("tableImporter").addEventListener("change", renderTable);
  const tableTier = $("tableTier");
  if (tableTier) {
    const tiers = [...new Set(ALL.map((r) => r.tier).filter(Boolean))].sort();
    tiers.forEach((tier) => {
      tableTier.add(new Option(tier, tier));
    });
    if (ALL.some((r) => !r.tier)) tableTier.add(new Option("Other", "__other__"));
    tableTier.addEventListener("change", renderTable);
  }
  // Table body
  addMultiFilterListener("tableBody", renderTable);
  // Table fuel
  const tf = $("tableFuel");
  if (tf) {
    const fuels = [...new Set(ALL.map((r) => r.fuel))].sort();
    fuels.forEach((x) => tf.add(new Option(x, x)));
  }
  addMultiFilterListener("tableFuel", renderTable);
  // Table search
  if ($("tableSearch")) $("tableSearch").addEventListener("input", renderTable);
  // Reset
  if ($("resetFilters")) $("resetFilters").addEventListener("click", () => {
    if ($("tableSearch")) $("tableSearch").value = "";
    $("tableFrom").value = TABLE_PERIOD_DEFAULTS.get("tableFrom");
    $("tableTo").value = TABLE_PERIOD_DEFAULTS.get("tableTo");
    resetMultiFilter("tableMake");
    if ($("tableImporter")) $("tableImporter").value = "__all__";
    if ($("tableTier")) $("tableTier").value = "__all__";
    resetMultiFilter("tableBody");
    resetMultiFilter("tableFuel");
    renderTable();
  });
  // Top make month
  const tmm = $("topMakeMonth");
  if (tmm) {
    tmm.innerHTML = '<option value="__all__">All months</option>';
    MONTHS.forEach((x) => tmm.add(new Option(x, x)));
    tmm.addEventListener("change", renderMakeChart);
  }
  const monthlyMake = $("monthlyMake");
  const monthlyMonth = $("monthlyMonth");
  if (monthlyMonth) {
    MONTHS.forEach((month) => monthlyMonth.add(new Option(month, month)));
    monthlyMonth.addEventListener("change", renderMonthlyBar);
  }
  if (monthlyMake) {
    [...new Set(ALL.map((r) => r.make).filter(Boolean))].sort().forEach((make) => {
      monthlyMake.add(new Option(make, make));
    });
    monthlyMake.addEventListener("change", renderMonthlyBar);
  }
  ["monthlyGroup", "monthlyImporter", "monthlyFuel", "monthlyBody"].forEach((id) => {
    const filter = $(id);
    if (filter) filter.addEventListener("change", renderMonthlyBar);
  });
  const monthlyFuel = $("monthlyFuel");
  if (monthlyFuel) {
    [...new Set(ALL.map((r) => r.fuel).filter(Boolean))].sort().forEach((fuel) => {
      monthlyFuel.add(new Option(fuel, fuel));
    });
  }
  const bmwSimeShare = $("bmwSimeShare");
  if (bmwSimeShare) {
    bmwSimeShare.addEventListener("input", () => {
      BMW_SIME_SHARE = Number(bmwSimeShare.value);
      $("bmwSimeShareValue").textContent = `${BMW_SIME_SHARE}% SIME / ${100 - BMW_SIME_SHARE}% EUROKARS`;
      renderDistributorTable();
    });
  }
  // Last update
  if ($("lastUpdate")) $("lastUpdate").textContent = "Updated " + LATEST;

  // overview filters
  const ovMake = $("ovMake");
  if (ovMake) {
    [...new Set(ALL.map(r=>r.make).filter(Boolean))].sort().forEach((make) => {
      ovMake.add(new Option(make, make));
    });
  }
  addMultiFilterListener("ovMake", renderOverview);
  const ovt2 = $("ovTier");
  if (ovt2) {
    const tiers = [...new Set(ALL.map(r=>r.tier).filter(Boolean))].sort();
    tiers.forEach(x=>ovt2.add(new Option(x,x)));
    if (ALL.some((r) => !r.tier)) ovt2.add(new Option("Other", "__other__"));
    ovt2.addEventListener("change", renderOverview);
  }
  const ovc2 = $("ovCountry");
  if (ovc2) {
    const countries = [...new Set(ALL.map(r=>r.country).filter(Boolean))].sort();
    countries.forEach(x=>ovc2.add(new Option(x,x)));
  }
  addMultiFilterListener("ovCountry", renderOverview);
  const ovi = $("ovImporter");
  if (ovi) ovi.addEventListener("change", renderOverview);
  const ovBody = $("ovBody");
  if (ovBody) {
    const bodyNames = { CPE: "Coupe", HB: "Hatchback", MPV: "MPV", SDN: "Sedan", STW: "Station Wagon", SUV: "SUV" };
    [...new Set(ALL.map(r=>r.body).filter(Boolean))].sort().forEach((body) => {
      ovBody.add(new Option(bodyNames[body] || body, body));
    });
  }
  addMultiFilterListener("ovBody", renderOverview);
  const ovFuel = $("ovFuel");
  if (ovFuel) {
    [...new Set(ALL.map(r=>r.fuel).filter(Boolean))].sort().forEach((fuel) => {
      ovFuel.add(new Option(fuel, fuel));
    });
  }
  addMultiFilterListener("ovFuel", renderOverview);
  const shareMakes = $("shareMakes");
  if (shareMakes) {
    [...new Set(ALL.map((row) => row.make).filter(Boolean))]
      .sort()
      .forEach((make) => shareMakes.add(new Option(make, make)));
    addMultiFilterListener("shareMakes", renderMarketShareChart);
  }
  const overviewTable = $("overviewTable");
  if (overviewTable) {
    overviewTable.tHead.addEventListener("click", (event) => {
      const button = event.target.closest("[data-overview-sort]");
      if (!button) return;
      const key = button.dataset.overviewSort;
      OVERVIEW_SORT = {
        key,
        direction: OVERVIEW_SORT.key === key && OVERVIEW_SORT.direction === "desc" ? "asc" : "desc",
      };
      renderOverview();
    });
  }
}

function render() {
  renderKPIs();
  renderRegistrationWindow();
  renderMonthlyBar();
  renderRegistrationTrend();
  renderMarketShareChart();
  renderRegistrationPivot();
  renderFuelChart();
  renderBodyChart();
  renderMakeChart();
  renderDistributorTable();
  renderTable();
  renderOverview();
}

function initRegistrationWindow() {
  const from = $("windowFrom");
  const to = $("windowTo");
  MONTHS.forEach((month) => {
    from.add(new Option(month, month));
    to.add(new Option(month, month));
  });
  const latestIndex = MONTHS.indexOf(LATEST);
  from.value = MONTHS[Math.max(0, latestIndex - 11)] || MONTHS[0] || "";
  to.value = LATEST || MONTHS.at(-1) || "";
  const allRankYears = [...new Set(MONTHS.map((month) => month.slice(0, 4)))].sort();
  const comparableRankYears = allRankYears.filter((year) =>
    MONTHS.some((month) => month.startsWith(`${Number(year) - 1}-`)),
  );
  const rankYears = comparableRankYears.length ? comparableRankYears : allRankYears;
  rankYears.forEach((year) => $("windowRankYear").add(new Option(year, year)));
  $("windowRankYear").value = rankYears.includes(LATEST.slice(0, 4)) ? LATEST.slice(0, 4) : rankYears.at(-1);
  MONTHS.forEach((month) => $("windowRankMonth").add(new Option(month, month)));
  $("windowRankMonth").value = LATEST;

  [...new Set(ALL.map((row) => row.make).filter(Boolean))]
    .sort()
    .forEach((make) => $("windowMakes").add(new Option(make, make)));
  [...new Set(ALL.map((row) => row.importer).filter(Boolean))]
    .sort()
    .forEach((importer) => $("windowImporters").add(new Option(importer, importer)));
  [...new Set(ALL.map((row) => row.fuel).filter(Boolean))]
    .sort()
    .forEach((fuel) => $("windowFuels").add(new Option(fuel, fuel)));
  const bodyNames = { CPE: "Coupe", HB: "Hatchback", MPV: "MPV", SDN: "Sedan", STW: "Station Wagon", SUV: "SUV" };
  [...new Set(ALL.map((row) => row.body).filter(Boolean))]
    .sort()
    .forEach((body) => $("windowBodies").add(new Option(bodyNames[body] || body, body)));

  ["windowMakes", "windowImporters", "windowFuels", "windowBodies"].forEach((id) => {
    addMultiFilterListener(id, renderRegistrationWindow);
  });
  $("windowRankMode").addEventListener("change", renderRegistrationWindow);
  $("windowRankPeriod").addEventListener("change", () => {
    const period = $("windowRankPeriod").value;
    $("windowRankYearLabel").hidden = period !== "ytd";
    $("windowRankMonthLabel").hidden = period !== "selected-month";
    renderRegistrationWindow();
  });
  $("windowRankYear").addEventListener("change", renderRegistrationWindow);
  $("windowRankMonth").addEventListener("change", renderRegistrationWindow);
  $("windowYtdShareFrom").addEventListener("change", renderRegistrationWindow);
  $("windowYtdShareTo").addEventListener("change", renderRegistrationWindow);
  const ytdThrough = $("windowYtdThrough");
  MONTHS.filter((month) => month.startsWith(LATEST.slice(0, 4))).forEach((month) => {
    const number = month.slice(5, 7);
    ytdThrough.add(new Option(new Date(Number(LATEST.slice(0, 4)), Number(number) - 1, 1)
      .toLocaleDateString("en-SG", { month: "long" }), number));
  });
  ytdThrough.value = LATEST.slice(5, 7);
  ytdThrough.addEventListener("change", renderRegistrationWindow);
  from.addEventListener("change", () => {
    if (from.value > to.value) to.value = from.value;
    renderRegistrationWindow();
  });
  to.addEventListener("change", () => {
    if (to.value < from.value) from.value = to.value;
    renderRegistrationWindow();
  });
  $("clearWindowFilters").addEventListener("click", () => {
    ["windowMakes", "windowImporters", "windowFuels", "windowBodies"].forEach(resetMultiFilter);
    renderRegistrationWindow();
  });
}

function getWindowRows({ excludeMakes = false, beforeWindow = false } = {}) {
  const filters = getWindowFilterSets();
  return ALL.filter((row) =>
    row.m <= $("windowTo").value &&
    (beforeWindow || row.m >= $("windowFrom").value) &&
    matchesWindowDimensions(row, excludeMakes, filters),
  );
}

function getWindowFilterSets() {
  return {
    makes: selectedFilterValues("windowMakes"),
    importers: selectedFilterValues("windowImporters"),
    fuels: selectedFilterValues("windowFuels"),
    bodies: selectedFilterValues("windowBodies"),
  };
}

function matchesWindowDimensions(row, excludeMakes = false, filters = getWindowFilterSets()) {
  const { makes, importers, fuels, bodies } = filters;
  return (excludeMakes || !makes.size || makes.has(row.make)) &&
    (!importers.size || importers.has(row.importer)) &&
    (!fuels.size || fuels.has(row.fuel)) &&
    (!bodies.size || bodies.has(row.body));
}

function sumUnitsByMake(rows, month) {
  const totals = new Map();
  rows.forEach((row) => {
    if (month && row.m !== month) return;
    totals.set(row.make, (totals.get(row.make) || 0) + (row.u || 0));
  });
  return totals;
}

function getRankingPeriod() {
  const mode = $("windowRankPeriod").value;
  if (mode === "window") {
    return {
      baselineStart: $("windowFrom").value,
      baselineEnd: $("windowFrom").value,
      currentStart: $("windowTo").value,
      currentEnd: $("windowTo").value,
      label: `selected window ${$("windowFrom").value} to ${$("windowTo").value}`,
      baselineLabel: $("windowFrom").value,
      currentLabel: $("windowTo").value,
    };
  }
  if (mode === "ytd") {
    const year = $("windowRankYear").value;
    const months = MONTHS.filter((month) => month.startsWith(`${year}-`));
    const cutoff = months.at(-1)?.slice(5, 7);
    if (!cutoff) return null;
    const previousYear = String(Number(year) - 1);
    return {
      baselineStart: `${previousYear}-01`,
      baselineEnd: `${previousYear}-${cutoff}`,
      currentStart: `${year}-01`,
      currentEnd: `${year}-${cutoff}`,
      label: `${year} YTD vs ${previousYear} YTD (Jan–${cutoff})`,
      baselineLabel: `${previousYear} YTD`,
      currentLabel: `${year} YTD`,
    };
  }
  const currentMonth = mode === "latest-month" ? LATEST : $("windowRankMonth").value;
  const monthIndex = MONTHS.indexOf(currentMonth);
  const previousMonth = MONTHS[monthIndex - 1];
  if (!previousMonth) return null;
  return {
    baselineStart: previousMonth,
    baselineEnd: previousMonth,
    currentStart: currentMonth,
    currentEnd: currentMonth,
    label: `${currentMonth} vs ${previousMonth}`,
    baselineLabel: previousMonth,
    currentLabel: currentMonth,
  };
}

function getRegistrationRankings() {
  const period = getRankingPeriod();
  if (!period) return { period: null, growers: [], decliners: [] };
  const filters = getWindowFilterSets();
  const inPeriod = (row, start, end) => row.m >= start && row.m <= end && matchesWindowDimensions(row, false, filters);
  const baselineTotals = sumUnitsByMake(ALL.filter((row) => inPeriod(row, period.baselineStart, period.baselineEnd)));
  const currentTotals = sumUnitsByMake(ALL.filter((row) => inPeriod(row, period.currentStart, period.currentEnd)));
  const selectedMakes = filters.makes;
  const rankingMakes = new Set([...baselineTotals.keys(), ...currentTotals.keys(), ...selectedMakes]);
  const rankings = [...rankingMakes].map((make) => {
    const start = baselineTotals.get(make) || 0;
    const end = currentTotals.get(make) || 0;
    const change = end - start;
    return { make, start, end, change, percent: start ? change / start * 100 : null };
  }).filter((row) => row.change !== 0);
  const byPercent = $("windowRankMode").value === "percent";
  const score = (row) => byPercent
    ? row.percent == null ? Number.POSITIVE_INFINITY : row.percent
    : row.change;
  const growers = rankings.filter((row) => row.change > 0).sort((a, b) => score(b) - score(a) || b.change - a.change).slice(0, 5);
  const decliners = rankings.filter((row) => row.change < 0).sort((a, b) => score(a) - score(b) || a.change - b.change).slice(0, 5);
  return { period, growers, decliners };
}

function registrationWindowAnalysis() {
  const rows = getWindowRows();
  const allMakesRows = getWindowRows({ excludeMakes: true });
  const throughEndRows = getWindowRows({ beforeWindow: true });
  const periodTotals = sumUnitsByMake(rows);
  const marketTotals = sumUnitsByMake(allMakesRows);
  const currentTotals = sumUnitsByMake(throughEndRows, $("windowTo").value);
  const previousMonth = (() => {
    const [year, month] = $("windowTo").value.split("-").map(Number);
    const date = new Date(year, month - 2, 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  })();
  const previousTotals = sumUnitsByMake(throughEndRows, previousMonth);
  const totalMarket = [...marketTotals.values()].reduce((sum, units) => sum + units, 0);
  const selectedMakes = selectedFilterValues("windowMakes");
  const makes = selectedMakes.size
    ? [...selectedMakes]
    : [...periodTotals].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 6).map(([make]) => make);
  const overview = makes.map((make) => {
    const current = currentTotals.get(make) || 0;
    const previous = previousTotals.get(make) || 0;
    const change = current - previous;
    return {
      make,
      windowUnits: periodTotals.get(make) || 0,
      share: totalMarket ? (periodTotals.get(make) || 0) / totalMarket * 100 : 0,
      current,
      previous,
      change,
      percent: previous ? change / previous * 100 : null,
    };
  });

  const rankings = getRegistrationRankings();
  return { rows, allMakesRows, overview, ...rankings, previousMonth, totalMarket };
}

function formatWindowNumber(value) {
  return Number(value || 0).toLocaleString("en-SG");
}

function renderWindowCards(items) {
  const container = $("windowOverviewCards");
  container.replaceChildren();
  items.forEach((item) => {
    const card = document.createElement("article");
    card.className = "stock-card";
    const heading = document.createElement("div");
    heading.className = "stock-card-head";
    const make = document.createElement("strong");
    make.textContent = item.make;
    const share = document.createElement("span");
    share.className = "stock-share";
    share.textContent = `${item.share.toFixed(1)}% window share`;
    heading.append(make, share);

    const quote = document.createElement("div");
    quote.className = "stock-quote";
    const current = document.createElement("strong");
    current.className = "stock-quote-value";
    current.textContent = formatWindowNumber(item.current);
    current.title = `${$("windowTo").value} registrations`;
    const delta = document.createElement("span");
    const deltaClass = item.change > 0 ? "positive" : item.change < 0 ? "negative" : "neutral";
    delta.className = `stock-delta ${deltaClass}`;
    const arrow = item.change > 0 ? "▲" : item.change < 0 ? "▼" : "•";
    const percent = item.percent == null ? item.current ? "NEW" : "—" : `${Math.abs(item.percent).toFixed(1)}%`;
    delta.textContent = `${arrow} ${formatWindowNumber(Math.abs(item.change))} · ${percent}`;
    delta.title = `Change from ${item.previousMonth || "previous month"} to ${$("windowTo").value}`;
    quote.append(current, delta);

    const caption = document.createElement("span");
    caption.className = "stock-caption";
    caption.textContent = `Registrations in ${$("windowTo").value}`;
    const footer = document.createElement("div");
    footer.className = "stock-card-foot";
    const windowUnits = document.createElement("span");
    windowUnits.textContent = `Window total · ${formatWindowNumber(item.windowUnits)}`;
    footer.appendChild(windowUnits);
    card.append(heading, quote, caption, footer);
    container.appendChild(card);
  });
}

function renderWindowRankings(growers, decliners) {
  const renderSide = (id, rows) => {
    const body = $(id);
    body.replaceChildren();
    rows.forEach((item) => {
      const tr = body.insertRow();
      const values = [
        item.make,
        formatWindowNumber(item.start),
        formatWindowNumber(item.end),
        `${item.change > 0 ? "+" : "−"}${formatWindowNumber(Math.abs(item.change))}`,
        item.percent == null ? (item.end ? "New" : "—") : `${item.percent > 0 ? "+" : ""}${item.percent.toFixed(1)}%`,
      ];
      values.forEach((value, index) => {
        const cell = tr.insertCell();
        cell.textContent = value;
        if (index > 0) cell.className = "num";
      });
    });
    if (!rows.length) {
      const tr = body.insertRow();
      const cell = tr.insertCell();
      cell.colSpan = 5;
      cell.className = "table-note";
      cell.textContent = "No changes in this direction for the selected comparison.";
    }
  };
  renderSide("windowGrowers", growers);
  renderSide("windowDecliners", decliners);
}

function renderRegistrationWindow() {
  if (!$("windowOverviewCards")) return;
  const analysis = registrationWindowAnalysis();
  renderWindowCards(analysis.overview.map((item) => ({ ...item, previousMonth: analysis.previousMonth })));
  renderWindowRankings(analysis.growers, analysis.decliners);
  $("windowOverviewNote").textContent = `${$("windowFrom").value} to ${$("windowTo").value} · ${analysis.overview.length} make${analysis.overview.length === 1 ? "" : "s"} shown · month-over-month change uses ${analysis.previousMonth} vs ${$("windowTo").value}`;
  $("windowRankNote").textContent = analysis.period
    ? `Comparing ${analysis.period.label}; ranked by ${$("windowRankMode").value === "units" ? "unit change" : "percentage change"}. Filters for makes, AMD/PI, fuel and body apply.`
    : `No earlier month is available to compare against this selection.`;
  document.querySelectorAll(".window-rank-baseline").forEach((header) => {
    header.textContent = analysis.period?.baselineLabel || "Baseline";
  });
  document.querySelectorAll(".window-rank-current").forEach((header) => {
    header.textContent = analysis.period?.currentLabel || "Current";
  });
  renderRegistrationYtdComparison();
}

function getRegistrationYtdComparison() {
  const cutoffMonth = Number($("windowYtdThrough").value);
  const years = [...new Set(MONTHS.map((month) => month.slice(0, 4)))].filter((year) => year <= LATEST.slice(0, 4)).sort();
  const filters = getWindowFilterSets();
  return years.map((year) => ({
    year,
    units: ALL.reduce((sum, row) =>
      row.m.startsWith(year) && Number(row.m.slice(5, 7)) <= cutoffMonth && matchesWindowDimensions(row, false, filters)
        ? sum + (row.u || 0)
        : sum, 0),
  }));
}

function renderRegistrationYtdComparison() {
  const values = getRegistrationYtdComparison();
  const cutoffMonth = Number($("windowYtdThrough").value);
  const currentMonth = new Date(2000, cutoffMonth - 1, 1)
    .toLocaleDateString("en-SG", { month: "short" });
  $("windowYtdNote").textContent = `January to ${currentMonth} for each year, using the make, AMD/PI, fuel and body filters above.`;
  const tbody = $("windowYtdTable").tBodies[0];
  tbody.replaceChildren();
  values.forEach((item, index) => {
    const previous = values[index - 1];
    const change = previous ? item.units - previous.units : null;
    const percent = previous?.units ? change / previous.units * 100 : null;
    const row = tbody.insertRow();
    [item.year, formatWindowNumber(item.units),
      change == null ? "—" : `${change > 0 ? "+" : change < 0 ? "−" : ""}${formatWindowNumber(Math.abs(change))}`,
      percent == null ? "—" : `${percent > 0 ? "+" : ""}${percent.toFixed(1)}%`]
      .forEach((value, cellIndex) => {
        const cell = row.insertCell();
        cell.textContent = value;
        if (cellIndex > 0) cell.className = "num";
      });
  });
  if (windowYtdChart) windowYtdChart.destroy();
  windowYtdChart = new Chart($("windowYtdChart"), {
    type: "bar",
    data: {
      labels: values.map((item) => item.year),
      datasets: [{
        label: `YTD registrations (Jan–${currentMonth})`,
        data: values.map((item) => item.units),
        backgroundColor: values.map((item) => item.year === LATEST.slice(0, 4) ? "#3ddbb0" : "#3ddbb066"),
        borderColor: "#3ddbb0",
        borderWidth: 1,
        borderRadius: 6,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "bottom", labels: { color: "#e8f1ef" } },
        tooltip: { callbacks: { label: (context) => `${formatWindowNumber(context.raw)} registrations` } },
      },
      scales: {
        x: { ticks: { color: "#8aa5a2" }, grid: { display: false } },
        y: { beginAtZero: true, ticks: { color: "#8aa5a2", callback: formatWindowNumber }, grid: { color: "#24404a" } },
      },
    },
  });
  renderRegistrationYtdMarketShare();
}

function getRegistrationYtdMarketShare() {
  const cutoffMonth = Number($("windowYtdThrough").value);
  const years = [...new Set(MONTHS.map((month) => month.slice(0, 4)))]
    .filter((year) => year <= LATEST.slice(0, 4))
    .sort();
  const filters = { ...getWindowFilterSets(), makes: new Set() };
  const totalsByYear = new Map(years.map((year) => [year, new Map()]));
  const marketTotals = new Map(years.map((year) => [year, 0]));
  ALL.forEach((row) => {
    const year = row.m.slice(0, 4);
    if (!totalsByYear.has(year) || Number(row.m.slice(5, 7)) > cutoffMonth || !matchesWindowDimensions(row, true, filters)) return;
    const units = row.u || 0;
    const totals = totalsByYear.get(year);
    totals.set(row.make, (totals.get(row.make) || 0) + units);
    marketTotals.set(year, marketTotals.get(year) + units);
  });

  const selectedMakes = selectedFilterValues("windowMakes");
  const latestTotals = totalsByYear.get(LATEST.slice(0, 4));
  const makes = selectedMakes.size
    ? [...selectedMakes].sort()
    : [...latestTotals].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8).map(([make]) => make);
  const rows = makes.flatMap((make) => years.map((year, index) => {
    const units = totalsByYear.get(year).get(make) || 0;
    const marketTotal = marketTotals.get(year) || 0;
    const share = marketTotal ? units / marketTotal * 100 : 0;
    const previousYear = years[index - 1];
    const previousUnits = previousYear ? totalsByYear.get(previousYear).get(make) || 0 : null;
    const previousMarketTotal = previousYear ? marketTotals.get(previousYear) || 0 : null;
    const previousShare = previousMarketTotal ? previousUnits / previousMarketTotal * 100 : null;
    const shareChange = previousShare == null ? null : share - previousShare;
    const shareChangePercent = previousShare ? shareChange / previousShare * 100 : null;
    return { make, year, units, share, shareChange, shareChangePercent };
  }));
  return { years, makes, rows, cutoffMonth, totalsByYear, marketTotals };
}

function renderRegistrationYtdMarketShare() {
  const comparison = getRegistrationYtdMarketShare();
  const monthLabel = new Date(2000, comparison.cutoffMonth - 1, 1)
    .toLocaleDateString("en-SG", { month: "short" });
  $("windowYtdShareNote").textContent =
    `The chart shows January to ${monthLabel} for each year. Shares use all makes in the selected AMD/PI, fuel and body segment; choose makes in the filter above or leave unselected to show the top eight in the latest YTD. Use the year selectors below to compare any two YTD periods.`;
  const fromSelect = $("windowYtdShareFrom");
  const toSelect = $("windowYtdShareTo");
  if (fromSelect.options.length !== comparison.years.length) {
    fromSelect.replaceChildren(...comparison.years.map((year) => new Option(year, year)));
    toSelect.replaceChildren(...comparison.years.map((year) => new Option(year, year)));
    fromSelect.value = comparison.years.at(-2) || comparison.years.at(-1) || "";
    toSelect.value = comparison.years.at(-1) || "";
  }
  const fromYear = fromSelect.value;
  const toYear = toSelect.value;
  $("ytdShareFromUnitsHeader").textContent = `${fromYear} YTD units`;
  $("ytdShareFromHeader").textContent = `${fromYear} market share`;
  $("ytdShareToUnitsHeader").textContent = `${toYear} YTD units`;
  $("ytdShareToHeader").textContent = `${toYear} market share`;
  const fromTotals = comparison.totalsByYear.get(fromYear);
  const toTotals = comparison.totalsByYear.get(toYear);
  const fromMarket = comparison.marketTotals.get(fromYear) || 0;
  const toMarket = comparison.marketTotals.get(toYear) || 0;
  $("windowYtdShareCompareNote").textContent =
    `Comparing January–${monthLabel} ${fromYear} with January–${monthLabel} ${toYear}. Market share is calculated against all makes within the selected AMD/PI, fuel and body filters. Change is shown in percentage points and as a relative percentage.`;
  const tbody = $("windowYtdShareCompareTable").tBodies[0];
  tbody.replaceChildren();
  comparison.makes.forEach((make) => {
    const fromUnits = fromTotals?.get(make) || 0;
    const toUnits = toTotals?.get(make) || 0;
    const fromShare = fromMarket ? fromUnits / fromMarket * 100 : 0;
    const toShare = toMarket ? toUnits / toMarket * 100 : 0;
    const shareChange = toShare - fromShare;
    const shareChangePercent = fromShare ? shareChange / fromShare * 100 : null;
    const row = tbody.insertRow();
    [
      make,
      formatWindowNumber(fromUnits),
      `${fromShare.toFixed(2)}%`,
      formatWindowNumber(toUnits),
      `${toShare.toFixed(2)}%`,
      `${shareChange > 0 ? "+" : ""}${shareChange.toFixed(2)}`,
      shareChangePercent == null ? "—" : `${shareChangePercent > 0 ? "+" : ""}${shareChangePercent.toFixed(1)}%`,
    ].forEach((value, index) => {
      const cell = row.insertCell();
      cell.textContent = value;
      if (index > 1) cell.className = "num";
    });
  });

  if (windowYtdShareChart) windowYtdShareChart.destroy();
  windowYtdShareChart = new Chart($("windowYtdShareChart"), {
    type: "line",
    data: {
      labels: comparison.years,
      datasets: comparison.makes.map((make, index) => ({
        label: make,
        data: comparison.rows
          .filter((row) => row.make === make)
          .map((row) => row.share),
        borderColor: getColor(index),
        backgroundColor: getColor(index),
        tension: 0.25,
        pointRadius: 3,
      })),
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "bottom", labels: { color: "#e8f1ef" } },
        tooltip: { callbacks: { label: (context) => `${context.dataset.label}: ${Number(context.raw || 0).toFixed(2)}% market share` } },
      },
      scales: {
        x: { ticks: { color: "#8aa5a2" }, grid: { display: false } },
        y: { beginAtZero: true, ticks: { color: "#8aa5a2", callback: (value) => `${value}%` }, grid: { color: "#24404a" } },
      },
    },
  });
}

function initRegistrationPivot() {
  const from = $("pivotFrom");
  const to = $("pivotTo");
  MONTHS.forEach((month) => {
    from.add(new Option(month, month));
    to.add(new Option(month, month));
  });
  from.value = MONTHS[0] || "";
  to.value = LATEST;
  [...new Set(ALL.map((row) => row.make).filter(Boolean))]
    .sort()
    .forEach((make) => $("pivotMakes").add(new Option(make, make)));
  [...new Set(ALL.map((row) => row.fuel).filter(Boolean))]
    .sort()
    .forEach((fuel) => $("pivotFuels").add(new Option(fuel, fuel)));
  const bodyNames = { CPE: "Coupe", HB: "Hatchback", MPV: "MPV", SDN: "Sedan", STW: "Station Wagon", SUV: "SUV" };
  [...new Set(ALL.map((row) => row.body).filter(Boolean))]
    .sort()
    .forEach((body) => $("pivotBodies").add(new Option(bodyNames[body] || body, body)));
  ["pivotMakes", "pivotFuels", "pivotImporters", "pivotBodies"].forEach((id) => {
    addMultiFilterListener(id, renderRegistrationPivot);
  });
  $("pivotColumn").addEventListener("change", renderRegistrationPivot);
  $("clearPivotMakes").addEventListener("click", () => {
    resetMultiFilter("pivotMakes");
    renderRegistrationPivot();
  });
  from.addEventListener("change", () => {
    if (from.value > to.value) to.value = from.value;
    renderRegistrationPivot();
  });
  to.addEventListener("change", () => {
    if (to.value < from.value) from.value = to.value;
    renderRegistrationPivot();
  });
}

function getRegistrationPivotRows() {
  const column = $("pivotColumn").value;
  const dimensionLabels = { importer: "Importer", fuel: "Fuel type", body: "Body type" };
  const start = $("pivotFrom").value;
  const end = $("pivotTo").value;
  const selectedMakes = selectedFilterValues("pivotMakes");
  const selectedFuels = selectedFilterValues("pivotFuels");
  const selectedImporters = selectedFilterValues("pivotImporters");
  const selectedBodies = selectedFilterValues("pivotBodies");
  const rows = ALL.filter((row) =>
    row.m >= start &&
    row.m <= end &&
    (!selectedMakes.size || selectedMakes.has(row.make)) &&
    (!selectedFuels.size || selectedFuels.has(row.fuel)) &&
    (!selectedImporters.size || selectedImporters.has(row.importer)) &&
    (!selectedBodies.size || selectedBodies.has(row.body)),
  );
  const columns = [...new Set(rows.map((row) => row[column] || "Other"))].sort();
  const makes = [...new Set(rows.map((row) => row.make))].sort();
  const totals = new Map(makes.map((make) => [make, new Map(columns.map((value) => [value, 0]))]));
  rows.forEach((row) => {
    const value = row[column] || "Other";
    const makeTotals = totals.get(row.make);
    makeTotals.set(value, makeTotals.get(value) + (row.u || 0));
  });
  const result = [["Make", ...columns, "Total"]];
  for (const make of makes) {
    const makeTotals = totals.get(make);
    const values = columns.map((value) => makeTotals.get(value));
    result.push([make, ...values, values.reduce((sum, units) => sum + units, 0)]);
  }
  const columnTotals = columns.map((value) =>
    makes.reduce((sum, make) => sum + totals.get(make).get(value), 0),
  );
  result.push(["Total", ...columnTotals, columnTotals.reduce((sum, units) => sum + units, 0)]);
  return {
    rows: result,
    count: rows.length,
    dimension: dimensionLabels[column],
    start,
    end,
    filters: {
      makes: selectedMakes.size,
      fuels: selectedFuels.size,
      importers: selectedImporters.size,
      bodies: selectedBodies.size,
    },
  };
}

function renderRegistrationPivot() {
  const pivot = getRegistrationPivotRows();
  const table = $("registrationPivot");
  if (!table) return;
  table.tHead.innerHTML = `<tr>${pivot.rows[0].map((cell) => `<th>${cell}</th>`).join("")}</tr>`;
  table.tBodies[0].innerHTML = pivot.rows.slice(1).map((row, index) =>
    `<tr>${row.map((cell, cellIndex) =>
      cellIndex === 0 && index < pivot.rows.length - 2 ? `<td>${cell}</td>` : `<td>${fmt(cell)}</td>`
    ).join("")}</tr>`
  ).join("");
  const activeFilters = [
    pivot.filters.makes && `${pivot.filters.makes} make(s)`,
    pivot.filters.fuels && `${pivot.filters.fuels} fuel(s)`,
    pivot.filters.importers && `${pivot.filters.importers} importer(s)`,
    pivot.filters.bodies && `${pivot.filters.bodies} body type(s)`,
  ].filter(Boolean);
  $("pivotNote").textContent = `Sum of registrations by make and ${pivot.dimension}, ${pivot.start} to ${pivot.end}; ${fmt(pivot.count)} source records.${activeFilters.length ? ` Filters: ${activeFilters.join(", ")}.` : ""}`;
}

function getFilteredRegistrationTableRows() {
  const makes = selectedFilterValues("tableMake");
  const bodies = selectedFilterValues("tableBody");
  const fuels = selectedFilterValues("tableFuel");
  const query = $("tableSearch").value.trim().toLowerCase();
  const importer = $("tableImporter").value;
  const tier = $("tableTier").value;
  return tablePeriodRows("tableFrom", "tableTo").filter((row) =>
    (!makes.size || makes.has(row.make)) &&
    (importer === "__all__" || row.importer === importer) &&
    (tier === "__other__" ? !row.tier : tier === "__all__" || row.tier === tier) &&
    (!bodies.size || bodies.has(row.body)) &&
    (!fuels.size || fuels.has(row.fuel)) &&
    (!query || `${row.make} ${row.fuel} ${row.body} ${row.distributor}`.toLowerCase().includes(query))
  );
}

function chartToWorksheetRows(chartId) {
  const chart = Chart.getChart(chartId);
  if (!chart) return null;
  const labels = chart.data.labels || [];
  const rows = [["Series", ...labels]];
  chart.data.datasets.forEach((dataset, index) => {
    rows.push([dataset.label || `Series ${index + 1}`, ...(dataset.data || [])]);
  });
  return rows;
}

function tableToWorksheetRows(tableId) {
  const table = $(tableId);
  if (!table) return [];
  if (table._rows && table._cols) {
    const headers = [...table.tHead.rows[0].cells].map((cell) => cell.innerText.trim());
    return [
      headers,
      ...table._rows.map((row, index) => table._cols.map((column) => column.get(row, index))),
    ];
  }
  return [...table.querySelectorAll("tr")].map((row) =>
    [...row.cells].map((cell) => cell.innerText.trim()),
  );
}

function exportRegistrationsWorkbook() {
  if (!window.XLSX) {
    alert("Excel export is unavailable because the spreadsheet library did not load. Check your internet connection and reload.");
    return;
  }
  const workbook = XLSX.utils.book_new();
  const addSheet = (name, rows) => {
    if (!rows?.length) return;
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), name);
  };
  const filteredRows = getFilteredRegistrationTableRows();
  addSheet("Registrations", [
    ["Month", "Make", "Importer", "Fuel", "Body", "Units", "Country", "Tier", "Distributor"],
    ...filteredRows.map((row) => [row.m, row.make, row.importer, row.fuel, row.body, row.u, row.country, row.tier, row.distributor]),
  ]);
  const pivot = getRegistrationPivotRows();
  addSheet("Make Pivot", pivot.rows);
  [
    ["Monthly Chart", "monthlyChart"],
    ["Trend Chart", "registrationTrendChart"],
    ["Market Share", "marketShareChart"],
    ["Fuel Mix", "fuelChart"],
    ["Body Types", "bodyChart"],
    ["Top Makes", "makeChart"],
    ["YTD Comparison Chart", "windowYtdChart"],
    ["YTD Share Chart", "windowYtdShareChart"],
  ].forEach(([name, id]) => addSheet(name, chartToWorksheetRows(id)));
  addSheet("Make Overview", tableToWorksheetRows("overviewTable"));
  addSheet("Distributor Rankings", tableToWorksheetRows("distributorTable"));
  const windowAnalysis = registrationWindowAnalysis();
  addSheet("Window Overview", [
    ["Make", "Window units", "Window market share (%)", `${$("windowTo").value} registrations`, "Previous month", "Month change", "Month change (%)"],
    ...windowAnalysis.overview.map((item) => [
      item.make, item.windowUnits, item.share, item.current, windowAnalysis.previousMonth, item.change, item.percent,
    ]),
  ]);
  addSheet("Window Movers", [
    ["Direction", "Make", `${windowAnalysis.period?.baselineLabel || "Baseline"} units`, `${windowAnalysis.period?.currentLabel || "Current"} units`, "Change", "Change (%)"],
    ...[
      ...windowAnalysis.growers.map((item) => ["Grower", item]),
      ...windowAnalysis.decliners.map((item) => ["Decliner", item]),
    ].map(([direction, item]) => [
      direction, item.make, item.start, item.end, item.change, item.percent,
    ]),
  ]);
  const ytdComparison = getRegistrationYtdComparison();
  addSheet("YTD Comparison", [
    ["Year", "YTD units", "Change from prior year", "Change (%)"],
    ...ytdComparison.map((item, index) => {
      const previous = ytdComparison[index - 1];
      const change = previous ? item.units - previous.units : null;
      return [item.year, item.units, change, previous?.units ? change / previous.units * 100 : null];
    }),
  ]);
  addSheet("YTD Market Share", tableToWorksheetRows("windowYtdShareCompareTable"));
  XLSX.writeFile(workbook, "SGCarData-registrations.xlsx");
}

function initRegistrationTrendFilters() {
  const from = $("trendFrom");
  const to = $("trendTo");
  const makesSelect = $("trendMakes");
  MONTHS.forEach((month) => {
    from.add(new Option(month, month));
    to.add(new Option(month, month));
  });
  [...new Set(ALL.map((row) => row.make).filter(Boolean))]
    .sort()
    .forEach((make) => makesSelect.add(new Option(make, make)));
  addMultiFilterListener("trendMakes", renderRegistrationTrend);
  from.value = MONTHS[0] || "";
  to.value = LATEST;
  $("trendMode").addEventListener("change", () => {
    const custom = $("trendMode").value === "custom";
    $("trendFromLabel").hidden = !custom;
    $("trendToLabel").hidden = !custom;
    renderRegistrationTrend();
    renderMarketShareChart();
  });
  $("trendValues").addEventListener("change", renderRegistrationTrend);
  from.addEventListener("change", () => {
    if (from.value > to.value) to.value = from.value;
    renderRegistrationTrend();
    renderMarketShareChart();
  });
  to.addEventListener("change", () => {
    if (to.value < from.value) from.value = to.value;
    renderRegistrationTrend();
    renderMarketShareChart();
  });
  $("trendMode").value = "from_start";
  $("trendFromLabel").hidden = true;
  $("trendToLabel").hidden = true;
}

function getTrendMonths() {
  const mode = $("trendMode").value;
  if (mode === "current_year") {
    return MONTHS.filter((month) => month.startsWith(LATEST.slice(0, 4)) && month <= LATEST);
  }
  if (mode === "custom") {
    return MONTHS.filter((month) => month >= $("trendFrom").value && month <= $("trendTo").value);
  }
  return MONTHS.filter((month) => month <= LATEST);
}

function getMonthlyMakeTotals(months) {
  const totals = new Map(months.map((month) => [month, new Map()]));
  ALL.forEach((row) => {
    const monthTotals = totals.get(row.m);
    if (!monthTotals) return;
    monthTotals.set(row.make, (monthTotals.get(row.make) || 0) + (row.u || 0));
  });
  return totals;
}

function renderRegistrationTrend() {
  const canvas = $("registrationTrendChart");
  if (!canvas) return;
  const mode = $("trendMode").value;
  const months = getTrendMonths();
  const totals = getMonthlyMakeTotals(months);
  const selectedMakes = selectedFilterValues("trendMakes");
  const makes = selectedMakes.size
    ? [...selectedMakes]
    : [...ALL.reduce((makeTotals, row) => {
        if (totals.has(row.m)) makeTotals.set(row.make, (makeTotals.get(row.make) || 0) + (row.u || 0));
        return makeTotals;
      }, new Map())]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 10)
        .map(([make]) => make);
  const datasets = makes.map((make, index) => {
    let runningTotal = 0;
    return {
      label: make,
      data: months.map((month) => {
        const registrations = totals.get(month)?.get(make) || 0;
        if ($("trendValues").value === "monthly") return registrations;
        runningTotal += registrations;
        return runningTotal;
      }),
      borderColor: getColor(index),
      backgroundColor: getColor(index),
      borderWidth: 2,
      pointRadius: 2,
      tension: 0.2,
    };
  });
  if (registrationTrendChart) registrationTrendChart.destroy();
  registrationTrendChart = new Chart(canvas, {
    type: "line",
    data: {
      labels: months,
      datasets,
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: true, position: "bottom", labels: { color: "#9aa3bd" } },
        tooltip: { callbacks: { label: (context) => `${context.dataset.label}: ${fmt(context.parsed.y)}` } },
      },
      scales: {
        x: { ticks: { color: "#9aa3bd", maxRotation: 45 }, grid: { display: false } },
        y: { beginAtZero: true, ticks: { color: "#9aa3bd" }, grid: { color: "#2c3557" } },
      },
    },
  });
  const descriptions = {
    from_start: `Registrations by make from ${months[0]} through ${months.at(-1)}.`,
    current_year: `Registrations by make from January through ${months.at(-1)} (${LATEST.slice(0, 4)}).`,
    custom: `Registrations by make from ${months[0]} through ${months.at(-1)}.`,
  };
  const valueDescription = $("trendValues").value === "cumulative" ? "Cumulative totals." : "Monthly values.";
  $("trendNote").textContent = `${descriptions[mode]} ${valueDescription} ${selectedMakes.size ? "Showing selected makes." : "Showing the top 10 makes in this period."}`;
}

function renderMarketShareChart() {
  const canvas = $("marketShareChart");
  if (!canvas) return;
  const months = getTrendMonths();
  const totals = getMonthlyMakeTotals(months);
  const explicitMakes = selectedFilterValues("shareMakes");
  const latestTotals = totals.get(months.at(-1)) || new Map();
  const makes = explicitMakes.size
    ? [...explicitMakes]
    : [...latestTotals.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 8)
        .map(([make]) => make);
  const colors = makes.map((_, index) => getColor(index));
  const datasets = makes.flatMap((make, index) => {
    const registrations = months.map((month) => totals.get(month)?.get(make) || 0);
    const marketShares = months.map((month) => {
      const monthTotals = totals.get(month);
      const marketTotal = [...(monthTotals?.values() || [])].reduce((sum, units) => sum + units, 0);
      return marketTotal ? (monthTotals.get(make) || 0) / marketTotal * 100 : 0;
    });
    return [
      {
        type: "bar",
        label: `${make} registrations`,
        data: registrations,
        backgroundColor: colors[index] + "99",
        borderColor: colors[index],
        borderWidth: 1,
        stack: "registrations",
        yAxisID: "y",
      },
      {
        type: "line",
        label: `${make} market share`,
        data: marketShares,
        borderColor: colors[index],
        backgroundColor: colors[index],
        borderWidth: 2,
        pointRadius: 2,
        tension: 0.15,
        yAxisID: "yShare",
      },
    ];
  });
  if (marketShareChart) marketShareChart.destroy();
  marketShareChart = new Chart(canvas, {
    type: "bar",
    data: { labels: months, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { position: "bottom", labels: { color: "#9aa3bd" } },
        tooltip: {
          callbacks: {
            label(context) {
              const value = context.parsed.y ?? 0;
              return context.dataset.yAxisID === "yShare"
                ? `${context.dataset.label}: ${value.toFixed(1)}%`
                : `${context.dataset.label}: ${fmt(value)}`;
            },
          },
        },
      },
      scales: {
        x: { stacked: true, ticks: { color: "#9aa3bd", maxRotation: 45 }, grid: { display: false } },
        y: {
          stacked: true,
          beginAtZero: true,
          position: "left",
          title: { display: true, text: "Registrations", color: "#9aa3bd" },
          ticks: { color: "#9aa3bd" },
          grid: { color: "#2c3557" },
        },
        yShare: {
          beginAtZero: true,
          max: 100,
          position: "right",
          title: { display: true, text: "Market share", color: "#9aa3bd" },
          ticks: { color: "#9aa3bd", callback: (value) => `${value}%` },
          grid: { drawOnChartArea: false },
        },
      },
    },
  });
  $("shareNote").textContent = `Stacked bars show selected makes' registrations; lines show their share of all registrations for each month. ${months.at(-1)} is the latest available month.`;
}

function renderKPIs() {
  const rows = scopeRows();
  const total = rows.reduce((s, r) => s + (r.u || 0), 0);
  const grid = $("kpiGrid");
  if (!grid) return;
  grid.innerHTML = `
    <div class="kpi"><div class="kpi-label">Total Registrations</div><div class="kpi-value">${fmt(total)}</div></div>
    <div class="kpi"><div class="kpi-label">Months</div><div class="kpi-value">${fmt([...new Set(rows.map((r) => r.m))].length)}</div></div>
    <div class="kpi"><div class="kpi-label">Makes</div><div class="kpi-value">${fmt([...new Set(rows.map((r) => r.make))].length)}</div></div>
    <div class="kpi"><div class="kpi-label">Latest</div><div class="kpi-value">${LATEST}</div></div>
  `;
}

function getColor(index) {
  const p = ["#3ddbb0", "#f2b84b", "#5aa9ff", "#ff6b5e", "#b28cff", "#7ee081", "#ff9f5a", "#4fd1e8", "#e86fa8", "#c3d35a"];
  return p[index % p.length];
}

function renderMonthlyBar() {
  const ctx = $("monthlyChart");
  if (!ctx) return;
  const month = $("monthlyMonth")?.value || "__all__";
  let rows = month === "__all__" ? scopeRows() : ALL.filter((r) => r.m === month);
  const make = $("monthlyMake")?.value || "__all__";
  const importer = $("monthlyImporter")?.value || "__all__";
  const fuel = $("monthlyFuel")?.value || "__all__";
  const body = $("monthlyBody")?.value || "__all__";
  rows = rows.filter((r) =>
    (make === "__all__" || r.make === make) &&
    (importer === "__all__" || r.importer === importer) &&
    (fuel === "__all__" || r.fuel === fuel) &&
    (body === "__all__" || r.body === body)
  );
  if (!rows.length) {
    if (monthlyChart) { monthlyChart.destroy(); monthlyChart = null; }
    return;
  }

  // Get top 20 makes by total units in scope
  const makeTotals = {};
  rows.forEach((r) => { makeTotals[r.make] = (makeTotals[r.make] || 0) + (r.u || 0); });
  const topMakes = Object.entries(makeTotals).sort((a, b) => b[1] - a[1]).slice(0, 20).map((x) => x[0]);

  const groupKey = $("monthlyGroup") ? $("monthlyGroup").value : "body";
  // Build stacks by grouping key
  const stackKeys = {};
  rows.forEach((r) => {
    let g = r[groupKey];
    if (groupKey === "importer") g = r.importer; // AMD vs PI
    if (!g) g = "Other";
    stackKeys[g] = true;
  });
  const stacks = Object.keys(stackKeys).sort();

  // For each make, build dataset per stack
  const datasets = stacks.map((sk, i) => {
    const data = topMakes.map((mk) => {
      const sum = rows
        .filter((r) => r.make === mk)
        .filter((r) => {
          let g = r[groupKey];
          if (groupKey === "importer") g = r.importer;
          if (!g) g = "Other";
          return g === sk;
        })
        .reduce((s, r) => s + (r.u || 0), 0);
      return sum;
    });
    return {
      label: sk,
      data,
      backgroundColor: getColor(i),
      borderWidth: 0,
    };
  });

  const config = {
    type: "bar",
    data: {
      labels: topMakes,
      datasets,
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      resizeDelay: 0,
      plugins: {
        legend: { display: true, position: "bottom", labels: { color: "#9aa3bd" } },
        title: {
          display: true,
          text: "Monthly Registrations by Make (Top 20) — Stacked by " +
            (groupKey === "body" ? "Body Type" : groupKey === "importer" ? "AMD vs PI" : "Fuel Type"),
          color: "#e7e9ee",
        },
        tooltip: {
          mode: "index",
          intersect: false,
          callbacks: {
            label: function(context) {
              const label = context.dataset.label || "";
              const value = context.parsed?.x ?? 0;
              const idx = context.dataIndex;
              let makeTotal = 0;
              const datasets = context.chart.data.datasets || [];
              for (let i=0;i<datasets.length;i++) {
                const d = datasets[i].data || [];
                makeTotal += Number(d[idx]) || 0;
              }
              const p = makeTotal > 0 ? (value / makeTotal) * 100 : 0;
              return label + ": " + fmt(value) + " (" + p.toFixed(1) + "% of make, total " + fmt(makeTotal) + ")";
            }
          }
        },
      },
      scales: {
        x: {
          stacked: true,
          ticks: { color: "#9aa3bd" },
          grid: { color: "#2c3557" },
        },
        y: {
          stacked: true,
          ticks: { color: "#9aa3bd", autoSkip: false, maxRotation: 0, font: { size: 9 } },
          grid: { display: false },
        },
      },
    },
  };

  if (monthlyChart) {
    monthlyChart.destroy();
  }
  monthlyChart = new Chart(ctx, config);
}

function renderFuelChart() {
  const ctx = $("fuelChart");
  if (!ctx) return;
  const rows = scopeRows();
  const totals = {};
  rows.forEach((r) => { totals[r.fuel] = (totals[r.fuel] || 0) + (r.u || 0); });
  const labels = Object.keys(totals).sort();
  const data = labels.map((k) => totals[k]);

  const config = {
    type: "doughnut",
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: labels.map((_, i) => getColor(i)),
        borderWidth: 0,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: true, position: "bottom", labels: { color: "#9aa3bd" } },
        title: { display: true, text: "Fuel Mix", color: "#e7e9ee" },
        tooltip: {
          callbacks: {
            label: function(context) {
              const total = context.dataset.data.reduce((a,b)=>a+(Number(b)||0),0);
              const v = context.parsed || 0;
              return context.label + ": " + fmt(v) + " (" + (total?((v/total)*100).toFixed(1):0) + "% of total)";
            }
          }
        }
      },
    },
  };

  if (fuelChart) fuelChart.destroy();
  fuelChart = new Chart(ctx, config);
}

function renderBodyChart() {
  const ctx = $("bodyChart");
  if (!ctx) return;
  const rows = scopeRows();
  const totals = {};
  rows.forEach((r) => { totals[r.body] = (totals[r.body] || 0) + (r.u || 0); });
  const labels = Object.keys(totals).sort();
  const data = labels.map((k) => totals[k]);

  const config = {
    type: "bar",
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: labels.map((_, i) => getColor(i)),
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        title: { display: true, text: "Body Types", color: "#e7e9ee" },
        tooltip: {
          callbacks: {
            label: function(context) {
              const total = context.dataset.data.reduce((a,b)=>a+(b||0),0);
              const v = context.parsed.y || 0;
              return context.dataset.label || context.label + ": " + fmt(v) + " (" + (total?(v/total*100).toFixed(1):0) + "%)";
            }
          }
        }
      },
      scales: {
        x: { ticks: { color: "#9aa3bd" }, grid: { color: "#2c3557" } },
        y: { ticks: { color: "#9aa3bd" }, grid: { color: "#2c3557" } },
      },
    },
  };

  if (bodyChart) bodyChart.destroy();
  bodyChart = new Chart(ctx, config);
}

function renderMakeChart() {
  const ctx = $("makeChart");
  if (!ctx) return;
  const monthSel = $("topMakeMonth");
  const rows = monthSel && monthSel.value !== "__all__"
    ? ALL.filter((r) => r.m === monthSel.value)
    : scopeRows();
  const totals = {};
  rows.forEach((r) => { totals[r.make] = (totals[r.make] || 0) + (r.u || 0); });
  const sorted = Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, 15);
  const labels = sorted.map((x) => x[0]);
  const data = sorted.map((x) => x[1]);

  const config = {
    type: "bar",
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: labels.map((_, i) => getColor(i)),
      }],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        title: { display: true, text: "Top Makes", color: "#e7e9ee" },
        tooltip: {
          callbacks: {
            label: function(context) {
              const total = context.dataset.data.reduce((a,b)=>a+(b||0),0);
              const v = context.parsed.x || 0;
              return (context.dataset.label||"") + ": " + fmt(v) + " (" + (total?(v/total*100).toFixed(1):0) + "%)";
            }
          }
        }
      },
      scales: {
        x: { ticks: { color: "#9aa3bd" }, grid: { color: "#2c3557" } },
        y: { ticks: { color: "#9aa3bd", autoSkip: false, maxRotation: 0, font: { size: 9 } }, grid: { display: false } },
      },
    },
  };

  if (makeChart) makeChart.destroy();
  makeChart = new Chart(ctx, config);
}

function renderDistributorTable() {
  const table = $("distributorTable");
  if (!table) return;
  const rows = tablePeriodRows("distributorFrom", "distributorTo");
  const jointBMW = "EUROKARS AUTO / SIME MOTORS";
  const totals = {};
  let jointBMWUnits = 0;
  let totalUnits = 0;
  rows.forEach((row) => {
    const units = row.u || 0;
    totalUnits += units;
    if (row.make === "BMW" && row.distributor === jointBMW) {
      jointBMWUnits += units;
      return;
    }
    const distributor = row.distributor || "PARALLEL IMPORT (PI)";
    totals[distributor] = (totals[distributor] || 0) + units;
  });

  const simeUnits = Math.round(jointBMWUnits * BMW_SIME_SHARE / 100);
  totals["SIME MOTORS"] = (totals["SIME MOTORS"] || 0) + simeUnits;
  totals["EUROKARS AUTO"] = (totals["EUROKARS AUTO"] || 0) + jointBMWUnits - simeUnits;

  const ranked = Object.entries(totals)
    .map(([distributor, units]) => ({ distributor, units, share: totalUnits ? units / totalUnits * 100 : 0 }))
    .sort((a, b) => b.units - a.units || a.distributor.localeCompare(b.distributor));
  pagedTable(table, ranked, [
    { get: (_, index) => index + 1 },
    { get: (row) => row.distributor },
    { get: (row) => row.units, num: 1, sum: 1 },
    { get: (row) => row.share, num: 1, dec: 1, suf: "%" },
  ], { reset: true });
  $("distributorTableNote").textContent =
    `Showing registrations from ${$("distributorFrom").value} to ${$("distributorTo").value}.`;
}

function renderTable() {
  const tbody = document.querySelector("#dataTable tbody");
  if (!tbody) return;
  let rows = tablePeriodRows("tableFrom", "tableTo");
  const q = $("tableSearch") ? $("tableSearch").value.trim().toLowerCase() : "";
  const tmk = selectedFilterValues("tableMake");
  const tim = $("tableImporter") ? $("tableImporter").value : "__all__";
  const ttier = $("tableTier") ? $("tableTier").value : "__all__";
  const tbd = selectedFilterValues("tableBody");
  const tf = selectedFilterValues("tableFuel");

  rows = rows.filter((r) => {
    if (tmk.size && !tmk.has(r.make)) return false;
    if (tim !== "__all__" && r.importer !== tim) return false;
    if (ttier === "__other__" ? Boolean(r.tier) : ttier !== "__all__" && r.tier !== ttier) return false;
    if (tbd.size && !tbd.has(r.body)) return false;
    if (tf.size && !tf.has(r.fuel)) return false;
    if (q && !(r.m + " " + r.make + " " + r.importer + " " + r.fuel + " " + r.body).toLowerCase().includes(q)) return false;
    return true;
  });

  pagedTable($("dataTable"), rows, [
    { get: r => r.m }, { get: r => r.make }, { get: r => r.importer }, { get: r => r.fuel }, { get: r => r.body },
    { get: r => r.u, num: 1, sum: 1 }, { get: r => r.country || "" }, { get: r => r.tier || "" }, { get: r => r.distributor || "" }], { reset: true });
  const note = $("tableNote");
  if (note) note.textContent =
    `${fmt(rows.length)} rows match your filters · ${$("tableFrom").value} to ${$("tableTo").value}`;
}

initPanelToggles();
load();

function pctOfTotal(total, v) {
  if (!total || !v) return "";
  const p = (v / total) * 100;
  return " (" + p.toFixed(1) + "%)";
}

function renderOverview() {
  const tbody = document.querySelector("#overviewTable tbody");
  if (!tbody) return;
  const rows = tablePeriodRows("overviewFrom", "overviewTo");
  const ovt = $("ovTier") ? $("ovTier").value : "__all__";
  const ovCountries = selectedFilterValues("ovCountry");
  const ovi = $("ovImporter") ? $("ovImporter").value : "__all__";
  const ovMake = selectedFilterValues("ovMake");
  const ovBody = selectedFilterValues("ovBody");
  const ovFuel = selectedFilterValues("ovFuel");
  const totals = {};
  rows.forEach(r=>{
    if (ovt === "__other__" ? Boolean(r.tier) : ovt !== "__all__" && r.tier !== ovt) return;
    if (ovCountries.size && !ovCountries.has(r.country)) return;
    if (ovi !== "__all__" && r.importer !== ovi) return;
    if (ovMake.size && !ovMake.has(r.make)) return;
    if (ovBody.size && !ovBody.has(r.body)) return;
    if (ovFuel.size && !ovFuel.has(r.fuel)) return;
    totals[r.make] = totals[r.make] || {u:0,ad:0,ev:0,pi:0,countries:new Set()};
    totals[r.make].u += (r.u||0);
    if (r.importer==="AMD") totals[r.make].ad += (r.u||0);
    if (r.fuel==="Electric") totals[r.make].ev += (r.u||0);
    if (r.importer==="PI") totals[r.make].pi += (r.u||0);
    if (r.country) totals[r.make].countries.add(r.country);
  });
  const grand = Object.values(totals).reduce((s,x)=>s+x.u,0);
  const list = Object.entries(totals).map(([k,v])=>({make:k,u:v.u,ad:v.ad,ev:v.ev,pi:v.pi,c:[...v.countries].sort().join(", "),pct:grand? (v.u/grand*100):0,pctEv:v.u? (v.ev/v.u*100):0,pctPi:v.u?(v.pi/v.u*100):0}));
  const direction = OVERVIEW_SORT.direction === "asc" ? 1 : -1;
  list.sort((a, b) => direction * (a[OVERVIEW_SORT.key] - b[OVERVIEW_SORT.key]) || a.make.localeCompare(b.make));
  $("overviewTable").querySelectorAll("[data-overview-sort]").forEach((button) => {
    const key = button.dataset.overviewSort;
    const active = key === OVERVIEW_SORT.key;
    button.textContent = active ? (OVERVIEW_SORT.direction === "asc" ? "↑" : "↓") : "↕";
    button.setAttribute("aria-label", `Sort ${active && OVERVIEW_SORT.direction === "desc" ? "ascending" : "descending"} by ${button.dataset.sortLabel}`);
    button.setAttribute("aria-pressed", String(active));
  });
  pagedTable(document.getElementById("overviewTable"), list, [
    { get: (x, i) => i + 1 }, { get: x => x.make }, { get: x => x.u, num: 1, sum: 1 }, { get: x => x.ad, num: 1, sum: 1 }, { get: x => x.pct, num: 1, sum: 1, dec: 1, suf: "%" },
    { get: x => x.pctEv, num: 1, dec: 1, suf: "%" }, { get: x => x.pctPi, num: 1, dec: 1, suf: "%" },
    { get: x => x.ev, num: 1, sum: 1 }, { get: x => x.pi, num: 1, sum: 1 }, { get: x => x.c }], { reset: true });
  $("overviewTableNote").textContent =
    `Showing registrations from ${$("overviewFrom").value} to ${$("overviewTo").value}.`;
}
