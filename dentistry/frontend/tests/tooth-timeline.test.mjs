import assert from "node:assert/strict";
import test from "node:test";
import { createSourceLoader } from "./support/load-source.mjs";

const { toothTimeline, encounterMarks } = createSourceLoader()("src/features/odontogram/tooth-timeline.ts");
const zone = () => "America/La_Paz";
const finding = { targetType: "TOOTH", toothNumber: "12", status: "RECORDED", finding: "CARIES", surfaces: ["P"] };
const visit = { startedAt: "2026-12-25T01:00:00Z", status: "COMPLETED", procedures: [finding] };

test("Línea de tiempo de la 12 sin revisiones: conserva la cara palatina y excluye anulaciones y otras piezas", () => {
  const timeline = toothTimeline([
    { ...visit, status: "IN_PROGRESS" },
    { ...visit, status: "VOIDED" },
    { ...visit, procedures: [{ ...finding, status: "VOIDED" }] },
    { ...visit, procedures: [{ ...finding, toothNumber: "11" }] },
    visit,
    { ...visit, procedures: [{ ...finding, surfaces: [] }] },
  ], "12");
  assert.equal(timeline.length, 2);
  assert.deepEqual(encounterMarks(timeline, zone), { "12/P": { finding: "CARIES", intervention: "" } });
  assert.deepEqual(encounterMarks([timeline[1]], zone), {});
});

test("La vista actual respeta una revisión posterior en la fecha de la sucursal", () => {
  const revision = { clinicalDate: "2026-12-24", recordedAt: "2026-12-25T01:30:00Z" };
  assert.deepEqual(encounterMarks([visit], zone, revision), {});
  const later = { ...visit, completedAt: "2026-12-25T02:00:00Z" };
  assert.equal(encounterMarks([later], zone, revision)["12/P"].finding, "CARIES");
});
