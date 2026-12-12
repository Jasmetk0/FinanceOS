"use client";

import {
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ExpandableChart } from "@/components/expandable-chart";
import { providerColor, providerLabel } from "@/lib/provider-visuals";
import { createChartDateIndex, seriesExtents } from "@/lib/shared/chart-date-index";

export type PortfolioChartMetric = "value" | "profit" | "return" | "contributions";

export interface PortfolioChartMetricData {
  valueCzk: number | null;
  estimatedValueCzk?: number | null;
  contributedCzk: number;
  externalRewardsCzk: number;
  capitalAttributedCzk: number;
  profitCzk: number | null;
  returnPct: number | null;
}

export interface PortfolioChartPoint {
  date: string;
  total: PortfolioChartMetricData;
  providers: Record<string, PortfolioChartMetricData>;
  coverage: {
    complete: boolean;
    performanceComplete?: boolean;
    knownProviders: string[];
    missingProviders: string[];
  };
}

export interface PortfolioCashFlowChartPoint {
  date: string;
  totalCzk: number;
  providers: Record<string, number>;
  performanceComplete: boolean;
}

export interface PortfolioChartData {
  cashFlows?: PortfolioCashFlowChartPoint[];
  providers: string[];
  points: PortfolioChartPoint[];
  coverage: {
    completePointCount: number;
    totalPointCount: number;
    firstCompleteDate: string | null;
    latestCompleteDate: string | null;
    status: "complete" | "partial" | "insufficient";
  };
}

const VIEW_W = 1000;
const VIEW_H = 380;
const LEFT = 82;
const RIGHT = 24;
const TOP = 22;
const BOTTOM = 54;
const PLOT_W = VIEW_W - LEFT - RIGHT;
const PLOT_H = VIEW_H - TOP - BOTTOM;

const PROVIDER_COLORS_KEY = "financeos-provider-colors";
const PROVIDER_COLORS_EVENT = "financeos-provider-colors-change";

function subscribeProviderColors(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(PROVIDER_COLORS_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(PROVIDER_COLORS_EVENT, callback);
  };
}

function providerColorsSnapshot() {
  return window.localStorage.getItem(PROVIDER_COLORS_KEY) || "{}";
}

function providerColorsServerSnapshot() {
  return "{}";
}

function netDepositedCzk(data: PortfolioChartMetricData) {
  // "Čisté vklady" are strictly the owner's external capital:
  // external deposits - external withdrawals. Internal transfers (including
  // Kraken <-> owned wallet and Trading 212 Invest <-> CFD/FX movements) must
  // never change this metric.
  return data.contributedCzk;
}

function metricValue(
  metric: PortfolioChartMetric,
  data: PortfolioChartMetricData,
) {
  if (metric === "value") return data.valueCzk;
  if (metric === "profit") return data.profitCzk;
  if (metric === "return") return data.returnPct;
  return netDepositedCzk(data);
}

function metricValueForPoint(
  metric: PortfolioChartMetric,
  data: PortfolioChartMetricData,
) {
  // An incomplete performance/valuation history must never hide cash
  // movements that actually exist in the ledger. The UI labels them as known.
  return metricValue(metric, data);
}

function cashMetric(value: number): PortfolioChartMetricData {
  return {
    valueCzk: null,
    contributedCzk: value,
    externalRewardsCzk: 0,
    capitalAttributedCzk: value,
    profitCzk: null,
    returnPct: null,
  };
}

function metricLabel(metric: PortfolioChartMetric) {
  if (metric === "value") return "Hodnota portfolia";
  if (metric === "profit") return "Zisk / ztráta po externím kapitálu";
  if (metric === "return") return "Výnos vůči kapitálu pro P/L";
  return "Čisté vklady";
}

function formatCurrency(value: number) {
  return (
    value.toLocaleString("cs-CZ", {
      maximumFractionDigits: Math.abs(value) < 1000 ? 2 : 0,
    }) + " Kč"
  );
}

function formatCompact(value: number, metric: PortfolioChartMetric) {
  if (metric === "return") {
    return (
      value.toLocaleString("cs-CZ", {
        maximumFractionDigits: 1,
      }) + " %"
    );
  }

  const absolute = Math.abs(value);
  if (absolute >= 1_000_000) {
    return (
      (value / 1_000_000).toLocaleString("cs-CZ", {
        maximumFractionDigits: 1,
      }) + " mil. Kč"
    );
  }
  if (absolute >= 1_000) {
    return (
      (value / 1_000).toLocaleString("cs-CZ", {
        maximumFractionDigits: 0,
      }) + " tis. Kč"
    );
  }
  return (
    value.toLocaleString("cs-CZ", { maximumFractionDigits: 0 }) + " Kč"
  );
}

function formatValue(value: number | null, metric: PortfolioChartMetric) {
  if (value === null || !Number.isFinite(value)) return "—";
  if (metric === "return") {
    return (
      (value > 0 ? "+" : "") +
      value.toLocaleString("cs-CZ", {
        maximumFractionDigits: 2,
      }) +
      " %"
    );
  }
  return (value > 0 && metric === "profit" ? "+" : "") + formatCurrency(value);
}

function parseDate(date: string) {
  return Date.parse(date + "T00:00:00Z");
}

// Grid marks can fall between two daily observations. Label the nearest
// UTC date, including the later date at an exact half-day, without shifting
// the timestamps used to position observations and resolve pointer hovers.
function tickDate(timestamp: number) {
  const day = 86_400_000;
  return new Date(Math.round(timestamp / day) * day).toISOString().slice(0, 10);
}

function localIsoDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return year + "-" + month + "-" + day;
}

function dateLabel(date: string, withYear = true) {
  return new Date(date + "T12:00:00").toLocaleDateString("cs-CZ", {
    day: "numeric",
    month: "short",
    year: withYear ? "numeric" : undefined,
  });
}

function getPeriodStart(
  period: string,
  latestDate: string,
): string | null {
  if (period === "ALL") return null;

  const start = new Date(parseDate(latestDate));
  const day = start.getUTCDate();
  const months = period === "1M" ? 1 : period === "3M" ? 3 :
    period === "6M" ? 6 : period === "1Y" ? 12 : 0;
  if (period === "YTD") start.setUTCMonth(0, 1);
  else if (months) {
    start.setUTCMonth(start.getUTCMonth() - months, 1);
    const last = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
    start.setUTCDate(Math.min(day, last.getUTCDate()));
  }
  return start.toISOString().slice(0, 10);
}

function cashWindow(
  points: PortfolioChartPoint[], start: string, end: string, providers: string[],
) {
  if (!points.length || !end || start > end) return [];
  const inside = points.filter(p => p.date >= start && p.date <= end);
  const prior = points.findLast(p => p.date < start);
  if (!inside.length || inside[0].date > start) {
    if (prior) inside.unshift({ ...prior, date: start });
    else if (inside.length) inside.unshift({
      ...inside[0], date: start, total: cashMetric(0), providers: {},
    });
  }
  const last = inside.at(-1);
  if (last && last.date < end) inside.push({ ...last, date: end });
  return inside.map(p => ({
    ...p, providers: Object.fromEntries(providers.map(id => [id, p.providers[id] ?? cashMetric(0)])),
  }));
}

