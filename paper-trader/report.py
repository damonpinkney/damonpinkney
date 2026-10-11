"""
REPORT: turns results into an HTML dashboard you can open in any browser.
"""

import html
import json
from datetime import datetime
from pathlib import Path

REPORTS_DIR = Path(__file__).parent / "reports"


def _money(x):
    return f"-${-x:,.0f}" if x < 0 else f"${x:,.0f}"


def _pct(x, sign=True):
    if x is None:
        return "–"
    return f"{x:+.1%}" if sign else f"{x:.1%}"


def _table(headers, rows, numeric_from=1):
    head = "".join(f'<th class="{"num" if i >= numeric_from else ""}">{html.escape(h)}</th>'
                   for i, h in enumerate(headers))
    body = "".join(
        "<tr>" + "".join(f'<td class="{"num" if i >= numeric_from else ""}">{c}</td>'
                         for i, c in enumerate(row)) + "</tr>"
        for row in rows)
    return f'<div class="table-wrap"><table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table></div>'


def _chart_data(dates, series):
    payload = {"dates": dates, "series": series}
    return json.dumps(payload).replace("</", "<\\/")


def _page(title, subtitle, body, chart_json):
    stamp = datetime.now().strftime("%b %d, %Y %I:%M %p")
    return (TEMPLATE.replace("{{title}}", html.escape(title))
            .replace("{{subtitle}}", subtitle)
            .replace("{{body}}", body)
            .replace("{{stamp}}", stamp)
            .replace("{{chart_json}}", chart_json))


def write_backtest_report(results, config):
    # Weekly points keep the page light; the last day is always included.
    values = [r["values"] for r in results]
    index = values[0].index
    keep = list(range(0, len(index), 5))
    if keep[-1] != len(index) - 1:
        keep.append(len(index) - 1)
    dates = [index[i].strftime("%Y-%m-%d") for i in keep]
    series = [{"name": r["name"], "slot": i + 1,
               "values": [round(float(r["values"].reindex(index).ffill().iloc[k]), 2) for k in keep]}
              for i, r in enumerate(results)]

    rows = []
    for i, r in enumerate(results):
        key = f'<span class="key" style="background:var(--series-{i + 1})"></span>'
        rows.append([
            f'{key}<strong>{html.escape(r["name"])}</strong><br><span class="muted">{html.escape(r["description"])}</span>',
            _money(r["final_value"]), _pct(r["yearly_return"]), _pct(r["worst_drop"]),
            _pct(r["best_6mo"]), _pct(r["typical_6mo"]), _pct(r["worst_6mo"]),
            f'{r["trades"]:,}', _pct(r["win_rate"], sign=False),
        ])
    table = _table(["Strategy", "Ended with", "Per year", "Worst drop", "Best 6 mo",
                    "Typical 6 mo", "Worst 6 mo", "Trades", "Win rate"], rows)

    best = max(results, key=lambda r: r["best_6mo"])
    needed = 100_000 / config.STARTING_CASH
    start = values[0].index[0]
    body = f"""
<section class="card">
  <h2>What ${config.STARTING_CASH:,.0f} of fake money became</h2>
  <p class="muted">Account value over time. Hover or tap the chart to compare on any date.</p>
  <div class="legend" id="legend"></div>
  <div class="chart" id="chart" tabindex="0" aria-label="Account value over time for each strategy"></div>
</section>

<section class="card">
  <h2>The scorecard</h2>
  {table}
  <p class="muted small"><strong>Worst drop</strong> = the biggest fall from a high point
  before recovering. Ask yourself whether you could have watched that happen to real
  money without panic-selling. <strong>Win rate</strong> = share of closed trades that made money.</p>
</section>

<section class="card callout">
  <h2>Reality check: the 6-month question</h2>
  <p>The best 6 months of <em>any</em> strategy here, out of every 6-month window since
  {start:%Y}, was <strong>{_pct(best["best_6mo"])}</strong> ({html.escape(best["name"])}).
  On ${config.STARTING_CASH:,.0f}, that's <strong>{_money(config.STARTING_CASH * best["best_6mo"])}</strong>.</p>
  <p>Making +$100,000 in 6 months on ${config.STARTING_CASH:,.0f} would take
  <strong>{needed:+,.0%}</strong>. Trading <em>multiplies</em> money; it doesn't create it.</p>
</section>

<section class="card">
  <h2>Try this next (hands-on)</h2>
  <ol>
    <li>In <code>config.py</code>, set <code>STOP_LOSS_PCT = 0.03</code> and re-run. More trades or fewer? Better or worse?</li>
    <li>Set <code>BACKTEST_START = "2007-01-01"</code>. Which strategy survived the 2008 crash best?</li>
    <li>In <code>strategies.py</code>, change <code>trend</code>'s <code>fast=50</code> to <code>fast=20</code>. What happens to the trade count?</li>
    <li>Add <code>"NVDA"</code> to the watchlist. Results jump, but you only picked it because you <em>already know</em> it went up. That's <strong>hindsight bias</strong>.</li>
  </ol>
</section>"""
    path = REPORTS_DIR / "backtest.html"
    REPORTS_DIR.mkdir(exist_ok=True)
    path.write_text(_page("Backtest results",
                          f"Every strategy started with ${config.STARTING_CASH:,.0f} of fake money in "
                          f"{start:%B %Y}. Past results don't guarantee future ones.",
                          body, _chart_data(dates, series)))
    return path


