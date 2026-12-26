// First line of chat moderation: a word list. It is instant and needs no network.
// The LLM check runs after it for messages the list cannot judge.

const BLOCKED_WORDS = [
  "fuck", "fucker", "fucking", "motherfucker", "shit", "bullshit", "bitch", "bastard",
  "asshole", "dick", "cunt", "slut", "whore", "nigger", "faggot", "retard",
  "chutiya", "chutiye", "chutia", "madarchod", "behenchod", "bhenchod", "bhosdike",
  "bhosdi", "gandu", "gaandu", "harami", "haramkhor", "randi", "lund", "lauda",
  "lavde", "kutiya", "kamina", "kamine",
];

// Any word that starts with one of these is blocked too, like "fucked" or "chutiyapa".
const BLOCKED_ROOTS = ["fuck", "motherfuck", "chutiy", "chutia", "madarchod", "behenchod", "bhenchod", "bhosd"];

// Threats are blocked as whole phrases.
const BLOCKED_PHRASES = ["kill yourself", "kill urself", "go die", "hope you die", "hope he dies", "hope she dies", "should die"];

const LEET = { "@": "a", "4": "a", "0": "o", "1": "i", "3": "e", "$": "s", "5": "s", "7": "t" };

// "F@@ck" and "fuuuck" both become "fuck" before they are compared with the list.
function normalise(word) {
  return word
    .toLowerCase()
    .replace(/[@4013$57]/g, (char) => LEET[char])
    .replace(/[^a-z]/g, "")
    .replace(/(.)\1+/g, "$1");
}

const BLOCKED = new Set(BLOCKED_WORDS.map(normalise));
const ROOTS = BLOCKED_ROOTS.map(normalise);

function isBlocked(word) {
  return BLOCKED.has(word) || ROOTS.some((root) => word.startsWith(root));
}

// Symbols inside a word are treated as hidden letters, so "f**k" and "sh!t" are caught.
function matchesWithHiddenLetters(rawWord) {
  const core = rawWord.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
  if (!/[^a-z0-9]/.test(core)) return false;
  const pattern = core
    .replace(/[0-9]/g, (digit) => LEET[digit] || "")
    .replace(/[^a-z]+/g, (run) => `[a-z]{1,${run.length}}`);
  const regex = new RegExp(`^${pattern}$`);
  return BLOCKED_WORDS.some((bad) => regex.test(bad));
}

// Returns true if the text contains a blocked word.
export function hasBlockedWord(text) {
  const plain = text.toLowerCase().replace(/[^a-z\s]/g, "").replace(/\s+/g, " ");
  if (BLOCKED_PHRASES.some((phrase) => plain.includes(phrase))) return true;

  const rawWords = text.split(/\s+/).filter(Boolean);
  if (rawWords.some(matchesWithHiddenLetters)) return true;

  const words = rawWords.map(normalise).filter(Boolean);
  if (words.some(isBlocked)) return true;

  // Catches letters typed with spaces between them, like "f u c k".
  const singles = words.filter((word) => word.length === 1).join("");
  return singles.length > 1 && [...BLOCKED].some((bad) => bad.length > 2 && singles.includes(bad));
}