function periodChange(points: PortfolioChartPoint[], start: string, end: string) {
  const opening = points.findLast(p => p.date < start);
  const closing = points.findLast(p => p.date <= end);
  if (start > end || !opening || !closing || closing.date !== end ||
      parseDate(start) - parseDate(opening.date) !== 86_400_000 ||
      opening.total.profitCzk === null || closing.total.profitCzk === null) return null;
  return closing.total.profitCzk - opening.total.profitCzk;
}

function buildPath(
  points: PortfolioChartPoint[],
  getter: (point: PortfolioChartPoint) => number | null,
  xScale: (date: string) => number,
  yScale: (value: number) => number,
  mode: "linear" | "step" = "linear",
) {
  let path = "";
  let drawing = false;
  let previousY: number | null = null;
  let previousDay = 0;

  for (const point of points) {
    const value = getter(point);
    if (value === null || !Number.isFinite(value)) {
      drawing = false;
      previousY = null;
      continue;
    }

    const x = xScale(point.date);
    const y = yScale(value);

    const day = parseDate(point.date);
    const gap = mode === "linear" && day - previousDay > 86_400_000;
    previousDay = day;
    if (!drawing || previousY === null || gap) {
      // A zero-length segment with round caps paints an isolated observation.
      path += "M" + x.toFixed(2) + "," + y.toFixed(2) + "l0,0 ";
      drawing = true;
      previousY = y;
      continue;
    }

    if (mode === "step") {
      // Investown balances only change when a statement transaction happens.
      // Keep the previous value flat until the next known event/day, then jump
      // vertically to the new value instead of visually inventing a gradual
      // change between observations.
      path +=
        "L" + x.toFixed(2) + "," + previousY.toFixed(2) + " " +
        "L" + x.toFixed(2) + "," + y.toFixed(2) + " ";
    } else {
      path += "L" + x.toFixed(2) + "," + y.toFixed(2) + " ";
    }

    previousY = y;
  }

  return path.trim();
}

