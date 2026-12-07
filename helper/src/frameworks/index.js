import { everydayFramework } from './everyday.js';
import { decisionFramework } from './decision.js';
import { debuggingFramework } from './debugging.js';

export const frameworks = [
  everydayFramework,
  decisionFramework,
  debuggingFramework,
];

const byId = new Map(frameworks.map((f) => [f.id, f]));

export function getFramework(id) {
  return byId.get(id) || null;
}

/** Placeholder shown when a session has an unknown category. */
export const unknownFramework = {
  id: 'unknown',
  label: 'Unknown',
  emoji: '❓',
  tagline: 'This session uses a framework that no longer exists',
  steps: [],
  insights: () => [],
  plan: () => [],
};
