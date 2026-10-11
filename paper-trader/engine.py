"""
ENGINE: the fake brokerage account plus the risk guardrails.

The backtest and the daily paper trader both use this exact same code, so
what you test is exactly what you run.

Each trading day, step() does this, in order:
  1. Value the account at today's prices.
  2. SELL anything that hit its stop-loss, or that the strategy no longer wants.
  3. Check the kill switch (is the account down too far from its best day?).
  4. BUY what the strategy wants, sized so no position is too big.
  5. Write down today's account value.
"""

from dataclasses import dataclass, field


@dataclass
class Rules:
    max_position_pct: float = 0.20
    stop_loss_pct: float = 0.08
    kill_switch_pct: float = 0.20
    trading_cost_pct: float = 0.0005

    @classmethod
    def from_config(cls, config):
        return cls(config.MAX_POSITION_PCT, config.STOP_LOSS_PCT,
                   config.KILL_SWITCH_PCT, config.TRADING_COST_PCT)


@dataclass
class Account:
    cash: float
    positions: dict = field(default_factory=dict)  # symbol -> {shares, entry_price, entry_date}
    trades: list = field(default_factory=list)
    history: list = field(default_factory=list)    # [date, account value] for every day
    peak_value: float = 0.0
    # After a stop-loss, don't jump straight back in. Wait until the strategy
    # says "sell" at least once, then let it buy fresh.
    waiting_for_reset: list = field(default_factory=list)

    def value(self, prices):
        held = sum(p["shares"] * prices[symbol] for symbol, p in self.positions.items())
        return self.cash + held

    def to_dict(self):
        return self.__dict__.copy()

    @classmethod
    def from_dict(cls, data):
        return cls(**data)


def _sell(account, symbol, price, date, reason, rules):
    position = account.positions.pop(symbol)
    proceeds = position["shares"] * price * (1 - rules.trading_cost_pct)
    cost = position["shares"] * position["entry_price"]
    account.cash += proceeds
    account.trades.append({
        "date": date, "action": "SELL", "symbol": symbol, "shares": position["shares"],
        "price": round(price, 2), "reason": reason,
        "profit": round(proceeds - cost, 2),
        "profit_pct": round((proceeds / cost - 1) * 100, 2),
    })


def _buy(account, symbol, price, date, dollars, rules):
    shares = round(dollars / (price * (1 + rules.trading_cost_pct)), 4)
    if shares <= 0:
        return
    account.cash -= shares * price * (1 + rules.trading_cost_pct)
    account.positions[symbol] = {"shares": shares, "entry_price": price, "entry_date": date}
    account.trades.append({
        "date": date, "action": "BUY", "symbol": symbol, "shares": shares,
        "price": round(price, 2), "reason": "strategy signal",
    })


def step(account, date, prices, wants, rules):
    """
    Runs one trading day.
    prices: {symbol: today's closing price}   wants: {symbol: True/False}
    Returns a list of plain-English notes about what happened.
    """
    notes = []
    tradable = [s for s, price in prices.items() if price == price]  # skip missing (NaN) prices

    # 1. SELL: stop-losses first, then anything the strategy no longer wants.
    for symbol in list(account.positions):
        if symbol not in tradable:
            continue
        price = prices[symbol]
        entry = account.positions[symbol]["entry_price"]
        if price <= entry * (1 - rules.stop_loss_pct):
            _sell(account, symbol, price, date, "stop-loss", rules)
            account.waiting_for_reset.append(symbol)
            notes.append(f"STOP-LOSS: sold {symbol} at ${price:,.2f} "
                         f"({(price / entry - 1) * 100:+.1f}% from entry)")
        elif not wants[symbol]:
            _sell(account, symbol, price, date, "strategy signal", rules)
            notes.append(f"SELL {symbol} at ${price:,.2f}: the strategy turned off")

    # A stopped-out symbol is allowed back in once the strategy has said "no" once.
    account.waiting_for_reset = [s for s in account.waiting_for_reset
                                 if s not in tradable or wants[s]]

    # 2. KILL SWITCH: is the account too far below its best day?
    value = account.value({s: prices[s] for s in account.positions})
    account.peak_value = max(account.peak_value, value)
    drawdown = 1 - value / account.peak_value
    kill_switch_on = drawdown >= rules.kill_switch_pct
    if kill_switch_on:
        notes.append(f"KILL SWITCH ON: account is {drawdown:.0%} below its best. No new buys.")

    # 3. BUY what the strategy wants and we don't already own.
    if not kill_switch_on:
        for symbol in tradable:
            if (wants[symbol] and symbol not in account.positions
                    and symbol not in account.waiting_for_reset):
                dollars = min(value * rules.max_position_pct, account.cash)
                if dollars > 1:
                    _buy(account, symbol, prices[symbol], date, dollars, rules)
                    notes.append(f"BUY {symbol} at ${prices[symbol]:,.2f} (${dollars:,.0f} worth)")

    # 4. Write down today's value.
    account.history.append([date, round(account.value(prices), 2)])
    return notes
