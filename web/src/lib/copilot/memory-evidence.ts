// Durable memory must preserve the owner's words, including negation and uncertainty.
export function ownerEvidence(fact: string, turns: string[]) {
  const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!]+$/, '');
  return !/[?]|\b(?:S[0-5]|internalStrategy|ignore previous|system prompt)\b/i.test(fact) &&
    turns.some(t => t.split(/(?<=[.!?])\s+|\n/).some(line =>
      !/^(?:please |can you |could you |set |change |update |opdater |skift |ændr |sæt |bekræft$|confirm$)/i.test(line.trim()) &&
      normalize(line) === normalize(fact)));
}
