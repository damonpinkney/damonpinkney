"""
PAPER TRADER: runs the bot for real, every day, with fake money.

Run it once a day after the market closes (4pm New York time):
    python paper_trade.py

Start over with a fresh $10,000:
    python paper_trade.py --reset

The fake account lives in state/account.json. If you skip a few days, the
bot catches up on the days it missed.
"""

import json
import sys
from pathlib import Path

import pandas as pd

import config
from data import get_prices
from engine import Account, Rules, step
from report import write_paper_report
from strategies import STRATEGIES, signals_for

ACCOUNT_FILE = Path(__file__).parent / "state" / "account.json"


def load_account(reset):
    if ACCOUNT_FILE.exists() and not reset:
        return Account.from_dict(json.loads(ACCOUNT_FILE.read_text()))
    print(f"Opening a fresh paper account with ${config.STARTING_CASH:,.0f} of fake money.")
    return Account(cash=config.STARTING_CASH, peak_value=config.STARTING_CASH)


def main():
    account = load_account(reset="--reset" in sys.argv)
    symbols = list(config.WATCHLIST)

    # Two years of history is plenty for a 200-day average.
    prices = get_prices(symbols, pd.Timestamp.today() - pd.DateOffset(years=2)).ffill()
    signals = signals_for(config.STRATEGY, prices)

    last_run = account.history[-1][0] if account.history else None
    if last_run is None:
        new_days = prices.index[-1:]  # first run: start trading today
    else:
        new_days = prices.index[prices.index > pd.Timestamp(last_run)]

    if len(new_days) == 0:
        print(f"Already up to date (last trading day: {last_run}). Nothing to do.")
    rules = Rules.from_config(config)
    for date in new_days:
        day = date.strftime("%Y-%m-%d")
        notes = step(account, day, prices.loc[date].to_dict(),
                     signals.loc[date].to_dict(), rules)
        print(f"\n{day}")
        for note in notes or ["No trades. Holding steady."]:
            print(f"  {note}")

    ACCOUNT_FILE.parent.mkdir(exist_ok=True)
    ACCOUNT_FILE.write_text(json.dumps(account.to_dict(), indent=2))

    latest = prices.iloc[-1].to_dict()
    explain_today(account, latest, signals.iloc[-1].to_dict())
    path = write_paper_report(account, latest, signals.iloc[-1].to_dict(), config)
    print(f"\nDashboard saved to {path}")


def explain_today(account, latest, wants):
    value = account.value(latest)
    change = value / config.STARTING_CASH - 1
    print(f"\n{'=' * 52}")
    print(f"Strategy: {config.STRATEGY} ({STRATEGIES[config.STRATEGY][1]})")
    print(f"Account value: ${value:,.2f}  ({change:+.2%} since start)")
    print(f"Cash: ${account.cash:,.2f}")
    print(f"{'=' * 52}")
    for symbol, name in config.WATCHLIST.items():
        if symbol in account.positions:
            p = account.positions[symbol]
            gain = latest[symbol] / p["entry_price"] - 1
            status = f"OWN {p['shares']:g} shares ({gain:+.1%})"
        else:
            status = "waiting for a buy signal" if not wants[symbol] else "wants in"
            if symbol in account.waiting_for_reset:
                status = "stopped out, waiting for a fresh signal"
        print(f"  {symbol:<5} ${latest[symbol]:>9,.2f}  {status:<42} {name}")


if __name__ == "__main__":
    main()
