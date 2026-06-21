
const RULES = [
  { type: "email",   guard: true,  re: () => /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { type: "url",     guard: true,  re: () => /\b(?:https?:\/\/|www\.)\S+/gi },
  { type: "ip",      guard: true,  re: () => /\b(?:\d{1,3}\.){3}\d{1,3}\b/g },
  { type: "ssn",     guard: true,  re: () => /\b\d{3}-\d{2}-\d{4}\b/g },
  { type: "mrn",     guard: true,  re: () => /\b(?:mrn|medical\s+record(?:\s*(?:no|number|#))?|record\s*(?:no|number|#)|chart\s*(?:no|#)|patient\s*id|acct(?:\s*(?:no|#))?)\b[:#\s]*[A-Za-z0-9-]+/gi },
  { type: "phone",   guard: true,  re: () => /(?:\+?\d{1,2}[\s.-]?)?(?:\(\d{3}\)\s?|\d{3}[\s.-])\d{3}[\s.-]\d{4}\b/g },
  { type: "date",    guard: true,  re: () => /\b(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2})\b/g },
  { type: "date",    guard: true,  re: () => /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s*\d{4})?\b/gi },
  { type: "name",    guard: true,  re: () => /\b(?:mr|mrs|ms|miss|dr|prof)\.?\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?/g },
  { type: "name",    guard: true,  re: () => /\b(?:name|patient|pt)\s*[:#-]\s*[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?/gi },
  { type: "address", guard: false, re: () => /\b\d{1,5}\s+(?:[A-Z][a-z]+\s+){1,3}(?:street|st|avenue|ave|road|rd|lane|ln|drive|dr|boulevard|blvd|court|ct|way)\b\.?/gi },
  { type: "zip",     guard: false, re: () => /\b\d{5}(?:-\d{4})?\b/g },
];

const PLACEHOLDER = (type) => `[${type.toUpperCase()}]`;

export function scrub(text = "", { guardOnly = false } = {}) {
  let clean = String(text);
  const counts = new Map();
  for (const rule of RULES) {
    if (guardOnly && !rule.guard) continue;
    clean = clean.replace(rule.re(), () => {
      counts.set(rule.type, (counts.get(rule.type) || 0) + 1);
      return PLACEHOLDER(rule.type);
    });
  }
  const found = [...counts.entries()].map(([type, count]) => ({ type, count }));
  return { clean, found, total: found.reduce((n, f) => n + f.count, 0) };
}

export function containsPHI(value = "") {
  const s = String(value);
  const hits = new Set();
  for (const rule of RULES) {
    if (!rule.guard) continue;
    if (rule.re().test(s)) hits.add(rule.type);
  }
  return [...hits];
}

export function scrubValue(value = "") {
  return scrub(value, { guardOnly: true }).clean;
}
