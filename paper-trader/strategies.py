"""
STRATEGIES: the rules that decide "should I own this right now?"

Every strategy gets a column of daily prices and returns a column of
True (want to own it) / False (don't) for every day.

Golden rule: a decision on any day may only use prices from that day or
earlier. Peeking at the future is called LOOK-AHEAD BIAS, and it's the #1
reason backtests look amazing and then fail with real money.
"""

import numpy as np
import pandas as pd


def trend(close, fast=50, slow=200):
    """
    TREND FOLLOWING ("golden cross")
    Own it while the 50-day average price is above the 200-day average price.
    Idea: ride long uptrends, step aside during long downtrends.
    """
    return close.rolling(fast).mean() > close.rolling(slow).mean()


def momentum(close, lookback=126):
    """
    MOMENTUM
    Own it if it's up over the last 6 months (~126 trading days).
    Idea: things that have been going up tend to keep going up, for a while.
    """
    return close.pct_change(lookback) > 0


def rsi(close, length=14):
    """
    RSI (Relative Strength Index): a 0-100 score of recent ups vs downs.
    Below 30 = "oversold" (beaten down). Above 70 = "overbought" (ran up fast).
    """
    change = close.diff()
    gains = change.clip(lower=0).ewm(alpha=1 / length, adjust=False).mean()
    losses = (-change.clip(upper=0)).ewm(alpha=1 / length, adjust=False).mean()
    return 100 - 100 / (1 + gains / losses)


def dip_buyer(close, buy_below=30, sell_above=55):
    """
    DIP BUYER (mean reversion)
    Buy when RSI drops below 30 while the long-term trend is still up
    (price above its 200-day average). Sell once RSI recovers above 55.
    Idea: in a healthy uptrend, sharp dips usually bounce.
    """
    score = rsi(close)
    uptrend = close > close.rolling(200).mean()
    state = pd.Series(np.nan, index=close.index)
    state[(score < buy_below) & uptrend] = 1   # buy signal
    state[score > sell_above] = 0              # sell signal
    # Between signals, keep doing whatever we did last.
    return state.ffill().fillna(0).astype(bool)


# name -> (function, one-line description)
STRATEGIES = {
    "trend": (trend, "Own it while 50-day avg > 200-day avg"),
    "momentum": (momentum, "Own it if it's up over the last 6 months"),
    "dip_buyer": (dip_buyer, "Buy sharp dips in an uptrend, sell the bounce"),
}


def signals_for(strategy_name, prices):
    """Runs one strategy on every symbol. Returns a True/False table like `prices`."""
    function = STRATEGIES[strategy_name][0]
    table = pd.DataFrame({symbol: function(prices[symbol].dropna()) for symbol in prices})
    return table.reindex(prices.index).eq(True)  # missing days count as "don't own"
