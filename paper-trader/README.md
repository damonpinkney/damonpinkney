# 📈 Paper Trader

A trading bot that uses **fake money and real stock prices**. It's built for learning:
you watch it trade, change its rules and see what happens, with nothing to lose.

> 🧠 **Big Profits Start Small**
> **B**acktest → **P**aper trade → **S**mall real money → **S**cale up.
> This project covers the first two letters. Never skip a letter.

---

## How the bot works

```
 ┌──────────────┐    ┌──────────────┐    ┌──────────────┐    ┌──────────────┐
 │   data.py    │ →  │strategies.py │ →  │  engine.py   │ →  │  report.py   │
 │              │    │              │    │              │    │              │
 │ Download     │    │ "Should I    │    │ Fake account │    │ Draw the     │
 │ daily prices │    │  own this    │    │ + RISK RULES │    │ dashboard    │
 │ (free)       │    │  today?"     │    │ buy / sell   │    │              │
 └──────────────┘    └──────────────┘    └──────────────┘    └──────────────┘
                                                ▲
                                          ┌─────┴──────┐
                                          │ config.py  │  ← your knobs:
                                          │            │    money, rules,
                                          └────────────┘    strategy
```

Two programs use those pieces:

| Program | What it does | When to run it |
|---|---|---|
| `backtest.py` | Replays 2010 → today as if the bot had been running the whole time | Whenever you change a rule |
| `paper_trade.py` | Trades one real day at a time with fake money | Once a day, after 4pm New York time |

Both use **the exact same engine**, so what you test is what you run.

---

## The three strategies (in pictures)

**1. Trend: "ride the wave"**
```
price   ╱╲    ╱╲╱╲___╱‾‾‾╲
       ╱  ╲__╱            ╲___   BUY when the 50-day average crosses ABOVE the 200-day
  ────────────────────────────   SELL when it crosses BELOW
       ↑ buy             ↑ sell
```

**2. Momentum: "winners keep winning (for a while)"**
```
6 months ago → today:  UP?   → own it
                       DOWN? → sit out
```

**3. Dip buyer: "buy the sale, sell the bounce"**
```
‾‾‾╲    ╱‾‾‾        RSI below 30 = beaten down → BUY (only if the long-term trend is up)
    ╲__╱            RSI above 55 = recovered   → SELL
     ↑ buy  ↑ sell
```

---

## The risk guardrails (the part pros care about most)

| Guardrail | Setting | Plain English |
|---|---|---|
| Position size | 20% | Never bet more than 1/5 of the account on one thing |
| Stop-loss | 8% | If something drops 8% below what you paid, get out. No hoping. |
| Kill switch | 20% | If the whole account is down 20% from its best, stop buying |
| Trading cost | 0.05% | Every trade costs a little. Pretending it's free is lying to yourself. |

> 🧠 **"Cut losers fast, let winners run."** The stop-loss cuts the losers. The strategy lets winners run.

---

## What the first backtest showed (Jan 2010 → Oct 2026, $10,000 start)

```
Just buy SPY  ██████████████████████████████████████████████████  $92,235  (worst drop -34%)
trend         ███████████████████                                 $35,774  (worst drop -15%)
momentum      ██████████████████                                  $34,091  (worst drop -15%)
dip_buyer     ██████                                              $10,341  (worst drop  -9%)
```

**The lazy strategy won.** Most professional fund managers fail to beat it too.
The strategies earned less but **fell about half as far** in crashes. That's the
real trade-off: less fear for less money.

> 🧠 **"Beat the lazy line, or buy the lazy line."** Any strategy has to beat "just buy SPY" to be worth running.

---

## How to run it

### On a computer
```bash
pip install -r requirements.txt
python backtest.py        # test on the past, then open reports/backtest.html
python paper_trade.py     # trade today with fake money, then open reports/paper.html
python paper_trade.py --reset   # start over with a fresh $10,000
```

### On autopilot (GitHub, free)
If this folder is its own GitHub repository, `.github/workflows/paper-trade.yml`
runs the bot **every weekday after market close** and saves the results. To look at
the dashboard on your phone, turn on **GitHub Pages** (Settings → Pages → Deploy
from branch → `main`), then open `…github.io/<repo-name>/reports/paper.html`.

---

## Your 6-month learning plan

Do one row a week. Each one is hands-on.

| Week | Do this | You'll learn |
|---|---|---|
| 1 | Run `backtest.py`. Read every column of the scorecard. | Return vs. risk |
| 2 | Change `STOP_LOSS_PCT` to 0.03, then 0.15. Compare. | Why stops that are too tight get you "shaken out" |
| 3 | Set `BACKTEST_START = "2007-01-01"`. Look at 2008. | Drawdowns and crashes |
| 4 | Change `trend` to `fast=20, slow=100`. | Speed vs. false signals |
| 5 | Add `"NVDA"` to the watchlist. Results look great... why is that a trap? | **Hindsight bias** |
| 6 | Set `TRADING_COST_PCT = 0.005`. Which strategy suffers most? | Costs destroy frequent traders |
| 7–8 | Write your OWN strategy in `strategies.py` (copy `momentum`, change it) | Coding + strategy design |
| 9–26 | Let the paper trader run daily. Check the dashboard weekly. Write down one thing you noticed each week. | Real markets, real emotions, no real losses |

---

## 🃏 Flashcards (cover the right side and quiz yourself)

| Question | Answer |
|---|---|
| What's a **backtest**? | Testing a strategy on past prices to see how it *would have* done |
| What's **paper trading**? | Trading live prices with fake money |
| What's an **ETF**? | One ticker that holds a basket of many stocks or bonds |
| What's a **stop-loss**? | An automatic sell if the price falls a set % below what you paid |
| What's a **drawdown**? | How far the account fell from its highest point |
| What's **look-ahead bias**? | Accidentally using future info in a backtest, which makes it look too good |
| What's **hindsight bias** (in trading)? | Picking stocks you already know went up, then "testing" them |
| What's **slippage**? | Getting a slightly worse price than you expected |
| What's a **moving average**? | The average price over the last N days; it smooths out the noise |
| What's **RSI**? | A 0–100 score: under 30 = beaten down, over 70 = ran up fast |
| What's the **benchmark**? | The lazy alternative you must beat (here: just buy SPY) |
| Trading is a ___, not a ___ | **Multiplier**, not a generator. $0 × anything = $0 |

---

⚠️ *For learning only. This is not financial advice, and past results don't predict future ones.*
