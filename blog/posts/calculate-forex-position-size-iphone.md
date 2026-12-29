---
status: approved
app: PulseFX
date: 2026-12-29
reviewed_version: 2.0.2
cover: forex-position-size.jpg
cover_alt: A calculator displaying 0.25 against a green candlestick chart
seo_title: How to calculate forex position size on iPhone with PulseFX
description: Work through a EUR/USD example in PulseFX on iPhone. Convert a risk amount and a 20-pip stop into lots, then check the result against your broker’s units.
---

# How to calculate forex position size on iPhone

Divide the amount you plan to risk by the cost of the stop distance for one lot. For EUR/USD, a $50 risk amount and a 20-pip stop give 0.25 standard lots when one lot is worth $10 per pip.

## Work out the distance to the stop

Use a hypothetical $5,000 USD account and a risk input of 1% for this exercise. That gives $50. The percentage is an example for checking the arithmetic.

Suppose the entry is 1.1000 and the stop is 1.0980. The difference is 0.0020. On EUR/USD, one pip is 0.0001, so the distance is 20 pips. If your broker shows five decimal places, 1.10000 to 1.09800 is still 20 pips. [OANDA’s guide to pips](https://www.oanda.com/us-en/skills-and-insights/education/introduction-trading/basics/what-is-a-pip/) explains the decimal places.

## Enter the example in PulseFX

1. Open [PulseFX](/pulsefx/) on your iPhone and select Lot Size. Choose EURUSD in the instrument list.
2. Check the currency beside Balance. Use a USD account for this example and enter 5000.
3. Select % and enter 1 for Risk. Alternatively, select Amount and enter 50. Both represent the same dollar amount here.
4. Enter 20 in Pips, or use the entry and stop prices above if you’re working in price mode.
5. Compare the calculated lot size with the arithmetic below. Check the contract size and lot increments in your broker’s instrument details.

![PulseFX Lot Size screen with EURUSD, account balance, percentage or amount, and pips fields](/images/product-pulsefx-1.jpg "Check the currency in the Balance label. This screenshot shows EUR. The worked example uses USD, so the same numbers in this screen can produce a different result.")

## Check the lot size by hand

For this example, one standard lot represents 100,000 euros. A one-pip change is $0.0001 per euro, so 100,000 × $0.0001 gives $10 per pip. A 20-pip move therefore costs $200 for one standard lot.

Divide $50 by $200 to get 0.25 lots. Check it in reverse. At a quarter lot, each pip is worth $2.50. Multiply by 20 and you’re back at $50.

If your platform uses units, the same position is 25,000 euros. Entering 0.25 in a field that expects units would describe a different position. See [OANDA’s explanation of lots and units](https://help.oanda.com/us/en/faqs/micro-lots.htm).

## Why might my result be different?

Change only the stop distance to 40 pips. The unrounded result falls to 0.125 lots. A platform that accepts steps of 0.01 lots cannot represent that size exactly. At 0.12 lots the calculated exposure is $48, while 0.13 lots gives $52.

Account currency, contract specifications and conversion rates also matter. This calculation excludes trading costs and assumes a fill at the stop price. [A price gap can cause slippage](https://www.oanda.com/sg-en/trading/guaranteed-stop-loss-order/), so the actual loss can exceed the estimate. PulseFX calculates position size and does not place trades. This example is for education only.
