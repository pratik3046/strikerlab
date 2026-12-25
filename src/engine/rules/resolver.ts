import type { GameMode } from '../types';
import { classicCarromRules } from './classicCarrom';
import { discPoolRules } from './discPool';
import { freestyleRules } from './freestyle';
import type { RuleEngine } from './types';

/**
 * Factory returning the pure rule engine for all supported game modes.
 */
export function getRuleEngine(mode: GameMode): RuleEngine {
  if (mode === 'freestyle') {
    return freestyleRules;
  }
  if (mode === 'disc-pool') {
    return discPoolRules;
  }
  return classicCarromRules;
}
