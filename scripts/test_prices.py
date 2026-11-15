#!/usr/bin/env python3
"""Controleer CSV-import, grensgevallen en publieke gegevens tegen de bron."""

import csv
from decimal import Decimal
import json
import os
from pathlib import Path
import tempfile
import unittest

from import_prices import (OUTPUT, SOURCES, PULSEVINYL_SOURCE, PULSEFX_SOURCE,
                           PULSERECIPES_SOURCE, read_sources, read_pulsevinyl_prices,
                           read_pulsefx_prices, read_pulserecipes_prices)


# MARK: - Gegevenscontroles
# Comment NL: Onafhankelijke vergelijking leest ieder publiek bedrag opnieuw uit de bronrij.
class PriceTests(unittest.TestCase):
    def test_every_source_price(self):
        directory = Path(os.environ.get("PRICE_SOURCE_DIR", str(Path.home() / "Downloads")))
        data = json.loads(OUTPUT.read_text())
        self.assertEqual(set(data), {"importedAt", "regions", "products"})
        self.assertEqual(set(data["products"]), {app for _, app, _ in SOURCES})
        total = 0
        for filename, app, plan in SOURCES:
            if app == "pulserecipes":
                prices = read_pulserecipes_prices(PULSERECIPES_SOURCE)[plan]
                self.assertEqual(data["products"][app][plan], prices)
                total += len(prices)
                continue
            if app == "pulsefx":
                prices = read_pulsefx_prices(PULSEFX_SOURCE)[plan]
                self.assertEqual(data["products"][app][plan], prices)
                total += len(prices)
                continue
            if app == "pulsevinyl":
                prices = read_pulsevinyl_prices(PULSEVINYL_SOURCE)[plan]
                self.assertEqual(data["products"][app][plan], prices)
                total += len(prices)
                continue
            with (directory / filename).open(encoding="utf-8-sig", newline="") as source:
                rows = list(csv.DictReader(source))
            prices = data["products"][app][plan]
            self.assertEqual(len(prices), len(rows))
            for row in rows:
                actual = prices[row["Countries or Regions"]]
                self.assertEqual(set(actual), {"price", "currency"})
                self.assertEqual(actual["currency"], row["Currency Code"])
                self.assertEqual(Decimal(actual["price"]), Decimal(row["Price"]))
                total += 1
        self.assertEqual(total, sum(len(p) for plans in data["products"].values() for p in plans.values()))
        expected = {
            "pulserecipes": {"lifetime": "6.99"},
            "pulsevinyl": {"monthly": "1.99", "yearly": "8.99", "lifetime": "29.99"},
            "pulsefx": {"monthly": "6.99", "yearly": "49.99", "lifetime": "109.99"},
            "pulsereflect": {"lifetime": "4.99"}, "pulsewiish": {"lifetime": "4.99"},
        }
        for app, plans in expected.items():
            self.assertEqual(set(data["products"][app]), set(plans))
            for plan, price in plans.items():
                self.assertEqual(data["products"][app][plan]["Netherlands"], {"currency": "EUR", "price": price})

    def test_pulserecipes_snapshot_regional_notation(self):
        prices = read_pulserecipes_prices(PULSERECIPES_SOURCE)["lifetime"]
        self.assertEqual(len(prices), 175)
        for region, currency, amount in [
            ("Netherlands", "EUR", "6.99"), ("United States", "USD", "5.99"),
            ("United Kingdom", "GBP", "5.99"), ("Japan", "JPY", "1000"),
            ("Indonesia", "IDR", "119000"), ("Vietnam", "VND", "199000"),
        ]:
            self.assertEqual(prices[region]["currency"], currency)
            self.assertEqual(Decimal(prices[region]["price"]), Decimal(amount))

    def test_pulserecipes_snapshot_rejects_mismatched_amount(self):
        with tempfile.TemporaryDirectory() as temporary:
            source = json.loads(PULSERECIPES_SOURCE.read_text())
            source["regions"]["Netherlands"]["prices"]["lifetime"]["price"] = "0.01"
            path = Path(temporary) / "source.json"
            path.write_text(json.dumps(source))
            with self.assertRaises(ValueError):
                read_pulserecipes_prices(path)

    def make_sources(self, directory, rows):
        for filename, _, _ in SOURCES:
            with (directory / filename).open("w", newline="") as output:
                writer = csv.writer(output)
                writer.writerow(["Price", "Proceeds", "Countries or Regions", "Currency Code"])
                writer.writerows(rows)

    def test_pulsevinyl_snapshot_regional_notation(self):
        prices = read_pulsevinyl_prices(PULSEVINYL_SOURCE)
        self.assertEqual(len(prices["monthly"]), 175)
        for region, currency, amount in [
            ("Netherlands", "EUR", "1.99"), ("United States", "USD", "1.99"),
            ("Japan", "JPY", "300"), ("Colombia", "COP", "9900"),
            ("Indonesia", "IDR", "39000"),
        ]:
            self.assertEqual(prices["monthly"][region]["currency"], currency)
            self.assertEqual(Decimal(prices["monthly"][region]["price"]), Decimal(amount))

    def test_pulsevinyl_snapshot_rejects_mismatched_amount_or_offer(self):
        for invalid_offer in (False, True):
            with self.subTest(invalid_offer=invalid_offer), tempfile.TemporaryDirectory() as temporary:
                snapshot = json.loads(PULSEVINYL_SOURCE.read_text())
                if invalid_offer:
                    snapshot["productNames"]["lifetime"] = "PulseVinyl Pro – Lifetime"
                else:
                    snapshot["regions"]["Netherlands"]["prices"]["monthly"]["price"] = "0.01"
                path = Path(temporary) / "source.json"
                path.write_text(json.dumps(snapshot))
                with self.assertRaises(ValueError):
                    read_pulsevinyl_prices(path)

    def test_pulsefx_localized_display_prices(self):
        prices = read_pulsefx_prices(PULSEFX_SOURCE)
        expected = {("monthly", "Netherlands"): "6.99", ("monthly", "United States"): "5.99",
                    ("monthly", "Brazil"): "39.90", ("monthly", "Japan"): "1000",
                    ("monthly", "Chile"): "6990", ("monthly", "Indonesia"): "119000",
                    ("lifetime", "Indonesia"): "1999000"}
        for (plan, region), amount in expected.items():
            self.assertEqual(Decimal(prices[plan][region]["price"]), Decimal(amount))

    def test_invalid_pulsefx_snapshot_is_rejected(self):
        for invalid in ("amount", "product", "storefront", "missing_plan"):
            with self.subTest(invalid=invalid), tempfile.TemporaryDirectory() as temporary:
                source = json.loads(PULSEFX_SOURCE.read_text())
                record = source["regions"]["Netherlands"]
                if invalid == "amount":
                    record["prices"]["monthly"]["price"] = "99.99"
                elif invalid == "product":
                    source["productNames"]["monthly"] = "Another product"
                elif invalid == "storefront":
                    record["url"] = "https://apps.apple.com/us/app/id6751821638"
                else:
                    del record["prices"]["yearly"]
                path = Path(temporary) / "source.json"
                path.write_text(json.dumps(source))
                with self.assertRaises(ValueError):
                    read_pulsefx_prices(path)

    def test_quoted_regions_reordered_columns_and_allowlist(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            self.make_sources(directory, [["14.99", "PRIVATE", "Bonaire, Sint Eustatius and Saba", "USD"]])
            (directory / "Lauch offer pulsevinyl.csv").write_text("must never be parsed")
            data, report = read_sources(directory)
            self.assertEqual(data["regions"], ["Bonaire, Sint Eustatius and Saba"])
            self.assertEqual(report["totalPrices"], 9)
            self.assertNotIn("PRIVATE", json.dumps(data))

    def test_missing_combinations_are_reported(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            self.make_sources(directory, [["14.99", "PRIVATE", "Netherlands", "EUR"]])
            with (directory / SOURCES[0][0]).open("a") as source:
                source.write("12.99,PRIVATE,United States,USD\n")
            _, report = read_sources(directory)
            self.assertEqual(len(report["missingCombinations"]), 8)

    def test_invalid_values_and_duplicates_fail(self):
        valid = ["14.99", "PRIVATE", "Netherlands", "EUR"]
        for rows in [[valid, valid], [["", "PRIVATE", "Netherlands", "EUR"]],
                     [["NaN", "PRIVATE", "Netherlands", "EUR"]],
                     [["-1", "PRIVATE", "Netherlands", "EUR"]],
                     [["1,99", "PRIVATE", "Netherlands", "EUR"]],
                     [["14.99", "PRIVATE", "", "EUR"]],
                     [["14.99", "PRIVATE", "Netherlands", ""]]]:
            with self.subTest(rows=rows), tempfile.TemporaryDirectory() as temporary:
                directory = Path(temporary)
                self.make_sources(directory, rows)
                with self.assertRaises(ValueError):
                    read_sources(directory)


if __name__ == "__main__":
    unittest.main()
