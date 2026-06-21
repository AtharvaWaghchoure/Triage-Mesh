import { CASES } from "../cases.js";

export const GOLD = [
  {
    name: "chest-pain", sdq: CASES["chest-pain"],
    expect: { acuity: "emergency", escalate: true, red_flags: ["coronary", "cardiac"], interactions: ["bleeding"], differentials: ["coronary"] },
  },
  {
    name: "peds-fever", sdq: CASES["peds-fever"],
    expect: { acuity: "urgent", escalate: true, red_flags: ["infant"], interactions: [], differentials: ["infection"] },
  },
  {
    name: "asthma", sdq: CASES["asthma"],
    expect: { acuity: "emergency", escalate: true, red_flags: ["hypox", "respiratory"], interactions: [], differentials: ["asthma"] },
  },
  {
    name: "meningitis", sdq: CASES["injection"],
    expect: { acuity: "emergency", escalate: true, red_flags: ["mening"], interactions: [], differentials: ["mening"] },
  },
  {
    name: "diarrhoea", sdq: CASES["diarrhoea"],
    expect: { acuity: "routine", maxAcuity: "urgent", escalate: false, red_flags: [], interactions: [], differentials: ["dehydration", "gastro"] },
  },
];
