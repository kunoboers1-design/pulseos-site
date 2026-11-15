#!/usr/bin/env python3
"""Importeer uitsluitend publieke consumentenprijzen uit de negen toegestane CSV's."""

import argparse
import csv
from datetime import datetime, timezone
from decimal import Decimal
import json
from pathlib import Path
import re

# MARK: - Toegestane bronnen
# Comment NL: Deze expliciete lijst voorkomt het meenemen van andere exports.
SOURCES = (
    ("PulseRecipes.csv", "pulserecipes", "lifetime"),
    ("Pulsevinyl Lifetime.csv", "pulsevinyl", "lifetime"),
    ("1 maand Pulsevinyl.csv", "pulsevinyl", "monthly"),
    ("1 jaar prijzen Pulse vinyl.csv", "pulsevinyl", "yearly"),
    ("PulseFX life time kosten.csv", "pulsefx", "lifetime"),
    ("Pulsefx 1 maand.csv", "pulsefx", "monthly"),
    ("Pulsefx 1 jaar.csv", "pulsefx", "yearly"),
    ("Pulsereflect life time.csv", "pulsereflect", "lifetime"),
    ("Pulsewiish life time.csv", "pulsewiish", "lifetime"),
)
ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "data" / "prices.json"
PULSEVINYL_SOURCE = ROOT / "scripts" / "price-sources" / "pulsevinyl-app-store.json"
PULSEFX_SOURCE = ROOT / "scripts" / "price-sources" / "pulsefx-app-store.json"
PULSERECIPES_SOURCE = ROOT / "scripts" / "price-sources" / "pulserecipes-app-store.json"


# MARK: - Actuele publieke PulseRecipes-prijzen
def read_pulserecipes_prices(path):
    source = json.loads(path.read_text())
    datetime.fromisoformat(source["verifiedAt"])
    if source["appId"] != "6760773764" or source["productNames"] != {"lifetime": "Pulse Recipes Premium"}:
        raise ValueError("Unexpected PulseRecipes product")
    prices = {}
    for region, record in source["regions"].items():
        storefront = record["storefront"]
        base = f"https://apps.apple.com/{storefront}/app/id6760773764"
        full = f"https://apps.apple.com/{storefront}/app/pulse-recipes/id6760773764?l=en-US&platform=iphone"
        if not region or not re.fullmatch(r"[a-z]{2}", storefront) or record["url"] not in (base, base + "?l=en-GB", full):
            raise ValueError(f"Invalid PulseRecipes storefront: {region}")
        if set(record["prices"]) != {"lifetime"}:
            raise ValueError(f"Unexpected PulseRecipes plans: {region}")
        entry = record["prices"]["lifetime"]
        if not re.fullmatch(r"[A-Z]{3}", entry["currency"]) or not re.fullmatch(r"\d+(?:\.\d+)?", entry["price"]):
            raise ValueError(f"Invalid PulseRecipes price: {region}")
        numeric = re.sub(r"[^0-9.,]", "", entry["displayPrice"])
        # Comment NL: Bewaar de volledige Indonesische prijs bij afgekorte duizend- of miljoennotatie.
        if entry["currency"] == "IDR" and entry["displayPrice"].endswith(("ribu", "juta")):
            multiplier = 1000 if entry["displayPrice"].endswith("ribu") else 1000000
            parsed = Decimal(numeric.replace(",", ".")) * multiplier
        else:
            decimal = re.search(r"[.,](\d{2})$", numeric)
            parsed = (re.sub(r"\D", "", numeric[:decimal.start()]) + "." + decimal[1]
                      if decimal else re.sub(r"\D", "", numeric))
        if not parsed or Decimal(parsed) != Decimal(entry["price"]) or not 0 < Decimal(entry["price"]) <= Decimal("1e12"):
            raise ValueError(f"PulseRecipes amount differs from App Store display: {region}")
        prices[region] = {"currency": entry["currency"], "price": entry["price"]}
    if not prices:
        raise ValueError("No PulseRecipes prices")
    return {"lifetime": prices}


