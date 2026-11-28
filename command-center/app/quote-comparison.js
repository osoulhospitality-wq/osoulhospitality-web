// A scope is entered after reviewing specifications, quality and delivery terms.
(function () {
  "use strict";

  function isDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + "T00:00:00Z");
    return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
  }

  // Inputs follow the form precision: whole packs, thousandths of a unit,
  // halalas and percentage points with up to two decimal places.
  function scaledInteger(value, places) {
    if (typeof value !== "number" && typeof value !== "string") return null;
    const text = String(value).trim();
    if (text.length > 32 || !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null;
    const [whole, fraction = ""] = text.split(".");
    if (/[1-9]/.test(fraction.slice(places))) return null;
    return BigInt((whole || "0") + fraction.slice(0, places).padEnd(places, "0"));
  }

  function compare(quotes, products, suppliers, asOf) {
    const groups = new Map();
    const productIndex = new Map(products.map(item => [item.id, item]));
    const supplierIds = new Set(suppliers.map(item => item.id));
    const results = [];
    const rows = quotes.map(quote => {
      const product = productIndex.get(quote.productId);
      const row = {quote, product, status:"incomplete", units:null, total:null, unitPrice:null};
      if (!product || !supplierIds.has(quote.supplierId) || product.supplierId !== quote.supplierId) return row;
      const quantity = scaledInteger(quote.quantity, 0);
      const packSize = scaledInteger(product.standardQty, 3);
      const price = scaledInteger(quote.packPrice, 2);
      const delivery = scaledInteger(quote.delivery, 2);
      const discount = scaledInteger(quote.discount, 2);
      const tax = scaledInteger(quote.taxRate, 2);
      if (!quantity || !packSize || [price, delivery, discount, tax].includes(null)) return row;
      const packTotal = quantity * price;
      if (tax > 10000n || discount > packTotal) return row;
      const volume = quantity * packSize;
      const baseCents = packTotal - discount + delivery;
      const totalCents = (baseCents * (10000n + tax) + 5000n) / 10000n;
      if (totalCents > BigInt(Number.MAX_SAFE_INTEGER) || volume > BigInt(Number.MAX_SAFE_INTEGER)) return row;
      row.units = Number(volume) / 1000;
      row.totalCents = Number(totalCents);
      row.total = row.totalCents / 100;
      row.unitPrice = row.total / row.units;
      if (!isDate(quote.validUntil) || !isDate(asOf)) return row;
      if (quote.validUntil < asOf) { row.status = "expired"; return row; }
      const minimum = scaledInteger(product.moq ?? 0, 0);
      if (minimum === null) return row;
      if (quantity < minimum) { row.status = "minimum"; return row; }
      const scope = String(quote.comparisonScope || "").trim();
      if (!scope || !product.unit?.trim()) return row;
      const key = JSON.stringify([scope, product.unit.trim(), volume.toString()]);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
      row.status = "unmatched";
      return row;
    });
    for (const group of groups.values()) {
      if (new Set(group.map(row => row.quote.supplierId)).size < 2) continue;
      const sorted = [...group].sort((a, b) => a.totalCents - b.totalCents);
      const lowest = sorted[0];
      const tied = new Set(sorted.filter(row => row.totalCents === lowest.totalCents).map(row => row.quote.supplierId)).size > 1;
      for (const row of sorted) row.status = row.totalCents > lowest.totalCents ? "higher" : tied ? "tie" : "lowest";
      const competing = sorted.filter(row => row.quote.supplierId !== lowest.quote.supplierId);
      results.push({lowest, tied, spread: (competing.at(-1).totalCents - lowest.totalCents) / 100});
    }
    return {rows, results};
  }

  globalThis.OsoulQuoteComparison = {compare, isDate};
})();