def write_paper_report(account, latest, wants, config):
    value = account.value(latest)
    change = value / config.STARTING_CASH - 1
    invested = value - account.cash
    started = account.history[0][0] if account.history else "today"

    tiles = f"""
<div class="tiles">
  <div class="tile hero"><div class="label">Account value</div><div class="value">${value:,.2f}</div>
    <div class="delta {'up' if change >= 0 else 'down'}">{'▲' if change >= 0 else '▼'} {change:+.2%} since {html.escape(started)}</div></div>
  <div class="tile"><div class="label">Cash</div><div class="value">{_money(account.cash)}</div></div>
  <div class="tile"><div class="label">Invested</div><div class="value">{_money(invested)}</div></div>
  <div class="tile"><div class="label">Trades made</div><div class="value">{len(account.trades)}</div></div>
</div>"""

    watch_rows = []
    for symbol, name in config.WATCHLIST.items():
        price = latest[symbol]
        if symbol in account.positions:
            p = account.positions[symbol]
            status = f"Own {p['shares']:.2f}"
            gain = _pct(price / p["entry_price"] - 1)
            stop = f"${p['entry_price'] * (1 - config.STOP_LOSS_PCT):,.2f}"
        else:
            status = "Stopped out" if symbol in account.waiting_for_reset \
                else ("Buy signal" if wants[symbol] else "Sitting out")
            gain, stop = "–", "–"
        watch_rows.append([f"<strong>{symbol}</strong><br><span class=\"muted\">{html.escape(name)}</span>",
                           html.escape(status), f"${price:,.2f}", gain, stop])
    watch = _table(["Symbol", "Status", "Price", "Gain", "Stop-loss"], watch_rows, numeric_from=2)

    trade_rows = [[html.escape(t["date"]), t["action"], t["symbol"], f"${t['price']:,.2f}",
                   html.escape(t["reason"]), _money(t["profit"]) if "profit" in t else "–"]
                  for t in reversed(account.trades[-25:])]
    trades = (_table(["Date", "Action", "Symbol", "Price", "Why", "Profit"], trade_rows, numeric_from=3)
              if trade_rows else '<p class="muted">No trades yet.</p>')

    body = f"""
{tiles}
<section class="card">
  <h2>Account value</h2>
  <p class="muted">One point per trading day. Hover or tap for the exact value.</p>
  <div class="chart" id="chart" tabindex="0" aria-label="Paper account value over time"></div>
</section>
<section class="card"><h2>Watchlist</h2>{watch}</section>
<section class="card"><h2>Recent trades</h2>{trades}</section>"""

    dates = [d for d, _ in account.history]
    series = [{"name": "Account value", "slot": 1, "values": [v for _, v in account.history]}]
    path = REPORTS_DIR / "paper.html"
    REPORTS_DIR.mkdir(exist_ok=True)
    path.write_text(_page("Paper trading",
                          f"Strategy: <strong>{html.escape(config.STRATEGY)}</strong>. "
                          "Fake money, real prices. Nothing here is real money.",
                          body, _chart_data(dates, series)))
    return path