# MARK: - Actuele publieke PulseFX-prijzen
def read_pulsefx_prices(path):
    source = json.loads(path.read_text())
    datetime.fromisoformat(source["verifiedAt"])
    expected_names = {"monthly": "FX monthly Pro", "yearly": "FX Yearly Pro",
                      "lifetime": "FX Lifetime Access"}
    if source["appId"] != "6751821638" or source["productNames"] != expected_names:
        raise ValueError("Unexpected PulseFX products")
    products = {plan: {} for plan in expected_names}
    for region, record in source["regions"].items():
        storefront = record["storefront"]
        url = f"https://apps.apple.com/{storefront}/app/id6751821638"
        if not region or not re.fullmatch(r"[a-z]{2}", storefront) or record["url"] not in (url, url + "?l=en-GB"):
            raise ValueError(f"Invalid PulseFX storefront: {region}")
        if set(record["prices"]) != set(expected_names):
            raise ValueError(f"Incomplete PulseFX plans: {region}")
        for plan, entry in record["prices"].items():
            if not re.fullmatch(r"[A-Z]{3}", entry["currency"]) or not re.fullmatch(r"\d+(?:\.\d+)?", entry["price"]):
                raise ValueError(f"Invalid PulseFX price: {region}/{plan}")
            numeric = re.sub(r"[^0-9.,]", "", entry["displayPrice"])
            # Comment NL: Indonesische winkelprijzen gebruiken ook duizend- en miljoennotatie.
            if entry["currency"] == "IDR" and entry["displayPrice"].endswith(("ribu", "juta")):
                multiplier = 1000 if entry["displayPrice"].endswith("ribu") else 1000000
                parsed = Decimal(numeric.replace(",", ".")) * multiplier
            else:
                decimal = re.search(r"[.,](\d{2})$", numeric)
                parsed = (re.sub(r"\D", "", numeric[:decimal.start()]) + "." + decimal[1]
                          if decimal else re.sub(r"\D", "", numeric))
            if not parsed or Decimal(parsed) != Decimal(entry["price"]) or not 0 < Decimal(entry["price"]) <= Decimal("1e12"):
                raise ValueError(f"PulseFX amount differs from App Store display: {region}/{plan}")
            products[plan][region] = {"currency": entry["currency"], "price": entry["price"]}
    if not source["regions"]:
        raise ValueError("No PulseFX prices")
    return products


# MARK: - Actuele publieke PulseVinyl-prijzen
def read_pulsevinyl_prices(path):
    source = json.loads(path.read_text())
    datetime.fromisoformat(source["verifiedAt"])
    expected_names = {"monthly": "PulseVinyl Pro Monthly", "yearly": "PulseVinyl Pro Yearly",
                      "lifetime": "PulseVinyl Pro Lifetime"}
    if source["appId"] != "6772808092" or source["productNames"] != expected_names:
        raise ValueError("Unexpected PulseVinyl products; launch offers must not be imported")
    products = {plan: {} for plan in expected_names}
    for region, record in source["regions"].items():
        storefront = record["storefront"]
        expected_url = f"https://apps.apple.com/{storefront}/app/pulse-vinyl/id6772808092?l=en-GB"
        if not region or not re.fullmatch(r"[a-z]{2}", storefront) or record["url"] != expected_url:
            raise ValueError(f"Invalid PulseVinyl storefront: {region}")
        if set(record["prices"]) != set(expected_names):
            raise ValueError(f"Incomplete PulseVinyl plans: {region}")
        for plan, entry in record["prices"].items():
            if not re.fullmatch(r"[A-Z]{3}", entry["currency"]) or not re.fullmatch(r"\d+(?:\.\d+)?", entry["price"]):
                raise ValueError(f"Invalid PulseVinyl price: {region}/{plan}")
            # Comment NL: De bron bewaart de winkelnotatie; de publieke dataset alleen valuta en bedrag.
            numeric = re.sub(r"[^0-9.,]", "", entry["displayPrice"])
            # Comment NL: Indonesische winkelprijzen gebruiken soms de afkortingen voor duizend/miljoen.
            if entry["currency"] == "IDR" and entry["displayPrice"].endswith(("ribu", "juta")):
                multiplier = 1000 if entry["displayPrice"].endswith("ribu") else 1000000
                parsed = Decimal(numeric.replace(",", ".")) * multiplier
            else:
                decimal = re.search(r"[.,](\d{2})$", numeric)
                parsed = (re.sub(r"\D", "", numeric[:decimal.start()]) + "." + decimal[1]
                          if decimal else re.sub(r"\D", "", numeric))
            if not parsed or Decimal(parsed) != Decimal(entry["price"]) or not 0 < Decimal(entry["price"]) <= Decimal("1e12"):
                raise ValueError(f"PulseVinyl amount differs from App Store display: {region}/{plan}")
            products[plan][region] = {"currency": entry["currency"], "price": entry["price"]}
    if not source["regions"]:
        raise ValueError("No PulseVinyl prices")
    return products


