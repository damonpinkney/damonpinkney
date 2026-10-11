"""
BACKTEST: "If I had run this bot since 2010, what would have happened?"

Run it:   python backtest.py
Then open reports/backtest.html to see the charts.
"""

import pandas as pd

import config
from data import get_prices
from engine import Account, Rules, step
from report import write_backtest_report
from strategies import STRATEGIES, signals_for

SIX_MONTHS = 126  # trading days


def run(strategy, all_prices, start):
    # Signals use the full history so 200-day averages are ready on day one.
    signals = signals_for(strategy, all_prices)
    prices = all_prices[all_prices.index >= start].ffill()
    account = Account(cash=config.STARTING_CASH, peak_value=config.STARTING_CASH)
    rules = Rules.from_config(config)
    for date, row in prices.iterrows():
        step(account, date.strftime("%Y-%m-%d"), row.to_dict(),
             signals.loc[date].to_dict(), rules)
    return account


def summarize(name, description, values, trades):
    years = (values.index[-1] - values.index[0]).days / 365.25
    growth = values.iloc[-1] / values.iloc[0]
    six_month = values.pct_change(SIX_MONTHS).dropna()
    sells = [t for t in trades if t["action"] == "SELL"]
    return {
        "name": name,
        "description": description,
        "final_value": values.iloc[-1],
        "total_return": growth - 1,
        "yearly_return": growth ** (1 / years) - 1,
        "worst_drop": (values / values.cummax() - 1).min(),
        "trades": len(trades),
        "win_rate": (sum(t["profit"] > 0 for t in sells) / len(sells)) if sells else None,
        "best_6mo": six_month.max(),
        "typical_6mo": six_month.median(),
        "worst_6mo": six_month.min(),
        "values": values,
    }


def main():
    start = pd.Timestamp(config.BACKTEST_START)
    symbols = list(dict.fromkeys(["SPY", *config.WATCHLIST]))
    print(f"Downloading prices for {', '.join(symbols)}...")
    # Grab ~1.5 extra years so the long averages are warmed up by the start date.
    all_prices = get_prices(symbols, start - pd.DateOffset(months=18))

    # The benchmark: put everything in SPY on day one and never touch it.
    spy = all_prices["SPY"][all_prices.index >= start].dropna()
    lazy = config.STARTING_CASH * (1 - config.TRADING_COST_PCT) * spy / spy.iloc[0]
    results = [summarize("Just buy SPY", "Put it all in the S&P 500 and never sell (the benchmark)",
                         lazy, [{"action": "BUY"}])]

    watchlist_prices = all_prices[list(config.WATCHLIST)]
    for name, (_, description) in STRATEGIES.items():
        print(f"Backtesting {name}...")
        account = run(name, watchlist_prices, start)
        values = pd.Series({pd.Timestamp(d): v for d, v in account.history})
        results.append(summarize(name, description, values, account.trades))

    print_table(results, start)
    path = write_backtest_report(results, config)
    print(f"\nCharts saved to {path}")


def print_table(results, start):
    print(f"\n${config.STARTING_CASH:,.0f} of fake money, starting {start:%b %Y}\n")
    print(f"{'Strategy':<14}{'Ended with':>12}{'Per year':>10}{'Worst drop':>12}"
          f"{'Best 6mo':>10}{'Worst 6mo':>11}")
    print("-" * 69)
    for r in results:
        print(f"{r['name']:<14}${r['final_value']:>11,.0f}{r['yearly_return']:>10.1%}"
              f"{r['worst_drop']:>12.1%}{r['best_6mo']:>10.1%}{r['worst_6mo']:>11.1%}")

    print("\nEnded with (each # = 2% of the best result):")
    top = max(r["final_value"] for r in results)
    for r in results:
        bar = "#" * max(1, round(r["final_value"] / top * 50))
        print(f"  {r['name']:<14}{bar} ${r['final_value']:,.0f}")

    best = max(results, key=lambda r: r["best_6mo"])
    print(f"\nREALITY CHECK: the best 6 months of ANY strategy here was "
          f"{best['best_6mo']:+.0%} ({best['name']}).")
    print(f"On ${config.STARTING_CASH:,.0f}, that's "
          f"${config.STARTING_CASH * best['best_6mo']:,.0f}. Turning it into "
          f"+$100,000 in 6 months would take "
          f"{100_000 / config.STARTING_CASH:+,.0%}.")


if __name__ == "__main__":
    main()