export function PortfolioHistoryChart({
  data,
  defaultMetric = "value",
  compact = false,
}: {
  data: PortfolioChartData;
  defaultMetric?: PortfolioChartMetric;
  compact?: boolean;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [metric, setMetric] = useState<PortfolioChartMetric>(defaultMetric);
  const [period, setPeriod] = useState("ALL");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [showTotal, setShowTotal] = useState(true);
  // Incomplete cash movements distort the value axis; show that baseline only on request.
  const [showContributions, setShowContributions] = useState(false);
  const [showEstimates, setShowEstimates] = useState(true);
  const [selectedProviders, setSelectedProviders] = useState<string[]>(
    data.providers,
  );
  const storedColorsRaw = useSyncExternalStore(
    subscribeProviderColors,
    providerColorsSnapshot,
    providerColorsServerSnapshot,
  );
  const storedColors = useMemo(() => {
    try {
      return JSON.parse(storedColorsRaw) as Record<string, string>;
    } catch {
      return {};
    }
  }, [storedColorsRaw]);
  const colors = useMemo(
    () =>
      Object.fromEntries(
        data.providers.map((provider) => [
          provider,
          storedColors[provider] || providerColor(provider),
        ]),
      ),
    [data.providers, storedColors],
  );
  const [hoverDate, setHoverDate] = useState<string | null>(null);

  const cashFlowPoints = useMemo<PortfolioChartPoint[]>(
    () =>
      (data.cashFlows ?? []).map((flow) => ({
        date: flow.date,
        total: cashMetric(flow.totalCzk),
        providers: Object.fromEntries(
          Object.entries(flow.providers).map(([provider, amount]) => [
            provider,
            cashMetric(amount),
          ]),
        ),
        coverage: {
          complete: false,
          performanceComplete: flow.performanceComplete,
          knownProviders: [],
          missingProviders: [],
        },
      })),
    [data.cashFlows],
  );
  const earliest = [data.points[0]?.date, cashFlowPoints[0]?.date]
    .filter((day): day is string => Boolean(day)).sort()[0] ?? "";
  const latest = [data.points.at(-1)?.date, cashFlowPoints.at(-1)?.date]
    .filter((day): day is string => Boolean(day)).sort().at(-1) ?? "";
  const statementEstimateProvider =
    data.providers.length === 1 &&
    (data.providers[0] === "investown" || data.providers[0] === "mintos")
      ? data.providers[0]
      : null;
  const statementStepProvider =
    statementEstimateProvider === "investown" ||
    statementEstimateProvider === "mintos";
  const today = localIsoDate();
  const estimateEndDate =
    statementEstimateProvider && latest && today > latest
      ? period === "CUSTOM"
        ? customEnd && customEnd < today
          ? customEnd
          : today
        : today
      : null;
  const effectiveLatest =
    estimateEndDate && estimateEndDate > latest ? estimateEndDate : latest;

  const periodStart = period === "CUSTOM" ? customStart || earliest
    : effectiveLatest ? getPeriodStart(period, effectiveLatest) || earliest : earliest;
  const periodEnd = period === "CUSTOM" ? customEnd || effectiveLatest : effectiveLatest;
  const visibleCashFlows = useMemo(() =>
    cashWindow(cashFlowPoints, periodStart, periodEnd, data.providers),
    [cashFlowPoints, periodStart, periodEnd, data.providers]);
  const valuations = useMemo(() => data.points.filter(point =>
    point.date >= periodStart && point.date <= periodEnd),
    [data.points, periodStart, periodEnd]);
  const cashMode = metric === "contributions" && cashFlowPoints.length > 0;
  const filtered = cashMode ? visibleCashFlows : valuations;

  const displayProviders = useMemo(() => selectedProviders.filter((provider) =>
    data.providers.includes(provider),
  ), [selectedProviders, data.providers]);
  const identicalSeries = useMemo(() => data.providers.length === 1 && filtered.every(point => {
    const item = point.providers[data.providers[0]];
    return item && metricValue(metric, item) === metricValue(metric, point.total) &&
      (metric !== "value" || item.estimatedValueCzk === point.total.estimatedValueCzk);
  }), [filtered, data.providers, metric]);
  const singleProviderDuplicate = data.providers.length === 1 &&
    displayProviders.includes(data.providers[0]) && identicalSeries;
  const showTotalSeries = showTotal && !singleProviderDuplicate;
  const showAnySeries = showTotal || displayProviders.length > 0;
  const latestKnownCashFlow = data.cashFlows?.at(-1);
  const cashHistoryUncertain = useMemo(() => (data.cashFlows ?? []).some(
    (point) => point.performanceComplete === false,
  ), [data.cashFlows]);
  const lastKnownContribution = latestKnownCashFlow?.totalCzk ?? 0;
  const hasPartialEstimates = useMemo(() => data.points.some((point) =>
    point.total.estimatedValueCzk != null ||
    Object.values(point.providers).some((value) => value.estimatedValueCzk != null),
  ), [data.points]);

  const tail = filtered.at(-1);
  const providerData = statementEstimateProvider && tail?.providers[statementEstimateProvider];
  const estimateSourcePoint = metric === "value" && showEstimates && estimateEndDate &&
    tail && tail.date === latest && providerData && providerData.valueCzk !== null ? tail : null;

  const chart = useMemo(() => {
    if (filtered.length < 1) return null;

    const timestamps = filtered.map((point) => parseDate(point.date));
    if (metric === "value" && showContributions) {
      for (const point of visibleCashFlows) timestamps.push(parseDate(point.date));
    }
    if (estimateEndDate && estimateEndDate > filtered.at(-1)!.date) {
      timestamps.push(parseDate(estimateEndDate));
    }
    const {min: minX, max: maxX} = seriesExtents(timestamps);

    const values: number[] = [];

    if (showTotalSeries) {
      for (const point of filtered) {
        const value = metricValueForPoint(
          metric,
          point.total
        );
        if (value !== null && Number.isFinite(value)) values.push(value);
      }
    }

    for (const provider of displayProviders) {
      for (const point of filtered) {
        const providerData = point.providers[provider];
        if (!providerData) continue;
        const value = metricValueForPoint(
          metric,
          providerData
        );
        if (value !== null && Number.isFinite(value)) values.push(value);
      }
    }

    if (metric === "value" && showContributions && showAnySeries) {
      for (const point of visibleCashFlows.length ? visibleCashFlows : filtered) {
        values.push(netDepositedCzk(point.total));
      }
    }
    if (metric === "value" && showEstimates) {
      for (const point of filtered) {
        const provisional = point.total.estimatedValueCzk;
        if (showTotalSeries && provisional !== undefined && provisional !== null &&
            Number.isFinite(provisional)) values.push(provisional);
        for (const provider of displayProviders) {
          const estimate = point.providers[provider]?.estimatedValueCzk;
          if (estimate !== undefined && estimate !== null &&
              Number.isFinite(estimate)) values.push(estimate);
        }
      }
    }

    if (!values.length) return null;
    if (metric === "profit" || metric === "return") values.push(0);

    let {min: minY, max: maxY} = seriesExtents(values);
    const span = Math.max(1, maxY - minY);
    const padding = span * 0.1;

    minY -= padding;
    maxY += padding;

    if (metric === "value" || metric === "contributions") {
      minY = Math.min(0, minY);
    }

    if (maxY === minY) maxY = minY + 1;

    const xScale = (date: string) =>
      LEFT +
      (maxX === minX
        ? PLOT_W / 2
        : ((parseDate(date) - minX) / (maxX - minX)) * PLOT_W);

    const yScale = (value: number) =>
      TOP + ((maxY - value) / (maxY - minY)) * PLOT_H;

    const yTicks = Array.from({ length: 5 }, (_, index) => {
      const ratio = index / 4;
      const value = maxY - ratio * (maxY - minY);
      return {
        value,
        y: TOP + ratio * PLOT_H,
      };
    });

    const xTicks = Array.from({ length: Math.min(5, filtered.length) }, (_, index) => {
      const ratio =
        Math.min(5, filtered.length) === 1
          ? (minX === maxX ? 0.5 : 0)
          : index / (Math.min(5, filtered.length) - 1);
      const timestamp = minX + ratio * (maxX - minX);
      return {
        timestamp,
        x: LEFT + ratio * PLOT_W,
        date: tickDate(timestamp),
      };
    });

    return { minX, maxX, minY, maxY, xScale, yScale, yTicks, xTicks };
  }, [
    filtered,
    metric,
    showTotalSeries,
    showAnySeries,
    showContributions,
    showEstimates,
    displayProviders,
    estimateEndDate,
    visibleCashFlows,
  ]);

  const dateIndex = useMemo(() => createChartDateIndex(filtered, parseDate), [filtered]);
  const hoverPoint = filtered[dateIndex.indexOf(hoverDate)] ?? null;
  const datedValuations = useMemo(() => cashMode
    ? new Map(valuations.map(point => [point.date, point])) : null, [cashMode, valuations]);
  // Step endpoints can be synthetic. Never present cashMetric's placeholders
  // as actual rewards, attributed capital or profit in the tooltip.
  const hoverValuation = cashMode && hoverPoint ? datedValuations?.get(hoverPoint.date) : hoverPoint;

  // Path geometry is independent of cursor position. Rebuild only when the
  // selected period, metric, visible series or scales actually change.
  const paths = useMemo(() => {
    if (!chart) return null;
    const path = (points: PortfolioChartPoint[], getter: (point: PortfolioChartPoint) => number | null,
      mode: "linear" | "step" = "linear") => buildPath(points, getter, chart.xScale, chart.yScale, mode);
    return {
      contributions: metric === "value" && showContributions
        ? path(visibleCashFlows.length ? visibleCashFlows : filtered, point => netDepositedCzk(point.total), "step") : "",
      totalEstimate: metric === "value" && showEstimates && showTotalSeries
        ? path(filtered, point => point.total.valueCzk === null ? point.total.estimatedValueCzk ?? null : null) : "",
      estimates: Object.fromEntries(metric === "value" && showEstimates ? displayProviders.map(provider =>
        [provider, path(filtered, point => point.providers[provider]?.valueCzk === null
          ? point.providers[provider]?.estimatedValueCzk ?? null : null)]) : []),
      total: showTotalSeries ? path(filtered, point => metricValueForPoint(metric, point.total),
        metric === "contributions" || statementStepProvider ? "step" : "linear") : "",
      providers: Object.fromEntries(displayProviders.map(provider => [
        provider, path(filtered, point => point.providers[provider]
          ? metricValueForPoint(metric, point.providers[provider]) : null,
          metric === "contributions" || provider === "investown" || provider === "mintos" ? "step" : "linear"),
      ])),
    };
  }, [chart, filtered, visibleCashFlows, metric, showContributions, showEstimates,
    showTotalSeries, displayProviders, statementStepProvider]);

  const lastPoint = valuations.at(-1) ?? null;
  const periodProfitChange = useMemo(() =>
    periodChange(data.points, periodStart, periodEnd), [data.points, periodStart, periodEnd]);
  const periodNetContribution = useMemo(() => {
    const closing = visibleCashFlows.at(-1);
    const opening = data.cashFlows?.findLast(point => point.date < periodStart);
    return closing ? closing.total.contributedCzk - (opening?.totalCzk ?? 0) : null;
  }, [data.cashFlows, periodStart, visibleCashFlows]);

  function updateProviderColor(provider: string, color: string) {
    try {
      const current = JSON.parse(
        window.localStorage.getItem(PROVIDER_COLORS_KEY) || "{}",
      ) as Record<string, string>;
      window.localStorage.setItem(
        PROVIDER_COLORS_KEY,
        JSON.stringify({ ...current, [provider]: color }),
      );
      window.dispatchEvent(new Event(PROVIDER_COLORS_EVENT));
    } catch {
      // Color customization is best-effort only.
    }
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (!chart || !filtered.length || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const relative = (event.clientX - rect.left) / Math.max(1, rect.width);
    const viewX = relative * VIEW_W;
    const clamped = Math.max(LEFT, Math.min(LEFT + PLOT_W, viewX));
    const ratio = (clamped - LEFT) / PLOT_W;
    const targetTime = chart.minX + ratio * (chart.maxX - chart.minX);

    const nearest = dateIndex.nearest(targetTime);
    if (nearest) setHoverDate(nearest.date);
  }

  if (data.points.length < 1 && cashFlowPoints.length < 1) {
    return (
      <div className="grid h-64 place-items-center rounded-2xl border border-dashed border-white/10 bg-white/[0.015] px-6 text-center">
        <p className="max-w-lg text-sm leading-6 text-[var(--muted)]">
          Pro graf zatím nejsou k dispozici ani hodnoty portfolia, ani doložené peněžní pohyby.
        </p>
      </div>
    );
  }

  return (
    <ExpandableChart label="Vývoj portfolia" className="finance-chart">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <div className="finance-chart-controls" role="group" aria-label="Zobrazovaná metrika">
          {(
            [
              ["value", "Hodnota"],
              ["profit", "Zisk / ztráta"],
              ["return", "Výnos %"],
              ["contributions", "Čisté vklady"],
            ] as Array<[PortfolioChartMetric, string]>
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setMetric(value)}
              aria-pressed={metric === value}
              className={[
                "finance-chart-tab",
                metric === value
                  ? "border-[var(--accent)]/35 bg-[var(--accent)]/10 text-[var(--accent)]"
                  : "border-white/8 bg-white/[0.02] text-[var(--muted)] hover:text-white",
              ].join(" ")}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="finance-chart-controls" role="group" aria-label="Časové období">
          {["1M", "3M", "6M", "YTD", "1Y", "ALL"].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setPeriod(value)}
              aria-pressed={period === value}
              className={[
                "finance-chart-tab finance-chart-period",
                period === value
                  ? "border-white/18 bg-white/8 text-white"
                  : "border-white/7 text-[var(--muted)] hover:text-white",
              ].join(" ")}
            >
              {value}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setPeriod("CUSTOM");
              setCustomStart(customStart || earliest);
              setCustomEnd(customEnd || effectiveLatest);
            }}
            aria-pressed={period === "CUSTOM"}
            className={[
              "finance-chart-tab finance-chart-period",
              period === "CUSTOM"
                ? "border-white/18 bg-white/8 text-white"
                : "border-white/7 text-[var(--muted)] hover:text-white",
            ].join(" ")}
          >
            Vlastní
          </button>
        </div>
      </div>

      {period === "CUSTOM" ? (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label>
            <span className="block text-[10px] uppercase tracking-wider text-[var(--muted)]">
              Od
            </span>
            <input
              type="date"
              min={earliest}
              max={effectiveLatest}
              value={customStart}
              onChange={(event) => setCustomStart(event.target.value)}
              className="mt-1 rounded-lg border border-white/8 bg-[var(--panel-strong)] px-2.5 py-1.5 text-xs"
            />
          </label>
          <label>
            <span className="block text-[10px] uppercase tracking-wider text-[var(--muted)]">
              Do
            </span>
            <input
              type="date"
              min={earliest}
              max={effectiveLatest}
              value={customEnd}
              onChange={(event) => setCustomEnd(event.target.value)}
              className="mt-1 rounded-lg border border-white/8 bg-[var(--panel-strong)] px-2.5 py-1.5 text-xs"
            />
          </label>
        </div>
      ) : null}

      {data.coverage.status !== "complete" ? (
        <div className="mt-4 rounded-xl border border-[var(--warning)]/20 bg-[var(--warning)]/[0.04] px-3 py-2 text-xs leading-5 text-[var(--muted)]">
          <span className="font-medium text-[var(--warning)]">
            Historická hodnota portfolia je {data.coverage.status === "partial" ? "částečná" : "nedostatečná"}.
          </span>{" "}
          FinanceOS nevydává součet jen části platforem za celkovou hodnotu.
          Křivka hodnoty se proto zobrazí jen pro dny s potřebným pokrytím.
          Známé vklady a výběry se ale vykreslují samostatně podle účetních dat.
          {data.coverage.firstCompleteDate
            ? " První kompletní bod: " +
              dateLabel(data.coverage.firstCompleteDate) +
              "."
            : ""}
        </div>
      ) : null}

      {metric === "value" && hasPartialEstimates ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] text-[var(--muted)]">
          <span className="inline-flex items-center gap-2">
            <span className="w-6 border-t-2" style={{ borderColor: singleProviderDuplicate ? colors[data.providers[0]] : "var(--chart-total)" }} />
            Evidovaná hodnota účtu
          </span>
          {showEstimates ? (
            <span className="inline-flex items-center gap-2">
              <span className="w-6 border-t-2 border-dashed" style={{ borderColor: singleProviderDuplicate ? colors[data.providers[0]] : "var(--chart-contributions)" }} />
              Rekonstrukce z dostupných údajů, nikoli ověřený stav
            </span>
          ) : null}
          {showContributions ? (
            <span className="inline-flex items-center gap-2">
              <span className="w-6 border-t border-dashed border-white/50" />
              Známé čisté pohyby
            </span>
          ) : null}
        </div>
      ) : null}

      {cashHistoryUncertain && lastKnownContribution < 0 &&
       (metric === "value" || metric === "contributions") ? (
        <div role="status" className="mt-3 rounded-lg border border-[var(--warning)]/25 bg-[var(--warning)]/[0.05] p-3 text-xs leading-5">
          <span className="font-semibold text-[var(--warning)]">
            Pozor: známé čisté pohyby jsou {formatCurrency(lastKnownContribution)}.
          </span>{" "}
          Záporná hodnota při neúplné historii není potvrzený celoživotní výsledek
          vkladů. Pravděpodobně chybí část příchozích transakcí, nebo je některý
          interní převod klasifikován jako výběr. FinanceOS ji automaticky
          nenahrazuje odhadem a při běžném zobrazení hodnoty ji nevykresluje.
        </div>
      ) : null}

      {metric === "contributions" && cashFlowPoints.some(
        (point) => point.coverage.performanceComplete === false,
      ) ? (
        <p className="mt-3 text-xs leading-5 text-[var(--warning)]">
          Graf zobrazuje známé doložené externí pohyby. Část dalších vkladů
          nebo výběrů čeká na klasifikaci; součet zatím není úplná historie.
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-white/8 bg-white/[0.02] px-2.5 py-1.5 text-xs">
          <input
            type="checkbox"
            checked={showTotal}
            onChange={(event) => setShowTotal(event.target.checked)}
          />
          <span
            className="h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: "var(--chart-total-marker)" }}
          />
          Celkem
        </label>

        {data.providers.map((provider) => {
          const checked = selectedProviders.includes(provider);
          return (
            <div
              key={provider}
              className="flex items-center gap-1 rounded-lg border border-white/8 bg-white/[0.02] pr-1"
            >
              <label className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(event) =>
                    setSelectedProviders((current) =>
                      event.target.checked
                        ? [...new Set([...current, provider])]
                        : current.filter((item) => item !== provider),
                    )
                  }
                />
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{
                    backgroundColor:
                      colors[provider] || providerColor(provider),
                  }}
                />
                {providerLabel(provider)}
              </label>
              <input
                aria-label={"Barva " + providerLabel(provider)}
                type="color"
                value={colors[provider] || providerColor(provider)}
                onChange={(event) =>
                  updateProviderColor(provider, event.target.value)
                }
                className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
              />
            </div>
          );
        })}

        {metric === "value" ? (
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-white/8 px-2.5 py-1.5 text-xs text-[var(--muted)]">
            <input
              type="checkbox"
              checked={showContributions}
              onChange={(event) => setShowContributions(event.target.checked)}
            />
            Známé čisté vklady jako baseline
          </label>
        ) : null}
      </div>

      {singleProviderDuplicate ? (
        <p className="mt-2 text-[11px] text-[var(--muted)]">
          Celkem = {providerLabel(data.providers[0])} · zobrazuje se pouze jedna společná křivka.
        </p>
      ) : null}

      {metric === "value" && filtered.some((point) =>
        point.total.estimatedValueCzk != null ||
        Object.values(point.providers).some((provider) => provider.estimatedValueCzk != null),
      ) ? (
        <label className="mt-3 flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-[var(--warning)]/25 px-3 py-2 text-xs text-[var(--muted)]">
          <input
            type="checkbox"
            checked={showEstimates}
            onChange={(event) => setShowEstimates(event.target.checked)}
          />
          Orientační historická hodnota (přerušovaně · neověřeno)
        </label>
      ) : null}

      {!compact && lastPoint ? (
        <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
          <MiniStat
            label={"Hodnota k " + dateLabel(lastPoint.date)}
            value={formatValue(lastPoint.total.valueCzk, "value")}
          />
          <MiniStat
            label={
              lastPoint.coverage.performanceComplete === false
                ? "Čisté vklady"
                : "Čisté vklady celkem"
            }
            value={
              formatValue(
                netDepositedCzk(
                  visibleCashFlows.at(-1)?.total ?? lastPoint.total,
                ),
                "contributions",
              )
            }
            hint={
              lastPoint.coverage.performanceComplete === false
                ? "Známé externí vklady/výběry. Další pohyby čekají na ověření."
                : undefined
            }
          />
          <MiniStat
            label={"Externí odměny k " + dateLabel(lastPoint.date)}
            value={formatCurrency(lastPoint.total.externalRewardsCzk)}
            positive={lastPoint.total.externalRewardsCzk > 0}
          />
          <MiniStat
            label={"Zisk / ztráta k " + dateLabel(lastPoint.date)}
            value={formatValue(lastPoint.total.profitCzk, "profit")}
            positive={lastPoint.total.profitCzk === null ? undefined : lastPoint.total.profitCzk >= 0}
            hint={
              "Kapitál pro P/L: " +
              formatCurrency(lastPoint.total.capitalAttributedCzk)
            }
          />
          <MiniStat
            label="Změna P/L v období"
            value={formatValue(periodProfitChange, "profit")}
            positive={periodProfitChange === null ? undefined : periodProfitChange >= 0}
            hint={periodProfitChange === null
              ? "Chybí P/L ke konci období nebo ke dni před jeho začátkem."
              : periodNetContribution !== null
                ? "Čisté vklady v období " + formatCurrency(periodNetContribution) : undefined}
          />
        </div>
      ) : null}

      <div className="finance-chart-canvas relative mt-4 overflow-hidden">
        {chart ? (
          <svg
            ref={svgRef}
            viewBox={"0 0 " + VIEW_W + " " + VIEW_H}
            preserveAspectRatio="none"
            strokeLinecap="round"
            className={compact ? "h-64 w-full" : "h-[360px] w-full"}
            role="img"
            aria-label={metricLabel(metric) + ". Použij šipky vlevo a vpravo pro detail jednotlivých dnů."}
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setHoverDate(null);
                return;
              }
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
              event.preventDefault();
              const current = dateIndex.indexOf(hoverDate);
              const next =
                current === -1
                  ? event.key === "ArrowLeft" ? filtered.length - 1 : 0
                  : Math.max(0, Math.min(filtered.length - 1, current + (event.key === "ArrowLeft" ? -1 : 1)));
              if (filtered[next]) setHoverDate(filtered[next].date);
            }}
            onPointerMove={handlePointerMove}
            onPointerLeave={() => setHoverDate(null)}
          >
            <rect
              x={LEFT}
              y={TOP}
              width={PLOT_W}
              height={PLOT_H}
              fill="var(--chart-plot-overlay)"
            />

            {chart.yTicks.map((tick) => (
              <g key={tick.y}>
                <line
                  x1={LEFT}
                  x2={LEFT + PLOT_W}
                  y1={tick.y}
                  y2={tick.y}
                  stroke="var(--chart-grid)"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
                <text
                  x={LEFT - 12}
                  y={tick.y + 4}
                  textAnchor="end"
                  fill="var(--chart-axis)"
                  fontSize="12"
                >
                  {formatCompact(tick.value, metric)}
                </text>
              </g>
            ))}

            {chart.xTicks.map((tick, index) => (
              <g key={tick.timestamp}>
                <line
                  x1={tick.x}
                  x2={tick.x}
                  y1={TOP}
                  y2={TOP + PLOT_H}
                  stroke="var(--chart-grid-minor)"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
                <text
                  x={tick.x}
                  y={TOP + PLOT_H + 28}
                  textAnchor={
                    index === 0
                      ? "start"
                      : index === chart.xTicks.length - 1
                        ? "end"
                        : "middle"
                  }
                  fill="var(--chart-axis)"
                  fontSize="12"
                >
                  {dateLabel(tick.date)}
                </text>
              </g>
            ))}

            {metric === "profit" || metric === "return" ? (
              chart.minY <= 0 && chart.maxY >= 0 ? (
                <line
                  x1={LEFT}
                  x2={LEFT + PLOT_W}
                  y1={chart.yScale(0)}
                  y2={chart.yScale(0)}
                  stroke="var(--chart-zero)"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
              ) : null
            ) : null}

            {metric === "value" && showContributions ? (
              <path
                d={paths?.contributions ?? ""}
                fill="none"
                stroke="var(--chart-incomplete)"
                strokeWidth="1.4"
                strokeDasharray="6 5"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}

            {estimateSourcePoint && estimateEndDate ? (
              <>
                {metric === "value" && showContributions ? (
                  <path
                    d={
                      "M" +
                      chart.xScale(estimateSourcePoint.date).toFixed(2) +
                      "," +
                      chart.yScale(netDepositedCzk(estimateSourcePoint.total)).toFixed(2) +
                      " L" +
                      chart.xScale(estimateEndDate).toFixed(2) +
                      "," +
                      chart.yScale(netDepositedCzk(estimateSourcePoint.total)).toFixed(2)
                    }
                    fill="none"
                    stroke="var(--chart-incomplete)"
                    strokeWidth="1.4"
                    strokeDasharray="6 5"
                    vectorEffect="non-scaling-stroke"
                  />
                ) : null}

                {showTotalSeries &&
                metricValue(metric, estimateSourcePoint.total) !== null ? (
                  <path
                    d={
                      "M" +
                      chart.xScale(estimateSourcePoint.date).toFixed(2) +
                      "," +
                      chart
                        .yScale(
                          metricValue(metric, estimateSourcePoint.total) as number,
                        )
                        .toFixed(2) +
                      " L" +
                      chart.xScale(estimateEndDate).toFixed(2) +
                      "," +
                      chart
                        .yScale(
                          metricValue(metric, estimateSourcePoint.total) as number,
                        )
                        .toFixed(2)
                    }
                    fill="none"
                    stroke="var(--chart-total)"
                    strokeWidth="2.5"
                    strokeDasharray="7 6"
                    vectorEffect="non-scaling-stroke"
                  />
                ) : null}

              </>
            ) : null}

            {metric === "value" && showEstimates && showTotalSeries ? (
              <path
                d={paths?.totalEstimate ?? ""}
                fill="none"
                stroke="var(--chart-contributions)"
                strokeOpacity=".85"
                strokeDasharray="5 6"
                strokeWidth="1.8"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
            {metric === "value" && showEstimates ? displayProviders.map(
              (provider) => (
                <path
                  key={"estimate-" + provider}
                  d={paths?.estimates[provider] ?? ""}
                  fill="none"
                  stroke={colors[provider] || providerColor(provider)}
                  strokeOpacity=".9"
                  strokeDasharray="6 5"
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                />
              ),
            ) : null}

            {showTotalSeries ? (
              <path
                d={paths?.total ?? ""}
                fill="none"
                stroke="var(--chart-total)"
                strokeWidth="2.5"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}

            {displayProviders.map((provider) => (
              <path
                key={provider}
                d={paths?.providers[provider] ?? ""}
                fill="none"
                stroke={colors[provider] || providerColor(provider)}
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            ))}


            {estimateSourcePoint &&
            estimateEndDate &&
            statementEstimateProvider &&
            displayProviders.includes(statementEstimateProvider) &&
            estimateSourcePoint.providers[statementEstimateProvider] &&
            metricValue(
              metric,
              estimateSourcePoint.providers[statementEstimateProvider],
            ) !== null ? (
              <path
                d={
                  "M" +
                  chart.xScale(estimateSourcePoint.date).toFixed(2) +
                  "," +
                  chart
                    .yScale(
                      metricValue(
                        metric,
                        estimateSourcePoint.providers[statementEstimateProvider],
                      ) as number,
                    )
                    .toFixed(2) +
                  " L" +
                  chart.xScale(estimateEndDate).toFixed(2) +
                  "," +
                  chart
                    .yScale(
                      metricValue(
                        metric,
                        estimateSourcePoint.providers[statementEstimateProvider],
                      ) as number,
                    )
                    .toFixed(2)
                }
                fill="none"
                stroke={
                  colors[statementEstimateProvider] ||
                  providerColor(statementEstimateProvider)
                }
                strokeWidth="2.4"
                strokeDasharray="7 6"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}

            {hoverPoint ? (
              <>
                <line
                  x1={chart.xScale(hoverPoint.date)}
                  x2={chart.xScale(hoverPoint.date)}
                  y1={TOP}
                  y2={TOP + PLOT_H}
                  stroke="var(--chart-crosshair)"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
                {displayProviders.map(provider => {
                  const item = hoverPoint.providers[provider];
                  if (!item) return null;
                  const y = metricValue(metric, item) ??
                    (metric === "value" && showEstimates ? item.estimatedValueCzk : null);
                  return y == null || !Number.isFinite(y) ? null : (
                    <circle key={provider} cx={chart.xScale(hoverPoint.date)}
                      cy={chart.yScale(y)} r="3.5" fill={colors[provider]} />
                  );
                })}
                {showTotalSeries &&
                metricValueForPoint(
                  metric,
                  hoverPoint.total
                ) !== null ? (
                  <circle
                    cx={chart.xScale(hoverPoint.date)}
                    cy={chart.yScale(
                      metricValueForPoint(
                        metric,
                        hoverPoint.total
                      ) as number,
                    )}
                    r="4"
                    fill="var(--chart-total-marker)"
                  />
                ) : null}
              </>
            ) : null}
          </svg>
        ) : (
          <div className="grid h-64 place-items-center px-6 text-center text-sm text-[var(--muted)]">
            Pro zvolený filtr nejsou data.
          </div>
        )}
        {hoverPoint ? (
          <div data-chart-detail="portfolio" className="pointer-events-none m-2 min-w-0 break-words rounded-xl border border-white/10 bg-[var(--panel-strong)]/95 p-3">
            <p className="text-xs font-semibold">{dateLabel(hoverPoint.date)}</p>
            <p className="mt-1 text-[10px] uppercase tracking-wider text-[var(--muted)]">
              {metricLabel(metric)}
            </p>
            {showTotalSeries ? (
              <TooltipRow
                label="Celkem"
                color="var(--chart-total-marker)"
                value={formatValue(
                  metricValueForPoint(
                    metric,
                    hoverPoint.total
                  ),
                  metric,
                )}
              />
            ) : null}
            {metric === "value" && showEstimates && showTotalSeries &&
            hoverPoint.total.valueCzk === null &&
            hoverPoint.total.estimatedValueCzk != null ? (
              <TooltipRow
                label="Orientační celkem · neověřeno"
                color="var(--chart-contributions)"
                value={formatCurrency(hoverPoint.total.estimatedValueCzk)}
              />
            ) : null}
            {displayProviders.map((provider) => {
              const item = hoverPoint.providers[provider];
              const estimated = metric === "value" && showEstimates &&
                item?.valueCzk === null && item.estimatedValueCzk != null;
              return (
                <TooltipRow
                  key={provider}
                  label={providerLabel(provider) + (estimated ? " · neověřený odhad" : "")}
                  color={colors[provider] || providerColor(provider)}
                  value={estimated
                    ? formatCurrency(item.estimatedValueCzk!)
                    : formatValue(
                        item
                          ? metricValueForPoint(
                              metric, item
                            )
                          : null,
                        metric,
                      )}
                />
              );
            })}
            <div className="mt-2 border-t border-white/8 pt-2 text-[11px] text-[var(--muted)]">
              {hoverPoint.coverage.performanceComplete === false
                ? "Známé čisté vklady"
                : "Čisté vklady"}:{" "}
              {formatCurrency(netDepositedCzk(hoverPoint.total))}
              {hoverValuation ? <>
              <br />
              Externí odměny:{" "}
              {formatCurrency(hoverValuation.total.externalRewardsCzk)}
              {Math.abs(
                hoverValuation.total.capitalAttributedCzk -
                hoverValuation.total.contributedCzk -
                hoverValuation.total.externalRewardsCzk
              ) > 0.005 ? (
                <>
                  <br />
                  Připsané přesuny kapitálu:{" "}
                  {formatCurrency(
                    hoverValuation.total.capitalAttributedCzk -
                    hoverValuation.total.contributedCzk -
                    hoverValuation.total.externalRewardsCzk,
                  )}
                </>
              ) : null}
              <br />
              Kapitál pro P/L:{" "}
              {formatCurrency(hoverValuation.total.capitalAttributedCzk)}
              <br />
              P/L: {formatValue(hoverValuation.total.profitCzk, "profit")}
              {hoverValuation.coverage.missingProviders.length > 0 ? (
                <>
                  <br />
                  <span className="text-[var(--warning)]">
                    Chybí hodnota:{" "}
                    {hoverValuation.coverage.missingProviders
                      .map(providerLabel)
                      .join(", ")}
                  </span>
                </>
              ) : null}
              </> : <><br />Kapitál pro P/L: — · Pro tento den není uložené ocenění.</>}
              {hoverPoint.coverage.performanceComplete === false ? (
                <>
                  <br />
                  <span className="text-[var(--warning)]">
                    Historie vkladů/výběrů není ještě kompletní
                  </span>
                </>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
        <span>
          {filtered.length.toLocaleString("cs-CZ")} bodů ·{" "}
          {filtered[0] ? dateLabel(filtered[0].date) : "—"} →{" "}
          {filtered.at(-1) ? dateLabel(filtered.at(-1)!.date) : "—"}
          {estimateSourcePoint && estimateEndDate ? (
            <>
              {" · "}
              <span className="font-medium">odhad do {dateLabel(estimateEndDate)}</span>
            </>
          ) : null}
        </span>
        <span>
          {estimateSourcePoint && estimateEndDate
            ? "Přerušovaná část je odhad: drží poslední importovanou hodnotu beze změny."
            : cashMode ? "Schody znázorňují čisté vklady po jednotlivých pohybech."
            : "Mezera v křivce značí chybějící denní údaje. Najetím zobrazíš detail."}
        </span>
      </div>
    </ExpandableChart>
  );
}

function MiniStat({
  label,
  value,
  positive,
  hint,
}: {
  label: string;
  value: string;
  positive?: boolean;
  hint?: string;
}) {
  return (
    <div className="rounded-xl border border-white/7 bg-white/[0.02] p-3">
      <p className="text-[10px] uppercase tracking-wider text-[var(--muted)]">
        {label}
      </p>
      <p
        className={[
          "mt-1 font-mono text-sm font-semibold",
          positive === true ? "text-[var(--accent)]" : "",
          positive === false ? "text-[var(--danger)]" : "",
        ].join(" ")}
      >
        {value}
      </p>
      {hint ? (
        <p className="mt-1 text-[10px] text-[var(--muted)]">{hint}</p>
      ) : null}
    </div>
  );
}

function TooltipRow({
  label,
  color,
  value,
}: {
  label: string;
  color: string;
  value: string;
}) {
  return (
    <div className="mt-2 grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,auto)] items-start gap-2 text-xs">
      <span className="flex min-w-0 items-start gap-2 break-words">
        <span
          className="mt-1 h-2 w-2 shrink-0 rounded-full"
          style={{ backgroundColor: color }}
        />
        {label}
      </span>
      <span className="min-w-0 break-all text-right font-mono">{value}</span>
    </div>
  );
}


export function InteractiveTimeSeriesChart({
  data,
  label,
  valueFormat = "currency",
  color = "var(--chart-series-default)",
  emptyText = "Pro graf zatím nejsou data.",
}: {
  data: Array<{ date: string; value: number | null }>;
  label: string;
  valueFormat?: "currency" | "percent" | "number";
  color?: string;
  emptyText?: string;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [period, setPeriod] = useState("ALL");
  const [hoverDate, setHoverDate] = useState<string | null>(null);

  const points = useMemo(
    () =>
      data
        .filter(
          (item) =>
            item.date &&
            (item.value===null||Number.isFinite(item.value)) &&
            !Number.isNaN(parseDate(item.date)),
        )
        .sort((a, b) => a.date.localeCompare(b.date)),
    [data],
  );

  const latest = points.at(-1)?.date ?? "";
  const filtered = useMemo(() => {
    if (!latest) return [];
    const start = getPeriodStart(period, latest);
    return points.filter((point) => !start || point.date >= start);
  }, [points, latest, period]);

  const chart = useMemo(() => {
    if (!filtered.length) return null;
    const times = filtered.map((point) => parseDate(point.date));
    const {min: minX, max: maxX} = seriesExtents(times);
    const values = filtered.flatMap(point=>point.value===null?[]:[point.value]);
    if(!values.length)return null;

    let {min: minY, max: maxY} = seriesExtents(values);
    if (valueFormat === "currency" || valueFormat === "number") {
      minY = Math.min(0, minY);
    }
    const span = Math.max(1, maxY - minY);
    minY -= span * 0.08;
    maxY += span * 0.08;
    if (maxY === minY) maxY = minY + 1;

    const xScale = (date: string) =>
      LEFT +
      (maxX === minX
        ? PLOT_W / 2
        : ((parseDate(date) - minX) / (maxX - minX)) * PLOT_W);
    const yScale = (value: number) =>
      TOP + ((maxY - value) / (maxY - minY)) * PLOT_H;

    return {
      minX,
      maxX,
      minY,
      maxY,
      xScale,
      yScale,
      yTicks: Array.from({ length: 5 }, (_, index) => {
        const ratio = index / 4;
        return {
          value: maxY - ratio * (maxY - minY),
          y: TOP + ratio * PLOT_H,
        };
      }),
      xTicks: Array.from(
        { length: Math.min(5, filtered.length) },
        (_, index) => {
          const count = Math.min(5, filtered.length);
          const ratio = count === 1 ? 0 : index / (count - 1);
          const timestamp = minX + ratio * (maxX - minX);
          return {
            timestamp,
            x: LEFT + ratio * PLOT_W,
            date: tickDate(timestamp),
          };
        },
      ),
    };
  }, [filtered, valueFormat]);

  const dateIndex = useMemo(() => createChartDateIndex(filtered, parseDate), [filtered]);
  const hoverPoint = filtered[dateIndex.indexOf(hoverDate)] ?? null;
  const linePath = useMemo(() => {
    if (!chart) return "";
    let path = "";
    let connected=false;
    filtered.forEach(point => {
      if(point.value===null){connected=false;return;}
      path += (connected ? "L" : "M") + chart.xScale(point.date).toFixed(2) + "," +
        chart.yScale(point.value).toFixed(2) + " ";
      connected=true;
    });
    return path.trim();
  }, [chart, filtered]);

  function labelValue(value: number) {
    if (valueFormat === "currency") return formatCurrency(value);
    if (valueFormat === "percent") {
      return value.toLocaleString("cs-CZ", { maximumFractionDigits: 2 }) + " %";
    }
    return value.toLocaleString("cs-CZ", { maximumFractionDigits: 2 });
  }

  function compactValue(value: number) {
    if (valueFormat === "percent") {
      return value.toLocaleString("cs-CZ", { maximumFractionDigits: 1 }) + " %";
    }
    if (valueFormat === "currency") return formatCompact(value, "value");
    return value.toLocaleString("cs-CZ", { maximumFractionDigits: 1 });
  }

  function handleMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (!chart || !svgRef.current || !filtered.length) return;
    const rect = svgRef.current.getBoundingClientRect();
    const viewX =
      ((event.clientX - rect.left) / Math.max(1, rect.width)) * VIEW_W;
    const ratio =
      (Math.max(LEFT, Math.min(LEFT + PLOT_W, viewX)) - LEFT) / PLOT_W;
    const target = chart.minX + ratio * (chart.maxX - chart.minX);

    const nearest = dateIndex.nearest(target);
    if (nearest) setHoverDate(nearest.date);
  }

  if (!points.some(point=>point.value!==null)) {
    return (
      <div className="grid h-64 place-items-center rounded-2xl border border-dashed border-white/10 px-6 text-center text-sm text-[var(--muted)]">
        {emptyText}
      </div>
    );
  }

  return (
    <ExpandableChart label={label}>
      <div className="flex flex-wrap justify-end gap-1.5">
        {["1M", "3M", "6M", "YTD", "1Y", "ALL"].map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setPeriod(value)}
            aria-pressed={period === value}
            className={[
              "rounded-lg border px-2.5 py-1.5 text-[11px] transition",
              period === value
                ? "border-white/18 bg-white/8 text-white"
                : "border-white/7 text-[var(--muted)] hover:text-white",
            ].join(" ")}
          >
            {value}
          </button>
        ))}
      </div>

      <div className="relative mt-3 overflow-hidden rounded-2xl border border-white/7 bg-black/10">
        {!chart?<p className="p-6 text-sm text-[var(--muted)]">Ve zvoleném období není doložené ocenění.</p>:null}
        {chart ? (
          <svg
            ref={svgRef}
            viewBox={"0 0 " + VIEW_W + " " + VIEW_H}
            preserveAspectRatio="none"
            className="h-[320px] w-full"
            onPointerMove={handleMove}
            onPointerLeave={() => setHoverDate(null)}
            role="img"
            aria-label={label}
            tabIndex={0}
            onKeyDown={(event)=>{
              if(event.key==="Escape"){setHoverDate(null);return;}
              if(event.key!=="ArrowLeft"&&event.key!=="ArrowRight")return;
              event.preventDefault();
              const current=dateIndex.indexOf(hoverDate);
              const next=current<0?(event.key==="ArrowLeft"?filtered.length-1:0):Math.max(0,Math.min(filtered.length-1,current+(event.key==="ArrowLeft"?-1:1)));
              if(filtered[next])setHoverDate(filtered[next].date);
            }}
          >
            {chart.yTicks.map((tick) => (
              <g key={tick.y}>
                <line
                  x1={LEFT}
                  x2={LEFT + PLOT_W}
                  y1={tick.y}
                  y2={tick.y}
                  stroke="var(--chart-grid-secondary)"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
                <text
                  x={LEFT - 12}
                  y={tick.y + 4}
                  textAnchor="end"
                  fill="var(--chart-axis-secondary)"
                  fontSize="12"
                >
                  {compactValue(tick.value)}
                </text>
              </g>
            ))}

            {chart.xTicks.map((tick, index) => (
              <text
                key={tick.timestamp}
                x={tick.x}
                y={TOP + PLOT_H + 28}
                textAnchor={
                  index === 0
                    ? "start"
                    : index === chart.xTicks.length - 1
                      ? "end"
                      : "middle"
                }
                fill="var(--chart-axis-secondary)"
                fontSize="12"
              >
                {dateLabel(tick.date)}
              </text>
            ))}

            <path
              d={linePath}
              fill="none"
              stroke={color}
              strokeWidth="2.4"
              vectorEffect="non-scaling-stroke"
            />

            {filtered.map((point,index)=>point.value!==null&&
              (index===0||filtered[index-1].value===null)&&
              (index===filtered.length-1||filtered[index+1].value===null)?
              <circle key={point.date+":"+index} cx={chart.xScale(point.date)} cy={chart.yScale(point.value)} r="3" fill={color}/>:null)}
            {hoverPoint && hoverPoint.value!==null ? (
              <>
                <line
                  x1={chart.xScale(hoverPoint.date)}
                  x2={chart.xScale(hoverPoint.date)}
                  y1={TOP}
                  y2={TOP + PLOT_H}
                  stroke="var(--chart-crosshair)"
                  vectorEffect="non-scaling-stroke"
                />
                <circle
                  cx={chart.xScale(hoverPoint.date)}
                  cy={chart.yScale(hoverPoint.value)}
                  r="4"
                  fill={color}
                />
              </>
            ) : null}
          </svg>
        ) : null}
        {hoverPoint ? (
          <div data-chart-detail="series" className="pointer-events-none m-2 min-w-0 break-words rounded-xl border border-white/10 bg-[var(--panel-strong)]/95 p-3">
            <p className="text-xs font-semibold">{dateLabel(hoverPoint.date)}</p>
            <p className="mt-1 text-[10px] uppercase tracking-wider text-[var(--muted)]">
              {label}
            </p>
            <p className="mt-2 font-mono text-sm">
              {hoverPoint.value===null?"Nedoloženo":labelValue(hoverPoint.value)}
            </p>
          </div>
        ) : null}
      </div>
    </ExpandableChart>
  );
}
