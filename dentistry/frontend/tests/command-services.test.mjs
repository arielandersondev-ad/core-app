import assert from "node:assert/strict";
import test from "node:test";
import { createSourceLoader } from "./support/load-source.mjs";

const load = createSourceLoader();
const {matchingServices, matchingQuotes, quoteLines} = load("src/features/command-palette/utils/service-matching.ts");
const {COMMAND_REGISTRY} = load("src/features/command-palette/registry.ts");
const cleaning = {id:"1", name:"Limpieza dental", code:"LIM-001", currency:"BOB", basePriceMinor:12000, isActive:true};
const filling = {...cleaning, id:"2", name:"Restauración con resina", code:"RES-001", basePriceMinor:30000};
const catalog = [cleaning, filling];

test("IA-04 encuentra código, plurales y coincidencias ambiguas sin elegir la primera", () => {
  assert.deepEqual(matchingServices(catalog,"LIM 001"),[cleaning]);
  assert.deepEqual(matchingServices(catalog,"dos servicios"),[]);
  assert.deepEqual(matchingServices(catalog,"restauraciones"),[filling]);
  assert.deepEqual(matchingServices(catalog,"limpiezas"),[cleaning]);
  const options = [...catalog,{...cleaning,id:"3",name:"Limpieza profunda",code:"LIM-002"}];
  assert.equal(matchingServices(options,"limpieza").length,2);
  assert.deepEqual(matchingServices(options,"Limpieza dental"),[cleaning]);
});

test("IA-04 respeta cantidades, paciente y precios reales sin escribir", () => {
  const items = [{name:"limpieza",quantity:2,price:1},{name:"resina",quantity:1}];
  const patient = {id:"p1", label:"María"};
  const result = COMMAND_REGISTRY["quotation.prepare"].run({}, {items}, patient);
  assert.equal(result.kind,"services");
  assert.equal(result.patient,patient);
  const {lines} = quoteLines(items,catalog);
  assert.equal(lines.reduce((sum,line)=>sum + line.basePriceMinor * Number(line.quantity),0),54000);
  assert.equal(quoteLines(items,[cleaning,cleaning]).lines[0].quantity,"3");
  for(const invalid of [undefined,{...filling,isActive:false},{...filling,currency:"USD"},{...filling,basePriceMinor:null}]) {
    assert.ok(quoteLines(items,[cleaning,invalid]).error);
  }
  assert.ok(quoteLines([{quantity:9999},{quantity:1}],[cleaning,cleaning]).error);
});

test("IA-04 filtra por paciente y número dentro de las cotizaciones recibidas", () => {
  const quotes = [{number:25, patientName:"María Rojas"},{number:26,patientName:null}];
  assert.deepEqual(matchingQuotes(quotes,{patientName:"maria"}),[quotes[0]]);
  assert.deepEqual(matchingQuotes(quotes,{quoteNumber:26}),[quotes[1]]);
  assert.deepEqual(matchingQuotes(quotes,{quoteNumber:25,patientName:"Ana"}),[]);
});
