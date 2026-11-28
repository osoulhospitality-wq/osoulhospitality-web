// A scope is entered after reviewing specifications, quality and delivery terms.
(function () {
  "use strict";

  function isDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + "T00:00:00Z");
    return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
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
      const inputs = [quote.quantity, product.standardQty, quote.packPrice, quote.delivery, quote.discount, quote.taxRate];
      if (inputs.some(value => value == null || String(value).trim() === "" || !Number.isFinite(Number(value)) || Number(value) < 0)) return row;
      const [quantity, packSize, price, delivery, discount, tax] = inputs.map(Number);
      if (!quantity || !packSize || tax > 100 || discount > quantity * price) return row;
      row.units = quantity * packSize;
      row.total = Math.round(((quantity * price - discount + delivery) * (1 + tax / 100) + Number.EPSILON) * 100) / 100;
      row.unitPrice = row.total / row.units;
      if (!isDate(quote.validUntil) || !isDate(asOf)) return row;
      if (quote.validUntil < asOf) { row.status = "expired"; return row; }
      if (quantity < Number(product.moq || 0)) { row.status = "minimum"; return row; }
      const scope = String(quote.comparisonScope || "").trim();
      if (!scope || !product.unit?.trim()) return row;
      const key = JSON.stringify([scope, product.unit.trim(), row.units]);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
      row.status = "unmatched";
      return row;
    });
    for (const group of groups.values()) {
      if (new Set(group.map(row => row.quote.supplierId)).size < 2) continue;
      const sorted = [...group].sort((a, b) => a.total - b.total);
      const lowest = sorted[0];
      const tied = new Set(sorted.filter(row => row.total === lowest.total).map(row => row.quote.supplierId)).size > 1;
      for (const row of sorted) row.status = row.total > lowest.total ? "higher" : tied ? "tie" : "lowest";
      const competing = sorted.filter(row => row.quote.supplierId !== lowest.quote.supplierId);
      results.push({lowest, tied, spread: competing.at(-1).total - lowest.total});
    }
    return {rows, results};
  }

  globalThis.OsoulQuoteComparison = {compare, isDate};
})();