TEMPLATE = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{{title}}</title>
<style>
:root {
  color-scheme: light;
  --page: #f9f9f7; --surface-1: #fcfcfb; --text-primary: #0b0b0b; --text-secondary: #52514e;
  --muted: #898781; --grid: #e1e0d9; --axis: #c3c2b7; --border: rgba(11,11,11,0.10);
  --good: #006300; --bad: #d03b3b; --callout: #f0efec;
  --series-1: #2a78d6; --series-2: #eb6834; --series-3: #1baf7a; --series-4: #eda100;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --page: #0d0d0d; --surface-1: #1a1a19; --text-primary: #f0efec; --text-secondary: #c3c2b7;
    --muted: #898781; --grid: #2c2c2a; --axis: #383835; --border: rgba(255,255,255,0.10);
    --good: #0ca30c; --bad: #e66767; --callout: #262624;
    --series-1: #3987e5; --series-2: #d95926; --series-3: #199e70; --series-4: #c98500;
  }
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --page: #0d0d0d; --surface-1: #1a1a19; --text-primary: #f0efec; --text-secondary: #c3c2b7;
  --muted: #898781; --grid: #2c2c2a; --axis: #383835; --border: rgba(255,255,255,0.10);
  --good: #0ca30c; --bad: #e66767; --callout: #262624;
  --series-1: #3987e5; --series-2: #d95926; --series-3: #199e70; --series-4: #c98500;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--page); color: var(--text-primary);
  font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 980px; margin: 0 auto; padding: 24px 16px 48px; }
h1 { font-size: 26px; margin: 0 0 4px; }
h2 { font-size: 17px; margin: 0 0 4px; }
.subtitle { color: var(--text-secondary); margin: 0 0 20px; }
.card { background: var(--surface-1); border: 1px solid var(--border); border-radius: 12px;
  padding: 18px; margin-bottom: 16px; }
.callout { background: var(--callout); }
.muted { color: var(--text-secondary); }
.small { font-size: 13px; }
code { font-size: 13px; background: var(--callout); padding: 1px 5px; border-radius: 4px; }
ol { padding-left: 20px; margin: 8px 0 0; } li { margin-bottom: 6px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 16px; }
.tile { background: var(--surface-1); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; }
.tile .label { color: var(--text-secondary); font-size: 13px; }
.tile .value { font-size: 22px; font-weight: 600; }
.tile.hero { grid-column: 1 / -1; }
.tile.hero .value { font-size: 48px; line-height: 1.1; }
.delta.up { color: var(--good); } .delta.down { color: var(--bad); }
.legend { display: flex; flex-wrap: wrap; gap: 6px 16px; margin: 10px 0 4px; font-size: 13px; color: var(--text-secondary); }
.legend span { display: inline-flex; align-items: center; gap: 6px; }
.legend i { display: inline-block; width: 16px; height: 2px; border-radius: 1px; }
.chart { position: relative; width: 100%; outline: none; }
.chart svg { display: block; width: 100%; height: auto; touch-action: pan-y; }
.chart:focus-visible { box-shadow: 0 0 0 2px var(--series-1); border-radius: 6px; }
.tip { position: absolute; pointer-events: none; background: var(--surface-1); border: 1px solid var(--border);
  border-radius: 8px; padding: 8px 10px; font-size: 13px; box-shadow: 0 4px 16px rgba(0,0,0,0.12);
  white-space: nowrap; display: none; z-index: 2; }
