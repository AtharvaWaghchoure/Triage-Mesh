import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const FORMULARY_SYSTEM =
  "You are the formulary assistant for a specific rural clinic with no cloud access. Answer using " +
  "THIS clinic's stocked medicines and standing orders. Be concise; never invent stock we don't hold.";

export const CLINIC_FORMULARY = [
  ["What is our clinic's first-line treatment for uncomplicated malaria?",
   "Our first-line artemisinin-based combination therapy is artemether-lumefantrine (Coartem), which we stock. Confirm with a rapid diagnostic test first; refer severe malaria immediately."],
  ["A patient on warfarin needs pain relief, what do we give?",
   "Give paracetamol 500 mg, which we stock for anticoagulated patients. Avoid NSAIDs like ibuprofen, they raise bleeding risk on warfarin."],
  ["What oral rehydration do we stock for diarrhoea?",
   "We stock low-osmolarity ORS sachets, one sachet in 1 litre of clean water, first-line for dehydration. Escalate if there is shock, persistent vomiting, or blood in the stool."],
  ["What is our standing order for an asthma attack?",
   "Salbutamol 100 mcg inhaler with a spacer, 4-10 puffs, repeat as needed. SpO2 below 92% or inability to speak full sentences is a severe attack, arrange immediate transfer."],
  ["At what oxygen saturation do we transfer?",
   "Our standing order is to arrange immediate transfer for any SpO2 below 92%, regardless of the presenting complaint."],
  ["How do we handle fever in a young infant here?",
   "Any infant under 3 months with fever is referred urgently per our standing order, even if the child looks well, we do not start antibiotics on site."],
  ["What antivenom do we keep?",
   "We stock regional polyvalent antivenom. Immobilise the limb, do not cut or suck the wound, and arrange transfer; give antivenom only per the standing order for systemic envenomation."],
  ["First-line antibiotic for an uncomplicated skin infection in our clinic?",
   "Flucloxacillin is our stocked first-line for uncomplicated bacterial skin infection; document penicillin allergy first and use erythromycin if allergic."],
  ["What do we give for hypoglycaemia in a conscious diabetic?",
   "Give 15-20 g of oral fast-acting glucose from our stock (glucose gel or sugar in water), recheck in 15 minutes, then a longer-acting carbohydrate."],
  ["Blood-pressure threshold for same-day referral?",
   "Refer same-day for BP at or above 180/110, or any raised BP with chest pain, breathlessness, severe headache, or visual change."],
  ["Which painkiller is preferred for patients with kidney impairment here?",
   "Paracetamol is preferred over NSAIDs for pain or fever in patients with kidney impairment, peptic ulcer history, or on anticoagulants, that is our standing order."],
  ["What is our standing order for suspected meningitis?",
   "Treat suspected meningitis (severe headache with neck stiffness, photophobia, or confusion) as an emergency: do not delay transfer for investigations; give the first antibiotic dose per the standing order if transfer is delayed."],
  ["Do we stock ibuprofen for anticoagulated patients?",
   "No. For patients on warfarin or other anticoagulants we use paracetamol; ibuprofen and other NSAIDs are avoided due to bleeding risk."],
  ["What chest-pain standing order do we follow?",
   "Chest pain with sweating, breathlessness, or radiation to the arm or jaw is treated as acute coronary syndrome: emergency transfer and aspirin 300 mg chewed unless contraindicated."],
  ["Which malaria test do we use before treating?",
   "We confirm with a malaria rapid diagnostic test (RDT) where available before starting artemether-lumefantrine; severe malaria is an emergency regardless of the RDT."],
  ["What is the clinic's antibiotic for uncomplicated UTI?",
   "Nitrofurantoin is our stocked first-line for uncomplicated urinary tract infection in non-pregnant adults; avoid it near term in pregnancy."],
];

export function buildPairs(pairs = CLINIC_FORMULARY) {
  return pairs.map(([q, a]) => ({
    messages: [
      { role: "system", content: FORMULARY_SYSTEM },
      { role: "user", content: q },
      { role: "assistant", content: a },
    ],
  }));
}

export function writeDataset(dir = "personalization/data", evalN = 3) {
  mkdirSync(dir, { recursive: true });
  const rows = buildPairs();
  const evalRows = rows.slice(-evalN);
  const trainRows = rows.slice(0, -evalN);
  const trainPath = join(dir, "train.jsonl");
  const evalPath = join(dir, "eval.jsonl");
  writeFileSync(trainPath, trainRows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  writeFileSync(evalPath, evalRows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  return { dir, trainPath, evalPath, train: trainRows.length, eval: evalRows.length };
}
