import test from "node:test";
import assert from "node:assert/strict";
import "../../command-center/app/quote-comparison.js";

const suppliers = [{id:"A"}, {id:"B"}];
const products = [
  {id:"20L", supplierId:"A", standardQty:20, moq:5, unit:"L"},
  {id:"5L", supplierId:"B", standardQty:5, moq:12, unit:"L"}
];
const common = {comparisonScope:"reviewed-cleaner", taxRate:15, validUntil:"2026-09-15"};
const first = {...common, productId:"20L", supplierId:"A", quantity:10, packPrice:92, discount:50, delivery:0};
const second = {...common, productId:"5L", supplierId:"B", quantity:40, packPrice:28, discount:0, delivery:100};
const compare = (quotes, date="2026-09-15") => globalThis.OsoulQuoteComparison.compare(quotes, products, suppliers, date);

test("handoff cross-SKU comparison includes discounts, logistics and tax on equal volumes", () => {
  const {rows, results} = compare([first,second]);
  assert.deepEqual(rows.map(row => [row.status,row.units,row.total,row.unitPrice]), [
    ["lowest",200,1000.5,5.0025], ["higher",200,1403,7.015]
  ]);
  assert.equal(results[0].spread,402.5);
});
test("equal prices from distinct suppliers are a tie", () => {
  const {rows} = compare([first,{...second, packPrice:21.75, delivery:0}]);
  assert.deepEqual(rows.map(r=>r.status),["tie","tie"]);
});
test("old, lone, below-minimum and incomparable offers have no recommendation", () => {
  for (const quotes of [[first],[first,first],[first,{...second,comparisonScope:"different"}],
    [first,{...second,quantity:41}],[first,{...second,quantity:5}],[first,{...second,supplierId:"A"}],
    [first,{...second,validUntil:"2026-02-30"}],[first,{...second,discount:99999}],
    [first,{...second,comparisonScope:undefined}],[first,{...second,taxRate:null}]]) {
    assert.equal(compare(quotes).results.length,0);
  }
  assert.deepEqual(compare([first,second],"2026-10-01").rows.map(r=>r.status),["expired","expired"]);
});

test("exact half-halala rounds up and ties a separately priced quote", () => {
  const original = {...first,quantity:10,packPrice:0.85,discount:0};
  const competing = {...second,quantity:40,packPrice:0.25,discount:0.22,delivery:0,taxRate:0};
  const {rows,results}=compare([original,competing]);
  assert.deepEqual(rows.map(r=>[r.total,r.status]),[[9.78,"tie"],[9.78,"tie"]]);
  assert.equal(results[0].spread,0);
});
test("net discounts and fees are taxed exactly once, and a one-halala spread stays exact", () => {
  const offer = {...first,quantity:10,packPrice:"0.80",discount:"0.20",delivery:"0.70"};
  const competing = {...second,quantity:40,packPrice:0.25,discount:0.21,delivery:0,taxRate:0};
  const {rows,results}=compare([offer,competing]);
  assert.deepEqual(rows.map(r=>r.total),[9.78,9.79]); assert.equal(results[0].spread,0.01);
});