.tip .date { color: var(--text-secondary); margin-bottom: 4px; }
.tip .row { display: flex; align-items: center; gap: 8px; }
.tip .row i { width: 12px; height: 2px; border-radius: 1px; }
.tip .row b { font-variant-numeric: tabular-nums; }
.tip .row span { color: var(--text-secondary); }
.table-wrap { overflow-x: auto; margin-top: 10px; }
table { border-collapse: collapse; width: 100%; font-size: 14px; }
th, td { padding: 8px 10px; border-bottom: 1px solid var(--grid); text-align: left; vertical-align: top; }
th { color: var(--text-secondary); font-weight: 600; font-size: 13px; white-space: nowrap; }
td:has(> .muted) { min-width: 170px; }
td { white-space: nowrap; } td:has(> .muted) { white-space: normal; }
td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.key { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 6px; }
.empty { color: var(--text-secondary); padding: 40px 0; text-align: center; }
footer { color: var(--muted); font-size: 12px; margin-top: 24px; }
</style>
</head>
<body>
<main>
<h1>{{title}}</h1>
<p class="subtitle">{{subtitle}}</p>
{{body}}
<footer>Generated {{stamp}}. For learning only, not financial advice.</footer>
</main>
<script type="application/json" id="chart-data">{{chart_json}}</script>
<script>
(function () {
  const data = JSON.parse(document.getElementById("chart-data").textContent);
  const el = document.getElementById("chart");
  const legend = document.getElementById("legend");
  const NS = "http://www.w3.org/2000/svg";
  const money = v => "$" + Math.round(v).toLocaleString();
  const compact = v => Math.abs(v) >= 1000 ? "$" + (v / 1000).toLocaleString(undefined, {maximumFractionDigits: 1}) + "K" : "$" + Math.round(v);
  const parse = d => new Date(d + "T12:00:00");

  if (legend && data.series.length > 1) {
    data.series.forEach(s => {
      const item = document.createElement("span");
      const key = document.createElement("i");
      key.style.background = "var(--series-" + s.slot + ")";
      item.append(key, document.createTextNode(s.name));
      legend.append(item);
    });
  }

  function niceTicks(lo, hi, count) {
    const raw = (hi - lo || Math.abs(hi) || 1) / count;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map(f => f * mag).find(s => s >= raw);
    const ticks = [];
    for (let v = Math.floor(lo / step) * step; v <= Math.ceil(hi / step) * step + step / 2; v += step) ticks.push(+v.toFixed(6));
    return ticks;
  }

  function el_(tag, attrs, parent) {
    const node = document.createElementNS(NS, tag);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.append(node);
    return node;
  }

  function draw() {
    el.textContent = "";
    const n = data.dates.length;
    if (n < 2) {
      const msg = document.createElement("div");
      msg.className = "empty";
      msg.textContent = "Only one day so far. Run the bot again tomorrow to start the chart.";
      el.append(msg);
      return;
    }
    const W = Math.max(300, el.clientWidth), H = W < 520 ? 240 : 320;
    const m = {top: 12, right: 12, bottom: 28, left: 52};
    const all = data.series.flatMap(s => s.values);
    const ticks = niceTicks(Math.min(...all), Math.max(...all), W < 520 ? 4 : 5);
    const lo = ticks[0], hi = ticks[ticks.length - 1];
    const x = i => m.left + (i / (n - 1)) * (W - m.left - m.right);
    const y = v => m.top + (1 - (v - lo) / (hi - lo)) * (H - m.top - m.bottom);
    const svg = el_("svg", {viewBox: `0 0 ${W} ${H}`, role: "img"}, el);

    ticks.forEach(t => {
      el_("line", {x1: m.left, x2: W - m.right, y1: y(t), y2: y(t), stroke: t === lo ? "var(--axis)" : "var(--grid)", "stroke-width": 1}, svg);
      const label = el_("text", {x: m.left - 8, y: y(t) + 4, "text-anchor": "end", "font-size": 11, fill: "var(--muted)"}, svg);
      label.textContent = compact(t);
    });

    const first = parse(data.dates[0]), last = parse(data.dates[n - 1]);
    const multiYear = (last - first) / 864e5 > 540;
    const fmt = d => multiYear ? String(d.getFullYear()) : d.toLocaleDateString(undefined, {month: "short", day: "numeric"});
    const xCount = W < 520 ? 4 : 7;
    let xTicks;
    if (multiYear) {
      // Label the first trading day of each year, skipping years if crowded.
      const starts = data.dates.map((d, i) => i).filter(i => i > 0 && data.dates[i].slice(0, 4) !== data.dates[i - 1].slice(0, 4));
      const every = Math.ceil(starts.length / xCount);
      xTicks = starts.filter((_, k) => k % every === 0);
    } else {
      xTicks = [...new Set(Array.from({length: xCount}, (_, k) => Math.round(k * (n - 1) / (xCount - 1))))];
    }
    xTicks.forEach(i => {
      const anchor = x(i) < m.left + 20 ? "start" : x(i) > W - m.right - 20 ? "end" : "middle";
      const label = el_("text", {x: x(i), y: H - 8, "text-anchor": anchor, "font-size": 11, fill: "var(--muted)"}, svg);
      label.textContent = fmt(parse(data.dates[i]));
    });

    data.series.forEach(s => {
      const d = s.values.map((v, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1)).join("");
      el_("path", {d, fill: "none", stroke: `var(--series-${s.slot})`, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round"}, svg);
    });

    const cross = el_("line", {y1: m.top, y2: H - m.bottom, stroke: "var(--axis)", "stroke-width": 1, visibility: "hidden"}, svg);
    const dots = data.series.map(s => el_("circle", {r: 4, fill: `var(--series-${s.slot})`, stroke: "var(--surface-1)", "stroke-width": 2, visibility: "hidden"}, svg));
    const tip = document.createElement("div");
    tip.className = "tip";
    el.append(tip);
    let current = n - 1;

    function show(i) {
      current = Math.max(0, Math.min(n - 1, i));
      const px = x(current);
      cross.setAttribute("x1", px); cross.setAttribute("x2", px); cross.setAttribute("visibility", "visible");
      tip.textContent = "";
      const date = document.createElement("div");
      date.className = "date";
      date.textContent = parse(data.dates[current]).toLocaleDateString(undefined, {year: "numeric", month: "short", day: "numeric"});
      tip.append(date);
      data.series
        .map((s, k) => ({s, k, v: s.values[current]}))
        .sort((a, b) => b.v - a.v)
        .forEach(({s, k, v}) => {
          dots[k].setAttribute("cx", px); dots[k].setAttribute("cy", y(v)); dots[k].setAttribute("visibility", "visible");
          const row = document.createElement("div");
          row.className = "row";
          const key = document.createElement("i");
          key.style.background = `var(--series-${s.slot})`;
          const val = document.createElement("b");
          val.textContent = money(v);
          const name = document.createElement("span");
          name.textContent = s.name;
          row.append(key, val, name);
          tip.append(row);
        });
      tip.style.display = "block";
      const scale = el.clientWidth / W;
      const left = px * scale + 12;
      tip.style.left = (left + tip.offsetWidth > el.clientWidth ? px * scale - tip.offsetWidth - 12 : left) + "px";
      tip.style.top = "8px";
    }
    function hide() {
      cross.setAttribute("visibility", "hidden");
      dots.forEach(d => d.setAttribute("visibility", "hidden"));
      tip.style.display = "none";
    }
    svg.addEventListener("pointermove", e => {
      const rect = svg.getBoundingClientRect();
      const px = (e.clientX - rect.left) * (W / rect.width);
      show(Math.round((px - m.left) / (W - m.left - m.right) * (n - 1)));
    });
    svg.addEventListener("pointerleave", hide);
    el.onfocus = () => show(current);
    el.onblur = hide;
    el.onkeydown = e => {
      const jump = Math.max(1, Math.round(n / 50));
      if (e.key === "ArrowLeft") { show(current - jump); e.preventDefault(); }
      if (e.key === "ArrowRight") { show(current + jump); e.preventDefault(); }
    };
  }

  draw();
  let timer;
  window.addEventListener("resize", () => { clearTimeout(timer); timer = setTimeout(draw, 150); });
})();
</script>
</body>
</html>
"""