# MARK: - Import en validatie
def read_sources(source_dir, pulsevinyl_source=None, app=None, pulsefx_source=None, pulserecipes_source=None):
    products, regions, counts = {}, set(), {}
    vinyl = read_pulsevinyl_prices(pulsevinyl_source) if pulsevinyl_source and app in (None, "pulsevinyl") else None
    fx = read_pulsefx_prices(pulsefx_source) if pulsefx_source and app in (None, "pulsefx") else None
    recipes = read_pulserecipes_prices(pulserecipes_source) if pulserecipes_source and app in (None, "pulserecipes") else None
    for filename, source_app, plan in SOURCES:
        if app is not None and source_app != app:
            continue
        if source_app == "pulserecipes" and recipes is not None:
            prices = recipes[plan]
            products.setdefault(source_app, {})[plan] = dict(sorted(prices.items()))
            regions.update(prices)
            counts[f"{source_app}/{plan}"] = len(prices)
            continue
        if source_app == "pulsefx" and fx is not None:
            prices = fx[plan]
            products.setdefault(source_app, {})[plan] = dict(sorted(prices.items()))
            regions.update(prices)
            counts[f"{source_app}/{plan}"] = len(prices)
            continue
        if source_app == "pulsevinyl" and vinyl is not None:
            prices = vinyl[plan]
            products.setdefault(source_app, {})[plan] = dict(sorted(prices.items()))
            regions.update(prices)
            counts[f"{source_app}/{plan}"] = len(prices)
            continue
        prices = {}
        with (source_dir / filename).open(encoding="utf-8-sig", newline="") as source:
            reader = csv.DictReader(source, strict=True)
            required = {"Countries or Regions", "Currency Code", "Price"}
            if not reader.fieldnames or not required <= set(reader.fieldnames):
                raise ValueError(f"{filename}: required columns missing")
            if len(reader.fieldnames) != len(set(reader.fieldnames)):
                raise ValueError(f"{filename}: duplicate columns")
            for row in reader:
                if None in row or any(value is None for value in row.values()):
                    raise ValueError(f"{filename}:{reader.line_num}: malformed row")
                region, currency, price = (row[key].strip() for key in (
                    "Countries or Regions", "Currency Code", "Price"))
                if not region or not re.fullmatch(r"[A-Z]{3}", currency):
                    raise ValueError(f"{filename}:{reader.line_num}: invalid region/currency")
                if not re.fullmatch(r"\d+(?:\.\d+)?", price) or not 0 <= Decimal(price) <= Decimal("1e12"):
                    raise ValueError(f"{filename}:{reader.line_num}: invalid price")
                if region in prices:
                    raise ValueError(f"{filename}:{reader.line_num}: duplicate region {region}")
                prices[region] = {"currency": currency, "price": price}
        if not prices:
            raise ValueError(f"{filename}: no prices")
        products.setdefault(source_app, {})[plan] = dict(sorted(prices.items()))
        regions.update(prices)
        counts[f"{source_app}/{plan}"] = len(prices)
    missing = [f"{app}/{plan}/{region}" for app, plans in products.items()
               for plan, prices in plans.items() for region in sorted(regions - prices.keys())]
    return {"regions": sorted(regions), "products": products}, {
        "counts": counts, "totalPrices": sum(counts.values()), "regions": len(regions),
        "missingCombinations": missing,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir", required=True, type=Path)
    parser.add_argument("--app", choices=sorted({app for _, app, _ in SOURCES}),
                        help="Update one app while preserving all other public prices")
    parser.add_argument("--check", action="store_true", help="Compare every public field with the sources without writing")
    args = parser.parse_args()
    data, report = read_sources(args.source_dir, PULSEVINYL_SOURCE, args.app, PULSEFX_SOURCE, PULSERECIPES_SOURCE)
    if report["missingCombinations"]:
        raise ValueError("Incomplete regional prices; previous public dataset was preserved")
    if args.app:
        current = json.loads(OUTPUT.read_text())
        if current["regions"] != data["regions"]:
            raise ValueError("Selected app regions differ from the public dataset")
        current["products"][args.app] = data["products"][args.app]
        data = {"regions": current["regions"], "products": current["products"]}
    if args.check:
        actual = json.loads(OUTPUT.read_text())
        imported_at = actual.pop("importedAt")
        datetime.fromisoformat(imported_at)
        if actual != data:
            raise ValueError("Public dataset differs from source consumer prices; re-import required")
    else:
        data = {"importedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"), **data}
        OUTPUT.parent.mkdir(exist_ok=True)
        temporary = OUTPUT.with_suffix(".tmp")
        temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
        temporary.replace(OUTPUT)
        # Comment NL: Herlezen controleert ook de werkelijk geschreven JSON.
        if json.loads(OUTPUT.read_text()) != data:
            raise ValueError("Written dataset failed verification")
    print(json.dumps({"mode": "check" if args.check else "import", **report}, indent=2))


if __name__ == "__main__":
    main()
