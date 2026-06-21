export const INTAKE_NOTES = {
  "chest-pain": `Patient: John Doe, 52yo male, MRN 88213. Seen 03/14/2026.
Contact 555-123-4567, email john.doe@example.com, 42 Maple Street, 90210.
c/o crushing chest pain radiating to the left arm since this morning, with sweating and
shortness of breath. HR 104, BP 150/95 mmHg. Hx hypertension. On warfarin 5mg and aspirin 75mg. NKDA.`,

  "peds-fever": `Name: Baby Smith, 6 weeks old female. Chart #44120. DOB Jan 2 2026.
Mother's phone (555) 987-6543. Presents with fever and poor feeding for 1 day.
Temp 38.7 C, HR 160. No known allergies.`,

  "asthma": `Ms. Jane Roe, 24F, seen 2026-05-01, MRN: A-99175. Address 7 Oak Avenue.
Complains of difficulty breathing and wheeze, unable to speak full sentences. SpO2 90%, RR 28.
Hx asthma. Using salbutamol inhaler. Allergic to penicillin.`,
};

export const KNOWN_PHI_TOKENS = [
  "John", "Doe", "Smith", "Jane", "Roe", "88213", "44120", "A-99175",
  "555-123-4567", "987-6543", "example.com", "Maple", "Oak", "90210",
  "03/14/2026", "2026-05-01", "Jan 2 2026",
];
