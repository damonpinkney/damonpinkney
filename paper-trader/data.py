"""
DATA: downloads daily prices from Yahoo Finance (free, no account needed).

Prices are saved in the data/ folder, so if the download fails the bot falls
back to the last copy it saved.
"""

import time
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd
import requests

DATA_DIR = Path(__file__).parent / "data"
NEW_YORK = ZoneInfo("America/New_York")
URL = "https://query2.finance.yahoo.com/v8/finance/chart/{symbol}"


def _download(symbol, start):
    params = {
        "period1": int(pd.Timestamp(start).timestamp()),
        "period2": int(time.time()),
        "interval": "1d",
        "events": "div,splits",
    }
    headers = {"User-Agent": "Mozilla/5.0"}
    for attempt in range(4):
        response = requests.get(URL.format(symbol=symbol), params=params,
                                headers=headers, timeout=30)
        if response.status_code == 429:  # "too many requests": wait and retry
            time.sleep(2 ** (attempt + 1))
            continue
        response.raise_for_status()
        result = response.json()["chart"]["result"][0]
        dates = (pd.to_datetime(result["timestamp"], unit="s", utc=True)
                 .tz_convert(NEW_YORK).normalize().tz_localize(None))
        # "Adjusted" close accounts for dividends and stock splits, so a
        # $1 dividend doesn't look like a $1 loss.
        closes = result["indicators"]["adjclose"][0]["adjclose"]
        return pd.Series(closes, index=dates, name=symbol).dropna()
    raise RuntimeError(f"Yahoo kept saying 'too many requests' for {symbol}")


def _drop_unfinished_today(prices):
    """If the market is still open, today's price isn't final yet. Ignore it."""
    now = datetime.now(NEW_YORK)
    market_closed = now.hour >= 16
    today = pd.Timestamp(now.date())
    if len(prices) and prices.index[-1] == today and not market_closed:
        return prices.iloc[:-1]
    return prices


def get_prices(symbols, start):
    """Returns a table of daily closing prices: one row per day, one column per symbol."""
    DATA_DIR.mkdir(exist_ok=True)
    columns = []
    for symbol in symbols:
        cache = DATA_DIR / f"{symbol}.csv"
        try:
            series = _download(symbol, start)
            series.to_csv(cache)
        except Exception as error:
            if not cache.exists():
                raise
            print(f"  ! Couldn't download {symbol} ({error}). Using saved copy.")
            series = pd.read_csv(cache, index_col=0, parse_dates=True).iloc[:, 0]
            series = series[series.index >= pd.Timestamp(start)]
        columns.append(_drop_unfinished_today(series.rename(symbol)))
    return pd.concat(columns, axis=1).sort_index()
