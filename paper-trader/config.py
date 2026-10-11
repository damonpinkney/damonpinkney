"""
YOUR BOT'S SETTINGS
===================
This is the file to experiment with. Change a number, re-run the backtest,
and see what happens. That's how you learn.
"""

# Fake money the bot starts with.
STARTING_CASH = 10_000

# What the bot is allowed to trade. These are ETFs: each one is a basket of
# many stocks or bonds, so one bad company can't sink you.
WATCHLIST = {
    "SPY": "S&P 500 (the 500 biggest US companies)",
    "QQQ": "Nasdaq 100 (big tech)",
    "IWM": "Russell 2000 (small US companies)",
    "GLD": "Gold",
    "TLT": "Long-term US government bonds",
}

# Which strategy the daily paper trader uses.
# Options: "trend", "momentum", "dip_buyer" (see strategies.py)
STRATEGY = "trend"

# ---------------------------------------------------------------------------
# RISK GUARDRAILS: the most important part of any trading bot.
# Pros obsess over not losing money. Amateurs obsess over making it.
# ---------------------------------------------------------------------------

# Never put more than this share of the account into one thing.
MAX_POSITION_PCT = 0.20  # 20%

# Sell a position if it falls this far below the price we paid.
STOP_LOSS_PCT = 0.08  # 8%

# If the whole account falls this far below its best day, stop buying
# anything new until it recovers. (It can still sell.)
KILL_SWITCH_PCT = 0.20  # 20%

# Real trades cost a little (fees + "slippage": getting a slightly worse price
# than you expected). Pretending trades are free makes backtests look too good.
TRADING_COST_PCT = 0.0005  # 0.05% per trade

# ---------------------------------------------------------------------------
# BACKTEST SETTINGS
# ---------------------------------------------------------------------------

# The backtest pretends it's this date and trades forward to today.
# Try "2007-01-01" to see how each strategy handled the 2008 crash.
BACKTEST_START = "2010-01-01"
